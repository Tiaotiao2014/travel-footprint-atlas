/**
 * 境外一级行政区（Admin-1）边界数据管线。
 * 来源：Natural Earth 10m admin-1 states/provinces（公有领域）
 *   https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_1_states_provinces.zip
 * 输出：public/data/world-admin1/{ISO3}.json（按国家拆分，供按需加载）+ index.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import shapefile from 'shapefile';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, '.cache', 'ne10');
const OUT = path.join(ROOT, 'public', 'data', 'world-admin1');
const ZIP_URL = 'https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_1_states_provinces.zip';
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const TOL = Number(process.env.NE_TOL || 0.0025);
const MIN_AREA = Number(process.env.NE_MIN_AREA || 0.00005);
const DEC = Number(process.env.NE_DEC || 4);

const clean = (s) => String(s ?? '').replace(/\u0000/g, '').trim();

async function ensureCache() {
  const shp = path.join(CACHE, 'ne_10m_admin_1_states_provinces.shp');
  const dbf = path.join(CACHE, 'ne_10m_admin_1_states_provinces.dbf');
  if (fs.existsSync(shp) && fs.existsSync(dbf)) return;
  const zipPath = path.join(CACHE, 'ne10adm1.zip');
  if (!fs.existsSync(zipPath)) {
    console.log('· 下载 Natural Earth 10m Admin-1 …');
    const r = await fetch(ZIP_URL, { signal: AbortSignal.timeout(180000) });
    if (!r.ok) throw new Error('download failed ' + r.status);
    fs.writeFileSync(zipPath, Buffer.from(await r.arrayBuffer()));
  }
  const files = unzipSync(new Uint8Array(fs.readFileSync(zipPath)));
  for (const [name, data] of Object.entries(files)) {
    const base = path.basename(name);
    if (/\.(shp|shx|dbf|prj|cpg)$/i.test(base)) fs.writeFileSync(path.join(CACHE, base), Buffer.from(data));
  }
}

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
function simpRing(r, tol, minArea) {
  if (!r || r.length < 4 || ringArea(r) < minArea) return null;
  let p = dp(r, tol).map((c) => [+c[0].toFixed(DEC), +c[1].toFixed(DEC)]);
  // drop consecutive duplicates after rounding
  p = p.filter((c, i) => i === 0 || c[0] !== p[i - 1][0] || c[1] !== p[i - 1][1]);
  if (p.length < 4) return null;
  if (p[0][0] !== p[p.length - 1][0] || p[0][1] !== p[p.length - 1][1]) p.push(p[0]);
  return p;
}
function simpPoly(poly) {
  const rings = poly.map((r) => simpRing(r, TOL, MIN_AREA)).filter(Boolean);
  return rings.length ? rings : null;
}
function simpGeom(g) {
  if (!g) return null;
  if (g.type === 'Polygon') {
    const p = simpPoly(g.coordinates);
    return p ? { type: 'Polygon', coordinates: p } : null;
  }
  if (g.type === 'MultiPolygon') {
    const ps = g.coordinates.map(simpPoly).filter(Boolean);
    return ps.length ? { type: 'MultiPolygon', coordinates: ps } : null;
  }
  return null;
}

await ensureCache();
console.log('· 读取 Admin-1 shapefile …');
const raw = await shapefile.read(
  path.join(CACHE, 'ne_10m_admin_1_states_provinces.shp'),
  path.join(CACHE, 'ne_10m_admin_1_states_provinces.dbf'),
  { encoding: 'utf8' },
);
const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'world', 'countries.json'), 'utf8'));
const validIso = new Set(world.map((c) => c.iso3));
validIso.delete('CHN');

const groups = new Map();
for (const f of raw.features) {
  const p = f.properties || {};
  const iso = clean(p.adm0_a3);
  if (!validIso.has(iso)) continue;
  const geom = simpGeom(f.geometry);
  if (!geom) continue;
  const zh = clean(p.name_zh) || clean(p.name) || clean(p.name_en);
  const en = clean(p.name_en) || clean(p.name);
  let code = clean(p.adm1_code).replace(new RegExp('^' + iso + '-'), '');
  if (!code) code = clean(p.iso_3166_2) || clean(p.name);
  code = code.replace(/[^A-Za-z0-9_-]/g, '_');
  if (!groups.has(iso)) groups.set(iso, { used: new Set(), list: [] });
  const g = groups.get(iso);
  let keyCode = code;
  let i = 2;
  while (g.used.has(keyCode)) keyCode = `${code}_${i++}`;
  g.used.add(keyCode);
  const props = { k: `r:${iso}:${keyCode}`, n: zh };
  if (en && en !== zh) props.e = en;
  const typeEn = clean(p.type_en);
  if (typeEn) props.t = typeEn;
  const lr = Number(p.labelrank);
  if (Number.isFinite(lr) && lr > 0) props.lr = lr;
  const lon = Number(p.longitude);
  const lat = Number(p.latitude);
  if (Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90 && (lon !== 0 || lat !== 0)) {
    props.px = +lon.toFixed(3);
    props.py = +lat.toFixed(3);
  }
  g.list.push({ type: 'Feature', properties: props, geometry: geom });
}

// 清理输出目录里的旧文件
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.json')) fs.unlinkSync(path.join(OUT, f));

const index = {};
let total = 0;
let bytes = 0;
for (const [iso, g] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const fc = { type: 'FeatureCollection', features: g.list };
  const txt = JSON.stringify(fc);
  fs.writeFileSync(path.join(OUT, `${iso}.json`), txt);
  index[iso] = g.list.length;
  total += g.list.length;
  bytes += txt.length;
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
console.log(`done: ${Object.keys(index).length} countries, ${total} features, ${(bytes / 1024 / 1024).toFixed(2)} MB (tol=${TOL})`);
console.log('sample', Object.entries(index).slice(0, 12).map(([k, v]) => `${k}:${v}`).join(' '));
