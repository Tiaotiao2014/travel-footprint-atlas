import { getNode, nameOf, registerNodes } from './registry';
import { levelOf, type Level, type Special } from './keys';

export interface Counts {
  areas: number;
  streets: number;
  villages: number;
  cities?: number;
}

export interface SpecialMeta extends Special {
  syntheticProvinces: string[];
}

export interface Meta {
  version: number;
  generatedAt: string;
  totals: { countries: number; provinces: number; cities: number; areas: number; towns: number; villages: number };
  special: SpecialMeta;
  geo: { prefectureFiles: number; countyFiles: number; prefectureFeatures: number; countyFeatures: number };
  sources: Record<string, string>;
}

export interface ProvinceInfo {
  code: string;
  name: string;
  center: [number, number] | null;
  muni: boolean;
  synthetic?: boolean;
  counts: Counts;
}

export interface CityInfo {
  code: string;
  name: string;
  center: [number, number] | null;
  counts: Counts;
}

export type StreetTuple = [string, string, Array<[string, string]>];

export interface PackedArea {
  k: string;
  n: string;
  c?: [number, number] | null;
  s?: StreetTuple[];
}

export interface Chunk {
  k: string;
  n?: string;
  muni?: boolean;
  direct?: boolean;
  areas?: PackedArea[];
  s?: StreetTuple[];
}

export interface WorldCountry {
  iso3: string;
  ccn3: string;
  zh: string;
  en: string;
  continent: string;
  flag: string;
}

/** 国家标注锚点（Natural Earth 10m populated places：首都 / 首要聚落） */
export interface CountryLabel {
  k: string;
  n: string;
  e?: string;
  lng: number;
  lat: number;
  /** 排序权重：面积越大越靠前（负面积） */
  w: number;
}

export interface GeoFeature {
  type: 'Feature';
  properties: Record<string, unknown> & { k?: string; name?: string; zh?: string; c?: [number, number] };
  geometry: { type: string; coordinates: unknown };
}

export interface FeatureCollection {
  type: 'FeatureCollection';
  features: GeoFeature[];
}

export interface SearchEntry {
  k: string;
  n: string;
  p: string;
  py: string;
  continent?: string;
  /** 同分排序权重：直辖市 / 省会 / 大市更高 */
  w?: number;
}

export interface CentersMap {
  [key: string]: [number, number];
}

export interface WaterData {
  rivers: FeatureCollection;
  lakes: FeatureCollection;
}

export type PoiCat = 'landmark' | 'nature' | 'heritage';

export interface Poi {
  name: string;
  cat: PoiCat;
  lng: number;
  lat: number;
  /** 0 = 世界级图标（世界视图即显示），1 = 国家级（中国视图起），2 = 地方级（更近层级） */
  tier: 0 | 1 | 2;
}

export interface RegionIntro {
  /** 地理位置 */
  geo: string;
  /** 历史文化 */
  history: string;
  /** 特色资源 */
  resources: string;
  /** 人文风貌 */
  culture: string;
}

export interface Visit {
  key: string;
  name: string;
  path: string;
  level: Level;
  date?: string;
  note?: string;
  createdAt: number;
}

const base = import.meta.env.BASE_URL || '/';
export function dataUrl(rel: string): string {
  return `${base}data/${rel}`;
}

const memo = new Map<string, Promise<unknown>>();

function getJson<T>(rel: string): Promise<T> {
  const url = dataUrl(rel);
  let p = memo.get(url) as Promise<T> | undefined;
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`加载失败 ${rel} (${r.status})`);
      return r.json() as Promise<T>;
    });
    p.catch(() => memo.delete(url));
    memo.set(url, p);
  }
  return p;
}

function getJsonOptional<T>(rel: string): Promise<T | null> {
  const url = dataUrl(rel);
  let p = memo.get(url) as Promise<T | null> | undefined;
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null));
    p.catch(() => memo.delete(url));
    memo.set(url, p);
  }
  return p;
}

/* ------------------------------ 注册名册 ------------------------------ */

function registerWorldList(list: WorldCountry[]) {
  registerNodes(list.map((c) => ['c:' + c.iso3, c.zh, c.continent]));
}

function registerProvinceList(list: ProvinceInfo[]) {
  registerNodes(list.map((p) => ['p:' + p.code, p.name, '中国']));
}

function registerCityList(provCode: string, cities: CityInfo[]) {
  const prov = getNode('p:' + provCode);
  const provName = prov?.name ?? provCode;
  registerNodes(cities.map((c) => ['m:' + c.code, c.name, `中国 / ${provName}`]));
}

export function registerChunk(chunk: Chunk) {
  const entries: Array<[string, string, string]> = [];
  const k = chunk.k;
  const p2 = k.slice(0, 2);
  const provName = nameOf('p:' + p2);
  let basePath: string;

  if (chunk.muni) {
    basePath = `中国 / ${provName}`;
  } else {
    const cityKey = 'm:' + k;
    const existing = getNode(cityKey);
    if (existing) {
      basePath = existing.full; // 完整路径（含地市自身），如 中国 / 浙江省 / 杭州市
    } else {
      const cname = chunk.n ?? k;
      basePath = `中国 / ${provName} / ${cname}`;
      entries.push([cityKey, cname, basePath]);
    }
  }

  const pushStreets = (streets: StreetTuple[] | undefined, prefix: string, parentPath: string) => {
    for (const [suffix, sname, villages] of streets ?? []) {
      const streetCode = prefix + suffix;
      const sKey = 's:' + streetCode;
      const sPath = `${parentPath} / ${sname}`;
      entries.push([sKey, sname, parentPath]); // 所属路径不含自身
      for (const [vsuffix, vname] of villages) {
        entries.push(['v:' + streetCode + vsuffix, vname, sPath]);
      }
    }
  };

  if (chunk.direct) {
    // 不设区的地级市：乡镇直接挂在市下，街道代码 = 市代码 + '00' + 3 位
    pushStreets(chunk.s, k + '00', basePath);
  } else {
    for (const a of chunk.areas ?? []) {
      const areaKey = 'a:' + a.k;
      entries.push([areaKey, a.n, basePath]); // 所属路径不含自身
      const areaPath = `${basePath} / ${a.n}`;
      pushStreets(a.s, a.k, areaPath);
    }
  }
  registerNodes(entries);
}

/** 注册境外一级行政区名册：所属路径为所在国家名称 */
function registerAdmin1Nodes(iso3: string, fc: FeatureCollection) {
  const countryName = nameOf('c:' + iso3) || iso3;
  const entries: Array<[string, string, string]> = [];
  for (const f of fc.features) {
    const k = f.properties?.k;
    const n = f.properties?.n;
    if (typeof k === 'string' && typeof n === 'string' && n) entries.push([k, n, countryName]);
  }
  registerNodes(entries);
}

function registerSearchIndex(list: SearchEntry[]) {
  const entries: Array<[string, string, string]> = [];
  for (const e of list) {
    const lvl = levelOf(e.k);
    let path: string;
    if (lvl === 'country') path = e.continent || e.p;
    else if (lvl === 'province') path = '中国';
    else path = '中国 / ' + e.p.split(' ').filter(Boolean).join(' / ');
    entries.push([e.k, e.n, path]);
  }
  registerNodes(entries);
}

/* ------------------------------- 加载器 ------------------------------- */

export const loadMeta = (): Promise<Meta> => getJson<Meta>('meta.json');

export const loadProvinces = (): Promise<ProvinceInfo[]> =>
  getJson<ProvinceInfo[]>('regions/provinces.json').then((list) => {
    registerProvinceList(list);
    return list;
  });

export const loadWorld = (): Promise<WorldCountry[]> =>
  getJson<WorldCountry[]>('world/countries.json').then((list) => {
    registerWorldList(list);
    return list;
  });

export const loadWorldGeo = (): Promise<FeatureCollection> => getJson<FeatureCollection>('geo/world.json');

export const loadChinaGeo = (): Promise<FeatureCollection> => getJson<FeatureCollection>('geo/china-provinces.json');

export const loadSearchIndex = (): Promise<SearchEntry[]> =>
  getJson<SearchEntry[]>('search-index.json').then((list) => {
    registerSearchIndex(list);
    return list;
  });

export const loadCities = (provCode: string): Promise<CityInfo[]> =>
  getJson<CityInfo[]>(`regions/cities/${provCode}.json`).then((list) => {
    registerCityList(provCode, list);
    return list;
  });

export const loadChunk = (key: string): Promise<Chunk> =>
  getJson<Chunk>(`regions/chunks/${key}.json`).then((chunk) => {
    registerChunk(chunk);
    return chunk;
  });

export const loadCenters = (): Promise<CentersMap> => getJson<CentersMap>('regions/centers.json');

export const loadWater = (): Promise<WaterData> => getJson<WaterData>('geo/water.json');

export const loadPois = (): Promise<Poi[]> => getJson<Poi[]>('pois.json');

/** 当前区县的乡镇 / 街道边界（未内置则返回 null） */
export const loadTowns = (county6: string): Promise<FeatureCollection | null> =>
  getJsonOptional<FeatureCollection>(`geo/towns/${county6}.json`);

/** 当前区县的村 / 社区边界（未内置则返回 null） */
export const loadVillages = (county6: string): Promise<FeatureCollection | null> =>
  getJsonOptional<FeatureCollection>(`geo/villages/${county6}.json`);

/** 境外聚落点位（按国家按需加载）：{ ISO3 -> FC }，无数据返回 null */
export const loadWorldPlaces = (iso3: string): Promise<FeatureCollection | null> =>
  getJsonOptional<FeatureCollection>(`world-places/${iso3}.json`);

/** 境外主要道路（按国家按需加载）：{ ISO3 -> FC }，无数据返回 null */
export const loadWorldRoads = (iso3: string): Promise<FeatureCollection | null> =>
  getJsonOptional<FeatureCollection>(`world-roads/${iso3}.json`);

/** 世界国家标注锚点（启动时加载，小文件） */
export const loadCountryLabels = (): Promise<CountryLabel[]> => getJson<CountryLabel[]>('world/country-labels.json');

/** 境外一级行政区索引：{ ISO3: 要素数 } */
export const loadAdmin1Index = (): Promise<Record<string, number>> =>
  getJson<Record<string, number>>('world-admin1/index.json');

/** 按国家按需加载境外一级行政区边界；无数据返回 null */
export const loadAdmin1 = (iso3: string): Promise<FeatureCollection | null> =>
  getJsonOptional<FeatureCollection>(`world-admin1/${iso3}.json`).then((fc) => {
    if (fc) registerAdmin1Nodes(iso3, fc);
    return fc;
  });

/** 地域介绍（按节点 key 索引，人工整理） */
export const loadIntros = (): Promise<Record<string, RegionIntro>> =>
  getJson<Record<string, RegionIntro>>('intros.json');

/** 地域介绍英文译文（按节点 key 索引；缺失条目 / 字段回退中文原文） */
export const loadIntrosEn = (): Promise<Record<string, Partial<RegionIntro>>> =>
  getJsonOptional<Record<string, Partial<RegionIntro>>>('intros.en.json').then((v) => v ?? {});

/** 省级下级边界（地市，或直辖市的区县）；无数据返回 null */
export const loadPrefGeo = (file: string): Promise<FeatureCollection | null> =>
  getJsonOptional<FeatureCollection>(`geo/prefectures/${file}.json`);

/** 地市下级边界（区县）；无数据返回 null */
export const loadCountyGeo = (file: string): Promise<FeatureCollection | null> =>
  getJsonOptional<FeatureCollection>(`geo/counties/${file}.json`);
