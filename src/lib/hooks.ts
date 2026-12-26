import { useEffect, useMemo, useState } from 'react';
import { buildLitSet } from './keys';
import { useTrips, useBootStore } from './store';

export interface AsyncState<T> {
  data: T | null | undefined; // undefined = 加载中；null = 无数据 / 失败
  loading: boolean;
  error: boolean;
}

/** 以 key 为依赖的异步加载；loader 需在模块层保持引用稳定（data.ts 的加载器均带 memo） */
export function useAsync<T>(key: string | null | undefined, loader: (key: string) => Promise<T | null>): AsyncState<T> {
  const [state, setState] = useState<{ key: string | null; data: T | null | undefined; error: boolean }>({
    key: null,
    data: key ? undefined : null,
    error: false,
  });

  useEffect(() => {
    if (!key) {
      setState({ key: null, data: null, error: false });
      return;
    }
    let alive = true;
    setState((prev) => (prev.key === key && prev.data !== undefined ? prev : { key, data: undefined, error: false }));
    loader(key)
      .then((d) => {
        if (alive) setState({ key, data: d, error: false });
      })
      .catch(() => {
        if (alive) setState({ key, data: null, error: true });
      });
    return () => {
      alive = false;
    };
  }, [key, loader]);

  const fresh = state.key === key;
  const data = fresh ? state.data : key ? undefined : null;
  return { data, loading: !!key && data === undefined, error: fresh ? state.error : false };
}

/** 当前足迹点亮集合（含所有上级） */
export function useLit(): Set<string> {
  const visits = useTrips((s) => s.visits);
  const meta = useBootStore((s) => s.meta);
  return useMemo(() => {
    const keys = Object.keys(visits);
    return meta ? buildLitSet(keys, meta.special) : new Set(keys);
  }, [visits, meta]);
}
