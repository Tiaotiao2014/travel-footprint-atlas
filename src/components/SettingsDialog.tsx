import { useEffect, useRef, useState } from 'react';
import {
  BASEMAP_OPTIONS,
  DEFAULT_SETTINGS,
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

  if (!open) return null;

  const change = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    if (settings[key] === value) return;
    setSetting(key, value);
    setFlash((n) => n + 1);
  };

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
