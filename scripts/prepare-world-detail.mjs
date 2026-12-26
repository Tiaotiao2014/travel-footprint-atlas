/**
 * 境外地图细节数据管线（Natural Earth 公有领域数据，WGS-84）。
 * 输出：
 *   public/data/geo/world.json            10m 国家边界（world-atlas countries-10m）
 *   public/data/geo/water.json            10m 河流 / 湖泊（名称 + 等级，按需简化）
 *   public/data/geo/roads.json            10m 道路（主要公路，简化）
 *   public/data/world-places/{ISO3}.json  10m 聚落点位（中英文名、等级、人口）
 *   public/data/world/country-labels.json 国家标注锚点（首都 / 最大聚落）
 *   public/data/meta.json                 更新数据来源说明
 *
 * 缓存：.cache/ne10（缺失时自动下载）
 */
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import shapefile from 'shapefile';
import { feature } from 'topojson-client';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'public', 'data');
const CACHE = path.join(ROOT, '.cache', 'ne10');
fs.mkdirSync(CACHE, { recursive: true });

const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJSON = (p, o) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(o));
};
const clean = (s) => (s == null ? '' : String(s).replace(/\u0000/g, '').trim());
const r3 = (n) => Math.round(n * 1000) / 1000;
const r4 = (n) => Math.round(n * 10000) / 10000;

async function fetchTo(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return;
  console.log('  ↓', url);
  const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error(`download failed ${r.status}: ${url}`);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

/* ------------------------------ 几何简化 ------------------------------ */
function sqSegDist(p, a, b) {
  let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = b[0]; y = b[1]; } else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x; dy = p[1] - y;
  return dx * dx + dy * dy;
}
function dp(pts, tol) {
  const n = pts.length;
  if (n < 3) return pts;
  const sq = tol * tol;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const st = [[0, n - 1]];
  while (st.length) {
    const [f, l] = st.pop();
    let md = 0, mi = -1;
    for (let i = f + 1; i < l; i++) {
      const d = sqSegDist(pts[i], pts[f], pts[l]);
      if (d > md) { md = d; mi = i; }
    }
    if (md > sq && mi > 0) { keep[mi] = 1; st.push([f, mi], [mi, l]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function ringArea(r) {
  let s = 0;
  for (let i = 0, n = r.length; i < n - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return Math.abs(s / 2);
}
function geomLine(coords, tol, dec = 3) {
  const round = dec === 4 ? r4 : r3;
  const out = [];
  for (const c of coords) {
    const p = [round(c[0]), round(c[1])];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  if (out.length < 2) return null;
  return dp(out, tol);
}
function simpLines(g, tol) {
  if (!g) return null;
  if (g.type === 'LineString') {
    const c = geomLine(g.coordinates, tol);
    return c && c.length >= 2 ? { type: 'LineString', coordinates: c } : null;
  }
  if (g.type === 'MultiLineString') {
    const lines = g.coordinates.map((c) => geomLine(c, tol)).filter((c) => c && c.length >= 2);
    return lines.length ? { type: 'MultiLineString', coordinates: lines } : null;
  }
  return null;
}
function simpRing(r, tol, minArea, dec = 3) {
  if (!r || r.length < 4 || ringArea(r) < minArea) return null;
  const round = dec === 4 ? r4 : r3;
  let p = dp(r, tol).map((c) => [round(c[0]), round(c[1])]);
  p = p.filter((c, i) => i === 0 || c[0] !== p[i - 1][0] || c[1] !== p[i - 1][1]);
  if (p.length < 4) return null;
  if (p[0][0] !== p[p.length - 1][0] || p[0][1] !== p[p.length - 1][1]) p.push(p[0]);
  return p;
}
function simpPolys(g, tol, minArea) {
  if (!g) return null;
  if (g.type === 'Polygon') {
    const rings = g.coordinates.map((r) => simpRing(r, tol, minArea)).filter(Boolean);
    return rings.length ? { type: 'Polygon', coordinates: rings } : null;
  }
  if (g.type === 'MultiPolygon') {
    const polys = g.coordinates.map((poly) => poly.map((r) => simpRing(r, tol, minArea)).filter(Boolean)).filter((p) => p.length);
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return null;
}

function safePoly(g, tol, minArea, dec = 4) {
  if (!g) return null;
  if (g.type === 'Polygon') {
    const rings = g.coordinates.map((r) => simpRing(r, tol, minArea, dec)).filter(Boolean);
    return rings.length ? { type: 'Polygon', coordinates: rings } : null;
  }
  if (g.type === 'MultiPolygon') {
    const polys = g.coordinates.map((poly) => poly.map((r) => simpRing(r, tol, minArea, dec)).filter(Boolean)).filter((x) => x.length);
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return null;
}
function bboxOfGeom(g) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      if (c[0] < w) w = c[0];
      if (c[0] > e) e = c[0];
      if (c[1] < s) s = c[1];
      if (c[1] > n) n = c[1];
      return;
    }
    for (const x of c) walk(x);
  };
  walk(g.coordinates);
  return [w, s, e, n];
}
function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function pointInPolygon(x, y, geom) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  for (const poly of polys) {
    if (!poly.length) continue;
    if (!pointInRing(x, y, poly[0])) continue;
    let hole = false;
    for (let i = 1; i < poly.length; i++) if (pointInRing(x, y, poly[i])) { hole = true; break; }
    if (!hole) return true;
  }
  return false;
}
function midPointOfLine(g) {
  const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
  let best = null, bestLen = -1;
  for (const line of lines) {
    if (!line || line.length < 2) continue;
    const a = line[0], b = line[line.length - 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > bestLen) { bestLen = len; best = line; }
  }
  if (!best) return null;
  let total = 0;
  for (let i = 1; i < best.length; i++) total += Math.hypot(best[i][0] - best[i - 1][0], best[i][1] - best[i - 1][1]);
  let acc = 0;
  for (let i = 1; i < best.length; i++) {
    const seg = Math.hypot(best[i][0] - best[i - 1][0], best[i][1] - best[i - 1][1]);
    if (acc + seg >= total / 2 && seg > 0) {
      const t = (total / 2 - acc) / seg;
      return [best[i - 1][0] + (best[i][0] - best[i - 1][0]) * t, best[i - 1][1] + (best[i][1] - best[i - 1][1]) * t];
    }
    acc += seg;
  }
  return best[0];
}

let worldIndex = [];

/* ==================================================================== */
/* 1. 世界国家边界：world-atlas 10m（保留世界地图层级与 fine 细节）      */
/* ==================================================================== */
{
  const topoPath = path.join(ROOT, 'node_modules', 'world-atlas', 'countries-10m.json');
  const topo = readJSON(topoPath);
  const wg = feature(topo, topo.objects.countries);
  const worldList = readJSON(path.join(DATA, 'world', 'countries.json'));
  const byCcn3 = new Map();
  const byEnLower = new Map();
  for (const c of worldList) {
    if (c.ccn3) byCcn3.set(String(c.ccn3), c);
    byEnLower.set(String(c.en).toLowerCase(), c);
  }
  const NAME_FIX = {
    kosovo: { iso3: 'XKX', zh: '科索沃', continent: '欧洲' },
    'n. cyprus': { iso3: 'CYN', zh: '北塞浦路斯', continent: '亚洲' },
    somaliland: { iso3: 'SOL', zh: '索马里兰', continent: '非洲' },
  };
  const CN_PARTS_MERGE = new Set(['TWN', 'HKG', 'MAC']);
  const roundCoords = (c) => (typeof c[0] === 'number' ? [r4(c[0]), r4(c[1])] : c.map(roundCoords));
  const WORLD_TOL = 0.0018;
  const featuresOut = [];
  const merged = [];
  let skipped = 0;
  for (const f of wg.features) {
    const id = String(f.id ?? '');
    const name = f.properties?.name || '';
    let meta = byCcn3.get(id);
    if (!meta) meta = NAME_FIX[name.toLowerCase()];
    if (!meta) meta = byEnLower.get(name.toLowerCase());
    if (!meta) {
      skipped++;
      continue;
    }
    const geom = safePoly(f.geometry, WORLD_TOL, 0, 4) || { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) };
    if (CN_PARTS_MERGE.has(meta.iso3)) {
      merged.push(geom);
      continue;
    }
    featuresOut.push({
      type: 'Feature',
      properties: { k: 'c:' + meta.iso3, iso3: meta.iso3, ccn3: String(meta.ccn3 || id), zh: meta.zh, en: meta.en, continent: meta.continent },
      geometry: geom,
    });
  }
  const cn = featuresOut.find((f) => f.properties.iso3 === 'CHN');
  if (cn && merged.length) {
    if (cn.geometry.type === 'Polygon') cn.geometry = { type: 'MultiPolygon', coordinates: [cn.geometry.coordinates] };
    for (const g of merged) {
      if (g.type === 'Polygon') cn.geometry.coordinates.push(g.coordinates);
      else if (g.type === 'MultiPolygon') for (const p of g.coordinates) cn.geometry.coordinates.push(p);
    }
  }
  const txt = JSON.stringify({ type: 'FeatureCollection', features: featuresOut });
  fs.writeFileSync(path.join(DATA, 'geo', 'world.json'), txt);
  console.log(`· 世界边界 10m：${featuresOut.length} 国要素，${(txt.length / 1048576).toFixed(2)} MB（未匹配 ${skipped}）`);
  worldIndex = featuresOut.map((f) => ({ iso3: f.properties.iso3, bb: bboxOfGeom(f.geometry), geom: f.geometry }));
}

/* ==================================================================== */
/* 2. 水系：Natural Earth 10m 河流 / 湖泊（更密 + 名称 + 等级）          */
/* ==================================================================== */
{
  await fetchTo('https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_10m_rivers_lake_centerlines.geojson', path.join(CACHE, 'ne_10m_rivers_lake_centerlines.geojson'));
  await fetchTo('https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_10m_lakes.geojson', path.join(CACHE, 'ne_10m_lakes.geojson'));
  const riversRaw = readJSON(path.join(CACHE, 'ne_10m_rivers_lake_centerlines.geojson'));
  const lakesRaw = readJSON(path.join(CACHE, 'ne_10m_lakes.geojson'));
  const RIVER_MAX_RANK = 8;
  const LAKE_MAX_RANK = 7;
  const rivers = [];
  for (const f of riversRaw.features) {
    const rank = Number(f.properties?.scalerank ?? 9);
    if (rank > RIVER_MAX_RANK) continue;
    const geom = simpLines(f.geometry, 0.0022);
    if (!geom) continue;
    const name = clean(f.properties?.name) || clean(f.properties?.name_en);
    const props = { r: rank };
    if (name) props.n = name;
    rivers.push({ type: 'Feature', properties: props, geometry: geom });
  }
  const lakes = [];
  for (const f of lakesRaw.features) {
    const rank = Number(f.properties?.scalerank ?? 9);
    if (rank > LAKE_MAX_RANK) continue;
    const geom = simpPolys(f.geometry, 0.0022, 0.00001);
    if (!geom) continue;
    const p = f.properties || {};
    const zh = clean(p.name_zh);
    const en = clean(p.name_en) || clean(p.name);
    const props = { r: rank };
    const name = zh || en;
    if (name) props.n = name;
    if (zh && en && zh !== en) props.e = en;
    lakes.push({ type: 'Feature', properties: props, geometry: geom });
  }
  const out = { rivers: { type: 'FeatureCollection', features: rivers }, lakes: { type: 'FeatureCollection', features: lakes } };
  const txt = JSON.stringify(out);
  fs.writeFileSync(path.join(DATA, 'geo', 'water.json'), txt);
  console.log(`· 水系 10m：河流 ${rivers.length} · 湖泊 ${lakes.length}，${(txt.length / 1048576).toFixed(2)} MB`);
}

/* ==================================================================== */
/* 3. 道路：Natural Earth 10m roads（主要公路 / 干线，简化）              */
/* ==================================================================== */
{
  const shp = path.join(CACHE, 'ne_10m_roads.shp');
  const dbf = path.join(CACHE, 'ne_10m_roads.dbf');
  if (!fs.existsSync(shp) || !fs.existsSync(dbf)) {
    const zip = path.join(CACHE, 'ne_10m_roads.zip');
    await fetchTo('https://naciscdn.org/naturalearth/10m/cultural/ne_10m_roads.zip', zip);
    const files = unzipSync(new Uint8Array(fs.readFileSync(zip)));
    for (const [name, data] of Object.entries(files)) {
      const base = path.basename(name);
      if (/\.(shp|shx|dbf|prj|cpg)$/i.test(base)) fs.writeFileSync(path.join(CACHE, base), Buffer.from(data));
    }
  }
  const raw = await shapefile.read(shp, dbf, { encoding: 'utf8' });
  const MAX_RANK = 9;
  const SKIP_TYPE = /ferry|track/i;
  const groups = new Map();
  const CACHE_TTL = 0;
  for (const f of raw.features) {
    const p = f.properties || {};
    const rank = Number(p.scalerank ?? 9);
    if (rank > MAX_RANK) continue;
    const type = clean(p.type) || clean(p.featurecla);
    if (SKIP_TYPE.test(type)) continue;
    const geom = simpLines(f.geometry, 0.0035);
    if (!geom) continue;
    const mid = midPointOfLine(f.geometry);
    if (!mid) continue;
    let iso = clean(p.sov_a3);
    if (!iso || !/^[A-Z]{3}$/.test(iso)) {
      iso = '';
      for (const c of worldIndex) {
        const [w, s, e, n] = c.bb;
        if (mid[0] < w || mid[0] > e || mid[1] < s || mid[1] > n) continue;
        if (pointInPolygon(mid[0], mid[1], c.geom)) { iso = c.iso3; break; }
      }
    }
    if (!iso || iso === 'CHN') continue;
    const props = { r: rank };
    if (p.expressway === 1 || /Highway/i.test(type)) props.h = 1;
    const name = clean(p.name) || clean(p.label);
    if (name) props.n = name;
    if (!groups.has(iso)) groups.set(iso, []);
    groups.get(iso).push({ type: 'Feature', properties: props, geometry: geom });
  }
  const roadDir = path.join(DATA, 'world-roads');
  fs.mkdirSync(roadDir, { recursive: true });
  for (const f of fs.readdirSync(roadDir).filter((x) => x.endsWith('.json'))) fs.unlinkSync(path.join(roadDir, f));
  const roadIndex = {};
  let roadBytes = 0, roadTotal = 0, biggest = ['', 0];
  for (const [iso, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const txt = JSON.stringify({ type: 'FeatureCollection', features: list });
    fs.writeFileSync(path.join(roadDir, `${iso}.json`), txt);
    roadIndex[iso] = list.length;
    roadBytes += txt.length;
    roadTotal += list.length;
    if (txt.length > biggest[1]) biggest = [iso, txt.length];
  }
  writeJSON(path.join(roadDir, 'index.json'), roadIndex);
  console.log(`· 道路 10m：${Object.keys(roadIndex).length} 国 / ${roadTotal} 条，${(roadBytes / 1048576).toFixed(2)} MB（最大 ${biggest[0]} ${(biggest[1] / 1048576).toFixed(2)} MB）`);
}

/* ==================================================================== */
/* 4. 境外聚落点位 + 国家标注锚点（Natural Earth 10m populated places）   */
/* ==================================================================== */
{
  await fetchTo('https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_10m_populated_places.geojson', path.join(CACHE, 'ne_10m_populated_places.geojson'));
  const raw = readJSON(path.join(CACHE, 'ne_10m_populated_places.geojson'));
  const worldList = readJSON(path.join(DATA, 'world', 'countries.json'));
  const valid = new Map(worldList.map((c) => [c.iso3, c]));
  const wc = readJSON(path.join(ROOT, 'node_modules', 'world-countries', 'countries.json'));
  const areaByIso = new Map(wc.map((c) => [c.cca3, Number(c.area) || 0]));
  const groups = new Map();
  const bestAnchor = new Map();
  for (const f of raw.features) {
    const p = f.properties || {};
    const iso = clean(p.ADM0_A3);
    const country = valid.get(iso);
    if (!country) continue;
    const coords = f.geometry?.coordinates;
    const lng = Array.isArray(coords) ? Number(coords[0]) : Number(p.LONGITUDE);
    const lat = Array.isArray(coords) ? Number(coords[1]) : Number(p.LATITUDE);
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) continue;
    const zh = clean(p.NAME_ZH);
    const en = clean(p.NAME_EN) || clean(p.NAME);
    const name = zh || en;
    if (!name) continue;
    const rank = Number(p.SCALERANK ?? 9);
    const pop = Math.max(0, Number(p.POP_MAX) || 0);
    const cap = Number(p.ADM0CAP) === 1 || /^Admin-0 capital/.test(clean(p.FEATURECLA));
    const mega = Number(p.MEGACITY) === 1 || Number(p.WORLDCITY) === 1;
    const admin1Cap = /Admin-1 capital/.test(clean(p.FEATURECLA));
    let t = 2;
    if (cap || mega || rank <= 2) t = 0;
    else if (rank <= 5 || admin1Cap) t = 1;
    const props = {
      n: name,
      e: en && en !== name ? en : undefined,
      t,
      r: rank,
      w: t * 10000000 - Math.min(pop, 9999999),
    };
    if (cap) props.c = 1;
    const feat = { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [r4(lng), r4(lat)] } };
    if (!groups.has(iso)) groups.set(iso, []);
    groups.get(iso).push(feat);
    // 国家标注锚点：优先首都（人口最大），否则该国内等级最高 / 人口最大聚落
    const score = (cap ? 1e12 : 0) + (1e6 - rank) * 1e6 + pop;
    const cur = bestAnchor.get(iso);
    if (!cur || score > cur.score) bestAnchor.set(iso, { score, lng, lat, name: country.zh || name });
  }
  fs.mkdirSync(path.join(DATA, 'world-places'), { recursive: true });
  for (const f of fs.readdirSync(path.join(DATA, 'world-places')).filter((x) => x.endsWith('.json'))) {
    fs.unlinkSync(path.join(DATA, 'world-places', f));
  }
  const index = {};
  let total = 0;
  for (const [iso, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    // 排序：等级优先，其次人口（w 越小越优先）
    list.sort((a, b) => a.properties.w - b.properties.w);
    writeJSON(path.join(DATA, 'world-places', `${iso}.json`), { type: 'FeatureCollection', features: list });
    index[iso] = list.length;
    total += list.length;
  }
  writeJSON(path.join(DATA, 'world-places', 'index.json'), index);
  const labels = [];
  for (const [iso, a] of [...bestAnchor.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
    const c = valid.get(iso);
    labels.push({
      k: 'c:' + iso,
      n: c.zh,
      e: c.en,
      lng: r4(a.lng),
      lat: r4(a.lat),
      w: -Math.round(areaByIso.get(iso) || 0),
    });
  }
  writeJSON(path.join(DATA, 'world', 'country-labels.json'), labels);
  console.log(`· 聚落点位：${Object.keys(index).length} 国 / ${total} 处；国家标注 ${labels.length} 个`);
}

/* ==================================================================== */
/* 5. meta 来源说明                                                      */
/* ==================================================================== */
{
  const metaPath = path.join(DATA, 'meta.json');
  const meta = readJSON(metaPath);
  meta.sources = meta.sources || {};
  meta.sources.world = 'world-atlas countries-10m (Natural Earth 10m) + world-countries';
  meta.sources.water = 'Natural Earth 10m rivers / lakes（名称 + 等级，简化）';
  meta.sources.worldRoads = 'Natural Earth 10m roads（主要公路 / 干线，简化，按国拆分）';
  meta.sources.worldPlaces = 'Natural Earth 10m populated places（中英文名 / 等级 / 人口，按国拆分）';
  try {
    const a1 = readJSON(path.join(DATA, 'world-admin1', 'index.json'));
    const n = Object.values(a1).reduce((x, y) => x + y, 0);
    meta.sources.worldAdmin1 = `Natural Earth 10m Admin-1 states/provinces — ${Object.keys(a1).length} 国 ${n.toLocaleString('en-US')} 个境外一级行政区（细粒度抽稀，按国拆分）`;
  } catch { /* ignore */ }
  try {
    const a1 = readJSON(path.join(DATA, 'world-admin1', 'index.json'));
    const n = Object.values(a1).reduce((x, y) => x + y, 0);
    meta.sources.worldAdmin1 = `Natural Earth 10m Admin-1 states/provinces — ${Object.keys(a1).length} 国 ${n.toLocaleString('en-US')} 个境外一级行政区（细粒度抽稀，按国拆分）`;
  } catch { /* ignore */ }
  writeJSON(metaPath, meta);
}
console.log('world detail done.');
