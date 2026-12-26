/**
 * 生成中国区县下辖的乡镇 / 街道边界与村 / 社区边界（GeoJSON）。
 *
 * 数据来源（下载后缓存到 .cache/ruiduobao）：
 *   - 乡镇边界：https://map.ruiduobao.com/vectordata/{12位乡镇代码}.gson（含村级属性，脚本只取几何）
 *   - 村级点位：https://map.ruiduobao.com/downloadCountyBatch/county/{6位区县代码}?format=geojson&year=2023&village=point
 *
 * 说明：该站公开下载不提供村级面数据，故村 / 社区边界由村级点位在所属乡镇界内生成
 * Voronoi 示意图（按 12 位区划代码匹配），仅用于图志上的基层边界显示，不作为权属依据。
 *
 * 默认生成杭州市 13 个区县；可用 COUNTIES=330106,330102 指定，或 ALL=1 读取全部区县（耗时较长）。
 * 输出：public/data/geo/towns/{county6}.json、public/data/geo/villages/{county6}.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { Delaunay } from 'd3-delaunay';
import polygonClipping from 'polygon-clipping';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, '.cache', 'ruiduobao');
const OUT_TOWNS = path.join(ROOT, 'public', 'data', 'geo', 'towns');
const OUT_VILLAGES = path.join(ROOT, 'public', 'data', 'geo', 'villages');
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT_TOWNS, { recursive: true });
fs.mkdirSync(OUT_VILLAGES, { recursive: true });

const API = 'https://map.ruiduobao.com';

function defaultCounties() {
  const chunk = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'regions', 'chunks', '3301.json'), 'utf8'));
  return chunk.areas.map((a) => a.k);
}

async function fetchCached(url, file, binary = false) {
  if (fs.existsSync(file)) return fs.readFileSync(file);
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error(`${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, buf);
      return binary ? buf : buf.toString('utf8');
    } catch (e) {
      lastErr = e;
      await new Promise((res) => setTimeout(res, 800 * (i + 1)));
    }
  }
  throw new Error(`fetch failed ${url}: ${lastErr?.message}`);
}

/* ----------------------------- 几何工具 ----------------------------- */

function sqSegDist(p, a, b) {
  let x = a[0];
  let y = a[1];
  let dx = b[0] - x;
  let dy = b[1] - y;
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
  dx = p[0] - x;
  dy = p[1] - y;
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
    let md = 0;
    let mi = -1;
    for (let i = f + 1; i < l; i++) {
      const d = sqSegDist(pts[i], pts[f], pts[l]);
      if (d > md) {
        md = d;
        mi = i;
      }
    }
    if (md > sq && mi > 0) {
      keep[mi] = 1;
      st.push([f, mi], [mi, l]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function ringArea(r) {
  let s = 0;
  for (let i = 0, n = r.length; i < n - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return Math.abs(s / 2);
}

function roundRing(ring, dec = 5) {
  const out = [];
  for (const p of ring) {
    const q = [+p[0].toFixed(dec), +p[1].toFixed(dec)];
    const last = out[out.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
  }
  if (out.length && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) out.push(out[0]);
  return out;
}

function simplifyRing(ring, tol, minArea, dec = 5) {
  if (ring.length < 4 || ringArea(ring) < minArea) return null;
  let p = dp(ring, tol);
  if (p.length < 4) return null;
  p = roundRing(p, dec);
  return p.length >= 4 ? p : null;
}

function simplifyGeom(geom, tol, minArea, dec = 5) {
  if (!geom) return null;
  if (geom.type === 'Polygon') {
    const rings = geom.coordinates.map((r) => simplifyRing(r, tol, minArea, dec)).filter(Boolean);
    if (!rings.length) return null;
    return { type: 'Polygon', coordinates: rings };
  }
  if (geom.type === 'MultiPolygon') {
    const polys = geom.coordinates
      .map((poly) => poly.map((r) => simplifyRing(r, tol, minArea, dec)).filter(Boolean))
      .filter((p) => p.length);
    if (!polys.length) return null;
    return { type: 'MultiPolygon', coordinates: polys };
  }
  return null;
}

function bboxOfGeom(geom) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const walk = (c) => {
    if (typeof c[0] === 'number') {
      if (c[0] < minX) minX = c[0];
      if (c[0] > maxX) maxX = c[0];
      if (c[1] < minY) minY = c[1];
      if (c[1] > maxY) maxY = c[1];
    } else for (const x of c) walk(x);
  };
  walk(geom.coordinates);
  return [minX, minY, maxX, maxY];
}

function toMulti(geom) {
  return geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
}

function fromMulti(coords) {
  const polys = coords
    .map((poly) => poly.filter((r) => r && r.length >= 4))
    .filter((p) => p.length);
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

/* ----------------------------- 主流程 ----------------------------- */

const allChunks = new Map();
for (const f of fs.readdirSync(path.join(ROOT, 'public', 'data', 'regions', 'chunks'))) {
  const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'regions', 'chunks', f), 'utf8'));
  for (const a of c.areas || []) allChunks.set(a.k, { area: a, cityCode: c.k });
}
if (process.env.ALL === '1') {
  // 需先确认全部 chunks 已载入：当前只扫描已有文件
}

let counties;
if (process.env.COUNTIES) counties = process.env.COUNTIES.split(',').map((s) => s.trim()).filter(Boolean);
else if (process.env.ALL === '1') counties = [...allChunks.keys()];
else counties = defaultCounties();

console.log(`counties: ${counties.length}`);

const townJobs = [];
for (const county6 of counties) {
  const entry = allChunks.get(county6);
  if (!entry) {
    console.warn('  skip missing chunk for', county6);
    continue;
  }
  for (const [sfx, name] of entry.area.s || []) townJobs.push({ county6, town9: county6 + sfx, town12: county6 + sfx + '000', name });
}

async function pool(items, fn, n = 6) {
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const k = i++;
      await fn(items[k]);
    }
  }
  await Promise.all(Array.from({ length: n }, worker));
}

const townFeatures = new Map(counties.map((c) => [c, []]));
let townFailed = 0;
let doneTowns = 0;
await pool(townJobs, async (j) => {
  try {
    const fp = path.join(CACHE, 'town', `${j.town12}.json`);
    const txt = await fetchCached(`${API}/vectordata/${j.town12}.gson`, fp, false);
    const gj = JSON.parse(txt);
    for (const ft of gj.features || []) {
      if (!ft.geometry) continue;
      const geom = simplifyGeom(ft.geometry, 0.00025, 0.00001, 5);
      if (!geom) continue;
      townFeatures.get(j.county6).push({
        type: 'Feature',
        properties: { k: 's:' + j.town9, n: j.name },
        geometry: geom,
      });
    }
  } catch (e) {
    townFailed++;
    console.warn('  town fail', j.town12, e.message);
  }
  doneTowns++;
  if (doneTowns % 25 === 0) console.log(`  towns ${doneTowns}/${townJobs.length}`);
}, 6);

function normName(s) {
  return String(s || '')
    .replace(/\s+/g, '')
    .replace(/居民委员会$/, '')
    .replace(/社区居民委员会$/, '社区')
    .replace(/村民委员会$/, '')
    .replace(/社区居委会$/, '社区')
    .replace(/村委会$/, '');
}

let totalVillages = 0;
let matched = 0;
let unmatched = 0;

for (const county6 of counties) {
  const tf = townFeatures.get(county6) || [];
  fs.writeFileSync(
    path.join(OUT_TOWNS, `${county6}.json`),
    JSON.stringify({ type: 'FeatureCollection', features: tf }),
  );

  const entry = allChunks.get(county6);
  const streets = entry?.area.s || [];
  let points = [];
  try {
    const zipPath = path.join(CACHE, `county_${county6}.zip`);
    const buf = await fetchCached(`${API}/downloadCountyBatch/county/${county6}?format=geojson&year=2023&village=point`, zipPath, true);
    const files = unzipSync(new Uint8Array(buf));
    const entryName = Object.keys(files).find((n) => /村级.*\.geojson$/.test(n));
    if (entryName) {
      const gj = JSON.parse(Buffer.from(files[entryName]).toString('utf8'));
      points = (gj.features || [])
        .filter((f) => f.geometry?.type === 'Point')
        .map((f) => ({
          lng: f.geometry.coordinates[0],
          lat: f.geometry.coordinates[1],
          xiang: f.properties?.xiang,
          cun: f.properties?.cun,
        }));
    }
  } catch (e) {
    console.warn('  points fail', county6, e.message);
  }

  const vFeatures = [];
  for (const [sfx, townName, villages] of streets) {
    const town9 = county6 + sfx;
    const townFeat = tf.find((f) => f.properties.k === 's:' + town9);
    if (!townFeat) continue;
    const townPts = points.filter((p) => p.xiang === townName || normName(p.xiang) === normName(townName));
    if (!townPts.length) continue;

    // 村点名 -> 统计用区划代码
    const byName = new Map();
    const codeToName = new Map();
    for (const [vsfx, vname] of villages) {
      const vcode = town9 + vsfx;
      byName.set(vname, vcode);
      byName.set(normName(vname), vcode);
      codeToName.set(vcode, vname);
    }
    const used = new Set();
    const seeds = [];
    for (const p of townPts) {
      const code = byName.get(p.cun) || byName.get(normName(p.cun));
      if (!code) {
        unmatched++;
        continue;
      }
      if (used.has(code)) continue;
      used.add(code);
      seeds.push({ code, name: codeToName.get(code) || p.cun, lng: p.lng, lat: p.lat });
      matched++;
    }
    if (!seeds.length) continue;
    totalVillages += seeds.length;

    const townMulti = toMulti(townFeat.geometry);
    if (seeds.length === 1) {
      vFeatures.push({
        type: 'Feature',
        properties: { k: 'v:' + seeds[0].code, n: seeds[0].name },
        geometry: townFeat.geometry,
      });
      continue;
    }

    const lat0 = seeds.reduce((s, p) => s + p.lat, 0) / seeds.length;
    const kx = Math.cos((lat0 * Math.PI) / 180);
    const proj = seeds.map((p) => [p.lng * kx, p.lat]);
    const [minX, minY, maxX, maxY] = bboxOfGeom(townFeat.geometry);
    const pad = 0.05;
    const bounds = [(minX - pad) * kx, minY - pad, (maxX + pad) * kx, maxY + pad];
    const delaunay = Delaunay.from(proj);
    const voronoi = delaunay.voronoi(bounds);
    for (let i = 0; i < seeds.length; i++) {
      const cell = voronoi.cellPolygon(i);
      if (!cell || cell.length < 4) continue;
      const ring = cell.map(([x, y]) => [x / kx, y]);
      ring[ring.length - 1] = ring[0];
      let clipped;
      try {
        clipped = polygonClipping.intersection([ring], townMulti);
      } catch {
        continue;
      }
      const geom = simplifyGeom(fromMulti(clipped), 0.00015, 0.0000002, 5);
      if (!geom) continue;
      vFeatures.push({
        type: 'Feature',
        properties: { k: 'v:' + seeds[i].code, n: seeds[i].name },
        geometry: geom,
      });
    }
  }

  fs.writeFileSync(
    path.join(OUT_VILLAGES, `${county6}.json`),
    JSON.stringify({ type: 'FeatureCollection', features: vFeatures }),
  );
  console.log(`  ${county6} ${entry?.area.n || ''}: towns ${tf.length}, villages ${vFeatures.length}`);
}

console.log(`done. towns ${townJobs.length - townFailed}/${townJobs.length}, village cells ${totalVillages}, matched points ${matched}, unmatched ${unmatched}`);
