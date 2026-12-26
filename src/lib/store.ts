import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  loadAdmin1Index,
  loadCenters,
  loadChinaGeo,
  loadIntros,
  loadMeta,
  loadPois,
  loadWater,
  loadProvinces,
  loadSearchIndex,
  loadWorld,
  loadWorldGeo,
  type CentersMap,
  type FeatureCollection,
  type Meta,
  type Poi,
  type ProvinceInfo,
  type RegionIntro,
  type SearchEntry,
  type Visit,
  type WaterData,
  type WorldCountry,
} from './data';
import { levelOf } from './keys';
import { fullPathOf, nameOf } from './registry';
import {
  newXiaoquKey,
  sanitizeXiaoqu,
  syncXiaoquRegistry,
  type Xiaoqu,
  type XiaoquInput,
  type XiaoquPatch,
} from './xiaoqu';

/* ------------------------------- 足迹与小区（持久化） ------------------------------- */

interface TripsState {
  visits: Record<string, Visit>;
  /** 小区：本地自录实体（x:村代码:本地id），是「录入」的持久化载体 */
  xiaoqu: Record<string, Xiaoqu>;
  /** 切换某节点的"已盖章"状态，返回切换后是否为已到访 */
  toggle(key: string): boolean;
  update(key: string, patch: Partial<Pick<Visit, 'date' | 'note'>>): void;
  remove(key: string): void;
  importMany(list: unknown[]): number;
  seed(list: Visit[]): void;
  /** 新增小区实体；stamp=true 时同时为它盖章 */
  addXiaoqu(input: XiaoquInput, stamp?: boolean): Xiaoqu;
  updateXiaoqu(key: string, patch: XiaoquPatch): void;
  removeXiaoqu(key: string): void;
  importXiaoqu(list: unknown[]): number;
  seedXiaoqu(list: Xiaoqu[]): void;
  clear(): void;
}

function sanitizeVisit(raw: unknown): Visit | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !/^[cpmasvx]:/.test(r.key)) return null;
  const key = r.key;
  return {
    key,
    name: typeof r.name === 'string' && r.name ? r.name : nameOf(key),
    path: typeof r.path === 'string' ? r.path : fullPathOf(key),
    level: levelOf(key),
    date: typeof r.date === 'string' ? r.date.slice(0, 10) : undefined,
    note: typeof r.note === 'string' ? r.note.slice(0, 500) : undefined,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
  };
}

function cleanXiaoquInput(input: XiaoquInput): XiaoquInput {
  return {
    villageCode: input.villageCode,
    villageName: input.villageName,
    villagePath: input.villagePath,
    name: input.name.trim().slice(0, 60),
    category: input.category || undefined,
    builtYear: input.builtYear || undefined,
    households: input.households != null && Number.isFinite(input.households) ? Math.max(0, Math.round(input.households)) : undefined,
    address: input.address?.trim().slice(0, 120) || undefined,
    developer: input.developer?.trim().slice(0, 60) || undefined,
  };
}

export const useTrips = create<TripsState>()(
  persist(
    (set, get) => ({
      visits: {},
      xiaoqu: {},
      toggle(key) {
        const cur = get().visits;
        if (cur[key]) {
          const next = { ...cur };
          delete next[key];
          set({ visits: next });
          return false;
        }
        set({
          visits: {
            ...cur,
            [key]: { key, name: nameOf(key), path: fullPathOf(key), level: levelOf(key), createdAt: Date.now() },
          },
        });
        return true;
      },
      update(key, patch) {
        const cur = get().visits;
        if (!cur[key]) return;
        set({ visits: { ...cur, [key]: { ...cur[key], ...patch } } });
      },
      remove(key) {
        const cur = get().visits;
        if (!cur[key]) return;
        const next = { ...cur };
        delete next[key];
        set({ visits: next });
      },
      importMany(list) {
        const cur = { ...get().visits };
        let added = 0;
        for (const raw of list) {
          const v = sanitizeVisit(raw);
          if (!v) continue;
          cur[v.key] = { ...cur[v.key], ...v };
          added += 1;
        }
        set({ visits: cur });
        return added;
      },
      seed(list) {
        const cur = { ...get().visits };
        for (const v of list) cur[v.key] = v;
        set({ visits: cur });
      },
      addXiaoqu(input, stamp = true) {
        const q: Xiaoqu = {
          key: newXiaoquKey(input.villageCode),
          ...cleanXiaoquInput(input),
          createdAt: Date.now(),
        };
        const nextXiaoqu = { ...get().xiaoqu, [q.key]: q };
        syncXiaoquRegistry(nextXiaoqu);
        if (stamp) {
          set({
            xiaoqu: nextXiaoqu,
            visits: {
              ...get().visits,
              [q.key]: {
                key: q.key,
                name: q.name,
                path: fullPathOf(q.key),
                level: 'xiaoqu',
                createdAt: q.createdAt,
              },
            },
          });
        } else {
          set({ xiaoqu: nextXiaoqu });
        }
        return q;
      },
      updateXiaoqu(key, patch) {
        const cur = get().xiaoqu;
        const old = cur[key];
        if (!old) return;
        const next: Xiaoqu = { ...old, ...patch, name: (patch.name ?? old.name).trim().slice(0, 60), updatedAt: Date.now() };
        if (patch.address !== undefined) next.address = patch.address.trim().slice(0, 120) || undefined;
        if (patch.developer !== undefined) next.developer = patch.developer.trim().slice(0, 60) || undefined;
        if (patch.category !== undefined) next.category = patch.category || undefined;
        if (patch.builtYear !== undefined) next.builtYear = patch.builtYear || undefined;
        if (patch.households !== undefined) next.households = patch.households != null && Number.isFinite(patch.households) ? Math.max(0, Math.round(patch.households)) : undefined;
        if (!next.name) return;
        const nextXiaoqu = { ...cur, [key]: next };
        syncXiaoquRegistry(nextXiaoqu);
        // 小区改名时同步足迹快照里的名称
        const visits = get().visits;
        const patchedVisits = visits[key] && visits[key].name !== next.name ? { ...visits, [key]: { ...visits[key], name: next.name } } : visits;
        set({ xiaoqu: nextXiaoqu, visits: patchedVisits });
      },
      removeXiaoqu(key) {
        const cur = get().xiaoqu;
        if (!cur[key]) return;
        const next = { ...cur };
        delete next[key];
        syncXiaoquRegistry(next);
        const visits = { ...get().visits };
        delete visits[key];
        const dlg = useUI.getState().xqDialog;
        if (dlg?.editKey === key) useUI.setState({ xqDialog: null });
        set({ xiaoqu: next, visits });
      },
      importXiaoqu(list) {
        const cur = { ...get().xiaoqu };
        let added = 0;
        for (const raw of list) {
          const q = sanitizeXiaoqu(raw);
          if (!q) continue;
          cur[q.key] = { ...cur[q.key], ...q };
          added += 1;
        }
        syncXiaoquRegistry(cur);
        set({ xiaoqu: cur });
        return added;
      },
      seedXiaoqu(list) {
        const cur = { ...get().xiaoqu };
        for (const q of list) cur[q.key] = q;
        syncXiaoquRegistry(cur);
        set({ xiaoqu: cur });
      },
      clear() {
        set({ visits: {}, xiaoqu: {} });
        syncXiaoquRegistry({});
      },
    }),
    {
      name: 'xingji.atlas.v1',
      version: 1,
      partialize: (s) => ({ visits: s.visits, xiaoqu: s.xiaoqu }),
    }
  )
);

/* --------------------------------- UI 状态 --------------------------------- */

export type Tab = 'explore' | 'visits';

export interface Toast {
  id: number;
  kind: 'seal' | 'undo' | 'info';
  title: string;
  sub?: string;
}

/** 新增 / 编辑小区弹窗的上下文：在哪条村 / 社区下录入，或正在编辑哪个小区 */
export interface XqDialogState {
  villageCode: string;
  editKey?: string;
}

interface UIState {
  /** 当前探索上下文：世界 = []；中国根 = ['c:CHN']；下钻如 ['p:33','m:3301','a:330106'] */
  ctxKeys: string[];
  selectedKey: string | null;
  tab: Tab;
  toast: Toast | null;
  xqDialog: XqDialogState | null;
  settingsOpen: boolean;
  navigate(ctxKeys: string[], selectedKey?: string | null): void;
  select(key: string | null): void;
  setTab(tab: Tab): void;
  showToast(t: Omit<Toast, 'id'>): void;
  clearToast(id: number): void;
  openXiaoquDialog(villageCode: string, editKey?: string): void;
  closeXiaoquDialog(): void;
  openSettings(): void;
  closeSettings(): void;
}

let toastSeq = 0;

export const useUI = create<UIState>()((set) => ({
  ctxKeys: [],
  selectedKey: null,
  tab: 'explore',
  toast: null,
  xqDialog: null,
  settingsOpen: false,
  navigate(ctxKeys, selectedKey = ctxKeys[ctxKeys.length - 1] ?? null) {
    // 任何层级跳转都回到「探索」页，保证侧栏与地图上下文一致
    set({ ctxKeys, selectedKey, tab: 'explore' });
  },
  select(key) {
    set({ selectedKey: key });
  },
  setTab(tab) {
    set({ tab });
  },
  showToast(t) {
    toastSeq += 1;
    set({ toast: { ...t, id: toastSeq } });
  },
  clearToast(id) {
    if (useUI.getState().toast?.id === id) set({ toast: null });
  },
  openXiaoquDialog(villageCode, editKey) {
    set({ xqDialog: { villageCode, editKey } });
  },
  closeXiaoquDialog() {
    set({ xqDialog: null });
  },
  openSettings() {
    set({ settingsOpen: true });
  },
  closeSettings() {
    set({ settingsOpen: false });
  },
}));

/** 盖章 / 撤销并弹出提示，返回切换后状态 */
export function stampAt(key: string): boolean {
  const added = useTrips.getState().toggle(key);
  const name = nameOf(key);
  if (added) useUI.getState().showToast({ kind: 'seal', title: '已盖章', sub: name });
  else useUI.getState().showToast({ kind: 'undo', title: '已撤销', sub: name });
  return added;
}

/* ------------------------------ 启动数据（不持久化） ------------------------------ */

interface BootState {
  ready: boolean;
  error: string | null;
  meta: Meta | null;
  provinces: ProvinceInfo[];
  world: WorldCountry[];
  search: SearchEntry[];
  chinaGeo: FeatureCollection | null;
  worldGeo: FeatureCollection | null;
  centers: CentersMap;
  water: WaterData | null;
  pois: Poi[];
  intros: Record<string, RegionIntro>;
  admin1Index: Record<string, number>;
}

export const useBootStore = create<BootState>(() => ({
  ready: false,
  error: null,
  meta: null,
  provinces: [],
  world: [],
  search: [],
  chinaGeo: null,
  worldGeo: null,
  centers: {},
  water: null,
  pois: [],
  intros: {},
  admin1Index: {},
}));

let bootStarted = false;

export async function boot(): Promise<void> {
  if (bootStarted) return;
  bootStarted = true;
  try {
    const [meta, provinces, world, chinaGeo, worldGeo, search, centers, water, pois, intros, admin1Index] = await Promise.all([
      loadMeta(),
      loadProvinces(),
      loadWorld(),
      loadChinaGeo(),
      loadWorldGeo(),
      loadSearchIndex(),
      loadCenters(),
      loadWater(),
      loadPois(),
      loadIntros(),
      loadAdmin1Index(),
    ]);
    // 本地持久化的小区实体在启动时写回名册，保证卡片 / 盖章 / 搜索可用
    syncXiaoquRegistry(useTrips.getState().xiaoqu);
    useBootStore.setState({ ready: true, error: null, meta, provinces, world, chinaGeo, worldGeo, search, centers, water, pois, intros, admin1Index });
  } catch (e) {
    bootStarted = false;
    useBootStore.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}
