import { useMemo } from 'react';
import { useBootStore, useTrips, useUI } from '../lib/store';
import { useLit } from '../lib/hooks';
import SearchBox from './SearchBox';
import Explorer from './Explorer';
import VisitsPanel from './VisitsPanel';
import PersistenceBanner from './PersistenceBanner';
import { usePersistence } from '../lib/persistence';
import { useStorageHealth } from '../lib/safeStorage';

function fmt(n: number): string {
  return n.toLocaleString('zh-CN');
}

function Stats() {
  const totals = useBootStore((s) => s.meta!.totals);
  const lit = useLit();
  const xiaoquTotal = useTrips((s) => Object.keys(s.xiaoqu).length);
  const counts = useMemo(() => {
    let country = 0;
    let region = 0;
    let province = 0;
    let city = 0;
    let county = 0;
    let town = 0;
    let village = 0;
    let xiaoqu = 0;
    for (const k of lit) {
      switch (k[0]) {
        case 'c':
          country += 1;
          break;
        case 'r':
          region += 1;
          break;
        case 'p':
          province += 1;
          break;
        case 'm':
          city += 1;
          break;
        case 'a':
          county += 1;
          break;
        case 's':
          town += 1;
          break;
        case 'v':
          village += 1;
          break;
        case 'x':
          xiaoqu += 1;
          break;
      }
    }
    return { country, region, province, city, county, town, village, xiaoqu };
  }, [lit]);

  const cells: Array<[string, number, number]> = [
    ['国家', counts.country, totals.countries],
    ['省级', counts.province, totals.provinces],
    ['地市', counts.city, totals.cities],
    ['区县', counts.county, totals.areas],
  ];

  return (
    <div className="stats-block">
      <div className="stats" role="group" aria-label="足迹统计">
        {cells.map(([label, n, total]) => (
          <div className="stat" key={label}>
            <div className="stat-num">
              {fmt(n)}
              <small>/ {fmt(total)}</small>
            </div>
            <div className="stat-label">{label}</div>
          </div>
        ))}
      </div>
      <div className="stats-deep">
        <span>
          乡镇街道 <b>{fmt(counts.town)}</b> / {fmt(totals.towns)}
        </span>
        <span>
          村社区 <b>{fmt(counts.village)}</b> / {fmt(totals.villages)}
        </span>
        <span title="小区为本地自录，按已盖章的小区计数">
          小区 <b>{fmt(counts.xiaoqu)}</b>
          {xiaoquTotal > counts.xiaoqu ? ` / 已录 ${fmt(xiaoquTotal)}` : ''}
        </span>
        {counts.region > 0 && (
          <span title="已盖章的境外一级行政区（Natural Earth Admin-1）">
            境外一级 <b>{fmt(counts.region)}</b>
          </span>
        )}
      </div>
    </div>
  );
}

export default function Sidebar() {
  const tab = useUI((s) => s.tab);
  const setTab = useUI((s) => s.setTab);
  const openSettings = useUI((s) => s.openSettings);
  const openPersistence = useUI((s) => s.openPersistence);
  const visitsCount = useTrips((s) => Object.keys(s.visits).length);
  const fileState = usePersistence((s) => s.fileState);
  const handlePersisted = usePersistence((s) => s.handlePersisted);
  const localAvailable = useStorageHealth((s) => s.localAvailable);
  const storeLabel = !localAvailable
    ? '仅本次会话'
    : fileState === 'ready'
      ? handlePersisted
        ? '数据文件已连接'
        : '数据文件（本次会话）'
      : fileState === 'needs-permission'
        ? '数据文件待授权'
        : fileState === 'corrupt' || fileState === 'write-error' || fileState === 'error'
          ? '数据文件异常'
          : '浏览器本地存储';

  return (
    <aside className="atlas">
      <header className="masthead">
        <div className="masthead-top">
          <div>
            <p className="eyebrow">Travel Footprint Atlas</p>
            <h1 className="brand">
              行迹<span className="brand-dot">·</span>
              <span className="brand-sub">旅行足迹图志</span>
            </h1>
          </div>
          {/* 印章读序：右列自上而下，再左列 —— 右列 行/迹，左列 之/印 */}
          <div className="seal" aria-hidden="true">
            <span>之</span>
            <span>印</span>
            <span>行</span>
            <span>迹</span>
          </div>
        </div>
        <Stats />
      </header>

      <SearchBox />

      <nav className="tabs" role="tablist" aria-label="侧栏视图">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'explore'}
          className={'tab' + (tab === 'explore' ? ' is-active' : '')}
          onClick={() => setTab('explore')}
        >
          探索
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'visits'}
          className={'tab' + (tab === 'visits' ? ' is-active' : '')}
          onClick={() => setTab('visits')}
        >
          足迹<span className="tab-count">{visitsCount}</span>
        </button>
      </nav>

      <PersistenceBanner />

      <div className="atlas-body">{tab === 'explore' ? <Explorer /> : <VisitsPanel />}</div>

      <footer className="atlas-foot">
        <span className="atlas-foot-left">
          <button
            type="button"
            className="foot-link"
            onClick={openPersistence}
            title={`数据文件夹与持久化状态（${storeLabel}）`}
          >
            <svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true">
              <ellipse cx="10" cy="5" rx="6" ry="2.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
              <path d="M4 5v5c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4V5M4 10v5c0 1.3 2.7 2.4 6 2.4s6-1.1 6-2.4v-5" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            数据
          </button>
          <button type="button" className="foot-link" onClick={openSettings} title="设置（底图 · 显示 · 离线底图 · 数据导入 / 导出）">
            <svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true">
              <circle cx="10" cy="10" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path
                d="M10 2.6v2.2M10 15.2v2.2M2.6 10h2.2M15.2 10h2.2M4.8 4.8l1.5 1.5M13.7 13.7l1.5 1.5M15.2 4.8l-1.5 1.5M6.3 13.7l-1.5 1.5"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
            设置
          </button>
          <span className={'foot-status is-' + (fileState === 'ready' && handlePersisted ? 'ok' : !localAvailable ? 'bad' : 'local')} title={`当前保存方式：${storeLabel}；「数据」管理本地文件夹，「设置」内可导入 / 导出备份`}>
            {storeLabel} · 无账号 · 无遥测
          </span>
        </span>
        <span>AGPL-3.0</span>
      </footer>
    </aside>
  );
}
