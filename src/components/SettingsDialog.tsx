import { useEffect, useRef, useState } from 'react';
import {
  BASEMAP_OPTIONS,
  DEFAULT_SETTINGS,
  formatInterval,
  REFRESH_INTERVAL_MAX,
  REFRESH_INTERVAL_MIN,
  REFRESH_PRESETS,
  useRefreshStatus,
  useSettings,
  type HomeView,
  type Settings,
} from '../lib/settings';
import { useUI } from '../lib/store';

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

export default function SettingsDialog() {
  const open = useUI((s) => s.settingsOpen);
  const close = useUI((s) => s.closeSettings);
  const showToast = useUI((s) => s.showToast);
  const settings = useSettings((s) => s.settings);
  const setSetting = useSettings((s) => s.setSetting);
  const resetSettings = useSettings((s) => s.resetSettings);
  const [flash, setFlash] = useState(0);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [intervalText, setIntervalText] = useState(String(settings.refreshIntervalSec));
  const [intervalError, setIntervalError] = useState<string | null>(null);
  const lastRefreshAt = useRefreshStatus((s) => s.lastAt);
  const refreshCount = useRefreshStatus((s) => s.count);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, close]);

  // 监听联网状态（用于配置行提示；刷新本身在 MapView 的定时器里判断）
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

  // 设置值被外部改变（如恢复默认）时同步输入框
  useEffect(() => {
    setIntervalText(String(settings.refreshIntervalSec));
    setIntervalError(null);
  }, [settings.refreshIntervalSec]);

  if (!open) return null;

  const change = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    if (settings[key] === value) return;
    setSetting(key, value);
    setFlash((n) => n + 1);
  };

  const applyPreset = (sec: number) => {
    setIntervalText(String(sec));
    setIntervalError(null);
    change('refreshIntervalSec', sec);
  };

  const onIntervalChange = (raw: string) => {
    const clean = raw.replace(/[^\d]/g, '').slice(0, 6);
    setIntervalText(clean);
    if (clean === '') {
      setIntervalError(null);
      return;
    }
    const n = Number(clean);
    if (n >= REFRESH_INTERVAL_MIN && n <= REFRESH_INTERVAL_MAX) {
      setIntervalError(null);
      change('refreshIntervalSec', n);
    } else {
      setIntervalError(`请输入 ${REFRESH_INTERVAL_MIN}–${REFRESH_INTERVAL_MAX} 之间的整数秒`);
    }
  };

  const onIntervalBlur = () => {
    // 失焦时若输入非法：恢复为已保存的间隔
    if (intervalError) {
      setIntervalText(String(settings.refreshIntervalSec));
      setIntervalError(null);
    }
  };

  const timeText = (ts: number) => new Date(ts).toLocaleTimeString('zh-CN', { hour12: false });
  const refreshConfig = settings.refreshEnabled
    ? `当前配置：已开启 · 每 ${formatInterval(settings.refreshIntervalSec)}刷新一次${online ? '' : ' · 当前离线，暂不刷新'}`
    : '当前配置：已关闭，不会自动刷新地图';
  const refreshSub = settings.refreshEnabled
    ? intervalError
      ? `输入合法后立即生效；当前仍按已保存的 ${settings.refreshIntervalSec} 秒执行`
      : !online
        ? '离线中不触发刷新；恢复联网后继续按该间隔执行'
        : lastRefreshAt
          ? `上次自动刷新 ${timeText(lastRefreshAt)} · 已自动刷新 ${refreshCount} 次`
          : '尚无自动刷新记录，到点后自动执行'
    : '开启后仅在设备联网时按该间隔刷新';

  const isDefault = (Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>).every((k) => settings[k] === DEFAULT_SETTINGS[k]);

  const reset = () => {
    resetSettings();
    setFlash((n) => n + 1);
    showToast({ kind: 'info', title: '已恢复默认设置' });
  };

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
        <p className="eyebrow">Preferences · 偏好设置</p>
        <h2 id="st-title" className="xq-title">
          设置
        </h2>
        <p className="xq-belong">
          仅保存在这台电脑
          <span className="xq-belong-tag">即改即生效</span>
        </p>

        <section className="st-section" aria-labelledby="st-basemap-title">
          <div className="st-head">
            <h3 id="st-basemap-title">底图样式</h3>
            <p>切换后地图当即重绘；足迹着色、盖章与搜索不受影响。</p>
          </div>
          <div className="st-basemaps" role="radiogroup" aria-label="底图样式">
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
                    {o.name}
                    {on && (
                      <i className="st-check" aria-hidden="true">
                        ✓
                      </i>
                    )}
                  </span>
                  <span className="st-bm-desc">{o.desc}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="st-section" aria-label="浏览与显示">
          <div className="st-row">
            <div className="st-head">
              <h3>启动视图</h3>
              <p>下次打开「行迹」时首先进入的视图。</p>
            </div>
            <div className="st-seg" role="radiogroup" aria-label="启动视图">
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
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="st-row">
            <div className="st-head">
              <h3>已点亮项置顶</h3>
              <p>每一级列表中，把已盖章或已因上下级足迹点亮的条目排到最前。</p>
            </div>
            <Switch checked={settings.pinVisited} onChange={(v) => change('pinVisited', v)} label="已点亮项置顶" />
          </div>

          <div className="st-row">
            <div className="st-head">
              <h3>盖章印章动效</h3>
              <p>关闭后盖章只显示顶部简洁提示，不再播放压印动画。</p>
            </div>
            <Switch checked={settings.sealAnimation} onChange={(v) => change('sealAnimation', v)} label="盖章印章动效" />
          </div>

          <div className="st-row st-row-refresh">
            <div className="st-head">
              <h3>联网时自动刷新地图</h3>
              <p>仅在设备联网时按设定间隔重新加载底图并重绘足迹图层；离线时跳过，恢复联网后继续按该间隔执行。</p>
            </div>
            <Switch checked={settings.refreshEnabled} onChange={(v) => change('refreshEnabled', v)} label="联网时自动刷新地图" />
          </div>

          <div className="st-refresh-sub">
            <div className="st-refresh-line">
              <span className="st-label">刷新间隔</span>
              <div className="st-presets" role="group" aria-label="常用刷新间隔">
                {REFRESH_PRESETS.map((p) => (
                  <button
                    key={p.sec}
                    type="button"
                    className={'st-preset' + (settings.refreshIntervalSec === p.sec ? ' is-on' : '')}
                    aria-pressed={settings.refreshIntervalSec === p.sec}
                    onClick={() => applyPreset(p.sec)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <label className="st-num-wrap">
                自定义
                <input
                  className={'st-num' + (intervalError ? ' is-invalid' : '')}
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={intervalText}
                  aria-label={`自定义刷新间隔（秒，${REFRESH_INTERVAL_MIN}–${REFRESH_INTERVAL_MAX}）`}
                  aria-invalid={!!intervalError}
                  onChange={(e) => onIntervalChange(e.target.value)}
                  onBlur={onIntervalBlur}
                />
                秒
              </label>
            </div>
            {intervalError && (
              <p className="st-error" role="alert">
                {intervalError}；失焦将恢复为已保存的 {settings.refreshIntervalSec} 秒
              </p>
            )}
            <p className="st-config" role="status">
              {refreshConfig}
              <span className="st-config-sub">{refreshSub}</span>
            </p>
          </div>
        </section>

        <div className="st-foot">
          <span className="st-saved" key={flash} role="status">
            ✓ 已保存到本机
          </span>
          <div className="st-actions">
            <button type="button" className="btn" onClick={reset} disabled={isDefault}>
              恢复默认
            </button>
            <button type="button" className="btn primary" onClick={close}>
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
