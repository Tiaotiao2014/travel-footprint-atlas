import { useEffect, useMemo, useRef, useState } from 'react';
import { useBootStore, useTrips, useUI } from '../lib/store';
import { useLit } from '../lib/hooks';
import { useLang, useT, localizeName, localeTag } from '../lib/i18n';
import { LEVEL_LABEL, buildLitSet } from '../lib/keys';

interface Achievement {
  id: string;
  icon: string;
  title: string;
  desc: string;
  current: number;
  target: number;
}

export default function TimelineDialog() {
  const t = useT();
  const lang = useLang();
  const open = useUI((s) => s.timelineOpen);
  const close = useUI((s) => s.closeTimeline);
  const visits = useTrips((s) => s.visits);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const world = useBootStore((s) => s.world);
  const meta = useBootStore((s) => s.meta);
  const lit = useLit();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [year, setYear] = useState<string>('all');
  const [posterBusy, setPosterBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    dialogRef.current?.scrollTo({ top: 0 });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, close]);

  const worldName = useMemo(() => new Map(world.map((c) => [c.iso3, c])), [world]);

  const allVisits = useMemo(() => Object.values(visits), [visits]);

  const nameOfVisit = (v: (typeof allVisits)[number]): string => {
    if (v.level === 'country' && v.key.startsWith('c:')) {
      const c = worldName.get(v.key.slice(2));
      if (c) return localizeName(lang, c.zh, c.en, v.name);
    }
    return v.name;
  };

  const years = useMemo(() => {
    const set = new Set<string>();
    for (const v of allVisits) if (v.date && /^\d{4}/.test(v.date)) set.add(v.date.slice(0, 4));
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [allVisits]);

  // 数据变化后若当前选中的年份已不存在，回到「全部」
  useEffect(() => {
    if (year !== 'all' && !years.includes(year)) setYear('all');
  }, [years, year]);

  const filtered = useMemo(() => {
    const list = year === 'all' ? allVisits : allVisits.filter((v) => (v.date ?? '').startsWith(year));
    return [...list].sort((a, b) => {
      if (a.date && b.date && a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.date && !b.date) return -1;
      if (!a.date && b.date) return 1;
      return b.createdAt - a.createdAt;
    });
  }, [allVisits, year]);

  const periodStats = useMemo(() => {
    const litSet = meta ? buildLitSet(filtered.map((v) => v.key), meta.special) : new Set<string>();
    let province = 0;
    let city = 0;
    let county = 0;
    for (const k of litSet) {
      if (k[0] === 'p') province += 1;
      else if (k[0] === 'm') city += 1;
      else if (k[0] === 'a') county += 1;
    }
    const country = filtered.filter((v) => v.level === 'country').length;
    return { country, province, city, county };
  }, [filtered, meta]);

  const stats = useMemo(() => {
    let country = 0;
    let province = 0;
    let city = 0;
    let county = 0;
    let town = 0;
    let village = 0;
    let xq = 0;
    for (const k of lit) {
      if (k[0] === 'c') country += 1;
      else if (k[0] === 'p') province += 1;
      else if (k[0] === 'm') city += 1;
      else if (k[0] === 'a') county += 1;
      else if (k[0] === 's') town += 1;
      else if (k[0] === 'v') village += 1;
      else if (k[0] === 'x') xq += 1;
    }
    // 国家按实际盖章数（避免中国因下级自动点亮而被算作国家足迹）
    country = allVisits.filter((v) => v.level === 'country').length;
    const continents = new Set<string>();
    for (const v of allVisits) {
      if (v.level === 'country' && v.key.startsWith('c:')) {
        const c = worldName.get(v.key.slice(2));
        if (c?.continent) continents.add(c.continent);
      }
    }
    return { country, province, city, county, town, village, xiaoqu: Math.max(xq, Object.keys(xiaoqu).length), continents: continents.size };
  }, [lit, allVisits, worldName, xiaoqu]);

  const chart = useMemo(() => {
    const rows: Array<{ label: string; count: number }> = [];
    if (year === 'all') {
      const byYear = new Map<string, number>();
      for (const v of allVisits) {
        if (v.date && /^\d{4}/.test(v.date)) {
          const y = v.date.slice(0, 4);
          byYear.set(y, (byYear.get(y) ?? 0) + 1);
        }
      }
      const ys = [...byYear.keys()].sort();
      for (const y of ys) rows.push({ label: y, count: byYear.get(y) ?? 0 });
      if (!rows.length) rows.push({ label: String(new Date().getFullYear()), count: 0 });
    } else {
      const counts = new Array(12).fill(0) as number[];
      for (const v of allVisits) {
        if ((v.date ?? '').startsWith(year)) {
          const m = Number(v.date!.slice(5, 7));
          if (m >= 1 && m <= 12) counts[m - 1] += 1;
        }
      }
      const monthFmt = new Intl.DateTimeFormat(localeTag(lang), { month: 'short' });
      for (let i = 0; i < 12; i++) {
        const label = lang === 'zh' || lang === 'zh-TW' ? `${i + 1}月` : monthFmt.format(new Date(2020, i, 1));
        rows.push({ label, count: counts[i] });
      }
    }
    const max = Math.max(1, ...rows.map((r) => r.count));
    return { rows, max };
  }, [allVisits, year, lang]);

  const achievements = useMemo<Achievement[]>(() => {
    const noted = allVisits.filter((v) => (v.note ?? '').trim().length > 0).length;
    const byYear = new Map<string, number>();
    for (const v of allVisits) if (v.date) byYear.set(v.date.slice(0, 4), (byYear.get(v.date.slice(0, 4)) ?? 0) + 1);
    const bestYear = Math.max(0, ...byYear.values());
    const levelsCovered = new Set(allVisits.map((v) => v.level)).size;
    return [
      { id: 'first', icon: '印', title: t('第一枚印章'), desc: t('盖章标记第一个到访地点'), current: allVisits.length, target: 1 },
      { id: 'countries10', icon: '国', title: t('十国足迹'), desc: t('到访 10 个国家'), current: stats.country, target: 10 },
      { id: 'five-continents', icon: '洲', title: t('五洲来客'), desc: t('足迹覆盖 5 个大洲'), current: stats.continents, target: 5 },
      { id: 'seven-continents', icon: '球', title: t('环游世界'), desc: t('足迹覆盖 7 个大洲'), current: stats.continents, target: 7 },
      { id: 'provinces10', icon: '省', title: t('省级行者'), desc: t('点亮 10 个省级行政区'), current: stats.province, target: 10 },
      { id: 'provinces34', icon: '华', title: t('走遍神州'), desc: t('点亮 34 个省级行政区'), current: stats.province, target: 34 },
      { id: 'cities10', icon: '城', title: t('十城漫游'), desc: t('到访 10 个地市'), current: stats.city, target: 10 },
      { id: 'counties50', icon: '县', title: t('县域探索'), desc: t('到访 50 个区县'), current: stats.county, target: 50 },
      { id: 'towns10', icon: '镇', title: t('深入乡镇'), desc: t('到访 10 个乡镇 / 街道'), current: stats.town, target: 10 },
      { id: 'villages10', icon: '村', title: t('乡野足迹'), desc: t('到访 10 个村 / 社区'), current: stats.village, target: 10 },
      { id: 'xiaoqu5', icon: '家', title: t('小区收藏家'), desc: t('录入或到访 5 个小区'), current: stats.xiaoqu, target: 5 },
      { id: 'all-levels', icon: '全', title: t('全层级收藏'), desc: t('足迹覆盖全部 8 个行政层级'), current: levelsCovered, target: 8 },
      { id: 'recorder', icon: '记', title: t('记录者'), desc: t('为 10 条足迹写下备注'), current: noted, target: 10 },
      { id: 'year5', icon: '年', title: t('年度回忆'), desc: t('同一年留下 5 条带日期的足迹'), current: bestYear, target: 5 },
    ];
  }, [allVisits, stats, t]);

  const unlockedCount = achievements.filter((a) => a.current >= a.target).length;

  const exportPoster = async () => {
    setPosterBusy(true);
    try {
      const W = 1200;
      const H = 1600;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas unavailable');
      const serif = '"Noto Serif SC", "Songti SC", "SimSun", Georgia, serif';
      const sans = '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", Arial, sans-serif';
      // 纸面底色
      ctx.fillStyle = '#f7f0e1';
      ctx.fillRect(0, 0, W, H);
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, 'rgba(255,252,244,0.85)');
      grad.addColorStop(0.55, 'rgba(247,240,225,0)');
      grad.addColorStop(1, 'rgba(196,170,120,0.18)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#b9a888';
      ctx.lineWidth = 3;
      ctx.strokeRect(42, 42, W - 84, H - 84);
      ctx.strokeStyle = 'rgba(185,168,136,0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(54, 54, W - 108, H - 108);

      // 标题
      ctx.fillStyle = '#8a7860';
      ctx.font = `600 24px ${sans}`;
      ctx.textAlign = 'center';
      ctx.fillText('TRAVEL FOOTPRINT ATLAS', W / 2, 120);
      ctx.fillStyle = '#2b241a';
      ctx.font = `700 84px ${serif}`;
      ctx.fillText(year === 'all' ? t('行迹 · 年度回顾') : t('行迹 · {year} 年度回顾', { year }), W / 2, 220);
      ctx.strokeStyle = '#c0392a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 70, 250);
      ctx.lineTo(W / 2 + 70, 250);
      ctx.stroke();

      // 概览数字
      const cards: Array<[string, number, string]> = [
        [t('足迹'), allVisits.length, t('条')],
        [t('国家'), stats.country, t('国')],
        [t('省级'), stats.province, t('个')],
        [t('地市'), stats.city, t('座')],
        [t('区县'), stats.county, t('个')],
        [t('大洲'), stats.continents, t('个')],
      ];
      const cw = 168;
      const gap = 14;
      const startX = (W - (cards.length * cw + (cards.length - 1) * gap)) / 2;
      cards.forEach(([label, value, unit], i) => {
        const x = startX + i * (cw + gap);
        const y = 300;
        ctx.fillStyle = 'rgba(255,252,244,0.72)';
        ctx.strokeStyle = 'rgba(185,168,136,0.75)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(x, y, cw, 128);
        ctx.strokeRect(x, y, cw, 128);
        ctx.fillStyle = '#2b241a';
        ctx.font = `700 50px ${serif}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(value), x + cw / 2, y + 68);
        ctx.fillStyle = '#746957';
        ctx.font = `500 20px ${sans}`;
        ctx.fillText(`${label} · ${unit}`, x + cw / 2, y + 102);
      });

      // 柱状图
      const chartTop = 500;
      const chartBottom = 840;
      const chartLeft = 130;
      const chartRight = W - 130;
      const chartH = chartBottom - chartTop;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#2b241a';
      ctx.font = `700 30px ${serif}`;
      ctx.fillText(year === 'all' ? t('逐年足迹') : t('{year} 每月足迹', { year }), chartLeft, 470);
      ctx.strokeStyle = 'rgba(185,168,136,0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(chartLeft, chartBottom);
      ctx.lineTo(chartRight, chartBottom);
      ctx.stroke();
      const n = chart.rows.length;
      const slot = (chartRight - chartLeft) / Math.max(1, n);
      const barW = Math.min(58, slot * 0.58);
      chart.rows.forEach((r, i) => {
        const h = r.count === 0 ? 0 : Math.max(8, (r.count / chart.max) * chartH);
        const x = chartLeft + i * slot + (slot - barW) / 2;
        ctx.fillStyle = i === n - 1 && year === 'all' ? '#c0392a' : '#a5543c';
        ctx.fillRect(x, chartBottom - h, barW, h);
        ctx.fillStyle = '#4d4436';
        ctx.font = `500 18px ${sans}`;
        ctx.textAlign = 'center';
        ctx.fillText(r.label, x + barW / 2, chartBottom + 28);
        if (r.count > 0) {
          ctx.fillStyle = '#2b241a';
          ctx.font = `600 17px ${sans}`;
          ctx.fillText(String(r.count), x + barW / 2, chartBottom - h - 8);
        }
      });

      // 地点列表
      const listTop = 930;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#2b241a';
      ctx.font = `700 30px ${serif}`;
      ctx.fillText(t('代表性足迹'), 130, listTop);
      ctx.font = `500 22px ${sans}`;
      const topItems = filtered.slice(0, 10);
      if (!topItems.length) {
        ctx.fillStyle = '#746957';
        ctx.fillText(t('尚未记录该时段的足迹'), 130, listTop + 52);
      } else {
        topItems.forEach((v, i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          const x = 130 + col * 480;
          const y = listTop + 52 + row * 46;
          ctx.fillStyle = '#a5543c';
          ctx.font = `600 20px ${serif}`;
          ctx.fillText(String(i + 1).padStart(2, '0'), x, y);
          ctx.fillStyle = '#2b241a';
          ctx.font = `600 22px ${sans}`;
          ctx.fillText(nameOfVisit(v).slice(0, 12), x + 40, y);
          ctx.fillStyle = '#746957';
          ctx.font = `400 17px ${sans}`;
          const tag = `${t(LEVEL_LABEL[v.level])}${v.date ? ' · ' + v.date : ''}`;
          ctx.fillText(tag.slice(0, 22), x + 220, y);
        });
      }

      // 成就
      const achTop = 1270;
      ctx.fillStyle = '#2b241a';
      ctx.font = `700 30px ${serif}`;
      ctx.fillText(t('成就徽章'), 130, achTop);
      ctx.fillStyle = '#746957';
      ctx.font = `500 20px ${sans}`;
      ctx.fillText(t('已解锁 {a} / {b}', { a: unlockedCount, b: achievements.length }), 130 + 150, achTop);
      const unlocked = achievements.filter((a) => a.current >= a.target).slice(0, 10);
      unlocked.forEach((a, i) => {
        const x = 130 + i * 94;
        const y = achTop + 34;
        ctx.fillStyle = '#fbf6ea';
        ctx.strokeStyle = '#c0392a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x + 30, y + 30, 28, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#c0392a';
        ctx.font = `700 28px ${serif}`;
        ctx.textAlign = 'center';
        ctx.fillText(a.icon, x + 30, y + 40);
        ctx.textAlign = 'left';
      });

      // 页脚
      ctx.fillStyle = '#8a7860';
      ctx.font = `500 18px ${sans}`;
      ctx.textAlign = 'center';
      ctx.fillText(`${t('行迹 · 旅行足迹图志')} · ${t('生成于')} ${new Date().toLocaleDateString(localeTag(lang))} · ${t('纯本地 · 无上传')}`, W / 2, H - 82);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('poster failed');
      const url = URL.createObjectURL(blob);
      const d = new Date();
      const p2 = (x: number) => String(x).padStart(2, '0');
      const name = `xingji-review-${year === 'all' ? 'all' : year}-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`;
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      useUI.getState().showToast({ kind: 'info', title: t('已导出年度海报'), sub: name });
    } catch (e) {
      useUI.getState().showToast({ kind: 'info', title: t('海报导出失败'), sub: e instanceof Error ? e.message : String(e) });
    } finally {
      setPosterBusy(false);
    }
  };

  if (!open || !meta) return null;

  // 按月 / 年分组时间线
  const groups = new Map<string, typeof filtered>();
  for (const v of filtered) {
    const key = v.date ? v.date.slice(0, 7) : t('未标日期');
    const arr = groups.get(key) ?? [];
    arr.push(v);
    groups.set(key, arr);
  }

  return (
    <div
      className="xq-overlay st-overlay tl-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="xq-dialog settings-dialog tl-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tl-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <p className="eyebrow">{t('Timeline · 年度回顾')}</p>
        <h2 id="tl-title" className="xq-title">
          {t('足迹时间线')}
        </h2>
        <p className="xq-belong">
          {t('按年份回顾足迹、生成海报，并查看成就徽章')}
          <span className="xq-belong-tag">{t('纯本地生成')}</span>
        </p>

        <div className="tl-yearbar" role="tablist" aria-label={t('选择年份')}>
          <button type="button" role="tab" aria-selected={year === 'all'} className={'st-seg-btn' + (year === 'all' ? ' is-on' : '')} onClick={() => setYear('all')}>
            {t('全部')}
          </button>
          {years.map((y) => (
            <button key={y} type="button" role="tab" aria-selected={year === y} className={'st-seg-btn' + (year === y ? ' is-on' : '')} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>

        <section className="tl-summary" aria-label={t('阶段概览')}>
          <div className="tl-stat">
            <b>{filtered.length}</b>
            <span>{t('时段内足迹')}</span>
          </div>
          <div className="tl-stat">
            <b>{periodStats.country}</b>
            <span>{t('国家')}</span>
          </div>
          <div className="tl-stat">
            <b>{periodStats.province}</b>
            <span>{t('省级')}</span>
          </div>
          <div className="tl-stat">
            <b>{periodStats.city}</b>
            <span>{t('地市')}</span>
          </div>
          <div className="tl-stat">
            <b>{periodStats.county}</b>
            <span>{t('区县')}</span>
          </div>
          <div className="tl-stat">
            <b>{unlockedCount}/{achievements.length}</b>
            <span>{t('成就')}</span>
          </div>
        </section>

        <section className="tl-chart" aria-label={t('足迹分布')}>
          {chart.rows.map((r) => (
            <div className="tl-bar-col" key={r.label} title={`${r.label}: ${r.count}`}>
              <span className="tl-bar-num">{r.count || ''}</span>
              <i style={{ height: `${Math.max(r.count ? 6 : 0, Math.round((r.count / chart.max) * 100))}%` }} />
              <span className="tl-bar-label">{r.label}</span>
            </div>
          ))}
        </section>

        <section className="tl-ach" aria-label={t('成就徽章')}>
          <div className="tl-sec-head">
            <h3>{t('成就徽章')}</h3>
            <span>{t('已解锁 {a} / {b}', { a: unlockedCount, b: achievements.length })}</span>
          </div>
          <div className="tl-ach-grid">
            {achievements.map((a) => {
              const on = a.current >= a.target;
              const pct = Math.min(100, Math.round((Math.min(a.current, a.target) / a.target) * 100));
              return (
                <div key={a.id} className={'tl-ach-card' + (on ? ' is-on' : '')} title={a.desc}>
                  <span className="tl-ach-icon" aria-hidden="true">{a.icon}</span>
                  <div className="tl-ach-body">
                    <b>{a.title}</b>
                    <small>{a.desc}</small>
                    <i className="tl-ach-bar">
                      <span style={{ width: `${pct}%` }} />
                    </i>
                    <em>{Math.min(a.current, a.target)} / {a.target}</em>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="tl-timeline" aria-label={t('足迹时间线')}>
          <div className="tl-sec-head">
            <h3>{t('时间线')}</h3>
            <span>{t('共 {n} 条', { n: filtered.length })}</span>
          </div>
          {groups.size === 0 && <p className="tl-empty">{t('该时段还没有足迹。去「探索」盖章，或在足迹页补上到访日期后再回来看看。')}</p>}
          {[...groups.entries()].map(([month, items]) => (
            <div className="tl-group" key={month}>
              <h4>{month}</h4>
              <ul>
                {items.map((v) => (
                  <li key={v.key}>
                    <span className="tl-date">{v.date ?? '—'}</span>
                    <span className="tl-name">{nameOfVisit(v)}</span>
                    <span className={'chip' + (['town', 'village', 'xiaoqu'].includes(v.level) ? ' dir' : '')}>{t(LEVEL_LABEL[v.level])}</span>
                    {v.note && <span className="tl-note">{v.note}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <div className="st-foot">
          <span className="st-saved" role="status">
            {t('海报以 PNG 导出到本地，不上传任何数据')}
          </span>
          <div className="st-actions">
            <button type="button" className="btn" onClick={() => void exportPoster()} disabled={posterBusy}>
              {posterBusy ? t('正在生成海报…') : t('导出年度海报 PNG')}
            </button>
            <button type="button" className="btn primary" onClick={close}>
              {t('完成')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
