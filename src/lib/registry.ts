import { useSyncExternalStore } from 'react';
import { codeOf, levelOf, type Level } from './keys';

export interface RegEntry {
  name: string;
  /** 所属路径（不含自身），如 中国 / 浙江省 / 杭州市 */
  path: string;
  /** 完整路径（含自身；国家节点即所属大洲） */
  full: string;
  level: Level;
}

/**
 * 极轻的节点名册：任何已加载的数据（国家清单、省市列表、区县分片……）
 * 都把 "key → 名称 / 路径" 写进来，用于盖章、卡片与面包屑展示。
 */
const nodes = new Map<string, RegEntry>();
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version += 1;
  for (const l of listeners) l();
}

export function registerNodes(entries: Array<[string, string, string]>) {
  let changed = false;
  for (const [key, name, path] of entries) {
    const old = nodes.get(key);
    if (!old || old.name !== name || old.path !== path) {
      const full = key.startsWith('c:') ? path : path ? `${path} / ${name}` : name;
      nodes.set(key, { name, path, full, level: levelOf(key) });
      changed = true;
    }
  }
  if (changed) emit();
}

export function removeNodes(keys: string[]) {
  let changed = false;
  for (const k of keys) {
    if (nodes.delete(k)) changed = true;
  }
  if (changed) emit();
}

export function getNode(key: string): RegEntry | undefined {
  return nodes.get(key);
}

export function nameOf(key: string): string {
  return nodes.get(key)?.name ?? codeOf(key);
}

export function pathOf(key: string): string {
  return nodes.get(key)?.path ?? '';
}

/** 完整路径（含自身），用于足迹列表展示 */
export function fullPathOf(key: string): string {
  return nodes.get(key)?.full ?? '';
}

export function getRegistryVersion() {
  return version;
}

export function subscribeRegistry(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** 订阅名册变更，返回版本号（用于触发重渲染） */
export function useRegistryVersion(): number {
  return useSyncExternalStore(subscribeRegistry, getRegistryVersion, getRegistryVersion);
}
