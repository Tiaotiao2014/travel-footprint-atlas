#!/usr/bin/env node
/**
 * 行迹 · Travel Footprint Atlas — 数据构建脚本
 *
 * 生成 public/data 下的全部静态数据：
 *   1. regions/   中国五级行政区划目录（省 / 地市 / 区县 / 乡镇街道 / 村社区），按需分片
 *   2. geo/       世界国家边界 + 中国省 / 地市 / 区县边界（简化、WGS-84）
 *   3. world/     国家清单（中英文名、洲别、国旗）
 *   4. search-index.json  国家 / 省 / 市 / 区县 的拼音检索索引
 *
 * 数据来源：
 *   - 行政区划五级代码：npm china-division（国家统计局 2023 统计用区划代码）WTFPL
 *   - 中国各级边界：DataV.GeoAtlas（高德，GCJ-02，脚本转换为 WGS-84 并抽稀）
 *   - 世界国家边界：world-atlas（Natural Earth 10m，由 prepare-world-detail 重写为 10m 细化版）ISC
 *   - 国家名称：world-countries（ODbL）
 *   - 境外水系 / 道路 / 聚落：Natural Earth 10m（见 scripts/prepare-world-detail.mjs，脚本末尾自动调用）
 *
 * 用法：
 *   npm run prepare-data                 # 自动下载缺失的 DataV 文件并缓存到 .cache/datav
 *   DATAV_CACHE=D:/some/dir npm run prepare-data
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';
import { pinyin } from 'pinyin-pro';
import { execFileSync } from 'node:child_process';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'public', 'data');
const DATAV_CACHE = process.env.DATAV_CACHE || path.join(ROOT, '.cache', 'datav');
const require = createRequire(import.meta.url);

const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJSON = (p, obj) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, typeof obj === 'string' ? obj : JSON.stringify(obj));
};

/* ------------------------------------------------------------------ */
/* 1. 坐标转换：GCJ-02 → WGS-84（DataV 边界与中心点）                    */
/* ------------------------------------------------------------------ */
const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;
const outOfChina = (lng, lat) => lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
function transformLat(x, y) {
  let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  r += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  r += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  return r;
}
function transformLng(x, y) {
  let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  r += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  r += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  return r;
}
function gcj02ToWgs84(lng, lat) {
  if (outOfChina(lng, lat)) return [lng, lat];
  let dLat = transformLat(lng - 105, lat - 35);
  let dLng = transformLng(lng - 105, lat - 35);
  const radLat = (lat / 180) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return [lng - dLng, lat - dLat];
}
const r4 = (n) => Math.round(n * 10000) / 10000;

/* ------------------------------------------------------------------ */
/* 2. 几何抽稀（Douglas-Peucker）                                        */
/* ------------------------------------------------------------------ */
function sqSegDist(p, a, b) {
  let x = a[0];
  let y = a[1];
  const dx = b[0] - x;
  const dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b[0];
      y = b[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  const ex = p[0] - x;
  const ey = p[1] - y;
  return ex * ex + ey * ey;
}
function douglasPeucker(pts, tol) {
  const n = pts.length;
  if (n < 3) return pts;
  const sq = tol * tol;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxD = 0;
    let idx = -1;
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > sq && idx > 0) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
function ringArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n - 1; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(s / 2);
}
function cleanRing(ring, geomCfg) {
  const { tol, minArea } = geomCfg;
  const pts = ring.map(([lng, lat]) => gcj02ToWgs84(lng, lat));
  if (pts.length < 4) return null;
  if (ringArea(pts) < minArea) return null;
  const simp = douglasPeucker(pts, tol);
  if (simp.length < 4) return null;
  return simp.map(([lng, lat]) => [r4(lng), r4(lat)]);
}
function cleanGeometry(geom, geomCfg) {
  if (!geom) return null;
  if (geom.type === 'Polygon') {
    const rings = geom.coordinates.map((r) => cleanRing(r, geomCfg)).filter(Boolean);
    return rings.length ? { type: 'Polygon', coordinates: rings } : null;
  }
  if (geom.type === 'MultiPolygon') {
    const polys = geom.coordinates
      .map((poly) => poly.map((r) => cleanRing(r, geomCfg)).filter(Boolean))
      .filter((p) => p.length);
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return geom; // 线、点原样保留（九段线等）
}
function cleanLine(geom) {
  const conv = (line) => line.map(([lng, lat]) => gcj02ToWgs84(lng, lat)).map(([lng, lat]) => [r4(lng), r4(lat)]);
  if (!geom) return null;
  if (geom.type === 'LineString') return { type: 'LineString', coordinates: conv(geom.coordinates) };
  if (geom.type === 'MultiLineString') return { type: 'MultiLineString', coordinates: geom.coordinates.map(conv) };
  return geom;
}

/* ------------------------------------------------------------------ */
/* 3. DataV 原始文件读取 / 下载                                          */
/* ------------------------------------------------------------------ */
async function fetchText(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (r.ok) return await r.text();
    } catch {
      /* retry */
    }
  }
  return null;
}
async function ensureDatav(rel, url) {
  const p = path.join(DATAV_CACHE, rel);
  if (fs.existsSync(p)) return readJSON(p);
  console.log('  ↓ DataV', rel);
  const text = await fetchText(url);
  if (!text) throw new Error('DataV download failed: ' + url);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  return JSON.parse(text);
}
function datavRoot() {
  const a = path.join(DATAV_CACHE, '100000_full.json');
  const b = path.join(DATAV_CACHE, 'prov.json');
  if (fs.existsSync(a)) return readJSON(a);
  if (fs.existsSync(b)) return readJSON(b);
  return null;
}

/* ------------------------------------------------------------------ */
/* 4. 读取 china-division（五级区划）                                    */
/* ------------------------------------------------------------------ */
const cdDir = path.join(path.dirname(require.resolve('china-division/package.json')), 'dist');
const cd = (f) => readJSON(path.join(cdDir, f));
const provincesRaw = cd('provinces.json'); // 31 省级
const citiesRaw = cd('cities.json'); // 342 地级（含直辖市"市辖区"）
const areasRaw = cd('areas.json'); // 2978 县级
const streetsRaw = cd('streets.json'); // 41352 乡级
const villagesRaw = cd('villages.json'); // 620573 村级
const hkmtRaw = cd('HK-MO-TW.json');

const MUNI = new Set(['11', '12', '31', '50']);
const byProv = (arr, f) => {
  const m = new Map();
  for (const x of arr) {
    const k = x[f];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
};
const citiesByProv = byProv(citiesRaw, 'provinceCode');
const areasByCity = byProv(areasRaw, 'cityCode');
const streetsByArea = byProv(streetsRaw, 'areaCode');
const villagesByStreet = byProv(villagesRaw, 'streetCode');

// 特殊结构识别
const collapsedCities = new Set(); // 不设区的地级市（东莞、中山、儋州、嘉峪关）：市直接管乡镇
for (const city of citiesRaw) {
  const as = areasByCity.get(city.code) || [];
  if (as.length === 1 && as[0].code === city.code + '00') collapsedCities.add(city.code);
}
const bucketCities = new Set(); // 省直辖县级行政区划 / 自治区直辖县级行政区划
for (const city of citiesRaw) if (/直辖县级行政区划/.test(city.name)) bucketCities.add(city.code);

/* ------------------------------------------------------------------ */
/* 5. DataV 边界数据：省级 / 地市 / 区县                                 */
/* ------------------------------------------------------------------ */
console.log('· 处理 DataV 边界数据…');
const datavProvinces = datavRoot();
if (!datavProvinces) throw new Error('缺少 DataV 100000_full.json，请先运行一次下载或设置 DATAV_CACHE');

// 全国省级边界（含九段线与港澳台）
const provinceFeatures = [];
const centerByAdcode = new Map(); // 6 位 adcode → WGS-84 [lng, lat]
for (const f of datavProvinces.features) {
  const p = f.properties;
  const ad = String(p.adcode);
  if (p.center) centerByAdcode.set(ad, gcj02ToWgs84(p.center[0], p.center[1]).map(r4));
  if (!/^\d{6}$/.test(ad)) {
    // 九段线等附属要素：原样保留，不参与打卡
    provinceFeatures.push({ type: 'Feature', properties: { adcode: ad, name: p.name || '' }, geometry: cleanLine(f.geometry) });
    continue;
  }
  const geom = cleanGeometry(f.geometry, { tol: 0.002, minArea: 0.0004 });
  provinceFeatures.push({
    type: 'Feature',
    properties: { k: 'p:' + ad.slice(0, 2), adcode: ad, name: p.name, c: p.center ? centerByAdcode.get(ad) : undefined },
    geometry: geom,
  });
}
writeJSON(path.join(OUT, 'geo', 'china-provinces.json'), { type: 'FeatureCollection', features: provinceFeatures });

// 地市 / 区县边界
const geoPrefecturesDir = path.join(OUT, 'geo', 'prefectures');
const geoCountiesDir = path.join(OUT, 'geo', 'counties');
fs.mkdirSync(geoPrefecturesDir, { recursive: true });
fs.mkdirSync(geoCountiesDir, { recursive: true });

const areaCodeSet = new Set(areasRaw.map((a) => a.code));
const cityCodeSet = new Set(citiesRaw.map((c) => c.code));
// DataV 要素 → 目录节点 key
function keyForFeature(p) {
  const d = String(p.adcode);
  if (!/^\d{6}$/.test(d)) return null;
  if (d.endsWith('00')) {
    const c4 = d.slice(0, 4);
    if (cityCodeSet.has(c4)) return 'm:' + c4;
    return null;
  }
  if (areaCodeSet.has(d)) return 'a:' + d;
  if (cityCodeSet.has(d.slice(0, 4)) && d.endsWith('00')) return 'm:' + d.slice(0, 4);
  return null;
}

let prefectureFiles = 0;
let countyFiles = 0;
let prefFeatures = 0;
let countyFeatures = 0;

async function processPrefectureFile(prov6) {
  let src;
  try {
    src = await ensureDatav(`city/${prov6}.json`, `https://geo.datav.aliyun.com/areas_v3/bound/${prov6}_full.json`);
  } catch {
    return; // 台湾等无下级边界
  }
  const feats = [];
  for (const f of src.features) {
    const p = f.properties;
    const ad = String(p.adcode);
    if (p.center) centerByAdcode.set(ad, gcj02ToWgs84(p.center[0], p.center[1]).map(r4));
    const k = keyForFeature(p);
    const geom = cleanGeometry(f.geometry, { tol: 0.0015, minArea: 0.00015 });
    if (!geom) continue;
    const props = { adcode: ad, name: p.name };
    if (k) {
      props.k = k;
      if (p.center) props.c = centerByAdcode.get(ad);
    }
    feats.push({ type: 'Feature', properties: props, geometry: geom });
    prefFeatures++;
  }
  writeJSON(path.join(geoPrefecturesDir, `${prov6}.json`), { type: 'FeatureCollection', features: feats });
  prefectureFiles++;
}

async function processCountyFile(city6) {
  let src;
  try {
    src = await ensureDatav(`county/${city6}.json`, `https://geo.datav.aliyun.com/areas_v3/bound/${city6}_full.json`);
  } catch {
    return; // 不设区的地级市等
  }
  const feats = [];
  for (const f of src.features) {
    const p = f.properties;
    const ad = String(p.adcode);
    if (p.center) centerByAdcode.set(ad, gcj02ToWgs84(p.center[0], p.center[1]).map(r4));
    const k = keyForFeature(p);
    const geom = cleanGeometry(f.geometry, { tol: 0.0015, minArea: 0.00008 });
    if (!geom) continue;
    const props = { adcode: ad, name: p.name };
    if (k) {
      props.k = k;
      if (p.centroid) props.c = gcj02ToWgs84(p.centroid[0], p.centroid[1]).map(r4);
      else if (p.center) props.c = centerByAdcode.get(ad);
    }
    feats.push({ type: 'Feature', properties: props, geometry: geom });
    countyFeatures++;
  }
  writeJSON(path.join(geoCountiesDir, `${city6}.json`), { type: 'FeatureCollection', features: feats });
  countyFiles++;
}

const prov6List = [...new Set([...provinceFeatures.map((f) => String(f.properties.adcode)).filter((d) => /^\d{6}$/.test(d))])];
for (const prov6 of prov6List) {
  if (prov6 === '710000') continue; // 台湾无下级边界数据
  await processPrefectureFile(prov6);
}
// 需要拉取区县边界的地市：DataV 省级文件里 level==='city' 且确实有下级区县的地市
const city6Set = new Set();
for (const prov6 of prov6List) {
  if (prov6 === '710000') continue;
  const fp = path.join(DATAV_CACHE, 'city', `${prov6}.json`);
  if (!fs.existsSync(fp)) continue;
  try {
    const j = readJSON(fp);
    for (const cf of j.features) {
      const p = cf.properties;
      const cad = String(p.adcode);
      if (p.level !== 'city' || !/^\d{6}$/.test(cad)) continue;
      const c4 = cad.slice(0, 4);
      if (bucketCities.has(c4) || collapsedCities.has(c4)) continue; // 省直辖县 / 不设区地市：无区县边界
      city6Set.add(cad);
    }
  } catch {
    /* ignore */
  }
}
await pool([...city6Set], async (city6) => processCountyFile(city6), 6);
console.log(`  省级边界 ${provinceFeatures.length} 要素 · 地市文件 ${prefectureFiles} · 区县文件 ${countyFiles}`);

const centerOf = (adcode6) => centerByAdcode.get(String(adcode6)) || null;

/* ------------------------------------------------------------------ */
/* 6. 构建目录树 + 分片                                                  */
/* ------------------------------------------------------------------ */
console.log('· 构建五级目录树…');
const chunksDir = path.join(OUT, 'regions', 'chunks');
fs.mkdirSync(chunksDir, { recursive: true });

const pad = (n, w) => String(n).padStart(w, '0');
function packStreets(areaCode) {
  const streets = streetsByArea.get(areaCode) || [];
  return streets.map((s) => {
    const vs = villagesByStreet.get(s.code) || [];
    return [s.code.slice(6), s.name, vs.map((v) => [v.code.slice(9), v.name])];
  });
}
function countStreetsVillages(areaCode) {
  const ss = streetsByArea.get(areaCode) || [];
  let v = 0;
  for (const s of ss) v += (villagesByStreet.get(s.code) || []).length;
  return { streets: ss.length, villages: v };
}

const provincesOut = [];
const statsTotals = { countries: 0, provinces: 0, cities: 0, areas: 0, towns: 0, villages: 0 };

// —— 31 个省级（统计局口径）——
for (const p of provincesRaw) {
  const pcode = p.code;
  const pAdcode = pcode + '0000';
  const muni = MUNI.has(pcode);
  // 直辖市：统计局把区县挂在"市辖区"(xx01) / "县"(xx02) 等地市桶下，县级直接挂在省下
  const muniCities = muni ? citiesByProv.get(pcode) || [] : [];
  let pCities = [];
  let pAreas = [];
  let pStreets = 0;
  let pVillages = 0;

  if (muni) {
    const rawAreas = muniCities.flatMap((c) => areasByCity.get(c.code) || []);
    const packed = rawAreas.map((a) => {
      const sc = countStreetsVillages(a.code);
      pStreets += sc.streets;
      pVillages += sc.villages;
      return { k: a.code, n: a.name, c: centerOf(a.code), s: packStreets(a.code) };
    });
    writeJSON(path.join(chunksDir, `${pcode}.json`), { k: pcode, muni: true, areas: packed });
    pAreas = rawAreas;
    pCities = [];
  } else {
    for (const c of citiesByProv.get(pcode) || []) {
      const cAdcode = c.code + '00';
      let streets = 0;
      let villages = 0;
      if (collapsedCities.has(c.code)) {
        // 不设区地级市：乡镇直接挂在市下
        const ac = c.code + '00';
        const sc = countStreetsVillages(ac);
        streets = sc.streets;
        villages = sc.villages;
        writeJSON(path.join(chunksDir, `${c.code}.json`), { k: c.code, n: c.name, direct: true, s: packStreets(ac) });
        pCities.push({ code: c.code, name: c.name, center: centerOf(cAdcode), counts: { areas: 0, streets, villages } });
      } else {
        const rawAreas = areasByCity.get(c.code) || [];
        const packed = rawAreas.map((a) => {
          const sc = countStreetsVillages(a.code);
          streets += sc.streets;
          villages += sc.villages;
          return { k: a.code, n: a.name, c: centerOf(a.code), s: packStreets(a.code) };
        });
        writeJSON(path.join(chunksDir, `${c.code}.json`), { k: c.code, n: c.name, areas: packed });
        pCities.push({ code: c.code, name: c.name, center: centerOf(cAdcode), counts: { areas: rawAreas.length, streets, villages } });
      }
      pAreas = pAreas.concat(areasByCity.get(c.code) || []);
      pStreets += streets;
      pVillages += villages;
    }
  }

  provincesOut.push({
    code: pcode,
    name: p.name,
    center: centerOf(pAdcode),
    muni,
    counts: { cities: pCities.length, areas: pAreas.length, streets: pStreets, villages: pVillages },
  });
  statsTotals.provinces += 1;
  statsTotals.cities += pCities.length;
  statsTotals.areas += pAreas.length;
  statsTotals.towns += 0; // 下面统一计算
  statsTotals.villages += pVillages;
  statsTotals._streets = (statsTotals._streets || 0) + pStreets;
  if (pCities.length) writeJSON(path.join(OUT, 'regions', 'cities', `${pcode}.json`), pCities);
}

// —— 港澳台：使用 china-division 的 HK-MO-TW 结构（两级：地区 → 区/堂区）——
const EXTRA = [
  { code: '81', name: '香港特别行政区', adcode: '810000', data: hkmtRaw['香港特别行政区'] },
  { code: '82', name: '澳门特别行政区', adcode: '820000', data: hkmtRaw['澳门特别行政区'] },
  { code: '71', name: '台湾省', adcode: '710000', data: hkmtRaw['台湾省'] },
];
for (const ex of EXTRA) {
  const cities = [];
  let areaCount = 0;
  Object.entries(ex.data).forEach(([regionName, districts], ci) => {
    const ccode = ex.code + pad(ci + 1, 2);
    const packed = districts.map((dn, di) => ({ k: ccode + pad(di + 1, 2), n: dn, c: null }));
    writeJSON(path.join(chunksDir, `${ccode}.json`), { k: ccode, areas: packed });
    cities.push({ code: ccode, name: regionName, center: null, counts: { areas: districts.length, streets: 0, villages: 0 } });
    areaCount += districts.length;
  });
  writeJSON(path.join(OUT, 'regions', 'cities', `${ex.code}.json`), cities);
  provincesOut.push({
    code: ex.code,
    name: ex.name,
    center: centerOf(ex.adcode),
    muni: false,
    synthetic: true,
    counts: { cities: cities.length, areas: areaCount, streets: 0, villages: 0 },
  });
  statsTotals.provinces += 1;
  statsTotals.cities += cities.length;
  statsTotals.areas += areaCount;
}

// 统计口径（按树计算）
statsTotals.towns = streetsRaw.length;
statsTotals.villages = villagesRaw.length;
statsTotals.areas = provincesOut.reduce((s, p) => s + p.counts.areas, 0);
statsTotals.cities = provincesOut.reduce((s, p) => s + p.counts.cities, 0);
delete statsTotals._streets;

writeJSON(
  path.join(OUT, 'regions', 'provinces.json'),
  provincesOut.map((p) => ({ ...p, code: p.code, name: p.name }))
);
console.log(`  省级 ${statsTotals.provinces} · 地市节点 ${statsTotals.cities} · 区县节点 ${statsTotals.areas} · 乡镇 ${statsTotals.towns} · 村 ${statsTotals.villages}`);

/* ------------------------------------------------------------------ */
/* 7. 世界国家清单与边界                                                  */
/* ------------------------------------------------------------------ */
console.log('· 构建世界国家数据…');
const REGION_ZH = { Africa: '非洲', Americas: '美洲', Asia: '亚洲', Europe: '欧洲', Oceania: '大洋洲', Antarctic: '南极洲' };
function continentOf(c) {
  if (c.region === 'Americas') return /South/i.test(c.subregion || '') ? '南美洲' : '北美洲';
  return REGION_ZH[c.region] || '其他';
}
const wc = readJSON(path.join(path.dirname(require.resolve('world-countries/package.json')), 'countries.json'));
const byCcn3 = new Map();
const byEnLower = new Map();
const worldList = [];
// 台港澳在中国地图语境下不是国家：从"国家"清单中剔除，边界并入中国要素；
// 其下级目录（省/区）由国家统计局口径与 HK-MO-TW 数据提供。
const CN_PARTS_MERGE = new Set(['TWN', 'HKG', 'MAC']);
for (const c of wc) {
  const zh = (c.translations && c.translations.zho && c.translations.zho.common) || c.name.common;
  const entry = {
    iso3: c.cca3,
    ccn3: String(c.ccn3 || ''),
    zh,
    en: c.name.common,
    continent: continentOf(c),
    flag: c.flag || '',
  };
  if (c.ccn3) byCcn3.set(String(c.ccn3), entry);
  byEnLower.set(c.name.common.toLowerCase(), entry);
  if (CN_PARTS_MERGE.has(c.cca3)) continue; // 只用于边界合并，不进国家清单
  worldList.push(entry);
}
worldList.sort((a, b) => a.continent.localeCompare(b.continent, 'zh') || a.zh.localeCompare(b.zh, 'zh'));
const CONTINENT_ORDER = ['亚洲', '欧洲', '非洲', '北美洲', '南美洲', '大洋洲', '南极洲', '其他'];
worldList.sort((a, b) => {
  const d = CONTINENT_ORDER.indexOf(a.continent) - CONTINENT_ORDER.indexOf(b.continent);
  return d !== 0 ? d : a.zh.localeCompare(b.zh, 'zh');
});
writeJSON(path.join(OUT, 'world', 'countries.json'), worldList);

const topo = readJSON(path.join(path.dirname(require.resolve('world-atlas/package.json')), 'countries-110m.json'));
const worldGeo = feature(topo, topo.objects.countries);
// -99 等无数字代码的要素，按英文名兜底映射
const NAME_FIX = {
  kosovo: { iso3: 'XKX', zh: '科索沃', continent: '欧洲' },
  'n. cyprus': { iso3: 'CYN', zh: '北塞浦路斯', continent: '亚洲' },
  somaliland: { iso3: 'SOL', zh: '索马里兰', continent: '非洲' },
};
const worldFeatures = [];
const roundCoords = (c) => (typeof c[0] === 'number' ? [r4(c[0]), r4(c[1])] : c.map(roundCoords));
const mergedIntoChina = [];
for (const f of worldGeo.features) {
  const id = String(f.id ?? '');
  let meta = byCcn3.get(id);
  if (!meta) {
    const fix = NAME_FIX[(f.properties.name || '').toLowerCase()];
    if (fix) meta = { ...fix, en: f.properties.name };
    else meta = byEnLower.get((f.properties.name || '').toLowerCase());
  }
  if (!meta) {
    console.warn('  ! 未匹配国家要素:', id, f.properties.name);
    continue;
  }
  if (CN_PARTS_MERGE.has(meta.iso3)) {
    mergedIntoChina.push(f.geometry);
    continue;
  }
  worldFeatures.push({
    type: 'Feature',
    properties: { k: 'c:' + meta.iso3, iso3: meta.iso3, ccn3: String(meta.ccn3 || id), zh: meta.zh, en: meta.en, continent: meta.continent },
    geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
  });
}
// 把台湾、香港、澳门的边界并入中国要素，保证世界视图下中国轮廓完整
const chinaFeature = worldFeatures.find((f) => f.properties.iso3 === 'CHN');
if (chinaFeature && mergedIntoChina.length) {
  if (chinaFeature.geometry.type === 'Polygon') chinaFeature.geometry = { type: 'MultiPolygon', coordinates: [chinaFeature.geometry.coordinates] };
  for (const g of mergedIntoChina) {
    if (g.type === 'Polygon') chinaFeature.geometry.coordinates.push(g.coordinates.map((r) => roundCoords(r)));
    else if (g.type === 'MultiPolygon') for (const p of g.coordinates) chinaFeature.geometry.coordinates.push(p.map((r) => roundCoords(r)));
  }
}
writeJSON(path.join(OUT, 'geo', 'world.json'), { type: 'FeatureCollection', features: worldFeatures });
statsTotals.countries = worldList.length;
console.log(`  国家 ${worldList.length} · 边界要素 ${worldFeatures.length}`);
// 注：世界边界、水系、道路与聚落由 scripts/prepare-world-detail.mjs 统一重写为 Natural Earth 10m 细化版

/* ------------------------------------------------------------------ */
/* 8. 检索索引（国家 / 省 / 地市 / 区县，带拼音）                          */
/* ------------------------------------------------------------------ */
console.log('· 生成检索索引…');
function pyOf(text) {
  if (!text) return '';
  const full = pinyin(text, { toneType: 'none', type: 'array', nonZh: 'removed' }).join('');
  const ini = pinyin(text, { pattern: 'first', toneType: 'none', type: 'array', nonZh: 'removed' }).join('');
  return (full + ' ' + ini).toLowerCase();
}
// 搜索权重：同分时优先直辖市 / 省会 / 计划单列市及经济大市，避免"xihu"把本溪溪湖区排在杭州西湖区前面
const MAJOR_CITIES = new Set([
  '1101','1201','3101','5001','5002', // 直辖市
  '1301','1401','1501','2101','2102','2201','2301','3201','3205','3301','3302','3401','3501','3502','3601',
  '3701','3702','4101','4201','4301','4401','4403','4419','4501','4601','5101','5201','5301','5401',
  '6101','6201','6301','6401','6501', // 省会 / 计划单列 / 苏州 / 东莞
]);
const areaWeight = (code6) => (MUNI.has(code6.slice(0, 2)) || MAJOR_CITIES.has(code6.slice(0, 4)) ? 3 : 1);
const cityWeight = (code4) => (MAJOR_CITIES.has(code4) ? 3 : 2);
const searchIndex = [];
for (const c of worldList) searchIndex.push({ k: 'c:' + c.iso3, n: c.zh, p: c.continent, py: (pyOf(c.zh) + ' ' + c.en.toLowerCase()).trim(), continent: c.continent, w: 2 });
const provNameByCode = new Map(provincesOut.map((p) => [p.code, p.name]));
searchIndex.push(...provincesOut.map((p) => ({ k: 'p:' + p.code, n: p.name, p: '中国', py: pyOf(p.name), w: 5 })));
for (const p of provincesOut) {
  const cfile = path.join(OUT, 'regions', 'cities', `${p.code}.json`);
  const cities = fs.existsSync(cfile) ? readJSON(cfile) : [];
  for (const c of cities) {
    searchIndex.push({ k: 'm:' + c.code, n: c.name, p: p.name, py: pyOf(c.name), w: cityWeight(c.code) });
    const chunk = readJSON(path.join(chunksDir, `${c.code}.json`));
    for (const a of chunk.areas || []) {
      searchIndex.push({ k: 'a:' + a.k, n: a.n, p: p.muni ? p.name : `${p.name} ${c.name}`, py: pyOf(a.n), w: areaWeight(a.k) });
    }
  }
  if (p.muni) {
    const chunk = readJSON(path.join(chunksDir, `${p.code}.json`));
    for (const a of chunk.areas || []) searchIndex.push({ k: 'a:' + a.k, n: a.n, p: p.name, py: pyOf(a.n), w: areaWeight(a.k) });
  }
}
writeJSON(path.join(OUT, 'search-index.json'), searchIndex);
console.log(`  索引条目 ${searchIndex.length}`);

/* ------------------------------------------------------------------ */
/* 8.5 地图细节：注记中心点 + 水系（Natural Earth 50m）                    */
/* ------------------------------------------------------------------ */
console.log('· 生成地图细节数据（中心点 / 水系）…');

// 注记中心点：省 / 地市 / 区县（来自 DataV 中心点，已转 WGS-84），供地图注记层使用
const centers = {};
for (const [ad, c] of centerByAdcode) {
  if (!/^\d{6}$/.test(ad)) continue;
  if (ad.endsWith('0000')) centers['p:' + ad.slice(0, 2)] = c;
  else if (ad.endsWith('00')) centers['m:' + ad.slice(0, 4)] = c;
  else centers['a:' + ad] = c;
}
writeJSON(path.join(OUT, 'regions', 'centers.json'), centers);
console.log(`  注记中心点 ${Object.keys(centers).length}`);

// 水系：Natural Earth 50m 河流 / 湖泊，保留主干、简化坐标、压缩属性
const neDir = path.join(DATAV_CACHE, 'ne');
async function ensureNe(file) {
  const p = path.join(neDir, file);
  if (fs.existsSync(p)) return readJSON(p);
  console.log('  ↓ Natural Earth', file);
  const text = await fetchText('https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/' + file);
  if (!text) throw new Error('Natural Earth download failed: ' + file);
  fs.mkdirSync(neDir, { recursive: true });
  fs.writeFileSync(p, text);
  return JSON.parse(text);
}
const r2 = (n) => Math.round(n * 100) / 100;
const dedupePts = (pts) => {
  const out = [];
  for (const c of pts) {
    const x = r2(c[0]);
    const y = r2(c[1]);
    const last = out[out.length - 1];
    if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
  }
  return out;
};
const neRivers = await ensureNe('ne_50m_rivers_lake_centerlines.geojson');
const neLakes = await ensureNe('ne_50m_lakes.geojson');

const riverFeatures = [];
for (const f of neRivers.features) {
  const rank = Number(f.properties?.scalerank ?? 9);
  if (rank > 5) continue; // 大江大河 + 主要支流
  const g = f.geometry;
  if (!g) continue;
  if (g.type === 'LineString') {
    const coords = dedupePts(g.coordinates);
    if (coords.length < 2) continue;
    riverFeatures.push({ type: 'Feature', properties: { n: f.properties?.name || '', r: rank }, geometry: { type: 'LineString', coordinates: coords } });
  } else if (g.type === 'MultiLineString') {
    const lines = g.coordinates.map(dedupePts).filter((c) => c.length >= 2);
    if (!lines.length) continue;
    riverFeatures.push({ type: 'Feature', properties: { n: f.properties?.name || '', r: rank }, geometry: { type: 'MultiLineString', coordinates: lines } });
  }
}
const lakeFeatures = [];
for (const f of neLakes.features) {
  const rank = Number(f.properties?.scalerank ?? 9);
  if (rank > 4) continue; // 主要湖泊
  const g = f.geometry;
  if (!g) continue;
  if (g.type === 'Polygon') {
    const rings = g.coordinates.map((ring) => dedupePts(ring)).filter((r) => r.length >= 4);
    if (!rings.length) continue;
    lakeFeatures.push({ type: 'Feature', properties: { n: f.properties?.name || '', r: rank }, geometry: { type: 'Polygon', coordinates: rings } });
  } else if (g.type === 'MultiPolygon') {
    const polys = g.coordinates.map((poly) => poly.map(dedupePts).filter((r) => r.length >= 4)).filter((p) => p.length);
    if (!polys.length) continue;
    lakeFeatures.push({ type: 'Feature', properties: { n: f.properties?.name || '', r: rank }, geometry: { type: 'MultiPolygon', coordinates: polys } });
  }
}
writeJSON(path.join(OUT, 'geo', 'water.json'), {
  rivers: { type: 'FeatureCollection', features: riverFeatures },
  lakes: { type: 'FeatureCollection', features: lakeFeatures },
});
console.log(`  水系：河流 ${riverFeatures.length} 条 · 湖泊 ${lakeFeatures.length} 个`);

/* ------------------------------------------------------------------ */
/* 9. meta                                                              */
/* ------------------------------------------------------------------ */
writeJSON(path.join(OUT, 'meta.json'), {
  version: 1,
  generatedAt: new Date().toISOString(),
  sources: {
    divisions: 'china-division@2.7.0 (国家统计局 2023 统计用区划代码)',
    boundaries: 'DataV.GeoAtlas (GCJ-02 → WGS-84, simplified)',
    world: 'world-atlas 110m (Natural Earth) + world-countries',
    water: 'Natural Earth 50m rivers / lakes (jsDelivr, simplified)',
    pois: 'public/data/pois.json — 72 处地标 / 名胜（人工整理，WGS-84 近似坐标）',
    terrain: 'AWS Terrain Tiles (terrarium) — 运行时在线加载，纸面 / 离线模式跳过',
    intros: 'public/data/intros.json — 104 处地域介绍（人工整理：地理 / 历史 / 资源 / 人文）',
    worldAdmin1: 'Natural Earth 10m Admin-1 states/provinces — 229 国 4,413 个境外一级行政区（简化，按国拆分）',
    subcounty: 'map.ruiduobao.com 乡镇边界 + 村级点位 — 杭州 11 区县 163 乡镇、2,442 村/社区（村界为村点生成的 Voronoi 示意界）',
  },
  totals: statsTotals,
  special: {
    municipalities: [...MUNI],
    bucketCities: [...bucketCities],
    collapsedCities: [...collapsedCities],
    syntheticProvinces: ['71', '81', '82'],
  },
  geo: {
    prefectureFiles,
    countyFiles,
    prefectureFeatures: prefFeatures,
    countyFeatures,
  },
});

const sizeOf = (dir) => {
  let s = 0;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    s += f.isDirectory() ? sizeOf(p) : fs.statSync(p).size;
  }
  return s;
};
console.log(`✔ 数据生成完成 → public/data (${(sizeOf(OUT) / 1e6).toFixed(1)} MB)`);

/* ------------------------------------------------------------------ */
async function pool(items, fn, n) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length || 1) }, async () => {
      while (i < items.length) {
        const k = items[i++];
        await fn(k);
      }
    })
  );
}

// 境外细化数据（10m 世界边界 / 水系 / 道路 / 聚落 / 国家标注）
execFileSync(process.execPath, [path.join(__dirname, 'prepare-world-detail.mjs')], { stdio: 'inherit' });
