/**
 * 足迹 key 与层级规则。
 *
 * key 形态：
 *   c:CHN            国家（ISO 3166-1 alpha-3）
 *   p:33             省级（统计局 2 位代码；含 71 台湾 / 81 香港 / 82 澳门）
 *   m:3301           地市（4 位）
 *   a:330106         区县（6 位）
 *   s:330106002      乡镇 / 街道（9 位）
 *   v:330106002051   村 / 社区（12 位）
 *   x:330106002051:ab12cd  小区（本地自录，挂在村 / 社区之下；不参与行政代码体系）
 *   r:JPN:3501       境外一级行政区（ISO3 + Natural Earth adm1_code，挂在国家之下）
 *
 * 中国的层级链由 12 位统计用区划代码的前缀决定；三类特殊结构需要跳过某些层级：
 *   - 直辖市（11/12/31/50）：无地市节点，区县直接挂在省级下
 *   - 省直辖县级行政区划（4190/4290/4690/6590）：桶节点不计入"地市"层级链
 *   - 不设区的地级市（东莞 4419 / 中山 4420 / 儋州 4604）：无区县节点，乡镇直接挂在市下
 */

export type Level = 'country' | 'region' | 'province' | 'city' | 'county' | 'town' | 'village' | 'xiaoqu';

export interface Special {
  municipalities: string[];
  bucketCities: string[];
  collapsedCities: string[];
  syntheticProvinces: string[];
}

export const CHINA = 'c:CHN';

export const LEVEL_ORDER: Level[] = ['country', 'region', 'province', 'city', 'county', 'town', 'village', 'xiaoqu'];

export const LEVEL_LABEL: Record<Level, string> = {
  country: '国家',
  region: '一级行政区',
  province: '省级',
  city: '地市',
  county: '区县',
  town: '乡镇 / 街道',
  village: '村 / 社区',
  xiaoqu: '小区',
};

export const LEVEL_UNIT: Record<Level, string> = {
  country: '国',
  region: '个',
  province: '省级',
  city: '市',
  county: '区县',
  town: '乡镇',
  village: '村',
  xiaoqu: '个',
};

/** 地图粒度：面（有边界）/ 名录（仅名称，无边界） */
export const LEVEL_GRAIN: Record<Level, 'area' | 'directory'> = {
  country: 'area',
  region: 'area',
  province: 'area',
  city: 'area',
  county: 'area',
  town: 'directory',
  village: 'directory',
  xiaoqu: 'directory',
};

export const LEVEL_HINT: Record<Level, string> = {
  country: '国家级 · 地图面',
  region: '境外一级 · 地图面',
  province: '省级 · 地图面',
  city: '地市级 · 地图面',
  county: '区县级 · 地图面',
  town: '乡镇级 · 边界按区县叠加',
  village: '村级 · 边界按区县叠加',
  xiaoqu: '本地自录 · 无边界',
};

const PREFIX: Record<Level, string> = { country: 'c', region: 'r', province: 'p', city: 'm', county: 'a', town: 's', village: 'v', xiaoqu: 'x' };
const FROM_PREFIX: Record<string, Level> = { c: 'country', r: 'region', p: 'province', m: 'city', a: 'county', s: 'town', v: 'village', x: 'xiaoqu' };

export function levelOf(key: string): Level {
  return FROM_PREFIX[key[0]] ?? 'country';
}

export function codeOf(key: string): string {
  return key.slice(2);
}

export function keyOf(level: Level, code: string): string {
  return PREFIX[level] + ':' + code;
}

export function isXiaoquKey(key: string): boolean {
  return key.startsWith('x:');
}

/** 小区 key（x:村代码:本地id）→ 所属村 / 社区 12 位代码 */
export function villageCodeOfXiaoqu(key: string): string {
  return codeOf(key).split(':')[0];
}

/** 自身 + 所有上级，由深到浅（最后一项恒为自身所属国家 / c:CHN） */
export function fullChain(key: string, special: Special): string[] {
  if (key.startsWith('c:')) return [key];
  // 境外一级行政区：r:ISO3:code → 自身 → 所属国家
  if (key.startsWith('r:')) return [key, 'c:' + codeOf(key).split(':')[0]];
  const lvl = levelOf(key);
  const isX = lvl === 'xiaoqu';
  // 小区 key 形如 x:村代码:本地id，上卷从所属村 / 社区开始
  const code = isX ? codeOf(key).split(':')[0] : codeOf(key);
  const out: string[] = [key];
  const p2 = code.slice(0, 2);
  const c4 = code.slice(0, 4);
  const muni = special.municipalities.includes(p2);
  const bucket = special.bucketCities.includes(c4);
  const collapsed = special.collapsedCities.includes(c4);

  if (isX) out.push('v:' + code);
  if (lvl === 'village' || isX) out.push('s:' + code.slice(0, 9));
  if (lvl === 'village' || lvl === 'town' || isX) {
    if (!collapsed) out.push('a:' + code.slice(0, 6));
  }
  if (lvl !== 'province' && lvl !== 'city' && !muni && !bucket) out.push('m:' + c4);
  if (lvl !== 'province') out.push('p:' + p2);
  out.push(CHINA);
  return out;
}

/** 从世界根到该节点的上下文路径（世界 → ... → 自身）；国家节点返回 ['c:XXX'] */
export function ctxPathFor(key: string, special: Special): string[] {
  if (key === CHINA) return [CHINA];
  if (key.startsWith('c:')) return [key];
  if (key.startsWith('r:')) return ['c:' + codeOf(key).split(':')[0], key];
  return fullChain(key, special)
    .filter((k) => k !== CHINA)
    .reverse();
}

/** 汇总每个节点是否被"点亮"（自身或任意下级有足迹） */
export function buildLitSet(visitKeys: Iterable<string>, special: Special): Set<string> {
  const lit = new Set<string>();
  for (const key of visitKeys) {
    for (const k of fullChain(key, special)) lit.add(k);
  }
  return lit;
}

/** 当前上下文节点可用的目录分片 key（null 表示该节点没有下级名册） */
export function chunkKeyFor(level: Level, code: string, special: Special): string | null {
  switch (level) {
    case 'province':
      return special.municipalities.includes(code) ? code : null;
    case 'city':
      return code;
    case 'county':
      return special.municipalities.includes(code.slice(0, 2)) ? code.slice(0, 2) : code.slice(0, 4);
    case 'town':
      return special.collapsedCities.includes(code.slice(0, 4))
        ? code.slice(0, 4)
        : special.municipalities.includes(code.slice(0, 2))
          ? code.slice(0, 2)
          : code.slice(0, 4);
    case 'village': {
      const area = code.slice(0, 6);
      if (special.collapsedCities.includes(code.slice(0, 4))) return code.slice(0, 4);
      return special.municipalities.includes(code.slice(0, 2)) ? code.slice(0, 2) : area.slice(0, 4);
    }
    default:
      return null;
  }
}

/** 省级下级边界文件名（6 位 adcode），如 3301 → 330000 */
export function provinceGeoFile(code: string): string {
  return code.slice(0, 2) + '0000';
}

/** 地市下级（区县）边界文件名；直辖市用省级文件；省直辖县 / 不设区市返回 null */
export function cityGeoFile(city4: string, special: Special): string | null {
  const p2 = city4.slice(0, 2);
  if (special.municipalities.includes(p2)) return p2 + '0000';
  if (special.bucketCities.includes(city4)) return null;
  if (special.collapsedCities.includes(city4)) return null;
  return city4 + '00';
}

/** 区县所属的地市下级边界文件名（按区县 6 位码） */
export function countyGeoFileForArea(area6: string, special: Special): string | null {
  const p2 = area6.slice(0, 2);
  if (special.municipalities.includes(p2)) return p2 + '0000';
  return cityGeoFile(area6.slice(0, 4), special);
}
