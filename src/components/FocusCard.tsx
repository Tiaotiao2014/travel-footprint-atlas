import { useLit } from '../lib/hooks';
import { useLang, useT, localizeName, localeTag } from '../lib/i18n';
import { CHINA, codeOf, ctxPathFor, LEVEL_HINT, LEVEL_LABEL, levelOf } from '../lib/keys';
import { getNode, useRegistryVersion } from '../lib/registry';
import { stampAt, useBootStore, useTrips, useUI } from '../lib/store';
import { useNav } from '../lib/nav';
import type { Xiaoqu } from '../lib/xiaoqu';
import RegionIntro from './RegionIntro';

export default function FocusCard() {
  const t = useT();
  const lang = useLang();
  const world = useBootStore((s) => s.world);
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
  const wishlist = useTrips((s) => s.wishlist);
  const toggleWish = useTrips((s) => s.toggleWish);
  const favorites = useNav((s) => s.favorites);
  const toggleFavorite = useNav((s) => s.toggleFavorite);
  const lit = useLit();
  useRegistryVersion();

  if (!key || !meta) return null;
  const node = getNode(key);
  const lvl = levelOf(key);
  const visit = visits[key];
  const exact = !!visit;
  const isLit = lit.has(key);
  const wished = !!wishlist[key];
  const faved = favorites.includes(key);
  const isNonCnCountry = key.startsWith('c:') && key !== CHINA;
  const hasAdmin1 = isNonCnCountry && (admin1Index[codeOf(key)] ?? 0) > 0;
  const hasChildren = key === CHINA || hasAdmin1 || lvl === 'province' || lvl === 'city' || lvl === 'county' || lvl === 'town';
  // 已经处在目标上下文里时不再显示"深入下级"
  const canDrill = hasChildren && ctxPathFor(key, meta.special).join('/') !== ctxKeys.join('/');
  const iso3 = key.startsWith('c:') ? key.slice(2) : null;
  const wc = iso3 ? world.find((c) => c.iso3 === iso3) : undefined;
  const title = wc ? localizeName(lang, wc.zh, wc.en, wc.zh) : node?.name ?? codeOf(key);
  const pathText = node?.path ? node.path.split(' / ').map((seg) => (seg === '中国' ? t('中国') : t(seg) !== seg ? t(seg) : seg)).join(' / ') : '';
  // 地域介绍：已进入该地区上下文时由侧栏展示，卡片仅在选中项与上下文不同（地图点选 / 搜索直达）时补充
  const ctxLast = ctxKeys.length ? ctxKeys[ctxKeys.length - 1] : null;
  const introEligible = lvl === 'country' || lvl === 'province' || lvl === 'city' || lvl === 'county';
  const showIntro = introEligible && key !== ctxLast;
  const xq: Xiaoqu | undefined = lvl === 'xiaoqu' ? xiaoqu[key] : undefined;
  const xqRows: Array<[string, string]> = xq
    ? ([ 
        [t('类别'), xq.category ? t(xq.category) : undefined],
        [t('建成年份'), xq.builtYear ? t('{y} 年', { y: xq.builtYear }) : undefined],
        [t('户数'), xq.households != null ? t('{n} 户', { n: xq.households.toLocaleString(localeTag(lang)) }) : undefined],
        [t('详细地址'), xq.address],
        [t('开发商 / 物业'), xq.developer],
      ].filter(([, v]) => !!v) as Array<[string, string]>)
    : [];

  return (
    <section className="focus-card" key={key} aria-label={t('选中的地点')}>
      <button type="button" className="focus-close" aria-label={t('关闭详情')} title={t('关闭（Esc）')} onClick={() => select(null)}>
        ×
      </button>
      <div className="focus-over">
        <span className="focus-chip">{key === CHINA ? t('中国') : t(LEVEL_LABEL[lvl])}</span>
        <span>{t(LEVEL_HINT[lvl])}</span>
        {isLit && !exact && <span className="focus-lit">· {t('已因上下级足迹点亮')}</span>}
      </div>
      <h2 className="focus-title">{title}</h2>
      {node?.path && <p className="focus-path">{t('位于')} {pathText}</p>}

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
          {exact ? t('已盖章 · 点击撤销') : t('盖章 · 标记到访')}
        </button>
        <button
          type="button"
          className={'btn' + (wished ? ' is-wished' : '')}
          aria-pressed={wished}
          onClick={() => {
            const on = toggleWish(key);
            useUI.getState().showToast({ kind: 'info', title: on ? t('已加入愿望清单') : t('已从愿望清单移除'), sub: title });
          }}
        >
          {wished ? t('★ 已想去') : t('☆ 想去')}
        </button>
        <button
          type="button"
          className={'btn icon-btn' + (faved ? ' is-faved' : '')}
          aria-pressed={faved}
          aria-label={t('收藏')}
          title={faved ? t('取消收藏') : t('加入收藏')}
          onClick={() => {
            const on = toggleFavorite(key);
            useUI.getState().showToast({ kind: 'info', title: on ? t('已收藏') : t('已取消收藏'), sub: title });
          }}
        >
          {faved ? '★' : '☆'}
        </button>
        {xq && (
          <button type="button" className="btn" onClick={() => openXiaoquDialog(xq.villageCode, key)}>
            {t('编辑资料')}
          </button>
        )}
        {canDrill && (
          <button type="button" className="btn" onClick={() => navigate(ctxPathFor(key, meta.special), key)}>
            {key === CHINA ? t('进入中国 · 省市县') : t('深入下级 ›')}
          </button>
        )}
      </div>

      {exact && visit && (
        <div className="focus-edit">
          <input
            type="date"
            className="date"
            aria-label={t('{name} 的到访日期', { name: title })}
            value={visit.date ?? ''}
            onChange={(e) => update(key, { date: e.target.value || undefined })}
          />
          <input
            type="text"
            className="note"
            maxLength={200}
            placeholder={t('补一句当时的记忆…')}
            aria-label={t('{name} 的备注', { name: title })}
            value={visit.note ?? ''}
            onChange={(e) => update(key, { note: e.target.value || undefined })}
          />
        </div>
      )}

      {showIntro && <RegionIntro regionKey={key} compact />}
    </section>
  );
}
