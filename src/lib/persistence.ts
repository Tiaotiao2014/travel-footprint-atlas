import { create } from 'zustand';
import { batchTripHistory, useTrips, resetTripHistory } from './store';
import { useStorageHealth } from './safeStorage';
import { sanitizeVisit, visitIssue, sanitizeWish, wishIssue, type WishItem } from './records';
import { sanitizeXiaoqu, syncXiaoquRegistry, xiaoquIssue, type Xiaoqu } from './xiaoqu';
import type { Visit } from './data';

/**
 * 用户数据持久化（磁盘数据文件为主，localStorage 为兜底 / 热副本）。
 *
 * 边界（纯本地 Web 能力）：
 *  - 数据文件保存在用户选定的本地文件夹（File System Access API）：xingji-atlas.json；
 *    每次写入前把旧的有效主文件复制到 xingji-atlas.bak.json。
 *  - 文件夹句柄存在 IndexedDB（仅句柄，不是数据本体），用于刷新 / 重开应用时自动恢复；
 *    权限被撤销或站点数据被清理后，需要用户点一次「授权 / 绑定文件夹」重新授权。
 *  - 换浏览器 / 换设备无法自动发现本地文件：需在新浏览器中「绑定数据文件夹」并选择同一文件夹
 *    （或导入导出的 JSON）。本项目不提供云同步，也不会向任何服务器上传数据。
 */

export const APP_ID = 'xingji-atlas';
export const USER_DATA_VERSION = 4;
export const DATA_FILE = 'xingji-atlas.json';
export const DATA_BACKUP = 'xingji-atlas.bak.json';
/** 历史版本：每次写入前把上一版主文件另存为 xingji-atlas-hist-<毫秒时间戳>.json，保留最近 N 份 */
export const HISTORY_PREFIX = 'xingji-atlas-hist-';
export const HISTORY_MAX = 10;
const HISTORY_RE = /^xingji-atlas-hist-(\d+)\.json$/;
const IDB_NAME = 'xingji-persist';
const IDB_STORE = 'handles';
const IDB_KEY = 'dataDir';

type PermissionState = 'granted' | 'prompt' | 'denied';

interface WritableLike {
  write(data: string | Blob | BufferSource): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}
interface FileHandleLike {
  getFile(): Promise<File>;
  createWritable(): Promise<WritableLike>;
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}
export interface DirHandleLike {
  name?: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry?(name: string): Promise<void>;
  entries?(): AsyncIterable<[string, { kind?: string }]>;
  queryPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}

export type FileState = 'unsupported' | 'unbound' | 'needs-permission' | 'ready' | 'corrupt' | 'error' | 'write-error';
export type LoadSource = 'file' | 'backup' | 'local' | 'none' | 'local-newer' | 'import';

export interface PersistenceError {
  kind: 'permission' | 'io' | 'corrupt' | 'invalid' | 'unsupported';
  message: string;
  at: number;
}

interface PersistenceState {
  initialized: boolean;
  supported: boolean;
  fileState: FileState;
  dirName: string | null;
  /** 句柄是否成功写入 IndexedDB（决定重开应用能否自动恢复） */
  handlePersisted: boolean;
  lastSavedAt: number | null;
  lastLoadedAt: number | null;
  lastLoadedSource: LoadSource;
  warnings: string[];
  dirty: boolean;
  saving: boolean;
  error: PersistenceError | null;
}

export const usePersistence = create<PersistenceState>(() => ({
  initialized: false,
  supported: typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function',
  fileState: 'unbound',
  dirName: null,
  handlePersisted: false,
  lastSavedAt: null,
  lastLoadedAt: null,
  lastLoadedSource: 'none',
  warnings: [],
  dirty: false,
  saving: false,
  error: null,
}));

/* ------------------------------ 序列化 / 校验 ------------------------------ */

export class UserDataParseError extends Error {
  code: 'invalid-json' | 'invalid-format' | 'corrupt';
  constructor(code: 'invalid-json' | 'invalid-format' | 'corrupt', message: string) {
    super(message);
    this.code = code;
    this.name = 'UserDataParseError';
  }
}

export interface ImportIssue {
  kind: 'visit' | 'xiaoqu' | 'wish';
  index: number;
  reason: string;
}

export interface ParsedUserData {
  visits: Record<string, Visit>;
  xiaoqu: Record<string, Xiaoqu>;
  wishlist: Record<string, WishItem>;
  visitCount: number;
  xiaoquCount: number;
  wishCount: number;
  inputVisits: number;
  inputXiaoqu: number;
  inputWishlist: number;
  updatedAt: number;
  version: number;
  legacy: boolean;
  warnings: string[];
  skippedVisits: number;
  skippedXiaoqu: number;
  duplicateVisits: number;
  duplicateXiaoqu: number;
  skippedWishlist: number;
  duplicateWishlist: number;
  issues: ImportIssue[];
  integrity: 'verified' | 'missing' | 'mismatch';
}

export interface UserDataFileV4 {
  app: 'xingji-atlas';
  version: 4;
  updatedAt: number;
  savedAt: string;
  visits: Visit[];
  xiaoqu: Xiaoqu[];
  wishlist: WishItem[];
  integrity: { algorithm: 'SHA-256' | 'FNV-1a'; digest: string };
}

export type UserDataFileV3 = UserDataFileV4;

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const LEVEL_RANK: Record<Visit['level'], number> = {
  country: 0,
  region: 1,
  province: 2,
  city: 3,
  county: 4,
  town: 5,
  village: 6,
  xiaoqu: 7,
};

/** 导出排序：足迹按 国→境外一级→省→市→县→乡镇→村→小区，同层级按 key 字典序；小区按 key 字典序 */
export function sortVisitsForExport(visits: Visit[]): Visit[] {
  return [...visits].sort((a, b) => (LEVEL_RANK[a.level] ?? 99) - (LEVEL_RANK[b.level] ?? 99) || a.key.localeCompare(b.key));
}
export function sortXiaoquForExport(xiaoqu: Xiaoqu[]): Xiaoqu[] {
  return [...xiaoqu].sort((a, b) => a.key.localeCompare(b.key));
}
export function sortWishlistForExport(wishlist: WishItem[]): WishItem[] {
  return [...wishlist].sort((a, b) => a.key.localeCompare(b.key));
}

function canonicalVisit(v: Visit) {
  return {
    key: v.key,
    name: v.name,
    path: v.path,
    level: v.level,
    date: v.date ?? null,
    note: v.note ?? null,
    createdAt: v.createdAt,
  };
}
function canonicalXiaoqu(q: Xiaoqu) {
  return {
    key: q.key,
    villageCode: q.villageCode,
    villageName: q.villageName,
    villagePath: q.villagePath,
    name: q.name,
    category: q.category ?? null,
    builtYear: q.builtYear ?? null,
    households: q.households ?? null,
    address: q.address ?? null,
    developer: q.developer ?? null,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt ?? null,
  };
}

function canonicalWish(w: WishItem) {
  return {
    key: w.key,
    name: w.name,
    path: w.path,
    level: w.level,
    note: w.note ?? null,
    createdAt: w.createdAt,
  };
}

function canonicalPayload(
  visits: Visit[],
  xiaoqu: Xiaoqu[],
  wishlist: WishItem[],
  updatedAt: number,
  version: number = USER_DATA_VERSION,
  withWishlist = true,
): string {
  const sv = [...visits].map(canonicalVisit).sort((a, b) => a.key.localeCompare(b.key));
  const sx = [...xiaoqu].map(canonicalXiaoqu).sort((a, b) => a.key.localeCompare(b.key));
  const base: Record<string, unknown> = { app: APP_ID, version, updatedAt, visits: sv, xiaoqu: sx };
  if (withWishlist) {
    base.wishlist = [...wishlist].map(canonicalWish).sort((a, b) => a.key.localeCompare(b.key));
  }
  return JSON.stringify(base);
}

async function sha256Hex(text: string): Promise<string> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (subtle) {
    const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return '';
}

function fnv1aHex(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

async function digestCanonical(
  visits: Visit[],
  xiaoqu: Xiaoqu[],
  wishlist: WishItem[],
  updatedAt: number,
): Promise<{ algorithm: 'SHA-256' | 'FNV-1a'; digest: string }> {
  const canon = canonicalPayload(visits, xiaoqu, wishlist, updatedAt);
  const sha = await sha256Hex(canon);
  if (sha) return { algorithm: 'SHA-256', digest: sha };
  return { algorithm: 'FNV-1a', digest: fnv1aHex(canon) };
}

export async function buildUserDataFile(snapshot?: {
  visits: Record<string, Visit>;
  xiaoqu: Record<string, Xiaoqu>;
  wishlist?: Record<string, WishItem>;
  updatedAt: number;
}): Promise<UserDataFileV4> {
  const st = snapshot ?? useTrips.getState();
  const now = Date.now();
  const visits: Visit[] = [];
  for (const raw of Object.values(st.visits)) {
    const v = sanitizeVisit(raw, now);
    if (v) visits.push(v);
  }
  const xiaoqu: Xiaoqu[] = [];
  for (const raw of Object.values(st.xiaoqu)) {
    const q = sanitizeXiaoqu(raw);
    if (q) xiaoqu.push(q);
  }
  const wishlist: WishItem[] = [];
  for (const raw of Object.values(st.wishlist ?? {})) {
    const w = sanitizeWish(raw, now);
    if (w) wishlist.push(w);
  }
  const sortedVisits = sortVisitsForExport(visits);
  const sortedXiaoqu = sortXiaoquForExport(xiaoqu);
  const sortedWishlist = sortWishlistForExport(wishlist);
  const updatedAt = typeof st.updatedAt === 'number' && Number.isFinite(st.updatedAt) && st.updatedAt > 0 ? st.updatedAt : now;
  const integrity = await digestCanonical(sortedVisits, sortedXiaoqu, sortedWishlist, updatedAt);
  return {
    app: APP_ID,
    version: USER_DATA_VERSION,
    updatedAt,
    savedAt: new Date(now).toISOString(),
    visits: sortedVisits,
    xiaoqu: sortedXiaoqu,
    wishlist: sortedWishlist,
    integrity,
  };
}

interface ParsedRoot {
  root: Record<string, unknown>;
  rawVisits: unknown[] | undefined;
  rawXiaoqu: unknown[] | undefined;
  rawWishlist: unknown[] | undefined;
  legacy: boolean;
  version: number;
  rootWarnings: string[];
}

function parseRoot(input: unknown): ParsedRoot {
  const rootWarnings: string[] = [];
  let root: Record<string, unknown>;
  let legacy = false;
  let version = 1;

  if (Array.isArray(input)) {
    root = { visits: input };
    legacy = true;
    version = 0;
  } else if (input && typeof input === 'object') {
    root = input as Record<string, unknown>;
  } else {
    throw new UserDataParseError('invalid-format', '数据不是有效的 JSON 对象');
  }

  if (root.app !== undefined && root.app !== APP_ID) {
    throw new UserDataParseError('invalid-format', '这不是「行迹」的数据文件（app 字段不匹配）');
  }
  const rawVisits = root.visits;
  const rawXiaoqu = root.xiaoqu;
  const rawWishlist = root.wishlist;
  if (rawVisits !== undefined && !Array.isArray(rawVisits)) {
    throw new UserDataParseError('invalid-format', 'visits 字段不是数组');
  }
  if (rawXiaoqu !== undefined && !Array.isArray(rawXiaoqu)) {
    throw new UserDataParseError('invalid-format', 'xiaoqu 字段不是数组');
  }
  if (rawWishlist !== undefined && !Array.isArray(rawWishlist)) {
    throw new UserDataParseError('invalid-format', 'wishlist 字段不是数组');
  }
  if (!Array.isArray(rawVisits) && !Array.isArray(rawXiaoqu) && !Array.isArray(rawWishlist)) {
    throw new UserDataParseError('invalid-format', '文件中没有 visits、xiaoqu 或 wishlist 数据');
  }
  if (typeof root.version === 'number' && Number.isFinite(root.version)) version = root.version;
  if (version > USER_DATA_VERSION) {
    rootWarnings.push(`文件版本 v${version} 高于当前支持的 v${USER_DATA_VERSION}，已按已知字段读取，未知字段被忽略`);
  }
  return { root, rawVisits: rawVisits as unknown[] | undefined, rawXiaoqu: rawXiaoqu as unknown[] | undefined, rawWishlist: rawWishlist as unknown[] | undefined, legacy, version, rootWarnings };
}

interface Diag {
  skippedVisits: number;
  skippedXiaoqu: number;
  duplicateVisits: number;
  duplicateXiaoqu: number;
  skippedWishlist: number;
  duplicateWishlist: number;
  issues: ImportIssue[];
}
const MAX_ISSUE_SAMPLES = 10;

interface Collected {
  visits: Record<string, Visit>;
  xiaoqu: Record<string, Xiaoqu>;
  wishlist: Record<string, WishItem>;
}

function processBatch(
  target: Collected,
  rawVisits: unknown[] | undefined,
  rawXiaoqu: unknown[] | undefined,
  rawWishlist: unknown[] | undefined,
  now: number,
  diag: Diag,
  vOffset = 0,
  xOffset = 0,
  wOffset = 0,
): void {
  if (rawVisits) {
    for (let i = 0; i < rawVisits.length; i++) {
      const raw = rawVisits[i];
      const v = sanitizeVisit(raw, now);
      if (!v) {
        diag.skippedVisits++;
        if (diag.issues.length < MAX_ISSUE_SAMPLES) {
          diag.issues.push({ kind: 'visit', index: vOffset + i, reason: visitIssue(raw) ?? '字段校验失败' });
        }
        continue;
      }
      if (target.visits[v.key]) diag.duplicateVisits++;
      target.visits[v.key] = v;
    }
  }
  if (rawXiaoqu) {
    for (let i = 0; i < rawXiaoqu.length; i++) {
      const raw = rawXiaoqu[i];
      const q = sanitizeXiaoqu(raw);
      if (!q) {
        diag.skippedXiaoqu++;
        if (diag.issues.length < MAX_ISSUE_SAMPLES) {
          diag.issues.push({ kind: 'xiaoqu', index: xOffset + i, reason: xiaoquIssue(raw) ?? '字段校验失败' });
        }
        continue;
      }
      if (target.xiaoqu[q.key]) diag.duplicateXiaoqu++;
      target.xiaoqu[q.key] = q;
    }
  }
  if (rawWishlist) {
    for (let i = 0; i < rawWishlist.length; i++) {
      const raw = rawWishlist[i];
      const w = sanitizeWish(raw, now);
      if (!w) {
        diag.skippedWishlist++;
        if (diag.issues.length < MAX_ISSUE_SAMPLES) {
          diag.issues.push({ kind: 'wish', index: wOffset + i, reason: wishIssue(raw) ?? '字段校验失败' });
        }
        continue;
      }
      if (target.wishlist[w.key]) diag.duplicateWishlist++;
      target.wishlist[w.key] = w;
    }
  }
}

function finalizeParsed(pr: ParsedRoot, target: Collected, diag: Diag): ParsedUserData {
  const rawVisitLen = pr.rawVisits?.length ?? 0;
  const rawXiaoquLen = pr.rawXiaoqu?.length ?? 0;
  const rawWishLen = pr.rawWishlist?.length ?? 0;
  const visitCount = Object.keys(target.visits).length;
  const xiaoquCount = Object.keys(target.xiaoqu).length;
  const wishCount = Object.keys(target.wishlist).length;
  if (rawVisitLen + rawXiaoquLen + rawWishLen > 0 && visitCount + xiaoquCount + wishCount === 0) {
    const firstIssue = diag.issues[0];
    const kindLabel = firstIssue?.kind === 'visit' ? '足迹' : firstIssue?.kind === 'xiaoqu' ? '小区' : '愿望';
    throw new UserDataParseError(
      'corrupt',
      `文件中的 ${rawVisitLen + rawXiaoquLen + rawWishLen} 条记录全部未通过字段校验，可能已损坏${firstIssue ? `（例：第 ${firstIssue.index + 1} 条${kindLabel}，${firstIssue.reason}）` : ''}`,
    );
  }
  const warnings: string[] = [...pr.rootWarnings];
  if (diag.skippedVisits > 0) warnings.push(`跳过 ${diag.skippedVisits} 条无效足迹记录`);
  if (diag.skippedXiaoqu > 0) warnings.push(`跳过 ${diag.skippedXiaoqu} 条无效小区记录`);
  if (diag.skippedWishlist > 0) warnings.push(`跳过 ${diag.skippedWishlist} 条无效愿望记录`);
  if (diag.duplicateVisits > 0) warnings.push(`文件内有 ${diag.duplicateVisits} 条重复足迹 key，仅保留最后一条`);
  if (diag.duplicateXiaoqu > 0) warnings.push(`文件内有 ${diag.duplicateXiaoqu} 条重复小区 key，仅保留最后一条`);
  if (diag.duplicateWishlist > 0) warnings.push(`文件内有 ${diag.duplicateWishlist} 条重复愿望 key，仅保留最后一条`);

  let updatedAt = 0;
  if (typeof pr.root.updatedAt === 'number' && Number.isFinite(pr.root.updatedAt) && pr.root.updatedAt > 0) updatedAt = pr.root.updatedAt;
  else if (typeof pr.root.exportedAt === 'string') {
    const t = Date.parse(pr.root.exportedAt);
    if (Number.isFinite(t) && t > 0) updatedAt = t;
  }
  if (!updatedAt) {
    let max = 0;
    for (const v of Object.values(target.visits)) max = Math.max(max, v.createdAt || 0);
    for (const q of Object.values(target.xiaoqu)) max = Math.max(max, q.createdAt || 0, q.updatedAt || 0);
    for (const w of Object.values(target.wishlist)) max = Math.max(max, w.createdAt || 0);
    updatedAt = max;
  }
  if (pr.version < USER_DATA_VERSION && !pr.legacy) warnings.push(`已按 v${USER_DATA_VERSION} 格式读取旧版数据（原版本 v${pr.version}）`);

  return {
    visits: target.visits,
    xiaoqu: target.xiaoqu,
    wishlist: target.wishlist,
    visitCount,
    xiaoquCount,
    wishCount,
    inputVisits: rawVisitLen,
    inputXiaoqu: rawXiaoquLen,
    inputWishlist: rawWishLen,
    updatedAt,
    version: pr.version,
    legacy: pr.legacy,
    warnings,
    skippedVisits: diag.skippedVisits,
    skippedXiaoqu: diag.skippedXiaoqu,
    duplicateVisits: diag.duplicateVisits,
    duplicateXiaoqu: diag.duplicateXiaoqu,
    skippedWishlist: diag.skippedWishlist,
    duplicateWishlist: diag.duplicateWishlist,
    issues: diag.issues,
    integrity: 'missing',
  };
}

function emptyDiag(): Diag {
  return { skippedVisits: 0, skippedXiaoqu: 0, duplicateVisits: 0, duplicateXiaoqu: 0, skippedWishlist: 0, duplicateWishlist: 0, issues: [] };
}

/** 解析并校验任意版本的用户数据对象（v0 裸数组 / v1 / v2 / v3 / v4 兼容） */
export function parseUserDataObject(input: unknown, now = Date.now()): ParsedUserData {
  const pr = parseRoot(input);
  const target: Collected = { visits: {}, xiaoqu: {}, wishlist: {} };
  const diag = emptyDiag();
  processBatch(target, pr.rawVisits, pr.rawXiaoqu, pr.rawWishlist, now, diag);
  return finalizeParsed(pr, target, diag);
}

async function verifyIntegrity(root: Record<string, unknown>, parsed: ParsedUserData): Promise<'verified' | 'missing' | 'mismatch'> {
  const integ = root.integrity;
  if (!integ || typeof integ !== 'object') return 'missing';
  const rec = integ as { algorithm?: unknown; digest?: unknown };
  if (typeof rec.digest !== 'string' || !rec.digest) return 'missing';
  const visits = Object.values(parsed.visits);
  const xiaoqu = Object.values(parsed.xiaoqu);
  const wishlist = Object.values(parsed.wishlist);
  const version = parsed.version >= 4 ? parsed.version : 3;
  const canon = canonicalPayload(visits, xiaoqu, wishlist, parsed.updatedAt, version, version >= 4);
  let digest = '';
  if (rec.algorithm === 'FNV-1a') digest = fnv1aHex(canon);
  else digest = await sha256Hex(canon);
  if (!digest) return 'missing';
  return digest === rec.digest ? 'verified' : 'mismatch';
}

export interface ParseUserDataOptions {
  /** 校验进度 0..1；仅在大文件分片校验时多次回调 */
  onProgress?: (fraction: number) => void;
  signal?: { aborted: boolean };
}

/** 解析 JSON 文本并校验；损坏 / 非法格式抛 UserDataParseError */
export async function parseUserDataText(text: string, opts: ParseUserDataOptions = {}): Promise<ParsedUserData> {
  if (!text.trim()) throw new UserDataParseError('invalid-json', '文件内容为空');
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new UserDataParseError('invalid-json', `文件不是有效 JSON：${errText(e)}`);
  }
  if (!obj || typeof obj !== 'object') throw new UserDataParseError('invalid-format', '数据不是有效的 JSON 对象');
  const pr = parseRoot(obj);
  const target: Collected = { visits: {}, xiaoqu: {}, wishlist: {} };
  const diag = emptyDiag();
  const total = (pr.rawVisits?.length ?? 0) + (pr.rawXiaoqu?.length ?? 0) + (pr.rawWishlist?.length ?? 0);
  const CHUNK = 1500;
  const now = Date.now();

  // 分片校验：大数据量时让出主线程并回报进度（同一批校验规则与同步路径一致）
  if (total > CHUNK) {
    let done = 0;
    const vLen = pr.rawVisits?.length ?? 0;
    for (let start = 0; start < vLen; start += CHUNK) {
      if (opts.signal?.aborted) throw new UserDataParseError('corrupt', '已取消导入');
      processBatch(target, pr.rawVisits!.slice(start, start + CHUNK), undefined, undefined, now, diag, start, 0, 0);
      done += Math.min(CHUNK, vLen - start);
      opts.onProgress?.(done / total);
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    const xLen = pr.rawXiaoqu?.length ?? 0;
    for (let start = 0; start < xLen; start += CHUNK) {
      if (opts.signal?.aborted) throw new UserDataParseError('corrupt', '已取消导入');
      processBatch(target, undefined, pr.rawXiaoqu!.slice(start, start + CHUNK), undefined, now, diag, 0, start, 0);
      done += Math.min(CHUNK, xLen - start);
      opts.onProgress?.(done / total);
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    const wLen = pr.rawWishlist?.length ?? 0;
    for (let start = 0; start < wLen; start += CHUNK) {
      if (opts.signal?.aborted) throw new UserDataParseError('corrupt', '已取消导入');
      processBatch(target, undefined, undefined, pr.rawWishlist!.slice(start, start + CHUNK), now, diag, 0, 0, start);
      done += Math.min(CHUNK, wLen - start);
      opts.onProgress?.(done / total);
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  } else {
    processBatch(target, pr.rawVisits, pr.rawXiaoqu, pr.rawWishlist, now, diag);
    opts.onProgress?.(1);
  }
  const parsed = finalizeParsed(pr, target, diag);
  if (!Array.isArray(obj)) {
    const integ = await verifyIntegrity(obj as Record<string, unknown>, parsed);
    parsed.integrity = integ;
    if (integ === 'mismatch') parsed.warnings.push('文件校验摘要不一致（可能被外部修改或部分损坏）；已按通过字段校验的记录恢复');
  }
  return parsed;
}

/* ------------------------------ IndexedDB：句柄保存 ------------------------------ */

function openIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    let done = false;
    const finish = (db: IDBDatabase | null) => {
      if (done) return;
      done = true;
      resolve(db);
    };
    const timer = window.setTimeout(() => finish(null), 2500);
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => {
        window.clearTimeout(timer);
        finish(req.result);
      };
      req.onerror = () => {
        window.clearTimeout(timer);
        finish(null);
      };
      req.onblocked = () => {
        window.clearTimeout(timer);
        finish(null);
      };
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}

async function idbGetHandle(): Promise<DirHandleLike | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as DirHandleLike) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

async function idbSetHandle(handle: DirHandleLike | null): Promise<boolean> {
  const db = await openIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      if (handle) tx.objectStore(IDB_STORE).put(handle, IDB_KEY);
      else tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    } finally {
      db.close();
    }
  });
}

/* ------------------------------ 文件读写 ------------------------------ */

async function readDirFile(dir: DirHandleLike, name: string): Promise<string | null> {
  try {
    const fh = await dir.getFileHandle(name);
    const file = await fh.getFile();
    return await file.text();
  } catch (e) {
    if (e && typeof e === 'object' && (e as { name?: string }).name === 'NotFoundError') return null;
    // 某些实现用手工错误码 / message
    if (e instanceof Error && /not found|不存在/i.test(e.message)) return null;
    throw e;
  }
}

async function writeDirFile(dir: DirHandleLike, name: string, text: string): Promise<void> {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}

type LoadOutcome =
  | { status: 'missing' }
  | { status: 'ok'; parsed: ParsedUserData; rawText: string; recoveredFromBackup: boolean; warnings: string[] }
  | { status: 'corrupt'; message: string };

async function loadFromDir(dir: DirHandleLike, now = Date.now()): Promise<LoadOutcome> {
  let mainText: string | null;
  try {
    mainText = await readDirFile(dir, DATA_FILE);
  } catch (e) {
    return { status: 'corrupt', message: `无法读取数据文件：${errText(e)}` };
  }
  if (mainText == null) return { status: 'missing' };

  const tryParse = async (text: string): Promise<ParsedUserData> => {
    let obj: unknown;
    try {
      obj = JSON.parse(text);
    } catch (e) {
      throw new UserDataParseError('invalid-json', `JSON 解析失败：${errText(e)}`);
    }
    const parsed = parseUserDataObject(obj, now);
    if (obj && !Array.isArray(obj)) {
      const integ = await verifyIntegrity(obj as Record<string, unknown>, parsed);
      parsed.integrity = integ;
      if (integ === 'mismatch') parsed.warnings.push('校验摘要不一致（文件可能被外部修改或部分损坏）；已按通过字段校验的记录恢复');
    }
    return parsed;
  };

  try {
    const parsed = await tryParse(mainText);
    return { status: 'ok', parsed, rawText: mainText, recoveredFromBackup: false, warnings: [...parsed.warnings] };
  } catch (e) {
    const corruptName = `xingji-atlas-corrupt-${now}.json`;
    try {
      await writeDirFile(dir, corruptName, mainText);
    } catch {
      /* 无法另存损坏副本时继续尝试备份 */
    }
    let bakText: string | null = null;
    try {
      bakText = await readDirFile(dir, DATA_BACKUP);
    } catch {
      bakText = null;
    }
    if (bakText) {
      try {
        const parsed = await tryParse(bakText);
        if (parsed.visitCount + parsed.xiaoquCount + parsed.wishCount > 0 || Object.keys(parsed.visits).length === 0) {
          try {
            await writeDirFile(dir, DATA_FILE, bakText);
          } catch {
            /* 恢复主文件失败不阻塞加载 */
          }
          return {
            status: 'ok',
            parsed,
            rawText: bakText,
            recoveredFromBackup: true,
            warnings: [
              `主数据文件损坏，已从备份 ${DATA_BACKUP} 恢复；损坏原件已另存为 ${corruptName}`,
              ...parsed.warnings,
            ],
          };
        }
      } catch {
        /* 备份也损坏 */
      }
    }
    return { status: 'corrupt', message: `数据文件损坏且备份不可用（${errText(e)}）` };
  }
}

function snapshotCounts(visits: Record<string, Visit>, xiaoqu: Record<string, Xiaoqu>, wishlist: Record<string, WishItem> = {}): number {
  return Object.keys(visits).length + Object.keys(xiaoqu).length + Object.keys(wishlist).length;
}

function applyParsed(parsed: ParsedUserData, opts: { bumpTimestamp?: boolean } = {}): void {
  applyingRemote = true;
  const updatedAt = opts.bumpTimestamp ? Date.now() : parsed.updatedAt || Date.now();
  useTrips.setState({ visits: parsed.visits, xiaoqu: parsed.xiaoqu, wishlist: parsed.wishlist, updatedAt });
  resetTripHistory();
  syncXiaoquRegistry(parsed.xiaoqu);
  applyingRemote = false;
}

/* ------------------------------ 状态与写入队列 ------------------------------ */

let dirHandle: DirHandleLike | null = null;
let initialized = false;
let subscribed = false;
let applyingRemote = false;
let saveTimer: number | null = null;
let saveChain: Promise<boolean> = Promise.resolve(true);
let savingNow = false;

function setError(kind: PersistenceError['kind'], message: string): void {
  usePersistence.setState({ error: { kind, message, at: Date.now() } });
}

export interface HistoryEntry {
  name: string;
  updatedAt: number;
  visits: number;
  xiaoqu: number;
  wishlist: number;
  bytes: number;
}

async function listHistoryNames(dir: DirHandleLike): Promise<string[]> {
  if (typeof dir.entries !== 'function') return [];
  const names: string[] = [];
  try {
    for await (const [name] of dir.entries()) {
      if (HISTORY_RE.test(name)) names.push(name);
    }
  } catch {
    return [];
  }
  return names.sort((a, b) => {
    const ta = Number(a.replace(HISTORY_RE, '$1')) || 0;
    const tb = Number(b.replace(HISTORY_RE, '$1')) || 0;
    return tb - ta;
  });
}

async function pruneHistory(dir: DirHandleLike): Promise<void> {
  const names = await listHistoryNames(dir);
  for (const name of names.slice(HISTORY_MAX)) {
    try {
      await dir.removeEntry?.(name);
    } catch {
      /* 单个旧历史删除失败不影响保存 */
    }
  }
}

async function saveHistoryVersion(dir: DirHandleLike, oldText: string, oldUpdatedAt: number): Promise<void> {
  const stamp = oldUpdatedAt > 0 ? oldUpdatedAt : Date.now();
  const name = HISTORY_PREFIX + stamp + '.json';
  try {
    await writeDirFile(dir, name, oldText);
    await pruneHistory(dir);
  } catch {
    /* 历史版本写入失败不阻塞主保存 */
  }
}

/** 列出已绑定数据文件夹中的历史版本（新 → 旧，最多 HISTORY_MAX 条） */
export async function listBackupHistory(): Promise<HistoryEntry[]> {
  if (!dirHandle) return [];
  const dir = dirHandle;
  const names = await listHistoryNames(dir);
  const out: HistoryEntry[] = [];
  for (const name of names.slice(0, HISTORY_MAX)) {
    try {
      const text = await readDirFile(dir, name);
      if (text == null) continue;
      const obj = JSON.parse(text) as { updatedAt?: unknown; visits?: unknown; xiaoqu?: unknown; wishlist?: unknown };
      out.push({
        name,
        updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : Number(name.replace(HISTORY_RE, '$1')) || 0,
        visits: Array.isArray(obj.visits) ? obj.visits.length : 0,
        xiaoqu: Array.isArray(obj.xiaoqu) ? obj.xiaoqu.length : 0,
        wishlist: Array.isArray(obj.wishlist) ? obj.wishlist.length : 0,
        bytes: new Blob([text]).size,
      });
    } catch {
      /* 跳过无法解析的历史文件 */
    }
  }
  return out;
}

/** 把某个历史版本恢复为本机数据（当前数据会先保留进备份与历史） */
export async function restoreBackupHistory(name: string): Promise<boolean> {
  if (!/^xingji-atlas-hist-\d+\.json$/.test(name)) throw new Error('无效的历史版本文件名');
  if (!dirHandle) throw new Error('尚未绑定本地数据文件夹');
  const text = await readDirFile(dirHandle, name);
  if (text == null) throw new Error('历史版本文件不存在');
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new UserDataParseError('invalid-json', `历史版本不是有效 JSON：${errText(e)}`);
  }
  const parsed = parseUserDataObject(obj);
  if (obj && !Array.isArray(obj)) {
    parsed.integrity = await verifyIntegrity(obj as Record<string, unknown>, parsed);
  }
  applyParsed(parsed, { bumpTimestamp: true });
  usePersistence.setState({ lastLoadedSource: 'backup', dirty: true, lastLoadedAt: Date.now() });
  if (dirHandle && usePersistence.getState().fileState === 'ready') await saveToBoundFolderNow();
  return true;
}

async function writeSnapshot(dir: DirHandleLike): Promise<{ savedAt: number; updatedAt: number }> {
  const st = useTrips.getState();
  const file = await buildUserDataFile(st);
  // 老存档可能没有 updatedAt：落盘时回填真实时间戳，避免与文件时间不一致导致反复保存
  if (st.updatedAt !== file.updatedAt) {
    useTrips.setState({ updatedAt: file.updatedAt });
  }
  const text = JSON.stringify(file, null, 2);

  // 写主文件前，把仍然有效的旧主文件复制为备份与历史版本（不拿损坏文件覆盖备份）
  let oldValidText: string | null = null;
  let oldUpdatedAt = 0;
  try {
    const old = await readDirFile(dir, DATA_FILE);
    if (old != null) {
      try {
        const obj = JSON.parse(old);
        const parsedOld = parseUserDataObject(obj);
        oldValidText = old;
        oldUpdatedAt = parsedOld.updatedAt;
        await writeDirFile(dir, DATA_BACKUP, old);
      } catch {
        /* 旧主文件不是有效数据：保留原备份不动 */
      }
    }
  } catch {
    /* 读旧文件失败不阻塞主写入 */
  }

  await writeDirFile(dir, DATA_FILE, text);
  if (oldValidText != null && oldUpdatedAt !== file.updatedAt) {
    await saveHistoryVersion(dir, oldValidText, oldUpdatedAt);
  }
  return { savedAt: Date.now(), updatedAt: file.updatedAt };
}

export function saveToBoundFolderNow(): Promise<boolean> {
  const run = async (): Promise<boolean> => {
    if (!dirHandle) {
      setError('unsupported', '尚未绑定本地数据文件夹');
      return false;
    }
    const st = usePersistence.getState();
    if (st.fileState === 'corrupt' || st.fileState === 'needs-permission' || st.fileState === 'error') return false;
    if (savingNow) return false;
    savingNow = true;
    usePersistence.setState({ saving: true });
    try {
      const { savedAt, updatedAt } = await writeSnapshot(dirHandle);
      const stillDirty = useTrips.getState().updatedAt !== updatedAt;
      usePersistence.setState({
        fileState: 'ready',
        saving: false,
        dirty: stillDirty,
        lastSavedAt: savedAt,
        error: null,
      });
      if (stillDirty) scheduleAutoSave();
      return true;
    } catch (e) {
      savingNow = false;
      usePersistence.setState({
        saving: false,
        dirty: true,
        fileState: 'write-error',
        error: { kind: 'io', message: `写入数据文件失败：${errText(e)}`, at: Date.now() },
      });
      return false;
    } finally {
      savingNow = false;
    }
  };
  saveChain = saveChain.then(run, run);
  return saveChain;
}

function scheduleAutoSave(): void {
  if (!dirHandle) return;
  const st = usePersistence.getState();
  if (st.fileState !== 'ready') return;
  if (typeof window === 'undefined') return;
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    void saveToBoundFolderNow();
  }, 350);
}

function subscribeTrips(): void {
  if (subscribed) return;
  subscribed = true;
  useTrips.subscribe((state, prev) => {
    if (state.visits === prev.visits && state.xiaoqu === prev.xiaoqu && state.wishlist === prev.wishlist) return;
    if (applyingRemote) return;
    // 任何增删改：更新用户数据时间戳（持久化在 localStorage 热副本与数据文件中）
    if (state.updatedAt === prev.updatedAt) {
      useTrips.setState({ updatedAt: Date.now() });
    }
    usePersistence.setState({ dirty: true });
    scheduleAutoSave();
  });

  if (typeof document !== 'undefined') {
    const flush = () => {
      if (saveTimer) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (dirHandle && usePersistence.getState().fileState === 'ready' && usePersistence.getState().dirty) {
        void saveToBoundFolderNow();
      }
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('pagehide', flush);
  }
}

async function ensurePermission(dir: DirHandleLike, request: boolean): Promise<PermissionState> {
  if (typeof dir.queryPermission !== 'function') return 'granted';
  try {
    let p = await dir.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted' && request && typeof dir.requestPermission === 'function') {
      p = await dir.requestPermission({ mode: 'readwrite' });
    }
    return p;
  } catch {
    return 'denied';
  }
}

/**
 * 打开 / 校验绑定目录：
 *  manual=true（用户刚选定或要求重新读取）：文件有效则载入文件数据；目录无文件则写入本机当前数据
 *  manual=false（启动自动恢复）：文件与本机都有数据时按 updatedAt 新者优先；仅文件有数据则载入文件
 */
async function loadOrSyncDir(dir: DirHandleLike, manual: boolean): Promise<void> {
  const outcome = await loadFromDir(dir);
  const st = useTrips.getState();
  const localCount = snapshotCounts(st.visits, st.xiaoqu, st.wishlist);

  if (outcome.status === 'missing') {
    // 目录内还没有数据文件：把本机数据写进去（包括空数据，建立固定文件）
    usePersistence.setState({ fileState: 'ready', warnings: [], lastLoadedAt: Date.now(), lastLoadedSource: localCount ? 'local' : 'none' });
    await saveToBoundFolderNow();
    return;
  }
  if (outcome.status === 'corrupt') {
    usePersistence.setState({
      fileState: 'corrupt',
      error: { kind: 'corrupt', message: outcome.message, at: Date.now() },
      warnings: [outcome.message],
      lastLoadedAt: Date.now(),
    });
    return;
  }

  const parsed = outcome.parsed;
  const fileCount = parsed.visitCount + parsed.xiaoquCount + parsed.wishCount;
  if (outcome.recoveredFromBackup) {
    applyParsed(parsed);
    usePersistence.setState({
      fileState: 'ready',
      warnings: outcome.warnings,
      error: null,
      lastLoadedAt: Date.now(),
      lastLoadedSource: 'backup',
      dirty: false,
    });
    return;
  }

  if (manual) {
    // 用户主动选择 / 重新读取：以文件为准；文件为空而本机有数据时写回本机数据
    if (fileCount > 0) {
      applyParsed(parsed);
      usePersistence.setState({
        fileState: 'ready',
        warnings: outcome.warnings,
        error: null,
        lastLoadedAt: Date.now(),
        lastLoadedSource: 'file',
        dirty: false,
      });
    } else if (localCount > 0) {
      usePersistence.setState({ fileState: 'ready', warnings: outcome.warnings, error: null, lastLoadedAt: Date.now(), lastLoadedSource: 'local' });
      await saveToBoundFolderNow();
    } else {
      applyParsed(parsed);
      usePersistence.setState({ fileState: 'ready', warnings: outcome.warnings, error: null, lastLoadedAt: Date.now(), lastLoadedSource: 'file', dirty: false });
    }
    return;
  }

  // 自动恢复：新者为准
  if (fileCount > 0 && (localCount === 0 || parsed.updatedAt >= st.updatedAt)) {
    applyParsed(parsed);
    usePersistence.setState({
      fileState: 'ready',
      warnings: outcome.warnings,
      error: null,
      lastLoadedAt: Date.now(),
      lastLoadedSource: 'file',
      dirty: false,
    });
  } else {
    usePersistence.setState({
      fileState: 'ready',
      warnings: outcome.warnings,
      error: null,
      lastLoadedAt: Date.now(),
      lastLoadedSource: 'local-newer',
    });
    await saveToBoundFolderNow();
  }
}

export async function initPersistence(): Promise<void> {
  if (initialized) return;
  initialized = true;
  subscribeTrips();

  const supported =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function' &&
    typeof indexedDB !== 'undefined';
  usePersistence.setState({ initialized: true, supported });

  if (typeof window === 'undefined' || typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker !== 'function') {
    usePersistence.setState({ fileState: 'unsupported', lastLoadedSource: 'local' });
    return;
  }

  let handle: DirHandleLike | null = null;
  try {
    handle = await idbGetHandle();
  } catch {
    handle = null;
  }
  if (!handle || typeof handle.getFileHandle !== 'function') {
    usePersistence.setState({ fileState: 'unbound', handlePersisted: false, lastLoadedSource: 'local' });
    return;
  }
  dirHandle = handle;
  const st = usePersistence.getState();
  usePersistence.setState({ dirName: handle.name || '已选文件夹', handlePersisted: true });
  const perm = await ensurePermission(handle, false);
  if (perm !== 'granted') {
    usePersistence.setState({
      fileState: perm === 'denied' ? 'error' : 'needs-permission',
      error:
        perm === 'denied'
          ? { kind: 'permission', message: '数据文件夹访问被拒绝；可重新绑定或继续使用本机浏览器存储。', at: Date.now() }
          : null,
    });
    return;
  }
  try {
    usePersistence.setState({ fileState: 'ready' });
    await loadOrSyncDir(handle, false);
  } catch (e) {
    usePersistence.setState({
      fileState: 'error',
      error: { kind: 'io', message: `读取数据文件夹失败：${errText(e)}`, at: Date.now() },
    });
  }
  void st;
}

export async function bindDataFolder(): Promise<boolean> {
  const picker = (window as unknown as { showDirectoryPicker?: (opts?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<DirHandleLike> }).showDirectoryPicker;
  if (typeof picker !== 'function') {
    setError('unsupported', '当前浏览器不支持本地文件夹绑定；请使用导出 / 导入 JSON 备份。');
    usePersistence.setState({ fileState: 'unsupported' });
    return false;
  }
  let handle: DirHandleLike;
  try {
    handle = await picker({ id: 'xingji-atlas-data', mode: 'readwrite' });
  } catch (e) {
    if (e && typeof e === 'object' && (e as { name?: string }).name === 'AbortError') return false;
    setError('permission', `选择数据文件夹失败：${errText(e)}`);
    return false;
  }
  const perm = await ensurePermission(handle, true);
  if (perm !== 'granted') {
    setError('permission', '未获得读写该文件夹的权限；可重新选择文件夹，或继续使用本机浏览器存储 / 导出备份。');
    return false;
  }
  dirHandle = handle;
  const persisted = await idbSetHandle(handle).catch(() => false);
  usePersistence.setState({
    fileState: 'ready',
    dirName: handle.name || '已选文件夹',
    handlePersisted: persisted,
    error: null,
    warnings: [],
  });
  try {
    await loadOrSyncDir(handle, true);
    return true;
  } catch (e) {
    setError('io', `读取数据文件夹失败：${errText(e)}`);
    usePersistence.setState({ fileState: 'error' });
    return false;
  }
}

export async function authorizeBoundFolder(): Promise<boolean> {
  let handle = dirHandle;
  if (!handle) handle = await idbGetHandle();
  if (!handle || typeof handle.getFileHandle !== 'function') {
    setError('io', '没有可恢复的数据文件夹句柄，请重新绑定文件夹。');
    usePersistence.setState({ fileState: 'unbound' });
    return false;
  }
  dirHandle = handle;
  const perm = await ensurePermission(handle, true);
  if (perm !== 'granted') {
    setError('permission', '未能获得数据文件夹读写权限。');
    usePersistence.setState({ fileState: 'needs-permission' });
    return false;
  }
  usePersistence.setState({ fileState: 'ready', error: null });
  try {
    await loadOrSyncDir(handle, false);
    return true;
  } catch (e) {
    setError('io', `读取数据文件夹失败：${errText(e)}`);
    usePersistence.setState({ fileState: 'error' });
    return false;
  }
}

export async function readFromBoundFolder(): Promise<boolean> {
  if (!dirHandle) {
    setError('io', '尚未绑定数据文件夹');
    return false;
  }
  try {
    await loadOrSyncDir(dirHandle, true);
    const st = usePersistence.getState();
    return st.fileState === 'ready';
  } catch (e) {
    setError('io', `读取数据文件夹失败：${errText(e)}`);
    usePersistence.setState({ fileState: 'error' });
    return false;
  }
}

export async function unbindDataFolder(): Promise<void> {
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  dirHandle = null;
  await idbSetHandle(null).catch(() => {});
  usePersistence.setState({
    fileState: 'unbound',
    dirName: null,
    handlePersisted: false,
    dirty: false,
    saving: false,
    error: null,
    warnings: [],
  });
}

export function dismissPersistenceError(): void {
  usePersistence.setState({ error: null });
}

/** 在写入失败（写错误 / 损坏暂停后）强制用当前内存数据重建主文件并重新启用自动保存 */
export async function rebuildDataFile(): Promise<boolean> {
  if (!dirHandle) return false;
  usePersistence.setState({ fileState: 'ready', error: null });
  return saveToBoundFolderNow();
}

/* ------------------------------ 导入 / 导出 ------------------------------ */

export interface ImportPreview {
  mode: 'merge' | 'replace';
  visitsAdded: number;
  visitsUpdated: number;
  visitsUnchanged: number;
  visitsRemoved: number;
  xiaoquAdded: number;
  xiaoquUpdated: number;
  xiaoquUnchanged: number;
  xiaoquRemoved: number;
  wishlistAdded: number;
  wishlistUpdated: number;
  wishlistUnchanged: number;
  wishlistRemoved: number;
}

export interface ImportResult extends ImportPreview {
  skippedVisits: number;
  skippedXiaoqu: number;
  skippedWishlist: number;
  duplicateVisits: number;
  duplicateXiaoqu: number;
  duplicateWishlist: number;
  issues: ImportIssue[];
  warnings: string[];
  version: number;
  legacy: boolean;
  integrity: ParsedUserData['integrity'];
}

function sameVisit(a: Visit, b: Visit): boolean {
  return (
    a.key === b.key &&
    (a.name ?? '') === (b.name ?? '') &&
    (a.path ?? '') === (b.path ?? '') &&
    a.level === b.level &&
    (a.date ?? '') === (b.date ?? '') &&
    (a.note ?? '') === (b.note ?? '') &&
    (a.createdAt ?? 0) === (b.createdAt ?? 0)
  );
}

function sameXiaoqu(a: Xiaoqu, b: Xiaoqu): boolean {
  return (
    a.key === b.key &&
    (a.villageCode ?? '') === (b.villageCode ?? '') &&
    (a.villageName ?? '') === (b.villageName ?? '') &&
    (a.villagePath ?? '') === (b.villagePath ?? '') &&
    (a.name ?? '') === (b.name ?? '') &&
    (a.category ?? '') === (b.category ?? '') &&
    (a.builtYear ?? '') === (b.builtYear ?? '') &&
    (a.households ?? -1) === (b.households ?? -1) &&
    (a.address ?? '') === (b.address ?? '') &&
    (a.developer ?? '') === (b.developer ?? '') &&
    (a.createdAt ?? 0) === (b.createdAt ?? 0) &&
    (a.updatedAt ?? 0) === (b.updatedAt ?? 0)
  );
}

function sameWish(a: WishItem, b: WishItem): boolean {
  return (
    a.key === b.key &&
    (a.name ?? '') === (b.name ?? '') &&
    (a.path ?? '') === (b.path ?? '') &&
    a.level === b.level &&
    (a.note ?? '') === (b.note ?? '') &&
    (a.createdAt ?? 0) === (b.createdAt ?? 0)
  );
}

/** 预览导入将产生的变化（不改动数据）：新增 / 更新（同名 key 内容不同）/ 未变化 / 删除（替换模式下本机有而文件无） */
export function previewUserDataImport(parsed: ParsedUserData, mode: 'merge' | 'replace'): ImportPreview {
  const st = useTrips.getState();
  const out: ImportPreview = {
    mode,
    visitsAdded: 0,
    visitsUpdated: 0,
    visitsUnchanged: 0,
    visitsRemoved: 0,
    xiaoquAdded: 0,
    xiaoquUpdated: 0,
    xiaoquUnchanged: 0,
    xiaoquRemoved: 0,
    wishlistAdded: 0,
    wishlistUpdated: 0,
    wishlistUnchanged: 0,
    wishlistRemoved: 0,
  };
  const incomingVisits = Object.values(parsed.visits);
  const incomingXiaoqu = Object.values(parsed.xiaoqu);
  const incomingWishes = Object.values(parsed.wishlist ?? {});
  const incomingVKeys = new Set<string>();
  for (const v of incomingVisits) {
    incomingVKeys.add(v.key);
    const cur = st.visits[v.key];
    if (!cur) out.visitsAdded++;
    else if (sameVisit(cur, v)) out.visitsUnchanged++;
    else out.visitsUpdated++;
  }
  const incomingXKeys = new Set<string>();
  for (const q of incomingXiaoqu) {
    incomingXKeys.add(q.key);
    const cur = st.xiaoqu[q.key];
    if (!cur) out.xiaoquAdded++;
    else if (sameXiaoqu(cur, q)) out.xiaoquUnchanged++;
    else out.xiaoquUpdated++;
  }
  const incomingWKeys = new Set<string>();
  for (const w of incomingWishes) {
    incomingWKeys.add(w.key);
    const cur = (st.wishlist ?? {})[w.key];
    if (!cur) out.wishlistAdded++;
    else if (sameWish(cur, w)) out.wishlistUnchanged++;
    else out.wishlistUpdated++;
  }
  if (mode === 'replace') {
    for (const k of Object.keys(st.visits)) if (!incomingVKeys.has(k)) out.visitsRemoved++;
    for (const k of Object.keys(st.xiaoqu)) if (!incomingXKeys.has(k)) out.xiaoquRemoved++;
    for (const k of Object.keys(st.wishlist ?? {})) if (!incomingWKeys.has(k)) out.wishlistRemoved++;
  }
  return out;
}

/** 将已解析校验的数据写入本机（merge 按 key 合并、同 key 以文件记录为准；replace 整体替换） */
export async function applyUserDataImport(parsed: ParsedUserData, mode: 'merge' | 'replace'): Promise<ImportResult> {
  const preview = previewUserDataImport(parsed, mode);
  if (mode === 'replace') {
    applyParsed(parsed, { bumpTimestamp: true });
    usePersistence.setState({ lastLoadedSource: 'import', dirty: true });
    if (dirHandle && usePersistence.getState().fileState === 'ready') await saveToBoundFolderNow();
  } else {
    // 先写入小区实体再写入足迹 / 愿望；不存在的 key 新增、已存在的 key 以文件记录覆盖
    // 多次 store 更新合并且只记录一步撤销
    batchTripHistory(() => {
      useTrips.getState().importXiaoqu(Object.values(parsed.xiaoqu));
      useTrips.getState().importMany(Object.values(parsed.visits));
      if (Object.keys(parsed.wishlist ?? {}).length) {
        useTrips.getState().importWishlist(Object.values(parsed.wishlist));
      }
    });
  }
  return {
    ...preview,
    skippedVisits: parsed.skippedVisits,
    skippedXiaoqu: parsed.skippedXiaoqu,
    skippedWishlist: parsed.skippedWishlist,
    duplicateVisits: parsed.duplicateVisits,
    duplicateXiaoqu: parsed.duplicateXiaoqu,
    duplicateWishlist: parsed.duplicateWishlist,
    issues: parsed.issues,
    warnings: parsed.warnings,
    version: parsed.version,
    legacy: parsed.legacy,
    integrity: parsed.integrity,
  };
}

/** 一步完成解析 + 写入（供脚本或其他调用方使用；界面走 先预览 后确认 的流程） */
export async function importUserDataText(text: string, mode: 'merge' | 'replace'): Promise<ImportResult> {
  const parsed = await parseUserDataText(text);
  return applyUserDataImport(parsed, mode);
}

/** 导出文件命名：xingji-footprints-YYYYMMDD-HHmmss.json（本地时间）；同一秒内重复导出追加 -2、-3… */
let lastExportStem = '';
let lastExportSeq = 0;
export function exportStem(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `xingji-footprints-${y}${m}${day}-${hh}${mm}${ss}`;
}

export interface ExportResult {
  filename: string;
  visitCount: number;
  xiaoquCount: number;
  bytes: number;
  updatedAt: number;
}

/** 生成并触发下载 v4 JSON 数据文件（含愿望清单与 SHA-256 校验摘要） */
export async function downloadUserDataFile(filename?: string): Promise<ExportResult> {
  const file = await buildUserDataFile();
  const text = JSON.stringify(file, null, 2);
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  let name: string;
  if (filename) {
    name = filename;
  } else {
    const stem = exportStem();
    if (stem === lastExportStem) lastExportSeq += 1;
    else {
      lastExportStem = stem;
      lastExportSeq = 1;
    }
    name = lastExportSeq > 1 ? `${stem}-${lastExportSeq}.json` : `${stem}.json`;
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return {
    filename: name,
    visitCount: file.visits.length,
    xiaoquCount: file.xiaoqu.length,
    bytes: blob.size,
    updatedAt: file.updatedAt,
  };
}

/** 供界面展示当前存储健康摘要（数据文件状态 + 浏览器存储降级） */
export function persistenceSummary(): { badge: string; tone: 'ok' | 'warn' | 'bad' | 'local' } {
  const p = usePersistence.getState();
  const h = useStorageHealth.getState();
  if (p.fileState === 'ready') return p.handlePersisted ? { badge: '数据文件已连接', tone: 'ok' } : { badge: '数据文件（仅本次会话）', tone: 'warn' };
  if (p.fileState === 'needs-permission') return { badge: '数据文件待重新授权', tone: 'warn' };
  if (p.fileState === 'corrupt' || p.fileState === 'write-error' || p.fileState === 'error') return { badge: '数据文件异常', tone: 'bad' };
  if (!h.localAvailable) return { badge: '仅本次会话', tone: 'bad' };
  return { badge: '浏览器本地存储', tone: 'local' };
}
