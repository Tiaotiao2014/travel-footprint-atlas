import { useLit } from '../lib/hooks';
import { CHINA, codeOf, ctxPathFor, LEVEL_HINT, LEVEL_LABEL, levelOf } from '../lib/keys';
import { getNode, useRegistryVersion } from '../lib/registry';
import { stampAt, useBootStore, useTrips, useUI } from '../lib/store';

export default function FocusCard() {
  const key = useUI((s) => s.selectedKey);
  const navigate = useUI((s) => s.navigate);
  const select = useUI((s) => s.select);
  const ctxKeys = useUI((s) => s.ctxKeys);
  const meta = useBootStore((s) => s.meta);
  const update = useTrips((s) => s.update);
  const visits = useTrips((s) => s.visits);
  const lit = useLit();
  useRegistryVersion();

  if (!key || !meta) return null;
  const node = getNode(key);
  const lvl = levelOf(key);
  const visit = visits[key];
  const exact = !!visit;
  const isLit = lit.has(key);
  const hasChildren = key === CHINA || lvl === 'province' || lvl === 'city' || lvl === 'county' || lvl === 'town';
  // 已经处在目标上下文里时不再显示"深入下级"
  const canDrill = hasChildren && ctxPathFor(key, meta.special).join('/') !== ctxKeys.join('/');
  const title = node?.name ?? codeOf(key);

  return (
    <section className="focus-card" key={key} aria-label="选中的地点">
      <button type="button" className="focus-close" aria-label="关闭详情" title="关闭（Esc）" onClick={() => select(null)}>
        ×
      </button>
      <div className="focus-over">
        <span className="focus-chip">{key === CHINA ? '中国' : LEVEL_LABEL[lvl]}</span>
        <span>{LEVEL_HINT[lvl]}</span>
        {isLit && !exact && <span className="focus-lit">· 已因上下级足迹点亮</span>}
      </div>
      <h2 className="focus-title">{title}</h2>
      {node?.path && <p className="focus-path">位于 {node.path}</p>}

      <div className="focus-actions">
        <button type="button" className={'btn ' + (exact ? 'is-stamped' : 'primary')} onClick={() => stampAt(key)}>
          {exact ? '已盖章 · 点击撤销' : '盖章 · 标记到访'}
        </button>
        {canDrill && (
          <button type="button" className="btn" onClick={() => navigate(ctxPathFor(key, meta.special), key)}>
            {key === CHINA ? '进入中国 · 省市县' : '深入下级 ›'}
          </button>
        )}
      </div>

      {exact && visit && (
        <div className="focus-edit">
          <input
            type="date"
            className="date"
            aria-label={`${title} 的到访日期`}
            value={visit.date ?? ''}
            onChange={(e) => update(key, { date: e.target.value || undefined })}
          />
          <input
            type="text"
            className="note"
            maxLength={200}
            placeholder="补一句当时的记忆…"
            aria-label={`${title} 的备注`}
            value={visit.note ?? ''}
            onChange={(e) => update(key, { note: e.target.value || undefined })}
          />
        </div>
      )}
    </section>
  );
}
