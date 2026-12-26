#!/usr/bin/env node
/**
 * 生成演示足迹数据：src/lib/demoData.ts
 * 依据 public/data 里的真实目录校验每个代码，并生成带名称 / 路径的 Visit 字面量。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const read = (p) => JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8'));

const meta = read('meta.json');
const provinces = read('regions/provinces.json');
const world = read('world/countries.json');
const S = meta.special;
const provByCode = new Map(provinces.map((p) => [p.code, p]));

const COUNTRY_SPEC = {
  JPN: ['2019-04-06', '京都的樱花开得正好。'],
  THA: ['2019-08-17', ''],
  SGP: ['2023-02-11', ''],
  KOR: ['2019-11-02', ''],
  FRA: ['2018-07-14', ''],
  ITA: ['2018-07-20', '在佛罗伦萨的旧书摊淘到一张老地图。'],
  CHE: ['2018-07-25', ''],
  ISL: ['2018-08-02', '环岛一圈，风大得站不住。'],
  USA: ['2017-10-01', ''],
  AUS: ['2024-01-12', ''],
  NZL: ['2024-01-20', ''],
  GBR: ['2016-09-10', ''],
  DEU: ['2018-07-11', ''],
};
const AREA_SPEC = {
  '110101': ['2025-10-02', ''],
  '110108': ['2025-10-03', ''],
  '120101': ['2021-05-02', ''],
  '310101': ['2025-06-14', '外滩的钟声。'],
  '310115': ['2025-06-15', ''],
  '320102': ['2024-11-09', ''],
  '320508': ['2024-11-10', '平江路走了一下午。'],
  '330102': ['2026-04-04', ''],
  '330106': ['2026-04-05', '西湖边坐了一整天。'],
  '330108': ['2025-03-22', ''],
  '330110': ['2025-03-23', ''],
  '330212': ['2024-05-01', ''],
  '330281': ['2024-05-02', ''],
  '330302': ['2023-08-19', ''],
  '330382': ['2023-08-20', '雁荡山下的傍晚。'],
  '330402': ['2022-10-03', ''],
  '330502': ['2022-10-04', ''],
  '330602': ['2022-06-18', ''],
  '330702': ['2021-10-05', ''],
  '330802': ['2021-10-06', ''],
  '330903': ['2020-08-08', ''],
  '331082': ['2020-08-09', ''],
  '331102': ['2026-04-06', ''],
  '350102': ['2023-04-30', ''],
  '350203': ['2023-05-01', '鼓浪屿的琴声。'],
  '370202': ['2022-08-13', ''],
  '420106': ['2024-03-30', '武大的樱花刚落。'],
  '430104': ['2024-03-29', ''],
  '440104': ['2025-01-18', ''],
  '440106': ['2025-01-18', ''],
  '440304': ['2025-01-19', ''],
  '440305': ['2025-01-20', ''],
  '440402': ['2023-12-30', ''],
  '450305': ['2021-07-17', ''],
  '460106': ['2024-02-12', ''],
  '460203': ['2024-02-13', ''],
  '500103': ['2022-09-10', '洪崖洞的夜景。'],
  '510104': ['2023-09-29', ''],
  '510107': ['2023-09-30', ''],
  '520102': ['2021-08-21', ''],
  '530102': ['2022-07-23', ''],
  '532901': ['2022-07-26', '苍山洱海。'],
  '540102': ['2022-07-30', '布达拉宫下的转经筒。'],
  '610113': ['2020-10-02', ''],
  '650102': ['2021-09-18', ''],
};
const DEEP_SPEC = {
  's:330106002': ['2026-04-05', '北山街道，沿着湖边走。'],
  'v:330106002051': ['2026-04-05', '上保社区，住了一晚。'],
};

const visits = [];
let clock = Date.parse('2026-04-06T10:00:00Z');

function push(key, name, vpath, level, date, note) {
  visits.push({ key, name, path: vpath, level, date: date || undefined, note: note || undefined, createdAt: clock });
  clock -= 86400000 * 3;
}

for (const [iso3, [date, note]] of Object.entries(COUNTRY_SPEC)) {
  const c = world.find((x) => x.iso3 === iso3);
  if (!c) throw new Error('unknown country ' + iso3);
  push('c:' + iso3, c.zh, c.continent, 'country', date, note);
}

function cityOf(areaCode) {
  const p2 = areaCode.slice(0, 2);
  const c4 = areaCode.slice(0, 4);
  if (S.municipalities.includes(p2)) return { muni: true, chunkKey: p2, prov: provByCode.get(p2), city: null };
  const chunkKey = c4;
  const prov = provByCode.get(p2);
  const cities = read(`regions/cities/${p2}.json`);
  const city = cities.find((c) => c.code === c4);
  return { muni: false, chunkKey, prov, city };
}

for (const [code, [date, note]] of Object.entries(AREA_SPEC)) {
  const { muni, chunkKey, prov, city } = cityOf(code);
  if (!prov) throw new Error('unknown province for area ' + code);
  const chunk = read(`regions/chunks/${chunkKey}.json`);
  if (!chunk.areas && !chunk.direct) throw new Error('no chunk for ' + code + ' (' + chunkKey + ')');
  const area = chunk.areas && chunk.areas.find((a) => a.k === code);
  const name = chunk.direct ? chunk.n : area && area.n;
  if (!name) throw new Error('unknown area ' + code + ' in chunk ' + chunkKey);
  const vpath = ['中国', prov.name, ...(muni ? [] : [city ? city.name : '?']), name].join(' / ');
  push('a:' + code, name, vpath, 'county', date, note);
}

function findInChunk(chunk, code) {
  // code: 9 位乡镇 或 12 位村
  const wantStreet = code.length === 9 ? code : code.slice(0, 9);
  const wantVillage = code.length === 12 ? code : null;
  const lists = chunk.direct ? [{ base: chunk.k + '00', streets: chunk.s || [] }] : (chunk.areas || []).map((a) => ({ base: a.k, streets: a.s || [] }));
  for (const { base, streets } of lists) {
    for (const [sfx, sname, villages] of streets) {
      const streetCode = base + sfx;
      if (streetCode === wantStreet) {
        if (!wantVillage) return { name: sname, parentStreet: null };
        for (const [vsfx, vname] of villages) {
          if (streetCode + vsfx === wantVillage) return { name: vname, parentStreet: sname };
        }
      }
    }
  }
  return null;
}
for (const [key, [date, note]] of Object.entries(DEEP_SPEC)) {
  const code = key.slice(2);
  const areaCode = code.slice(0, 6);
  const { muni, chunkKey, prov, city } = cityOf(areaCode);
  const chunk = read(`regions/chunks/${chunkKey}.json`);
  const areaName = (chunk.areas || []).find((a) => a.k === areaCode)?.n;
  const found = findInChunk(chunk, code);
  if (!found || !areaName) throw new Error('unknown deep node ' + key);
  const level = code.length === 9 ? 'town' : 'village';
  const vpath = ['中国', prov.name, ...(muni ? [] : [city ? city.name : '?']), areaName, ...(found.parentStreet ? [found.parentStreet] : []), found.name].join(' / ');
  push(key, found.name, vpath, level, date, note);
}

const out = `/* 由 scripts/gen-demo.mjs 生成 —— 演示用足迹数据，代码均已在五级目录中校验 */
import type { Visit } from './data';

export const DEMO_VISITS: Visit[] = ${JSON.stringify(visits, null, 2)};
`;
fs.writeFileSync(path.join(ROOT, 'src', 'lib', 'demoData.ts'), out);
console.log(`demo visits: ${visits.length}`);
