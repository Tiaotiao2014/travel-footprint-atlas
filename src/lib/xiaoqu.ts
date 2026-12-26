/**
 * 小区：挂在村 / 社区之下的本地自录实体（无全国性公开名录，由用户自行录入）。
 *
 * key 形如 `x:330106002051:lc3k9a2f` —— `x:` + 所属村/社区 12 位代码 + 本地生成的短 id。
 * 小区属于「名录级」：可盖章、可上卷点亮所属村/社区及其上级；不绘制边界。
 */
import { registerNodes, removeNodes } from './registry';

export const XIAOQU_CATEGORIES = ['住宅小区', '商住公寓', '安置小区', '别墅区', '其他'] as const;

export interface Xiaoqu {
  /** x:村代码:本地id */
  key: string;
  /** 所属村 / 社区 12 位代码 */
  villageCode: string;
  villageName: string;
  /** 所属村 / 社区的完整路径（含自身），如 中国 / 浙江省 / 杭州市 / 西湖区 / 北山街道 / 上保社区 */
  villagePath: string;
  /** 小区名称 */
  name: string;
  /** 类别：住宅小区 / 商住公寓 / 安置小区 / 别墅区 / 其他 */
  category?: string;
  /** 建成年份（4 位） */
  builtYear?: string;
  /** 户数 */
  households?: number;
  /** 详细地址 */
  address?: string;
  /** 开发商 / 物业 */
  developer?: string;
  createdAt: number;
  updatedAt?: number;
}

/** 新增小区时可填写的字段 */
export type XiaoquInput = Pick<Xiaoqu, 'villageCode' | 'villageName' | 'villagePath' | 'name'> &
  Partial<Pick<Xiaoqu, 'category' | 'builtYear' | 'households' | 'address' | 'developer'>>;

export type XiaoquPatch = Partial<Pick<Xiaoqu, 'name' | 'category' | 'builtYear' | 'households' | 'address' | 'developer'>>;

export function newXiaoquKey(villageCode: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `x:${villageCode}:${Date.now().toString(36)}${rand}`;
}

export function xiaoquRegistryEntry(q: Xiaoqu): [string, string, string] {
  return [q.key, q.name, q.villagePath];
}

/** 列表 / 卡片副标题：类别 · 建成年份 · 户数（都为空时退化为地址） */
export function xiaoquSubtitle(q: Xiaoqu): string {
  const parts: string[] = [];
  if (q.category) parts.push(q.category);
  if (q.builtYear) parts.push(`${q.builtYear} 年建`);
  if (q.households) parts.push(`${q.households.toLocaleString('zh-CN')} 户`);
  if (parts.length === 0) return q.address ?? '';
  return parts.join(' · ');
}

/** 返回小区记录未通过校验的具体原因；通过则返回 null */
export function xiaoquIssue(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '记录不是对象';
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !r.key) return '缺少 key 字段';
  if (!/^x:\d{12}:[\w-]+$/.test(r.key)) return 'key 格式无效（应为 x:12位村代码:本地id）';
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) return '缺少小区名称';
  return null;
}

export function sanitizeXiaoqu(raw: unknown): Xiaoqu | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !/^x:\d{12}:[\w-]+$/.test(r.key)) return null;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
  if (!name) return null;
  const rawH = r.households;
  let households: number | undefined;
  if (typeof rawH === 'number' && Number.isFinite(rawH) && rawH >= 0) households = Math.round(rawH);
  else if (typeof rawH === 'string' && /^\d+$/.test(rawH.trim())) households = Number(rawH.trim());
  const year = typeof r.builtYear === 'string' ? r.builtYear.trim() : typeof r.builtYear === 'number' ? String(r.builtYear) : '';
  const villageCode = r.key.split(':')[1];
  return {
    key: r.key,
    villageCode,
    villageName: typeof r.villageName === 'string' ? r.villageName.slice(0, 40) : '',
    villagePath: typeof r.villagePath === 'string' ? r.villagePath.slice(0, 200) : '',
    name,
    category: typeof r.category === 'string' && r.category ? r.category.slice(0, 12) : undefined,
    builtYear: /^\d{4}$/.test(year) ? year : undefined,
    households,
    address: typeof r.address === 'string' ? r.address.trim().slice(0, 120) || undefined : undefined,
    developer: typeof r.developer === 'string' ? r.developer.trim().slice(0, 60) || undefined : undefined,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : undefined,
  };
}

/* --------------------------- 名册同步（供卡片 / 盖章用） --------------------------- */

let registeredKeys = new Set<string>();

/** 把当前全部小区写入名册，并移除已删除的小区；新增 / 改名 / 删除 / 导入 / 清空后调用 */
export function syncXiaoquRegistry(all: Record<string, Xiaoqu>) {
  const next = new Set(Object.keys(all));
  const stale = [...registeredKeys].filter((k) => !next.has(k));
  if (stale.length) removeNodes(stale);

  const entries: Array<[string, string, string]> = [];
  for (const q of Object.values(all)) {
    entries.push(xiaoquRegistryEntry(q));
    // 由小区携带的归属路径反推并补齐 村 / 街道 / 区县 / 地市 的名册，
    // 这样刷新后仅凭本地小区也能显示完整的面包屑与卡片路径
    const segs = q.villagePath.split(' / ').filter(Boolean);
    const vcode = q.villageCode;
    if (segs.length >= 4 && /^\d{12}$/.test(vcode) && segs[segs.length - 1] === q.villageName) {
      const nameV = segs[segs.length - 1];
      const nameS = segs[segs.length - 2];
      const nameA = segs[segs.length - 3];
      entries.push(['v:' + vcode, nameV, segs.slice(0, -1).join(' / ')]);
      entries.push(['s:' + vcode.slice(0, 9), nameS, segs.slice(0, -2).join(' / ')]);
      const aCode = vcode.slice(0, 6);
      const mCode = vcode.slice(0, 4);
      if (aCode === mCode + '00') {
        // 不设区的地级市（如东莞）：segs[-3] 实际是市名
        entries.push(['m:' + mCode, nameA, segs.slice(0, -3).join(' / ')]);
      } else {
        entries.push(['a:' + aCode, nameA, segs.slice(0, -3).join(' / ')]);
        if (segs.length >= 6) {
          entries.push(['m:' + mCode, segs[segs.length - 4], segs.slice(0, -4).join(' / ')]);
        }
      }
    }
  }
  if (entries.length) registerNodes(entries);
  registeredKeys = next;
}
