import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * 偏好设置：与足迹数据分开存储（localStorage['xingji.settings.v1']），
 * 即改即存、即改即用；缺失或非法字段自动回落到默认值。
 */

export type BasemapId = 'positron' | 'liberty' | 'bright' | 'paper';
export type HomeView = 'world' | 'china';

export interface Settings {
  /** 底图样式 */
  basemap: BasemapId;
  /** 启动时进入的视图（下次打开生效） */
  homeView: HomeView;
  /** 盖章时播放印章动效（关闭后以简洁提示替代） */
  sealAnimation: boolean;
  /** 每一级列表中把已盖章 / 因上下级点亮的条目置顶 */
  pinVisited: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  basemap: 'positron',
  homeView: 'world',
  sealAnimation: true,
  pinVisited: false,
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

function sanitizeSettings(raw: unknown): Settings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    basemap: BASEMAP_IDS.includes(r.basemap as BasemapId) ? (r.basemap as BasemapId) : DEFAULT_SETTINGS.basemap,
    homeView: r.homeView === 'china' || r.homeView === 'world' ? r.homeView : DEFAULT_SETTINGS.homeView,
    sealAnimation: typeof r.sealAnimation === 'boolean' ? r.sealAnimation : DEFAULT_SETTINGS.sealAnimation,
    pinVisited: typeof r.pinVisited === 'boolean' ? r.pinVisited : DEFAULT_SETTINGS.pinVisited,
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
      version: 1,
      partialize: (s) => ({ settings: s.settings }),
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
