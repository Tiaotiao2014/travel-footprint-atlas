import { create } from 'zustand';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

/**
 * 浏览器存储安全封装：
 *  - localStorage 不可用（隐私模式 / 被禁用）、配额已满或写入失败时不抛出未捕获异常；
 *  - 读取到损坏 JSON 时不使应用崩溃，保留损坏原文并回报健康状态，供界面提示与降级。
 */

export type StorageIssueKind = 'unavailable' | 'quota' | 'read' | 'write' | 'corrupt';

export interface StorageIssue {
  kind: StorageIssueKind;
  message: string;
  at: number;
  key?: string;
}

interface StorageHealthState {
  /** 本机浏览器存储（localStorage）是否可正常读写 */
  localAvailable: boolean;
  issue: StorageIssue | null;
  report(kind: StorageIssueKind, message: string, key?: string): void;
  clear(): void;
}

function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

function isQuotaError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const n = (e as { name?: string; code?: number }).name;
  const c = (e as { code?: number }).code;
  return n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED' || c === 22 || c === 1014;
}

let probed = false;
let probeOk = true;
let probeMessage = '';

function probe(): void {
  if (probed || typeof window === 'undefined') return;
  probed = true;
  try {
    const k = '__xingji_storage_probe__';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
  } catch (e) {
    probeOk = false;
    probeMessage = errText(e);
  }
}

export const useStorageHealth = create<StorageHealthState>((set) => ({
  localAvailable: (() => {
    probe();
    return probeOk;
  })(),
  issue: (() => {
    probe();
    if (probeOk) return null;
    return {
      kind: isQuotaError(probeMessage) ? ('quota' as const) : ('unavailable' as const),
      message: `本机浏览器存储不可用：${probeMessage || '访问被拒绝'}`,
      at: Date.now(),
    };
  })(),
  report(kind, message, key) {
    set((s) => ({
      localAvailable: kind === 'unavailable' ? false : s.localAvailable,
      issue: { kind, message, key, at: Date.now() },
    }));
  },
  clear() {
    set({ issue: null });
  },
}));

function report(kind: StorageIssueKind, message: string, key?: string): void {
  // 避免同一错误高频重复刷新状态；状态本身很小
  const cur = useStorageHealth.getState().issue;
  const now = Date.now();
  if (cur && cur.kind === kind && cur.key === key && cur.message === message && now - cur.at < 1500) return;
  useStorageHealth.getState().report(kind, message, key);
}

/** localStorage 原始读写封装（供 zustand persist 与零散模块使用） */
export const safeLocalStorage = {
  getItem(name: string): string | null {
    probe();
    try {
      return window.localStorage.getItem(name);
    } catch (e) {
      report('read', `读取本机存储失败：${errText(e)}`, name);
      return null;
    }
  },
  setItem(name: string, value: string): void {
    probe();
    try {
      window.localStorage.setItem(name, value);
      // 写入成功后清掉旧的配额/不可用错误（除非有其他损坏问题）
      const cur = useStorageHealth.getState().issue;
      if (cur && (cur.kind === 'quota' || cur.kind === 'write' || cur.kind === 'unavailable')) {
        useStorageHealth.setState({ localAvailable: true, issue: null });
      }
    } catch (e) {
      const quota = isQuotaError(e);
      report(
        quota ? 'quota' : 'write',
        quota
          ? '本机浏览器存储空间已满，最新改动可能只存在于当前会话；请导出备份或绑定本地数据文件。'
          : `写入本机存储失败：${errText(e)}`,
        name,
      );
      if (quota) useStorageHealth.setState({ localAvailable: false });
    }
  },
  removeItem(name: string): void {
    try {
      window.localStorage.removeItem(name);
    } catch (e) {
      report('write', `清理本机存储失败：${errText(e)}`, name);
    }
  },
};

/**
 * 供 zustand persist 使用的 JSON 存储：
 *  - 解析失败时保留损坏副本到 `<key>.corrupt`，返回 null 让应用以空状态启动而不是崩溃；
 *  - 写失败仅回报健康状态，不中断内存中的操作。
 */
export function createSafeJSONStorage<S>(): PersistStorage<S> {
  return {
    getItem(name): StorageValue<S> | null {
      const raw = safeLocalStorage.getItem(name);
      if (raw == null) return null;
      try {
        const parsed = JSON.parse(raw) as StorageValue<S>;
        if (!parsed || typeof parsed !== 'object' || !('state' in parsed)) throw new Error('缺少 state');
        return parsed;
      } catch (e) {
        try {
          // 保留原始损坏内容，最多 200KB，供事后排查（不覆盖已有更早的损坏副本）
          if (!safeLocalStorage.getItem(`${name}.corrupt`)) {
            safeLocalStorage.setItem(`${name}.corrupt`, raw.slice(0, 200_000));
          }
        } catch {
          /* ignore */
        }
        report('corrupt', `本机保存的数据已损坏，已忽略并保留损坏副本（${errText(e)}）。请从数据文件或备份恢复。`, name);
        return null;
      }
    },
    setItem(name, value): void {
      try {
        safeLocalStorage.setItem(name, JSON.stringify(value));
      } catch (e) {
        report('write', `序列化本机数据失败：${errText(e)}`, name);
      }
    },
    removeItem(name): void {
      safeLocalStorage.removeItem(name);
    },
  };
}

export function isStorageQuotaError(e: unknown): boolean {
  return isQuotaError(e);
}
