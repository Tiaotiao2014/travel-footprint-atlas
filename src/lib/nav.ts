import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { createSafeJSONStorage } from './safeStorage';

/** 收藏与最近访问（仅保存节点 key；名称与上下文按当前数据解析） */
interface NavState {
  favorites: string[];
  recent: string[];
  toggleFavorite(key: string): boolean;
  isFavorite(key: string): boolean;
  pushRecent(key: string): void;
  clearRecent(): void;
  clearFavorites(): void;
}

const MAX_RECENT = 8;
const MAX_FAVORITES = 30;

export const useNav = create<NavState>()(
  persist(
    (set, get) => ({
      favorites: [],
      recent: [],
      toggleFavorite(key) {
        if (!key) return false;
        const cur = get().favorites;
        if (cur.includes(key)) {
          set({ favorites: cur.filter((k) => k !== key) });
          return false;
        }
        set({ favorites: [...cur, key].slice(-MAX_FAVORITES) });
        return true;
      },
      isFavorite(key) {
        return get().favorites.includes(key);
      },
      pushRecent(key) {
        if (!key) return;
        const cur = get().recent;
        if (cur[0] === key) return;
        set({ recent: [key, ...cur.filter((k) => k !== key)].slice(0, MAX_RECENT) });
      },
      clearRecent() {
        set({ recent: [] });
      },
      clearFavorites() {
        set({ favorites: [] });
      },
    }),
    {
      name: 'xingji.nav.v1',
      version: 1,
      storage: createSafeJSONStorage<NavState>() as never,
      partialize: (s) => ({ favorites: s.favorites, recent: s.recent }) as unknown as NavState,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<NavState>;
        const clean = (v: unknown): string[] =>
          Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 160))] : [];
        return { ...current, favorites: clean(p.favorites), recent: clean(p.recent) };
      },
    }
  )
);
