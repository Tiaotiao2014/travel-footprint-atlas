import { useEffect, useState } from 'react';
import { useBootStore } from '../lib/store';
import { useT, useLang } from '../lib/i18n';

const FACETS = [
  ['geo', '地理位置'],
  ['history', '历史文化'],
  ['resources', '特色资源'],
  ['culture', '人文风貌'],
] as const;

interface Props {
  regionKey: string;
  /** 选中卡片内的紧凑样式 */
  compact?: boolean;
}

/**
 * 地域介绍：地理位置 / 历史文化 / 特色资源 / 人文风貌。
 * 内容来自 public/data/intros.json（人工整理）；未收录的地区不渲染，避免占位空白。
 */
export default function RegionIntro({ regionKey, compact = false }: Props) {
  const t = useT();
  const lang = useLang();
  const introZh = useBootStore((s) => s.intros[regionKey]);
  const introEn = useBootStore((s) => s.introsEn[regionKey]);
  const [open, setOpen] = useState(true);

  // 切换地区时恢复展开
  useEffect(() => {
    setOpen(true);
  }, [regionKey]);

  if (!introZh && !introEn) return null;

  return (
    <section
      className={'region-intro' + (compact ? ' is-compact' : '')}
      aria-label={t('地域介绍')}
      data-region={regionKey}
    >
      <header className="ri-head">
        <h3 className="ri-title">
          <span className="ri-mark" aria-hidden="true">
            志
          </span>
          {t('地域介绍')}
        </h3>
        <button
          type="button"
          className="ri-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? t('收起') : t('展开')}
        </button>
      </header>
      {open && (
        <dl className="ri-list">
          {FACETS.map(([field, label]) => (
            <div className="ri-item" key={field}>
              <dt>{t(label)}</dt>
              <dd>{(lang === 'zh' || lang === 'zh-TW' ? introZh?.[field] || introEn?.[field] : introEn?.[field] || introZh?.[field]) ?? ''}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
