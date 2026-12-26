import { useLit } from '../lib/hooks';
import { CHINA, codeOf, ctxPathFor, LEVEL_HINT, LEVEL_LABEL, levelOf } from '../lib/keys';
import { getNode, useRegistryVersion } from '../lib/registry';
import { stampAt, useBootStore, useTrips, useUI } from '../lib/store';
import type { Xiaoqu } from '../lib/xiaoqu';
import RegionIntro from './RegionIntro';

export default function FocusCard() {
  const key = useUI((s) => s.selectedKey);
  const navigate = useUI((s) => s.navigate);
  const select = useUI((s) => s.select);
  const ctxKeys = useUI((s) => s.ctxKeys);
  const meta = useBootStore((s) => s.meta);
  const admin1Index = useBootStore((s) => s.admin1Index);
  const update = useTrips((s) => s.update);
  const visits = useTrips((s) => s.visits);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const openXiaoquDialog = useUI((s) => s.openXiaoquDialog);
  const lit = useLit();
  useRegistryVersion();

  if (!key || !meta) return null;
  const node = getNode(key);
  const lvl = levelOf(key);
  const visit = visits[key];
  const exact = !!visit;
  const isLit = lit.has(key);
  const isNonCnCountry = key.startsWith('c:') && key !== CHINA;
  const hasAdmin1 = isNonCnCountry && (admin1Index[codeOf(key)] ?? 0) > 0;
  const hasChildren = key === CHINA || hasAdmin1 || lvl === 'province' || lvl === 'city' || lvl === 'county' || lvl === 'town';
  // 已经处在目标上下文里时不再显示"深入下级"
  const canDrill = hasChildren && ctxPathFor(key, meta.special).join('/') !== ctxKeys.join('/');
  const title = node?.name ?? codeOf(key);
  // 地域介绍：已进入该地区上下文时由侧栏展示，卡片仅在选中项与上下文不同（地图点选 / 搜索直达）时补充
  const ctxLast = ctxKeys.length ? ctxKeys[ctxKeys.length - 1] : null;
  const introEligible = lvl === 'country' || lvl === 'province' || lvl === 'city' || lvl === 'county';
  const showIntro = introEligible && key !== ctxLast;
  const xq: Xiaoqu | undefined = lvl === 'xiaoqu' ? xiaoqu[key] : undefined;
  const xqRows: Array<[string, string]> = xq
    ? ([ 
        ['类别', xq.category],
        ['建成年份', xq.builtYear ? `${xq.builtYear} 年` : undefined],
        ['户数', xq.households != null ? `${xq.households.toLocaleString('zh-CN')} 户` : undefined],
        ['详细地址', xq.address],
        ['开发商 / 物业', xq.developer],
      ].filter(([, v]) => !!v) as Array<[string, string]>)
    : [];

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

      {xq && xqRows.length > 0 && (
        <dl className="xq-fields">
          {xqRows.map(([label, value]) => (
            <div className="xq-field-row" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="focus-actions">
        <button type="button" className={'btn ' + (exact ? 'is-stamped' : 'primary')} onClick={() => stampAt(key)}>
          {exact ? '已盖章 · 点击撤销' : '盖章 · 标记到访'}
        </button>
        {xq && (
          <button type="button" className="btn" onClick={() => openXiaoquDialog(xq.villageCode, key)}>
            编辑资料
          </button>
        )}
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

      {showIntro && <RegionIntro regionKey={key} compact />}
    </section>
  );
}
