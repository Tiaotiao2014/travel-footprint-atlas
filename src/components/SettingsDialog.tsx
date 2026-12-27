import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BASEMAP_OPTIONS,
  BASEMAP_STYLE_URL,
  DEFAULT_SETTINGS,
  localDateKey,
  useRefreshStatus,
  useSettings,
  type HomeView,
  type Settings,
} from '../lib/settings';
import {
  cancelOfflineDownload,
  countPackTiles,
  deleteOfflinePack,
  downloadOfflinePack,
  formatBytes,
  useOfflinePack,
  type OfflineDetail,
  type OfflineScope,
} from '../lib/offline';
import { useUI } from '../lib/store';
import DataTransferSection from './DataTransferSection';
import { LANGUAGES, useT, useLang, localeTag } from '../lib/i18n';

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={'st-switch' + (checked ? ' is-on' : '')}
      onClick={() => onChange(!checked)}
    >
      <span className="st-knob" />
    </button>
  );
}

const HOME_VIEWS: Array<[HomeView, string]> = [
  ['world', '世界 · 球体'],
  ['china', '中国 · 省市'],
];

const SCOPES: Array<[OfflineScope, string]> = [
  ['view', '当前视野'],
  ['china', '中国'],
  ['world', '世界'],
];

const DETAILS: Array<[OfflineDetail, string]> = [
  ['overview', '概览'],
  ['standard', '标准'],
  ['fine', '细致'],
];

function fmtTime(ts: number | null, locale = 'zh-CN'): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const date = `${d.getMonth() + 1}/${d.getDate()}`;
  const time = d.toLocaleTimeString(locale, { hour12: false });
  return `${date} ${time}`;
}

export default function SettingsDialog() {
  const t = useT();
  const lang = useLang();
  const open = useUI((s) => s.settingsOpen);
  const close = useUI((s) => s.closeSettings);
  const showToast = useUI((s) => s.showToast);
  const openGuide = useUI((s) => s.openGuide);
  const openTour = useUI((s) => s.openTour);
  const settings = useSettings((s) => s.settings);
  const setSetting = useSettings((s) => s.setSetting);
  const resetSettings = useSettings((s) => s.resetSettings);
  const [flash, setFlash] = useState(0);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [scope, setScope] = useState<OfflineScope>('view');
  const [detail, setDetail] = useState<OfflineDetail>('standard');
  const [estTick, setEstTick] = useState(0);
  const manifest = useOfflinePack((s) => s.manifest);
  const busy = useOfflinePack((s) => s.busy);
  const phase = useOfflinePack((s) => s.phase);
  const done = useOfflinePack((s) => s.done);
  const total = useOfflinePack((s) => s.total);
  const packError = useOfflinePack((s) => s.error);
  const packBytes = useOfflinePack((s) => s.bytes);
  const runCount = useRefreshStatus((s) => s.count);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    setEstTick((n) => n + 1);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, close]);

  // 监听联网状态（用于配置行提示；自动刷新逻辑在 MapView 中执行）
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const est = useMemo(() => {
    void estTick;
    const p = countPackTiles(scope, detail);
    return { ...p, mb: p.bytes / 1024 / 1024 };
  }, [scope, detail, estTick]);

  if (!open) return null;

  const change = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    if (settings[key] === value) return;
    setSetting(key, value);
    setFlash((n) => n + 1);
  };

  const today = localDateKey();
  const doneToday = settings.refreshLastDate === today;
  const timeText = (ts: number | null) => (ts ? new Date(ts).toLocaleTimeString(localeTag(lang), { hour12: false }) : '—');
  const refreshConfig = settings.refreshEnabled
    ? t('当前配置：已开启 · 每天最多自动检查并下载一次新地图或更新数据') + (online ? '' : t(' · 当前离线，联网后检查'))
    : t('当前配置：已关闭，不会自动检查更新');
  const refreshSub = settings.refreshEnabled
    ? doneToday
      ? t('今日已执行（{time}）· 当天再次联网不重复，明天再检查', { time: timeText(settings.refreshLastAt) })
      : online
        ? t('今日尚未检查：联网后将自动检查并下载一次')
        : t('当前离线，暂不检查；恢复联网后若今日未执行则自动检查')
    : t('开启后每天最多执行一次，避免频繁下载（区划调整频率较低）');

  const isDefault = (Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>).every((k) => settings[k] === DEFAULT_SETTINGS[k]);

  const reset = () => {
    resetSettings();
    setFlash((n) => n + 1);
    showToast({ kind: 'info', title: t('已恢复默认设置') });
  };

  const onDeletePack = async () => {
    if (!window.confirm(t('删除已下载的离线底图缓存？删除后离线状态下将无法浏览底图。'))) return;
    await deleteOfflinePack();
    setFlash((n) => n + 1);
    showToast({ kind: 'info', title: t('已删除离线底图缓存') });
  };

  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

  return (
    <div
      className="xq-overlay st-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="xq-dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="st-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <p className="eyebrow">{t('Preferences · 偏好设置')}</p>
        <h2 id="st-title" className="xq-title">
          {t('设置')}
        </h2>
        <p className="xq-belong">
          {t('仅保存在这台电脑')}
          <span className="xq-belong-tag">{t('即改即生效')}</span>
        </p>

        <section className="st-section" aria-labelledby="st-lang-title">
          <div className="st-head">
            <h3 id="st-lang-title">{t('界面语言')}</h3>
            <p>{t('切换后全部界面文案、按钮、提示、列表与国家名称立即更新；缺少译文的条目回退为简体中文。当前页面与选择状态保持不变。')}</p>
          </div>
          <div className="st-seg st-lang-seg" role="radiogroup" aria-label={t('界面语言')}>
            {LANGUAGES.map((l) => {
              const on = settings.language === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={'st-seg-btn' + (on ? ' is-on' : '')}
                  onClick={() => change('language', l.id)}
                  lang={l.id === 'zh' ? 'zh-CN' : 'en'}
                >
                  {l.native}
                </button>
              );
            })}
          </div>
        </section>

        <section className="st-section" aria-labelledby="st-basemap-title">
          <div className="st-head">
            <h3 id="st-basemap-title">{t('底图样式')}</h3>
            <p>{t('切换后地图当即重绘；足迹着色、盖章与搜索不受影响。')}</p>
          </div>
          <div className="st-basemaps" role="radiogroup" aria-label={t('底图样式')}>
            {BASEMAP_OPTIONS.map((o) => {
              const on = settings.basemap === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={'st-bm' + (on ? ' is-on' : '')}
                  onClick={() => change('basemap', o.id)}
                >
                  <span className="st-bm-name">
                    {t(o.name)}
                    {on && (
                      <i className="st-check" aria-hidden="true">
                        ✓
                      </i>
                    )}
                  </span>
                  <span className="st-bm-desc">{t(o.desc)}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="st-section" aria-label={t('浏览与显示')}>
          <div className="st-row">
            <div className="st-head">
              <h3>{t('启动视图')}</h3>
              <p>{t('下次打开「行迹」时首先进入的视图。')}</p>
            </div>
            <div className="st-seg" role="radiogroup" aria-label={t('启动视图')}>
              {HOME_VIEWS.map(([id, label]) => {
                const on = settings.homeView === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={'st-seg-btn' + (on ? ' is-on' : '')}
                    onClick={() => change('homeView', id)}
                  >
                    {t(label)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="st-row">
            <div className="st-head">
              <h3>{t('已点亮项置顶')}</h3>
              <p>{t('每一级列表中，把已盖章或已因上下级足迹点亮的条目排到最前。')}</p>
            </div>
            <Switch checked={settings.pinVisited} onChange={(v) => change('pinVisited', v)} label={t('已点亮项置顶')} />
          </div>

          <div className="st-row">
            <div className="st-head">
              <h3>{t('盖章印章动效')}</h3>
              <p>{t('关闭后盖章只显示顶部简洁提示，不再播放压印动画。')}</p>
            </div>
            <Switch checked={settings.sealAnimation} onChange={(v) => change('sealAnimation', v)} label={t('盖章印章动效')} />
          </div>

          <div className="st-row">
            <div className="st-head">
              <h3>{t('区划边界叠加')}</h3>
              <p>{t('进入区县及以下时，在地图上叠加乡镇 / 街道与村 / 社区边界（当前内置杭州市域；村界由村点生成示意界）；也可在地图右上角图层开关随时切换。')}</p>
            </div>
            <div className="st-toggle-pair" role="group" aria-label={t('区划边界叠加')}>
              <button
                type="button"
                role="switch"
                aria-checked={settings.showTowns}
                aria-label={t('显示乡镇 / 街道边界')}
                className={'st-chip' + (settings.showTowns ? ' is-on' : '')}
                onClick={() => change('showTowns', !settings.showTowns)}
              >
                {t('乡镇界')}
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={settings.showVillages}
                aria-label={t('显示村 / 社区边界')}
                className={'st-chip' + (settings.showVillages ? ' is-on' : '')}
                onClick={() => change('showVillages', !settings.showVillages)}
              >
                {t('村界')}
              </button>
            </div>
          </div>

          <div className="st-row st-row-refresh">
            <div className="st-head">
              <h3>{t('联网时自动更新地图（每日一次）')}</h3>
              <p>{t('按本地自然日计算：每天最多自动检查并下载一次新地图或更新数据；当天已执行后再次联网不重复，次日再执行。')}</p>
            </div>
            <Switch
              checked={settings.refreshEnabled}
              onChange={(v) => change('refreshEnabled', v)}
              label={t('联网时自动更新地图（每日一次）')}
            />
          </div>

          <div className="st-refresh-sub">
            <p className="st-config" role="status">
              {refreshConfig}
              <span className="st-config-sub">{refreshSub}</span>
              {runCount > 0 && <span className="st-config-sub">{t('本次打开累计自动检查 {n} 次', { n: runCount })}</span>}
            </p>
          </div>
        </section>

        <section className="st-section" aria-labelledby="st-offline-title">
          <div className="st-head">
            <h3 id="st-offline-title">{t('离线底图')}</h3>
            <p>{t('把当前底图样式与指定范围的瓦片下载到本机浏览器；断网后仍可浏览底图（已下载范围与细节层级）。')}</p>
          </div>
          <div className="st-offline">
            <div className="st-offline-line">
              <span className="st-label">{t('下载范围')}</span>
              <div className="st-seg" role="radiogroup" aria-label={t('离线底图范围')}>
                {SCOPES.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={scope === id}
                    className={'st-seg-btn' + (scope === id ? ' is-on' : '')}
                    onClick={() => setScope(id)}
                    disabled={busy}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
              <div className="st-seg" role="radiogroup" aria-label={t('离线底图细节')}>
                {DETAILS.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={detail === id}
                    className={'st-seg-btn' + (detail === id ? ' is-on' : '')}
                    onClick={() => setDetail(id)}
                    disabled={busy}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
            </div>
            <p className="st-offline-est">
              {t('将下载约')} <b>{est.count.toLocaleString(localeTag(lang))}</b> {t('张矢量瓦片')}（z{est.minZoom}–z{est.maxZoom}）· {t('预计')}{' '}
              <b>{est.mb < 1 ? t('不足 1 MB') : t('约 {n} MB', { n: Math.round(est.mb) })}</b>
            </p>
            {manifest ? (
              <p className="st-config" role="status">
                {t('已存离线包：')}{manifest.label}
                <span className="st-config-sub">
                  {manifest.tiles} {t('张瓦片')} · {formatBytes(manifest.bytes)} · {t('更新于')} {fmtTime(manifest.updatedAt, localeTag(lang))}
                  {manifest.failed > 0 ? ` · ${t('{n} 张未取到', { n: manifest.failed })}` : ''}
                </span>
              </p>
            ) : (
              <p className="st-offline-empty">{t('尚未生成离线包；联网后点击下方按钮即可下载。')}</p>
            )}
            {busy && (
              <div className="st-progress" role="status" aria-live="polite">
                <div className="st-progress-text">
                  <span>{phase ? t(phase) : t('下载中…')}</span>
                  <span>
                    {done}/{total} · {formatBytes(packBytes)}
                  </span>
                </div>
                <div className="st-progress-bar">
                  <i style={{ width: `${pct}%` }} />
                </div>
              </div>
            )}
            {packError && (
              <p className="st-error" role="alert">
                {packError}
              </p>
            )}
            <div className="st-offline-actions">
              {!busy ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void downloadOfflinePack(scope, detail, BASEMAP_STYLE_URL[settings.basemap])}
                  disabled={!online}
                  title={online ? t('下载并缓存离线底图到本机') : t('当前离线，无法下载')}
                >
                  {t('生成并下载离线底图')}
                </button>
              ) : (
                <button type="button" className="btn" onClick={() => cancelOfflineDownload()}>
                  {t('取消下载')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => void onDeletePack()} disabled={!manifest || busy}>
                {t('删除离线包')}
              </button>
            </div>
          </div>
        </section>

        <section className="st-section" aria-labelledby="st-help-title">
          <div className="st-head">
            <h3 id="st-help-title">{t('使用说明')}</h3>
            <p>{t('从探索盖章、搜索、地图操作到设置与数据备份的完整使用文档；首次打开会自动显示新手导览，也可在这里重看。')}</p>
          </div>
          <ul className="st-help-list">
            <li>{t('探索与盖章：按层级浏览，点圆圈盖章；足迹页补日期 / 备注，下级足迹自动点亮上级。')}</li>
            <li>{t('地图：世界 / 中国切换、返回上一级、搜索、指北针、缩放、图层与图例；设置里可换底图、语言与离线底图。')}</li>
            <li>{t('数据：绑定本地数据文件夹自动保存；设置 → 数据导入 / 导出可备份或恢复 JSON。')}</li>
          </ul>
          <div className="st-help-actions">
            <button type="button" className="btn primary" onClick={openGuide}>
              {t('打开使用说明')}
            </button>
            <button type="button" className="btn" onClick={openTour}>
              {t('重新查看新手导览')}
            </button>
          </div>
        </section>

        <DataTransferSection />

        <div className="st-foot">
          <span className="st-saved" key={flash} role="status">
            ✓ {t('已保存到本机')}
          </span>
          <div className="st-actions">
            <button type="button" className="btn" onClick={reset} disabled={isDefault}>
              {t('恢复默认')}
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
