import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { createSafeJSONStorage } from './safeStorage';

/**
 * 偏好设置：与足迹数据分开存储（localStorage['xingji.settings.v1']），
 * 即改即存、即改即用；缺失或非法字段自动回落到默认值。
 */

import type { Language } from './i18n';
import { LANGUAGE_IDS } from './i18n';

export type BasemapId = 'positron' | 'liberty' | 'bright' | 'paper';
export type HomeView = 'world' | 'china';

export interface Settings {
  /** 界面语言：默认简体中文，缺少译文时回退中文 */
  language: Language;
  /** 是否已在首次启动时选择过界面语言 */
  languageChosen: boolean;
  /** 是否已完成 / 跳过首次新手导览 */
  tourSeen: boolean;
  /** 底图样式 */
  basemap: BasemapId;
  /** 启动时进入的视图（下次打开生效） */
  homeView: HomeView;
  /** 盖章时播放印章动效（关闭后以简洁提示替代） */
  sealAnimation: boolean;
  /** 每一级列表中把已盖章 / 因上下级点亮的条目置顶 */
  pinVisited: boolean;
  /** 进入区县及以下时叠加显示乡镇 / 街道边界 */
  showTowns: boolean;
  /** 进入区县及以下时叠加显示村 / 社区边界 */
  showVillages: boolean;
  /** 联网时每日自动检查并更新地图（每天最多一次） */
  refreshEnabled: boolean;
  /** 上次自动检查的本地日期（YYYY-MM-DD） */
  refreshLastDate: string | null;
  /** 上次自动检查的时间戳 */
  refreshLastAt: number | null;
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'zh',
  languageChosen: false,
  tourSeen: false,
  basemap: 'positron',
  homeView: 'world',
  sealAnimation: true,
  pinVisited: false,
  showTowns: true,
  showVillages: true,
  refreshEnabled: false,
  refreshLastDate: null,
  refreshLastAt: null,
};

export const BASEMAP_OPTIONS: Array<{ id: BasemapId; name: string; desc: string }> = [
  { id: 'positron', name: '浅色极简', desc: '素净街道图，突出足迹着色（默认）' },
  { id: 'liberty', name: '彩色街道', desc: '信息更丰富的彩色地图' },
  { id: 'bright', name: '明亮', desc: '对比更强的通用地图' },
  { id: 'paper', name: '纸面离线', desc: '不加载底图瓦片，仅边界与着色' },
];

export const BASEMAP_STYLE_URL: Record<BasemapId, string | null> = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  bright: 'https://tiles.openfreemap.org/styles/bright',
  paper: null,
};

const BASEMAP_IDS: BasemapId[] = ['positron', 'liberty', 'bright', 'paper'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 本地日历日期（YYYY-MM-DD）；自动刷新按本地自然日计算，每天最多一次 */
export function localDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sanitizeSettings(raw: unknown): Settings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    language: LANGUAGE_IDS.includes(r.language as Language) ? (r.language as Language) : DEFAULT_SETTINGS.language,
    languageChosen: typeof r.languageChosen === 'boolean'
        ? r.languageChosen
        : (typeof r.tourSeen === 'boolean' && r.tourSeen) || (typeof r.language === 'string' && r.language !== 'zh'),
    tourSeen: typeof r.tourSeen === 'boolean' ? r.tourSeen : DEFAULT_SETTINGS.tourSeen,
    basemap: BASEMAP_IDS.includes(r.basemap as BasemapId) ? (r.basemap as BasemapId) : DEFAULT_SETTINGS.basemap,
    homeView: r.homeView === 'china' || r.homeView === 'world' ? r.homeView : DEFAULT_SETTINGS.homeView,
    sealAnimation: typeof r.sealAnimation === 'boolean' ? r.sealAnimation : DEFAULT_SETTINGS.sealAnimation,
    pinVisited: typeof r.pinVisited === 'boolean' ? r.pinVisited : DEFAULT_SETTINGS.pinVisited,
    showTowns: typeof r.showTowns === 'boolean' ? r.showTowns : DEFAULT_SETTINGS.showTowns,
    showVillages: typeof r.showVillages === 'boolean' ? r.showVillages : DEFAULT_SETTINGS.showVillages,
    refreshEnabled: typeof r.refreshEnabled === 'boolean' ? r.refreshEnabled : DEFAULT_SETTINGS.refreshEnabled,
    refreshLastDate: typeof r.refreshLastDate === 'string' && DATE_RE.test(r.refreshLastDate) ? r.refreshLastDate : null,
    refreshLastAt:
      typeof r.refreshLastAt === 'number' && Number.isFinite(r.refreshLastAt) && r.refreshLastAt > 0
        ? r.refreshLastAt
        : null,
  };
}

interface SettingsState {
  settings: Settings;
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void;
  resetSettings(): void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      settings: { ...DEFAULT_SETTINGS },
      setSetting(key, value) {
        set((s) => ({ settings: { ...s.settings, [key]: value } }));
      },
      resetSettings() {
        set({ settings: { ...DEFAULT_SETTINGS } });
      },
    }),
    {
      name: 'xingji.settings.v1',
      version: 5,
      storage: createSafeJSONStorage<SettingsState>() as never,
      partialize: (s) => ({ settings: s.settings }),
      // v1 → v2 → v3 → v4 → v5：v3 增 language，v4 增 tourSeen，v5 增 languageChosen（首次选语言）；旧 interval 字段由 sanitize 丢弃
      migrate: (persisted) => persisted as { settings: Settings },
      merge: (persisted, current) => ({
        ...current,
        settings: sanitizeSettings((persisted as { settings?: unknown } | undefined)?.settings),
      }),
    }
  )
);

/** 非 React 环境（地图初始化等）读取当前设置 */
export function getSettings(): Settings {
  return useSettings.getState().settings;
}

/** 记录当天已完成自动检查（写入设置并持久化） */
export function markDailyRefreshDone(at: number = Date.now()): void {
  const s = getSettings();
  useSettings.setState({
    settings: {
      ...s,
      refreshLastDate: localDateKey(new Date(at)),
      refreshLastAt: at,
    },
  });
}

/** 自动刷新的运行态（不持久化）：供设置面板显示上次执行与次数 */
interface RefreshStatus {
  lastAt: number | null;
  count: number;
  markRefreshed(at?: number): void;
}

export const useRefreshStatus = create<RefreshStatus>((set) => ({
  lastAt: null,
  count: 0,
  markRefreshed(at = Date.now()) {
    set((s) => ({ lastAt: at, count: s.count + 1 }));
  },
}));
