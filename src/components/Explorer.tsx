import { useEffect, useMemo } from 'react';
import { loadAdmin1, loadChunk, loadCities } from '../lib/data';
import { useAsync, useLit } from '../lib/hooks';
import {
  CHINA,
  chunkKeyFor,
  codeOf,
  ctxPathFor,
  levelOf,
  villageCodeOfXiaoqu,
  type Level,
} from '../lib/keys';
import { fullPathOf, nameOf, useRegistryVersion } from '../lib/registry';
import { stampAt, useBootStore, useTrips, useUI } from '../lib/store';
import { useSettings } from '../lib/settings';
import { useT, useLang, localizeName, localeTag, usesWesternNames } from '../lib/i18n';
import RegionIntro from './RegionIntro';

interface Row {
  key: string;
  name: string;
  sub?: string;
  level: Level;
  canDrill: boolean;
}

interface Group {
  title?: string;
  rows: Row[];
}

function countVillages(streets: Array<[string, string, Array<[string, string]>]> | undefined): number {
  let n = 0;
  for (const s of streets ?? []) n += s[2].length;
  return n;
}

function StampButton({ row, lit }: { row: Row; lit: boolean }) {
  const t = useT();
  const exact = useTrips((s) => !!s.visits[row.key]);
  const cls = exact ? ' is-exact' : lit ? ' is-inherit' : '';
  const title = exact ? t('已盖章，点击撤销') : lit ? t('因上下级足迹点亮；点击盖章') : t('盖章 · 标记到访');
  return (
    <button
      type="button"
      className={'stamp' + cls}
      title={title}
      aria-label={`${title}：${row.name}`}
      aria-pressed={exact}
      onClick={(e) => {
        e.stopPropagation();
        stampAt(row.key);
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3.2 8.6 6.4 11.6 12.8 4.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export default function Explorer() {
  const t = useT();
  const lang = useLang();
  const meta = useBootStore((s) => s.meta)!;
  const provinces = useBootStore((s) => s.provinces);
  const world = useBootStore((s) => s.world);
  const admin1Index = useBootStore((s) => s.admin1Index);
  const special = meta.special;
  const ctx = useUI((s) => s.ctxKeys);
  const navigate = useUI((s) => s.navigate);
  const select = useUI((s) => s.select);
  const selectedKey = useUI((s) => s.selectedKey);
  const openXiaoquDialog = useUI((s) => s.openXiaoquDialog);
  const pinVisited = useSettings((s) => s.settings.pinVisited);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const lit = useLit();
  const regV = useRegistryVersion();
  const ctxSig = ctx.join('/');

  // 层级切换后回到侧栏顶部：确保面包屑、地域介绍与新列表从头可读
  useEffect(() => {
    document.querySelector('.atlas-body')?.scrollTo({ top: 0 });
  }, [ctxSig]);

  const lastKey = ctx.length ? ctx[ctx.length - 1] : null;
  const lvl: Level | null = lastKey ? levelOf(lastKey) : null;
  const code = lastKey ? codeOf(lastKey) : '';
  const isNonCnCountry = lvl === 'country' && lastKey !== CHINA;
  const isMuni = lvl === 'province' && special.municipalities.includes(code);

  const citiesKey = lvl === 'province' && !isMuni ? code : null;
  const citiesState = useAsync(citiesKey, loadCities);
  // 村 / 社区与小区列表来自本地存储，不需要再拉目录分片
  const chunkKey =
    lastKey && lvl && lvl !== 'country' && !isNonCnCountry && lvl !== 'village' && lvl !== 'xiaoqu'
      ? chunkKeyFor(lvl, code, special)
      : null;
  const chunkState = useAsync(chunkKey, loadChunk);

  // 境外一级行政区（按国家按需加载）
  const nonCnIso = isNonCnCountry && lastKey ? lastKey.slice(2) : null;
  const admin1State = useAsync(nonCnIso, loadAdmin1);

  // 当前是否处在某个村 / 社区（含其下小区）的上下文
  const villageCtxCode =
    lvl === 'village' ? code : lvl === 'xiaoqu' && lastKey ? villageCodeOfXiaoqu(lastKey) : null;

  const { groups, loading, error, hint, unitLabel } = useMemo(() => {
    let groups: Group[] = [];
    let loading = false;
    let error = false;
    let hint: string | null = null;
    let unitLabel = '';

    if (!lvl) {
      // 世界：按大洲分组
      const byContinent = new Map<string, Row[]>();
      for (const c of world) {
        const key = 'c:' + c.iso3;
        const row: Row = {
          key,
          name: localizeName(lang, c.zh, c.en, c.zh),
          sub: usesWesternNames(lang) ? undefined : c.en,
          level: 'country',
          canDrill: c.iso3 === 'CHN' || (admin1Index[c.iso3] ?? 0) > 0,
        };
        if (!byContinent.has(c.continent)) byContinent.set(c.continent, []);
        byContinent.get(c.continent)!.push(row);
      }
      groups = [...byContinent.entries()].map(([title, rows]) => ({ title, rows }));
      unitLabel = t('个国家和地区');
    } else if (lastKey === CHINA) {
      groups = [
        {
          rows: provinces.map((p) => ({
            key: 'p:' + p.code,
            name: p.name,
            sub: p.muni
              ? t('{a} 区县 · {v} 村社', { a: p.counts.areas, v: p.counts.villages.toLocaleString(localeTag(lang)) })
              : t('{c} 地市 · {a} 区县 · {v} 村社', { c: p.counts.cities, a: p.counts.areas, v: p.counts.villages.toLocaleString(localeTag(lang)) }),
            level: 'province' as Level,
            canDrill: true,
          })),
        },
      ];
      unitLabel = t('个省级行政区');
    } else if (isNonCnCountry) {
      if (admin1State.loading) loading = true;
      else if (admin1State.error) error = true;
      else if (admin1State.data && admin1State.data.features.length > 0) {
        groups = [
          {
            rows: admin1State.data.features.map((f) => {
              const k = String(f.properties.k);
              const n = String(f.properties.n ?? '');
              const e = typeof f.properties.e === 'string' && f.properties.e !== n ? f.properties.e : undefined;
              return { key: k, name: localizeName(lang, n, e, n), sub: usesWesternNames(lang) ? undefined : e, level: 'region' as Level, canDrill: false };
            }),
          },
        ];
        unitLabel = t('个一级行政区');
        hint = t('境外一级行政区边界来自 Natural Earth Admin-1（部分国家 / 地区有收录）：可盖章并点亮所属国家，地图按区划着色；点击列表或地图区域查看详情。');
      } else {
        groups = [
          {
            rows: [{ key: lastKey!, name: localizeName(lang, world.find((c) => c.iso3 === lastKey!.slice(2))?.zh ?? nameOf(lastKey!), world.find((c) => c.iso3 === lastKey!.slice(2))?.en, nameOf(lastKey!)), sub: usesWesternNames(lang) ? undefined : t('国家级打卡 · 暂无下级区划数据'), level: 'country', canDrill: false }],
          },
        ];
        hint = t('该国家 / 地区暂未收录下级行政区划；可直接盖章。中国境内可一路下钻到乡镇、村与小区。');
        unitLabel = t('个国家');
      }
    } else if (lvl === 'province') {
      if (isMuni) {
        if (chunkState.loading) loading = true;
        else if (chunkState.error) error = true;
        else {
          const areas = chunkState.data?.areas ?? [];
          groups = [
            {
              rows: areas.map((a) => ({
                key: 'a:' + a.k,
                name: a.n,
                sub: t('{s} 街道 · {v} 村社', { s: a.s?.length ?? 0, v: countVillages(a.s) }),
                level: 'county' as Level,
                canDrill: !!(a.s && a.s.length),
              })),
            },
          ];
          unitLabel = t('个区县');
        }
      } else {
        if (citiesState.loading) loading = true;
        else if (citiesState.error) error = true;
        else {
          const cities = citiesState.data ?? [];
          groups = [
            {
              rows: cities.map((c) => ({
                key: 'm:' + c.code,
                name: c.name,
                sub:
                  c.counts.areas > 0
                    ? t('{a} 区县 · {v} 村社', { a: c.counts.areas, v: c.counts.villages.toLocaleString(localeTag(lang)) })
                    : t('{s} 乡镇 · {v} 村社', { s: c.counts.streets, v: c.counts.villages.toLocaleString(localeTag(lang)) }),
                level: 'city' as Level,
                canDrill: true,
              })),
            },
          ];
          unitLabel = t('个地市');
        }
      }
    } else if (lvl === 'town') {
      if (chunkState.loading) loading = true;
      else if (chunkState.error) error = true;
      else if (chunkState.data) {
        const chunk = chunkState.data;
        const streetCode = code.slice(0, 9);
        const lists = chunk.direct
          ? [{ base: chunk.k + '00', streets: chunk.s ?? [] }]
          : (chunk.areas ?? []).map((a) => ({ base: a.k, streets: a.s ?? [] }));
        let streets: Array<[string, string, Array<[string, string]>]> = [];
        for (const l of lists) {
          if (l.base === streetCode.slice(0, 6)) streets = l.streets;
        }
        let villages: Array<[string, string]> = [];
        for (const [sfx, , vs] of streets) {
          if (streetCode.slice(6) === sfx) villages = vs;
        }
        groups = [
          {
            rows: villages.map(([vsfx, vname]) => ({
              key: 'v:' + streetCode + vsfx,
              name: vname,
              level: 'village' as Level,
              canDrill: true, // 进入村 / 社区，查看其下录入的小区
            })),
          },
        ];
        unitLabel = t('个村 / 社区');
      }
    } else if (lvl === 'village' || lvl === 'xiaoqu') {
      // 村 / 社区 → 本地自录的小区列表
      const vcode = lvl === 'xiaoqu' ? villageCodeOfXiaoqu(lastKey!) : code;
      const list = Object.values(xiaoqu)
        .filter((q) => q.villageCode === vcode)
        .sort((a, b) => b.createdAt - a.createdAt);
      groups = list.length
        ? [
            {
              rows: list.map((q) => ({
                key: q.key,
                name: q.name,
                sub: [
                  q.category ? t(q.category) : '',
                  q.builtYear ? t('{y} 年建', { y: q.builtYear }) : '',
                  q.households ? t('{n} 户', { n: q.households.toLocaleString(localeTag(lang)) }) : '',
                ]
                  .filter(Boolean)
                  .join(' · ') || q.address || undefined,
                level: 'xiaoqu' as Level,
                canDrill: false,
              })),
            },
          ]
        : [];
      unitLabel = t('个小区');
    } else if (lvl === 'city' || lvl === 'county') {
      if (chunkState.loading) loading = true;
      else if (chunkState.error) error = true;
      else if (chunkState.data) {
        const chunk = chunkState.data;
        if (lvl === 'city') {
          if (chunk.direct) {
            groups = [
              {
                rows: (chunk.s ?? []).map(([sfx, name, villages]) => ({
                  key: 's:' + code + '00' + sfx,
                  name,
                  sub: t('{v} 村社', { v: villages.length }),
                  level: 'town' as Level,
                  canDrill: villages.length > 0,
                })),
              },
            ];
            unitLabel = t('个乡镇 / 街道');
          } else {
            groups = [
              {
                rows: (chunk.areas ?? []).map((a) => ({
                  key: 'a:' + a.k,
                  name: a.n,
                  sub: t('{s} 街道 · {v} 村社', { s: a.s?.length ?? 0, v: countVillages(a.s) }),
                  level: 'county' as Level,
                  canDrill: !!(a.s && a.s.length),
                })),
              },
            ];
            unitLabel = t('个区县');
          }
        } else {
          const area = chunk.areas?.find((a) => a.k === code);
          groups = [
            {
              rows: (area?.s ?? []).map(([sfx, name, villages]) => ({
                key: 's:' + code + sfx,
                name,
                sub: t('{v} 村社', { v: villages.length }),
                level: 'town' as Level,
                canDrill: villages.length > 0,
              })),
            },
          ];
          unitLabel = t('个乡镇 / 街道');
        }
      }
    }

    if (pinVisited) {
      // 已点亮（含因上下级点亮）的条目置顶，其余保持原有顺序
      groups = groups.map((g) => ({
        ...g,
        rows: g.rows
          .map((r, i) => ({ r, i }))
          .sort((a, b) => Number(lit.has(b.r.key)) - Number(lit.has(a.r.key)) || a.i - b.i)
          .map((x) => x.r),
      }));
    }

    const total = groups.reduce((s, g) => s + g.rows.length, 0);
    if (total === 0 && !loading && !error && !isNonCnCountry && lvl && (lvl === 'county' || lvl === 'town')) {
      hint = t('该节点暂无下级名录。');
    }
    return { groups, loading, error, hint, unitLabel };
  }, [lvl, lastKey, isNonCnCountry, isMuni, provinces, world, citiesState, chunkState, admin1State, admin1Index, special, code, xiaoqu, pinVisited, lit, t, lang]);

  // 面包屑
  const crumbs = useMemo(() => {
    const out: Array<{ label: string; keys: string[]; last: boolean }> = [{ label: t('世界'), keys: [], last: ctx.length === 0 }];
    const looksChinese = ctx.length > 0 && ctx[0] !== CHINA && ctx[0].startsWith('p:');
    if (looksChinese) out.push({ label: t('中国'), keys: [CHINA], last: false });
    ctx.forEach((k, i) => {
      let label = nameOf(k);
      if (k === CHINA) label = t('中国');
      else if (k.startsWith('c:')) {
        const c = world.find((w) => w.iso3 === k.slice(2));
        if (c) label = localizeName(lang, c.zh, c.en, label);
      }
      out.push({ label, keys: ctx.slice(0, i + 1), last: i === ctx.length - 1 });
    });
    if (out.length > 1) out[out.length - 1].last = true;
    return out;
  }, [ctx, regV, t, lang, world]);

  const total = groups.reduce((s, g) => s + g.rows.length, 0);
  const litCount = groups.reduce((s, g) => s + g.rows.filter((r) => lit.has(r.key)).length, 0);
  const isXiaoquList = lvl === 'village' || lvl === 'xiaoqu';
  const isDirectoryList =
    lvl === 'county' || lvl === 'town' || isXiaoquList || (lvl === 'city' && !!chunkState.data?.direct);

  const villageName = villageCtxCode ? fullPathOf('v:' + villageCtxCode).split(' / ').pop() || nameOf('v:' + villageCtxCode) : '';

  const openRow = (r: Row) => {
    if (r.canDrill) navigate(ctxPathFor(r.key, special), r.key);
    else select(r.key);
  };

  return (
    <div className="explorer">
      <nav className="crumbs" aria-label={t('层级路径')}>
        {crumbs.map((c, i) => (
          <span key={i} className="crumb-item">
            <button
              type="button"
              className={'crumb' + (c.last ? ' last' : '')}
              disabled={c.last}
              onClick={() => navigate(c.keys, c.keys[c.keys.length - 1] ?? null)}
            >
              {c.label}
            </button>
            {/* 分隔符跟在当前级之后：换行时不会出现行首孤立的小箭头 */}
            {i < crumbs.length - 1 && (
              <span className="crumb-sep" aria-hidden="true">
                ›
              </span>
            )}
          </span>
        ))}
      </nav>

      {!loading && !error && (
        <div className="explore-head">
          <span>
            {total > 0 ? `${total} ${unitLabel}` : ''}
            {total > 0 && litCount > 0 ? ` · ${t('已点亮')} ${litCount}` : ''}
          </span>
          <span className="explore-level">{lvl && !isNonCnCountry ? (isDirectoryList ? t('名录级') : lvl === 'country' ? '' : t('面数据')) : ''}</span>
        </div>
      )}

      {/* 地域介绍：仅国家 / 省 / 市 / 县层级展示，按当前上下文节点取人工整理内容 */}
      {lastKey && (lvl === 'country' || lvl === 'province' || lvl === 'city' || lvl === 'county') && (
        <RegionIntro regionKey={lastKey} />
      )}

      {hint && <p className="grain-note">{hint}</p>}

      {loading && (
        <div className="loading-rows" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div className="sk" key={i} />
          ))}
        </div>
      )}

      {error && (
        <div className="load-error">
          <p>{t('目录数据加载失败。')}</p>
          <button type="button" className="btn" onClick={() => window.location.reload()}>
            {t('重新加载')}
          </button>
        </div>
      )}

      {/* 村 / 社区上下文：小区录入入口 */}
      {villageCtxCode && !loading && !error && total > 0 && (
        <div className="xq-tools">
          <span className="xq-tools-text">{t('以下小区由本地录入 · 仅保存在这台电脑')}</span>
          <button type="button" className="btn sm xq-add" onClick={() => openXiaoquDialog(villageCtxCode)}>
            ＋ {t('新增小区')}
          </button>
        </div>
      )}

      {!loading && !error && (
        <div className="groups">
          {groups.map((g, gi) => (
            <section key={gi}>
              {g.title && <h4 className="group-title">{t(g.title)}</h4>}
              <ul className="rows">
                {g.rows.map((r) => {
                  const isSelected = selectedKey === r.key;
                  const isLit = lit.has(r.key);
                  const directory = r.level === 'town' || r.level === 'village';
                  const tag = r.level === 'xiaoqu' ? t('小区') : directory ? t('名录') : '';
                  return (
                    <li key={r.key} className={'row' + (isSelected ? ' is-selected' : '') + (isLit ? ' is-lit' : '')}>
                      <button type="button" className="row-main" onClick={() => openRow(r)} title={r.canDrill ? t('进入下一级') : t('查看详情')}>
                        <span className="row-name">{r.name}</span>
                        {r.sub && <span className="row-sub">{r.sub}</span>}
                      </button>
                      {tag && (
                        <span
                          className={'grain-tag' + (r.level === 'xiaoqu' ? ' is-xiaoqu' : '')}
                          title={r.level === 'xiaoqu' ? t('小区：挂在村 / 社区下的本地自录名录级记录') : t('名录级数据：可盖章与统计，不绘制边界')}
                        >
                          {tag}
                        </span>
                      )}
                      <StampButton row={r} lit={isLit} />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* 村 / 社区下还没有小区时的空态 */}
      {villageCtxCode && !loading && !error && total === 0 && (
        <div className="xq-empty">
          <div className="xq-empty-seal" aria-hidden="true">
            {t('小 区')}
          </div>
          <h3>{t('「{name}」还没有小区记录', { name: villageName })}</h3>
          <p>
            {t('小区是挂在村 / 社区之下的')}<strong>{t('本地自录')}</strong>{t('条目：填写名称与基础字段后即可盖章，并自动上卷点亮所属村 / 社区及各级区划。')}
          </p>
          <button type="button" className="btn primary" onClick={() => openXiaoquDialog(villageCtxCode)}>
            ＋ {t('录入第一个小区')}
          </button>
        </div>
      )}

      {isXiaoquList && !loading && !error && total > 0 && (
        <p className="grain-note">
          {t('小区为')}<strong>{t('本地自录')}</strong>{t('的名录级记录：可盖章并上卷统计到所属村 / 社区及上级区划，地图不绘制边界；名称、类别、建成年份、户数等字段仅保存在本机。')}
        </p>
      )}

      {isDirectoryList && !isXiaoquList && !loading && !error && total > 0 && (
        <p className="grain-note">
          {t('乡镇 / 街道与村 / 社区为')}<strong>{t('名录级')}</strong>{t('数据：可逐级盖章并上卷统计到所属区县。已内置边界包的区县（当前为杭州市域）会在区县及以下叠加乡镇界 / 村界（村界为村点生成的示意界，可在右上角图层开关切换）；其余区县仅定位到区县一层。进入村 / 社区后还可继续录入小区。')}
        </p>
      )}
    </div>
  );
}
