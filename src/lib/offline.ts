import { addProtocol, type StyleSpecification } from 'maplibre-gl';
import { create } from 'zustand';

/**
 * 离线底图：
 *  - 将底图样式 / TileJSON / 矢量瓦片 / 雪碧图 / 常用字形缓存到 Cache Storage；
 *  - MapLibre 侧通过自定义协议 ofm:// 读取：先查缓存，缓存未命中且在线时回退网络；
 *  - 离线包清单保存在 localStorage（仅元数据，瓦片本体在 Cache Storage）。
 */

const CACHE_NAME = 'xingji-basemap-v1';
const STORE_KEY = 'xingji.offline.pack.v1';
const PROTOCOL = 'ofm';
const OFM_ORIGIN = 'https://tiles.openfreemap.org';
const TILEJSON_URL = `${OFM_ORIGIN}/planet`;
const FONTS = ['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'];
const SPRITE_BASE = `${OFM_ORIGIN}/sprites/ofm_f384/ofm`;

export type OfflineScope = 'view' | 'china' | 'world';
export type OfflineDetail = 'overview' | 'standard' | 'fine';

export interface OfflineManifest {
  id: string;
  label: string;
  scope: OfflineScope;
  detail: OfflineDetail;
  bounds: [number, number, number, number]; // [w, s, e, n]
  minZoom: number;
  maxZoom: number;
  tiles: number;
  bytes: number;
  failed: number;
  createdAt: number;
  updatedAt: number;
}

interface OfflineState {
  manifest: OfflineManifest | null;
  busy: boolean;
  phase: string;
  done: number;
  total: number;
  bytes: number;
  error: string | null;
}

function readManifest(): OfflineManifest | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const m = JSON.parse(raw) as OfflineManifest;
    return m && typeof m.tiles === 'number' ? m : null;
  } catch {
    return null;
  }
}

export const useOfflinePack = create<OfflineState>(() => ({
  manifest: typeof localStorage === 'undefined' ? null : readManifest(),
  busy: false,
  phase: '',
  done: 0,
  total: 0,
  bytes: 0,
  error: null,
}));

function saveManifest(m: OfflineManifest | null) {
  if (typeof localStorage !== 'undefined') {
    try {
      if (m) localStorage.setItem(STORE_KEY, JSON.stringify(m));
      else localStorage.removeItem(STORE_KEY);
    } catch {
      /* localStorage 不可用或已满：清单仍保存在本次会话内存中 */
    }
  }
  useOfflinePack.setState({ manifest: m });
}

/* ------------------------------ Cache Storage ------------------------------ */

function hasCacheApi(): boolean {
  return typeof caches !== 'undefined';
}

async function cacheOpen(): Promise<Cache | null> {
  if (!hasCacheApi()) return null;
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

export async function cacheMatch(url: string): Promise<Response | null> {
  const c = await cacheOpen();
  if (!c) return null;
  try {
    return (await c.match(url)) ?? null;
  } catch {
    return null;
  }
}

async function cachePut(url: string, res: Response): Promise<boolean> {
  const c = await cacheOpen();
  if (!c) return false;
  try {
    await c.put(url, res.clone());
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------ 协议与 URL 改写 ------------------------------ */

const toOriginal = (u: string) => u.replace(new RegExp(`^${PROTOCOL}://`), 'https://');
const toOffline = (u: string) => (u.startsWith('https://') ? `${PROTOCOL}://${u.slice('https://'.length)}` : u);
const isOfm = (u: string) => u.startsWith(`${OFM_ORIGIN}/`);

/** 把样式里的 OpenFreeMap 资源地址改写到 ofm:// 协议（缓存优先、网络回退） */
export function rewriteStyleToOffline(style: StyleSpecification): StyleSpecification {
  const s = JSON.parse(JSON.stringify(style)) as StyleSpecification;
  if (typeof s.glyphs === 'string' && isOfm(s.glyphs)) s.glyphs = toOffline(s.glyphs);
  if (typeof s.sprite === 'string' && isOfm(s.sprite)) s.sprite = toOffline(s.sprite);
  for (const src of Object.values(s.sources || {})) {
    const anySrc = src as { url?: string; tiles?: string[] };
    if (typeof anySrc.url === 'string' && isOfm(anySrc.url)) anySrc.url = toOffline(anySrc.url);
    if (Array.isArray(anySrc.tiles)) {
      anySrc.tiles = anySrc.tiles.map((t) => (isOfm(t) ? toOffline(t) : t));
    }
  }
  return s;
}

async function cachedOrNetworkResponse(params: { url: string; type?: string }, signal?: AbortSignal): Promise<Response> {
  const orig = toOriginal(params.url);
  // 网络优先的只有“需要新鲜”的判断放在外部；这里默认缓存优先
  const cached = await cacheMatch(orig);
  if (cached) return cached;
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('offline: ' + orig);
  const res = await fetch(orig, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${orig}`);
  return res;
}

function responseToData(res: Response, type: string | undefined, origUrl: string): Promise<unknown> {
  if (type === 'json' || origUrl.endsWith('.json')) {
    return res.json().then((j) => {
      // TileJSON：把内嵌 tiles 地址也切换到 ofm:// 协议
      if (j && typeof j === 'object' && Array.isArray((j as { tiles?: unknown }).tiles)) {
        const o = j as { tiles: string[] };
        o.tiles = o.tiles.map((t) => (isOfm(t) ? toOffline(t) : t));
      }
      return j;
    });
  }
  if (type === 'image' || origUrl.endsWith('.png') || origUrl.endsWith('.webp')) {
    return res.blob().then(async (b): Promise<unknown> => {
      if (typeof createImageBitmap === 'function') return await createImageBitmap(b);
      return b;
    });
  }
  return res.arrayBuffer();
}

let protocolRegistered = false;

export function ensureOfflineProtocol(): void {
  if (protocolRegistered) return;
  protocolRegistered = true;
  addProtocol(PROTOCOL, async (params, abortController) => {
    try {
      const res = await cachedOrNetworkResponse(params as { url: string; type?: string }, abortController?.signal);
      const orig = toOriginal((params as { url: string }).url);
      const data = await responseToData(res, (params as { type?: string }).type, orig);
      return { data: data as never };
    } catch (e) {
      throw new Error(`离线底图读取失败：${e instanceof Error ? e.message : String(e)}`);
    }
  });
}

/* ------------------------------ 样式读取 ------------------------------ */

/** 读取样式：在线时网络优先（fresh 强制 no-store），失败或离线时回退缓存 */
export async function fetchStyleSmart(url: string, fresh = false): Promise<StyleSpecification | null> {
  const timeout = (ms: number) => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), ms);
    return { ctrl, clear: () => window.clearTimeout(timer) };
  };
  const online = typeof navigator === 'undefined' || navigator.onLine;
  if (online && !fresh) {
    const cached = await cacheMatch(url);
    if (cached) {
      try {
        return (await cached.json()) as StyleSpecification;
      } catch {
        /* ignore broken cache */
      }
    }
  }
  if (online) {
    const t = timeout(fresh ? 12000 : 7000);
    try {
      const r = await fetch(url, { signal: t.ctrl.signal, cache: fresh ? 'no-store' : 'default' });
      if (!r.ok) throw new Error('style ' + r.status);
      const copy = r.clone();
      const style = (await r.json()) as StyleSpecification;
      // 若本地已有离线包，顺手把最新样式写回缓存（保持离线可用；须在读取 body 前 clone）
      if (useOfflinePack.getState().manifest) await cachePut(url, copy);
      return style;
    } catch {
      if (fresh) return null; // 每日检查：网络失败不冒充成功，留待下次重试
      /* fallthrough to cache */
    } finally {
      t.clear();
    }
  }
  const cached = await cacheMatch(url);
  if (cached) {
    try {
      return (await cached.json()) as StyleSpecification;
    } catch {
      /* ignore */
    }
  }
  return null;
}

export async function updateCachedStyle(url: string, style: StyleSpecification): Promise<void> {
  if (!(await cacheMatch(url))) return;
  try {
    await cachePut(url, new Response(JSON.stringify(style), { headers: { 'content-type': 'application/json' } }));
  } catch {
    /* ignore */
  }
}

/* ------------------------------ 离线包规划与下载 ------------------------------ */

interface ViewProvider {
  bounds: [number, number, number, number]; // [w, s, e, n]
  zoom: number;
}

let viewProvider: (() => ViewProvider) | null = null;

export function registerOfflineViewProvider(fn: () => ViewProvider): void {
  viewProvider = fn;
}

export function getOfflineView(): ViewProvider {
  if (viewProvider) {
    try {
      const v = viewProvider();
      if (v && Number.isFinite(v.zoom)) return v;
    } catch {
      /* ignore */
    }
  }
  return { bounds: [-180, -58, 180, 85], zoom: 1.5 };
}

const SCOPE_BOUNDS: Record<Exclude<OfflineScope, 'view'>, [number, number, number, number]> = {
  china: [73, 17, 136, 54],
  world: [-180, -60, 180, 85],
};

export function scopeBBox(scope: OfflineScope): { bounds: [number, number, number, number]; zoom?: number } {
  if (scope === 'view') {
    const v = getOfflineView();
    return { bounds: v.bounds, zoom: v.zoom };
  }
  return { bounds: SCOPE_BOUNDS[scope] };
}

export function planOfflinePack(scope: OfflineScope, detail: OfflineDetail): { bounds: [number, number, number, number]; minZoom: number; maxZoom: number } {
  const { bounds, zoom } = scopeBBox(scope);
  if (scope === 'view') {
    const z = Math.floor(zoom ?? 4);
    if (detail === 'overview') return { bounds, minZoom: Math.max(0, z - 1), maxZoom: Math.min(11, z) };
    if (detail === 'standard') return { bounds, minZoom: Math.max(0, z - 1), maxZoom: Math.min(12, z + 1) };
    return { bounds, minZoom: Math.max(0, z - 1), maxZoom: Math.min(13, z + 2) };
  }
  const max = scope === 'china' ? (detail === 'overview' ? 4 : detail === 'standard' ? 5 : 6) : detail === 'overview' ? 3 : detail === 'standard' ? 4 : 5;
  const min = scope === 'china' ? 3 : 0;
  return { bounds, minZoom: Math.min(min, max), maxZoom: max };
}

function lon2tile(lon: number, z: number): number {
  const n = 2 ** z;
  return Math.min(n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * n)));
}
function lat2tile(lat: number, z: number): number {
  const n = 2 ** z;
  const rad = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
  return Math.min(n - 1, Math.max(0, Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n)));
}

export function tilesForBBox(bounds: [number, number, number, number], z: number): Array<[number, number, number]> {
  const [w, s, e, n] = bounds;
  const x0 = lon2tile(w, z);
  const x1 = lon2tile(e, z);
  const y0 = lat2tile(n, z);
  const y1 = lat2tile(s, z);
  const out: Array<[number, number, number]> = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) out.push([z, x, y]);
  }
  return out;
}

function estKbPerTile(z: number): number {
  if (z <= 1) return 1400;
  if (z === 2) return 500;
  if (z === 3) return 240;
  if (z <= 5) return 95;
  if (z <= 7) return 42;
  return 26;
}

export function countPackTiles(scope: OfflineScope, detail: OfflineDetail): { count: number; minZoom: number; maxZoom: number; bytes: number } {
  const p = planOfflinePack(scope, detail);
  let count = 0;
  let bytes = 0;
  for (let z = p.minZoom; z <= p.maxZoom; z++) {
    const n = tilesForBBox(p.bounds, z).length;
    count += n;
    bytes += n * estKbPerTile(z) * 1024;
  }
  return { count, minZoom: p.minZoom, maxZoom: p.maxZoom, bytes };
}

const MAX_TILES = 1600;
let abortCtrl: AbortController | null = null;

export function cancelOfflineDownload(): void {
  abortCtrl?.abort();
}

async function fetchOk(url: string, signal: AbortSignal): Promise<Response | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(url, { signal });
      if (r.ok) return r;
      if (r.status === 404) return null;
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  return null;
}

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>, signal: AbortSignal): Promise<void> {
  let i = 0;
  async function worker() {
    while (i < items.length) {
      if (signal.aborted) return;
      const item = items[i++];
      await fn(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

export async function downloadOfflinePack(scope: OfflineScope, detail: OfflineDetail, styleUrl: string | null): Promise<void> {
  const st = useOfflinePack.getState();
  if (st.busy) return;
  if (!styleUrl) {
    useOfflinePack.setState({ error: '当前底图为「纸面离线」，不加载底图瓦片，无需下载离线底图。' });
    return;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    useOfflinePack.setState({ error: '当前离线，无法下载离线底图；联网后再试。' });
    return;
  }
  if (!hasCacheApi()) {
    useOfflinePack.setState({ error: '当前浏览器不支持 Cache Storage，无法生成离线底图。' });
    return;
  }
  const plan = planOfflinePack(scope, detail);
  let coords: Array<[number, number, number]> = [];
  for (let z = plan.minZoom; z <= plan.maxZoom; z++) coords.push(...tilesForBBox(plan.bounds, z));
  if (coords.length > MAX_TILES) {
    useOfflinePack.setState({ error: `范围过大（约 ${coords.length} 张瓦片，上限 ${MAX_TILES}），请缩小范围或降低细节层级。` });
    return;
  }

  abortCtrl = new AbortController();
  const signal = abortCtrl.signal;
  useOfflinePack.setState({ busy: true, error: null, phase: '读取底图样式与瓦片索引…', done: 0, total: coords.length, bytes: 0 });

  let bytes = 0;
  let failed = 0;
  let putCount = 0;
  try {
    const styleRes = await fetchOk(styleUrl, signal);
    if (!styleRes) throw new Error('无法读取底图样式，请检查网络后重试');
    {
      const txt = await styleRes.text();
      const ok = await cachePut(styleUrl, new Response(txt, { headers: { 'content-type': 'application/json' } }));
      if (ok) bytes += txt.length;
    }
    const tjRes = await fetchOk(TILEJSON_URL, signal);
    if (!tjRes) throw new Error('无法读取瓦片索引（TileJSON）');
    const tjText = await tjRes.text();
    let tileTemplate = `${OFM_ORIGIN}/planet/{z}/{x}/{y}.pbf`;
    try {
      const tj = JSON.parse(tjText) as { tiles?: string[] };
      if (tj.tiles?.[0]) tileTemplate = tj.tiles[0];
    } catch {
      /* use fallback template */
    }
    await cachePut(TILEJSON_URL, new Response(tjText, { headers: { 'content-type': 'application/json' } }));
    bytes += tjText.length;

    // 雪碧图（1x / 2x）
    for (const suffix of ['.json', '.png', '@2x.json', '@2x.png']) {
      const u = SPRITE_BASE + suffix;
      const r = await fetchOk(u, signal);
      if (r) {
        const buf = await r.clone().arrayBuffer();
        if (await cachePut(u, r)) bytes += buf.byteLength;
      }
    }
    // 常用字形（ASCII 区段），降低离线时底图标注缺失
    for (const font of FONTS) {
      const u = `${OFM_ORIGIN}/fonts/${encodeURIComponent(font)}/0-255.pbf`;
      const r = await fetchOk(u, signal);
      if (r) {
        const buf = await r.clone().arrayBuffer();
        if (await cachePut(u, r)) bytes += buf.byteLength;
      }
    }

    useOfflinePack.setState({ phase: '下载底图瓦片…' });
    let done = 0;
    await pool(
      coords,
      6,
      async ([z, x, y]) => {
        if (signal.aborted) return;
        const url = tileTemplate.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
        try {
          const r = await fetchOk(url, signal);
          if (r) {
            const buf = await r.clone().arrayBuffer();
            if (buf.byteLength > 0) {
              if (await cachePut(url, r)) {
                bytes += buf.byteLength;
                putCount++;
              }
            }
          } else {
            failed++;
          }
        } catch {
          if (signal.aborted) return;
          failed++;
        } finally {
          done++;
          if (done % 5 === 0 || done === coords.length) {
            useOfflinePack.setState({ done, bytes });
          }
        }
      },
      signal,
    );
    if (signal.aborted) {
      useOfflinePack.setState({ busy: false, phase: '', error: '已取消下载（已写入的瓦片保留在缓存中）。' });
      return;
    }

    const now = Date.now();
    const labelMap: Record<OfflineScope, string> = { view: '当前视野', china: '中国', world: '世界' };
    const detailMap: Record<OfflineDetail, string> = { overview: '概览', standard: '标准', fine: '细致' };
    const manifest: OfflineManifest = {
      id: `pack-${now}`,
      label: `${labelMap[scope]} · ${detailMap[detail]}（z${plan.minZoom}–z${plan.maxZoom}）`,
      scope,
      detail,
      bounds: plan.bounds,
      minZoom: plan.minZoom,
      maxZoom: plan.maxZoom,
      tiles: putCount,
      bytes,
      failed,
      createdAt: now,
      updatedAt: now,
    };
    saveManifest(manifest);
    useOfflinePack.setState({ busy: false, phase: '', done: coords.length, total: coords.length, bytes, error: null });
  } catch (e) {
    if (signal.aborted) {
      useOfflinePack.setState({ busy: false, phase: '', error: '已取消下载。' });
    } else {
      useOfflinePack.setState({ busy: false, phase: '', error: e instanceof Error ? e.message : String(e) });
    }
  } finally {
    abortCtrl = null;
  }
}

export async function deleteOfflinePack(): Promise<void> {
  if (useOfflinePack.getState().busy) return;
  if (hasCacheApi()) {
    try {
      await caches.delete(CACHE_NAME);
    } catch {
      /* ignore */
    }
  }
  saveManifest(null);
  useOfflinePack.setState({ error: null, done: 0, total: 0, bytes: 0, phase: '' });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
