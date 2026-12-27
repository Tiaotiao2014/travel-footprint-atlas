import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  loadAdmin1Index,
  loadCenters,
  loadChinaGeo,
  loadCountryLabels,
  loadIntros,
  loadIntrosEn,
  loadMeta,
  loadPois,
  loadWater,
  loadProvinces,
  loadSearchIndex,
  loadWorld,
  loadWorldGeo,
  type CentersMap,
  type CountryLabel,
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
import { createSafeJSONStorage, useStorageHealth } from './safeStorage';
import { t, localizeName } from './i18n';
import { getSettings } from './settings';
import { sanitizeVisit, sanitizeWish, type WishItem } from './records';
import { useNav } from './nav';
import {
  newXiaoquKey,
  sanitizeXiaoqu,
  syncXiaoquRegistry,
  type Xiaoqu,
  type XiaoquInput,
  type XiaoquPatch,
} from './xiaoqu';

/* ------------------------------- 足迹与小区（持久化） ------------------------------- */

interface DataSnapshot {
  visits: Record<string, Visit>;
  xiaoqu: Record<string, Xiaoqu>;
  wishlist: Record<string, WishItem>;
}

const MAX_HISTORY = 40;
/** 批量操作（示例、合并导入等）期间抑制逐条写入历史，由外层统一记录一步 */
let historyBatchDepth = 0;
let historyCoalesceReset = false;

interface TripsState {
  visits: Record<string, Visit>;
  /** 小区：本地自录实体（x:村代码:本地id），是「录入」的持久化载体 */
  xiaoqu: Record<string, Xiaoqu>;
  /** 愿望清单：想去但尚未到访的地点 */
  wishlist: Record<string, WishItem>;
  /** 用户数据最后修改时间（用于与本地数据文件比较新旧） */
  updatedAt: number;
  /** 撤销 / 重做历史（仅内存，不持久化） */
  past: DataSnapshot[];
  future: DataSnapshot[];
  undo(): boolean;
  redo(): boolean;
  toggleWish(key: string): boolean;
  importWishlist(list: unknown[]): number;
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
    (set, get) => {
      let historyMeta: { tag: string | null; at: number } | null = null;
      const snap = (): DataSnapshot => {
        const s = get();
        return { visits: s.visits, xiaoqu: s.xiaoqu, wishlist: s.wishlist };
      };
      const pushHistory = (coalesceTag?: string) => {
        if (historyBatchDepth > 0) return;
        if (historyCoalesceReset) {
          historyCoalesceReset = false;
          historyMeta = null;
        }
        const now = Date.now();
        if (coalesceTag && historyMeta && historyMeta.tag === coalesceTag && now - historyMeta.at < 900) {
          historyMeta.at = now;
          return;
        }
        historyMeta = { tag: coalesceTag ?? null, at: now };
        const s = get();
        set({ past: [...s.past.slice(-(MAX_HISTORY - 1)), snap()], future: [] });
      };
      return {
      visits: {},
      xiaoqu: {},
      wishlist: {},
      updatedAt: 0,
      past: [],
      future: [],
      toggle(key) {
        pushHistory();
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
        pushHistory('visit:' + key);
        set({ visits: { ...cur, [key]: { ...cur[key], ...patch } } });
      },
      remove(key) {
        if (!get().visits[key]) return;
        pushHistory();
        const cur = get().visits;
        if (!cur[key]) return;
        const next = { ...cur };
        delete next[key];
        set({ visits: next });
      },
      importMany(list) {
        pushHistory();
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
        pushHistory();
        const cur = { ...get().visits };
        for (const v of list) cur[v.key] = v;
        set({ visits: cur });
      },
      addXiaoqu(input, stamp = true) {
        pushHistory();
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
        pushHistory('xq:' + key);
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
        pushHistory();
        const next = { ...cur };
        delete next[key];
        syncXiaoquRegistry(next);
        const visits = { ...get().visits };
        delete visits[key];
        const wishlist = { ...get().wishlist };
        delete wishlist[key];
        const dlg = useUI.getState().xqDialog;
        if (dlg?.editKey === key) useUI.setState({ xqDialog: null });
        set({ xiaoqu: next, visits, wishlist });
      },
      importXiaoqu(list) {
        pushHistory();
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
        pushHistory();
        const cur = { ...get().xiaoqu };
        for (const q of list) cur[q.key] = q;
        syncXiaoquRegistry(cur);
        set({ xiaoqu: cur });
      },
      toggleWish(key) {
        if (!key) return false;
        const cur = get().wishlist;
        if (cur[key]) {
          pushHistory();
          const next = { ...cur };
          delete next[key];
          set({ wishlist: next });
          return false;
        }
        pushHistory();
        set({
          wishlist: {
            ...cur,
            [key]: { key, name: nameOf(key), path: fullPathOf(key), level: levelOf(key), createdAt: Date.now() },
          },
        });
        return true;
      },
      importWishlist(list) {
        pushHistory();
        const cur = { ...get().wishlist };
        let added = 0;
        for (const raw of list) {
          const w = sanitizeWish(raw);
          if (!w) continue;
          cur[w.key] = { ...cur[w.key], ...w };
          added += 1;
        }
        set({ wishlist: cur });
        return added;
      },
      undo() {
        const s = get();
        if (!s.past.length) return false;
        const prev = s.past[s.past.length - 1];
        historyMeta = null;
        set({
          past: s.past.slice(0, -1),
          future: [snap(), ...s.future].slice(0, MAX_HISTORY),
          visits: prev.visits,
          xiaoqu: prev.xiaoqu,
          wishlist: prev.wishlist,
        });
        syncXiaoquRegistry(prev.xiaoqu);
        return true;
      },
      redo() {
        const s = get();
        if (!s.future.length) return false;
        const next = s.future[0];
        historyMeta = null;
        set({
          past: [...s.past.slice(-(MAX_HISTORY - 1)), snap()],
          future: s.future.slice(1),
          visits: next.visits,
          xiaoqu: next.xiaoqu,
          wishlist: next.wishlist,
        });
        syncXiaoquRegistry(next.xiaoqu);
        return true;
      },
      clear() {
        pushHistory();
        // 清空足迹 / 小区不清除愿望清单（愿望清单为独立计划数据，可单独逐项移除）
        set({ visits: {}, xiaoqu: {} });
        syncXiaoquRegistry({});
      },
    };
    },
    {
      name: 'xingji.atlas.v1',
      version: 3,
      storage: createSafeJSONStorage<TripsState>() as never,
      partialize: (s) => ({ visits: s.visits, xiaoqu: s.xiaoqu, wishlist: s.wishlist, updatedAt: s.updatedAt }) as unknown as TripsState,
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<TripsState>;
        return {
          ...(persisted as TripsState),
          visits: p.visits && typeof p.visits === 'object' ? p.visits : {},
          xiaoqu: p.xiaoqu && typeof p.xiaoqu === 'object' ? p.xiaoqu : {},
          wishlist: p.wishlist && typeof p.wishlist === 'object' ? p.wishlist : {},
          past: [],
          future: [],
          updatedAt: typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : 0,
        };
      },
      // 初始化读取时逐条校验：无效记录丢弃并提示，不让损坏的本地存档拖垮启动
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<TripsState>;
        const visits: Record<string, Visit> = {};
        let droppedV = 0;
        for (const raw of Object.values(p.visits ?? {})) {
          const v = sanitizeVisit(raw);
          if (v) visits[v.key] = v;
          else droppedV++;
        }
        const xiaoqu: Record<string, Xiaoqu> = {};
        let droppedX = 0;
        for (const raw of Object.values(p.xiaoqu ?? {})) {
          const q = sanitizeXiaoqu(raw);
          if (q) xiaoqu[q.key] = q;
          else droppedX++;
        }
        const wishlist: Record<string, WishItem> = {};
        let droppedW = 0;
        for (const raw of Object.values(p.wishlist ?? {})) {
          const w = sanitizeWish(raw);
          if (w) wishlist[w.key] = w;
          else droppedW++;
        }
        if (droppedV + droppedX + droppedW > 0) {
          useStorageHealth.getState().report('corrupt', `本机存档中有 ${droppedV} 条足迹 / ${droppedX} 个小区 / ${droppedW} 条愿望未通过校验，已跳过；可尝试从数据文件或备份恢复。`, 'xingji.atlas.v1');
        }
        return {
          ...current,
          visits,
          xiaoqu,
          wishlist,
          past: [],
          future: [],
          updatedAt: typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : 0,
        };
      },
      onRehydrateStorage: () => (_state, error) => {
        if (error) {
          useStorageHealth.getState().report('corrupt', `读取本机存档失败（${error instanceof Error ? error.message : String(error)}），已使用空数据启动。`, 'xingji.atlas.v1');
        }
      },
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
  persistenceOpen: boolean;
  guideOpen: boolean;
  tourOpen: boolean;
  timelineOpen: boolean;
  navigate(ctxKeys: string[], selectedKey?: string | null): void;
  select(key: string | null): void;
  setTab(tab: Tab): void;
  showToast(t: Omit<Toast, 'id'>): void;
  clearToast(id: number): void;
  openXiaoquDialog(villageCode: string, editKey?: string): void;
  closeXiaoquDialog(): void;
  openSettings(): void;
  closeSettings(): void;
  openPersistence(): void;
  closePersistence(): void;
  openGuide(): void;
  closeGuide(): void;
  openTour(): void;
  closeTour(): void;
  openTimeline(): void;
  closeTimeline(): void;
}

let toastSeq = 0;

export const useUI = create<UIState>()((set) => ({
  ctxKeys: [],
  selectedKey: null,
  tab: 'explore',
  toast: null,
  xqDialog: null,
  settingsOpen: false,
  persistenceOpen: false,
  guideOpen: false,
  tourOpen: false,
  timelineOpen: false,
  navigate(ctxKeys, selectedKey = ctxKeys[ctxKeys.length - 1] ?? null) {
    // 任何层级跳转都回到「探索」页，保证侧栏与地图上下文一致
    if (selectedKey) useNav.getState().pushRecent(selectedKey);
    set({ ctxKeys, selectedKey, tab: 'explore' });
  },
  select(key) {
    if (key) useNav.getState().pushRecent(key);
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
  openPersistence() {
    set({ persistenceOpen: true });
  },
  closePersistence() {
    set({ persistenceOpen: false });
  },
  openGuide() {
    set({ guideOpen: true });
  },
  closeGuide() {
    set({ guideOpen: false });
  },
  openTour() {
    set({ tourOpen: true });
  },
  closeTour() {
    set({ tourOpen: false });
  },
  openTimeline() {
    set({ timelineOpen: true });
  },
  closeTimeline() {
    set({ timelineOpen: false });
  },
}));

/** 将一组连续 store 改动合并为一步撤销记录（示例载入、合并导入） */
export function batchTripHistory(fn: () => void): void {
  const s = useTrips.getState();
  useTrips.setState({
    past: [...s.past.slice(-(MAX_HISTORY - 1)), { visits: s.visits, xiaoqu: s.xiaoqu, wishlist: s.wishlist }],
    future: [],
  });
  historyBatchDepth += 1;
  try {
    fn();
  } finally {
    historyBatchDepth -= 1;
    historyCoalesceReset = true;
  }
}

/** 外部载入数据（文件 / 导入 / 历史恢复）时清空撤销栈 */
export function resetTripHistory(): void {
  historyCoalesceReset = true;
  useTrips.setState({ past: [], future: [] });
}

/** 盖章 / 撤销并弹出提示，返回切换后状态 */
export function stampAt(key: string): boolean {
  const added = useTrips.getState().toggle(key);
  let name = nameOf(key);
  if (key.startsWith('c:')) {
    const wc = useBootStore.getState().world.find((c) => c.iso3 === key.slice(2));
    if (wc) name = localizeName(getSettings().language, wc.zh, wc.en, name);
  }
  if (added) useUI.getState().showToast({ kind: 'seal', title: t('已盖章'), sub: name });
  else useUI.getState().showToast({ kind: 'undo', title: t('已撤销'), sub: name });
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
  introsEn: Record<string, Partial<RegionIntro>>;
  admin1Index: Record<string, number>;
  countryLabels: CountryLabel[];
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
  introsEn: {},
  admin1Index: {},
  countryLabels: [],
}));

let bootStarted = false;

export async function boot(): Promise<void> {
  if (bootStarted) return;
  bootStarted = true;
  try {
    const [meta, provinces, world, chinaGeo, worldGeo, search, centers, water, pois, intros, introsEn, admin1Index, countryLabels] = await Promise.all([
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
      loadIntrosEn(),
      loadAdmin1Index(),
      loadCountryLabels(),
    ]);
    // 本地持久化的小区实体在启动时写回名册，保证卡片 / 盖章 / 搜索可用
    syncXiaoquRegistry(useTrips.getState().xiaoqu);
    useBootStore.setState({ ready: true, error: null, meta, provinces, world, chinaGeo, worldGeo, search, centers, water, pois, intros, introsEn, admin1Index, countryLabels });
  } catch (e) {
    bootStarted = false;
    useBootStore.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}
