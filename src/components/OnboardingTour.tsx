import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useSettings } from '../lib/settings';
import { useT } from '../lib/i18n';
import { useUI } from '../lib/store';

interface TourStep {
  /** CSS selector to highlight; empty = centered welcome/finish card */
  target?: string;
  title: string;
  body: string;
}

const STEPS: TourStep[] = [
  {
    title: '欢迎使用「行迹」',
    body: '这是一本可以盖章的私人旅行图志：在世界地图上标记去过的国家，在中国可以一路下钻到省、市、县、乡镇与村。接下来用几步快速熟悉界面。',
  },
  {
    target: '.search-wrap',
    title: '搜索任何地方',
    body: '输入国家、省、市、区县、乡镇或村名，也可以输入拼音；回车或点击结果即可跳转并定位到地图。',
  },
  {
    target: '.stats-block',
    title: '看见走过的范围',
    body: '左上角实时统计国家、省级、地市、区县与乡镇 / 村 / 小区的点亮数量；只要下级有足迹，上级会自动点亮。',
  },
  {
    target: '.atlas-body',
    title: '探索与盖章',
    body: '「探索」里按层级浏览列表，点任意条目右侧的圆圈即可盖章，再点一次撤销；「足迹」页可补日期、备注并查看全部记录。',
  },
  {
    target: '.tabs',
    title: '切换探索 / 足迹',
    body: '列表顶部可随时切换「探索」与「足迹」；小圆点表示已盖章，半透明勾选表示因上下级足迹而点亮。',
  },
  {
    target: '.map-controls',
    title: '地图控制',
    body: '这里可以切换世界 / 中国、返回上一级、回正北、缩放，以及开关乡镇界 / 村界；按住右键拖动还能旋转地图。',
  },
  {
    target: '.map-legend',
    title: '图例与细节',
    body: '图例说明足迹着色、兴趣点、水系、城市、公路与地形晕渲；中国区县及以下还支持乡镇界与村界叠加。',
  },
  {
    target: '.atlas-foot',
    title: '设置与数据备份',
    body: '左下角「数据」管理本地数据文件夹与备份恢复；「设置」里可以切换语言、底图、离线底图、导入导出，并随时重新打开本导览与使用说明。',
  },
  {
    title: '准备好了',
    body: '建议先在「足迹」页点击「载入示例足迹」看看效果。之后随时可以在「设置 → 帮助与使用说明」重新查看本导览。',
  },
];

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export default function OnboardingTour() {
  const t = useT();
  const open = useUI((s) => s.tourOpen);
  const closeTour = useUI((s) => s.closeTour);
  const setSetting = useSettings((s) => s.setSetting);
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);

  // 每次打开从第一步开始
  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  const measure = useCallback(() => {
    if (!open) return;
    const sel = STEPS[step]?.target;
    if (!sel) {
      setRect(null);
      return;
    }
    const el = document.querySelector(sel);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) {
      setRect(null);
      return;
    }
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [open, step]);

  useLayoutEffect(() => {
    measure();
    const timer = window.setTimeout(measure, 80);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure]);

  const finish = useCallback(() => {
    setSetting('tourSeen', true);
    closeTour();
  }, [setSetting, closeTour]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        finish();
      } else if (e.key === 'ArrowRight' && step < STEPS.length - 1) {
        setStep((s) => s + 1);
      } else if (e.key === 'ArrowLeft' && step > 0) {
        setStep((s) => s - 1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, step, finish]);

  if (!open) return null;

  const cur = STEPS[step] ?? STEPS[0];
  const last = step === STEPS.length - 1;
  const pad = 8;

  return (
    <div className="tour-root" role="dialog" aria-modal="true" aria-label={t('新手导览')}>
      {rect ? (
        <div
          className="tour-spot"
          aria-hidden="true"
          style={{
            top: Math.max(0, rect.top - pad),
            left: Math.max(0, rect.left - pad),
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
          }}
        />
      ) : (
        <div className="tour-dim" aria-hidden="true" />
      )}
      <div className="tour-card" role="document">
        <p className="eyebrow">
          {t('新手导览')} · {step + 1} / {STEPS.length}
        </p>
        <h3>{t(cur.title)}</h3>
        <p>{t(cur.body)}</p>
        <div className="tour-progress" aria-hidden="true">
          {STEPS.map((_, i) => (
            <i key={i} className={i === step ? 'is-on' : i < step ? 'is-done' : ''} />
          ))}
        </div>
        <div className="tour-actions">
          <button type="button" className="btn" onClick={finish}>
            {t('跳过导览')}
          </button>
          <span className="tour-actions-gap" />
          <button type="button" className="btn" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
            {t('上一步')}
          </button>
          {last ? (
            <button type="button" className="btn primary" onClick={finish}>
              {t('开始使用')}
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
              {t('下一步')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
