import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  loadChinaGeo,
  loadMeta,
  loadProvinces,
  loadSearchIndex,
  loadWorld,
  loadWorldGeo,
  type FeatureCollection,
  type Meta,
  type ProvinceInfo,
  type SearchEntry,
  type Visit,
  type WorldCountry,
} from './data';
import { levelOf } from './keys';
import { fullPathOf, nameOf } from './registry';

/* ------------------------------- 足迹（持久化） ------------------------------- */

interface TripsState {
  visits: Record<string, Visit>;
  /** 切换某节点的"已盖章"状态，返回切换后是否为已到访 */
  toggle(key: string): boolean;
  update(key: string, patch: Partial<Pick<Visit, 'date' | 'note'>>): void;
  remove(key: string): void;
  importMany(list: Visit[]): number;
  seed(list: Visit[]): void;
  clear(): void;
}

function sanitizeVisit(raw: unknown): Visit | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !/^[cpmasv]:/.test(r.key)) return null;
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

export const useTrips = create<TripsState>()(
  persist(
    (set, get) => ({
      visits: {},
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
      clear() {
        set({ visits: {} });
      },
    }),
    {
      name: 'xingji.atlas.v1',
      version: 1,
      partialize: (s) => ({ visits: s.visits }),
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

interface UIState {
  /** 当前探索上下文：世界 = []；中国根 = ['c:CHN']；下钻如 ['p:33','m:3301','a:330106'] */
  ctxKeys: string[];
  selectedKey: string | null;
  tab: Tab;
  toast: Toast | null;
  navigate(ctxKeys: string[], selectedKey?: string | null): void;
  select(key: string | null): void;
  setTab(tab: Tab): void;
  showToast(t: Omit<Toast, 'id'>): void;
  clearToast(id: number): void;
}

let toastSeq = 0;

export const useUI = create<UIState>()((set) => ({
  ctxKeys: [],
  selectedKey: null,
  tab: 'explore',
  toast: null,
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
}));

let bootStarted = false;

export async function boot(): Promise<void> {
  if (bootStarted) return;
  bootStarted = true;
  try {
    const [meta, provinces, world, chinaGeo, worldGeo, search] = await Promise.all([
      loadMeta(),
      loadProvinces(),
      loadWorld(),
      loadChinaGeo(),
      loadWorldGeo(),
      loadSearchIndex(),
    ]);
    useBootStore.setState({ ready: true, error: null, meta, provinces, world, chinaGeo, worldGeo, search });
  } catch (e) {
    bootStarted = false;
    useBootStore.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}
