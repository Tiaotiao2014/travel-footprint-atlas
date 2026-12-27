import { levelOf } from './keys';
import { fullPathOf, nameOf } from './registry';
import type { Visit } from './data';

/** 允许的足迹 key 前缀：国家 / 境外一级 / 省 / 市 / 县 / 乡镇 / 村 / 小区 */
const KEY_RE = /^(?:c|r|p|m|a|s|v|x):/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 返回足迹记录未通过校验的具体原因；通过则返回 null */
export function visitIssue(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '记录不是对象';
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !r.key) return '缺少 key 字段';
  if (!KEY_RE.test(r.key)) return 'key 前缀无效（应为 c/r/p/m/a/s/v/x 之一）';
  if (r.key.length > 160) return 'key 超过 160 字符';
  return null;
}

/** 单条足迹校验与规整：未知字段丢弃，越界字段截断，无效 key 返回 null */
export function sanitizeVisit(raw: unknown, now = Date.now()): Visit | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !KEY_RE.test(r.key) || r.key.length > 160) return null;
  const key = r.key;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 120) : '';
  const path = typeof r.path === 'string' ? r.path.slice(0, 240) : '';
  const date = typeof r.date === 'string' && DATE_RE.test(r.date.slice(0, 10)) ? r.date.slice(0, 10) : undefined;
  const note = typeof r.note === 'string' ? r.note.slice(0, 500) : undefined;
  const createdAt = typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) && r.createdAt > 0 ? r.createdAt : now;
  return {
    key,
    name: name || nameOf(key),
    path: path || fullPathOf(key),
    level: levelOf(key),
    date,
    note,
    createdAt,
  };
}

/** 愿望清单条目（想去但尚未到访的地点） */
export interface WishItem {
  key: string;
  name: string;
  path: string;
  level: Visit['level'];
  note?: string;
  createdAt: number;
}

export function wishIssue(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '记录不是对象';
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !r.key) return '缺少 key 字段';
  if (!KEY_RE.test(r.key)) return 'key 前缀无效（应为 c/r/p/m/a/s/v/x 之一）';
  if (r.key.length > 160) return 'key 超过 160 字符';
  return null;
}

export function sanitizeWish(raw: unknown, now = Date.now()): WishItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !KEY_RE.test(r.key) || r.key.length > 160) return null;
  const key = r.key;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 120) : '';
  const path = typeof r.path === 'string' ? r.path.slice(0, 240) : '';
  const note = typeof r.note === 'string' ? r.note.slice(0, 300) : undefined;
  const createdAt = typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) && r.createdAt > 0 ? r.createdAt : now;
  return { key, name: name || nameOf(key), path: path || fullPathOf(key), level: levelOf(key), note, createdAt };
}
