import { useMemo } from 'react';
import { DEMO_VISITS, DEMO_XIAOQU } from '../lib/demoData';
import type { Visit } from '../lib/data';
import { ctxPathFor, LEVEL_GRAIN, LEVEL_LABEL } from '../lib/keys';
import { batchTripHistory, useTrips, useUI, useBootStore } from '../lib/store';
import { useLang, useT, localizeName } from '../lib/i18n';

export default function VisitsPanel() {
  const t = useT();
  const lang = useLang();
  const world = useBootStore((s) => s.world);
  const visits = useTrips((s) => s.visits);
  const update = useTrips((s) => s.update);
  const remove = useTrips((s) => s.remove);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const openXiaoquDialog = useUI((s) => s.openXiaoquDialog);
  const openTimeline = useUI((s) => s.openTimeline);
  const navigate = useUI((s) => s.navigate);
  const meta = useBootStore((s) => s.meta);
  const wishlist = useTrips((s) => s.wishlist);
  const toggleWish = useTrips((s) => s.toggleWish);
  const wishes = useMemo(() => Object.values(wishlist).sort((a, b) => b.createdAt - a.createdAt), [wishlist]);

  const list = useMemo(() => Object.values(visits).sort((a, b) => b.createdAt - a.createdAt), [visits]);
  const countryCount = list.filter((v) => v.level === 'country').length;

  const notify = (title: string, sub?: string) => useUI.getState().showToast({ kind: 'info', title, sub });
  const wishName = (w: { key: string; name: string; level: string }): string => {
    if (w.level === 'country' && w.key.startsWith('c:')) {
      const c = world.find((x) => x.iso3 === w.key.slice(2));
      if (c) return localizeName(lang, c.zh, c.en, w.name);
    }
    return w.name;
  };

  const seed = () => {
    batchTripHistory(() => {
      useTrips.getState().seedXiaoqu(DEMO_XIAOQU);
      useTrips.getState().seed(DEMO_VISITS);
    });
    notify(t('已载入示例足迹'), t('{v} 处盖章 · {x} 个小区', { v: DEMO_VISITS.length, x: DEMO_XIAOQU.length }));
    useUI.getState().navigate([], null);
  };

  const clearAll = () => {
    if (list.length === 0) return;
    if (window.confirm(t('确定清空全部 {n} 条足迹？\n此操作不可恢复，建议先到「设置 → 数据导入 / 导出」导出备份。', { n: list.length }))) {
      useTrips.getState().clear();
      notify(t('已清空全部足迹'));
    }
  };

  return (
    <div className="visits">
      <div className="visits-actions">
        <button type="button" className="btn primary" onClick={openTimeline}>
          {t('年度回顾 · 时间线')}
        </button>
        <button type="button" className="btn" onClick={seed}>
          {t('载入示例足迹')}
        </button>
        <button type="button" className="btn danger" onClick={clearAll} disabled={list.length === 0}>
          {t('清空')}
        </button>
      </div>
      <p className="visits-hint">
        {t('备份导出与导入恢复已统一移至页脚「设置 → 数据导入 / 导出」；本页只负责查看、编辑与清空足迹。Ctrl+Z 撤销 / Ctrl+Shift+Z 重做。')}
      </p>

      {wishes.length > 0 && (
        <section className="wish-block" aria-label={t('愿望清单')}>
          <div className="wish-head">
            <b>{t('愿望清单')}</b>
            <span>{wishes.length}</span>
          </div>
          <ul className="wish-list">
            {wishes.map((w) => (
              <li key={w.key}>
                <button
                  type="button"
                  className="wish-name"
                  title={t('查看详情')}
                  onClick={() => meta && navigate(ctxPathFor(w.key, meta.special), w.key)}
                >
                  {wishName(w)}
                </button>
                <button
                  type="button"
                  className="wish-remove"
                  aria-label={t('移除 {name}', { name: w.name })}
                  title={t('从愿望清单移除')}
                  onClick={() => toggleWish(w.key)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {list.length === 0 ? (
        <div className="empty">
          <div className="empty-seal" aria-hidden="true">
            {t('未 盖 章')}
          </div>
          <h3>{t('还没有任何足迹')}</h3>
          <p>
            {t('在「探索」里点任意地名右侧的圆圈即可盖章；中国的足迹可以逐级深入到乡镇与村。')}
            <br />
            {t('数据保存在本机浏览器；页脚「数据」可绑定本地数据文件夹长期保存，「设置 → 数据导入 / 导出」可导出备份或从备份恢复。')}
          </p>
          <button type="button" className="btn primary" onClick={seed}>
            {t('载入一组示例足迹看看')}
          </button>
        </div>
      ) : (
        <>
          <div className="visits-summary">
            {t('共')} <b>{list.length}</b> {t('处盖章 · 其中')} {countryCount} {t('个国家 / 地区')}
          </div>
          <ul className="visit-list">
            {list.map((v: Visit) => (
              <li className="visit-item" key={v.key}>
                <div className="visit-head">
                  <span className="visit-name">{v.level === 'country' ? localizeName(lang, world.find((c) => c.iso3 === v.key.slice(2))?.zh ?? v.name, world.find((c) => c.iso3 === v.key.slice(2))?.en, v.name) : v.level === 'region' ? v.name : v.name}</span>
                  <span className={'chip' + (LEVEL_GRAIN[v.level] === 'directory' ? ' dir' : '')}>
                    {v.level === 'country' ? t('国家') : t(LEVEL_LABEL[v.level])}
                  </span>
                  {v.level === 'xiaoqu' && xiaoqu[v.key] && (
                    <button
                      type="button"
                      className="visit-edit"
                      title={t('编辑小区基础字段')}
                      onClick={() => openXiaoquDialog(xiaoqu[v.key].villageCode, v.key)}
                    >
                      {t('编辑资料')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="visit-del"
                    title={t('移除这条足迹')}
                    aria-label={t('移除 {name}', { name: v.name })}
                    onClick={() => {
                      remove(v.key);
                      notify(t('已移除'), v.name);
                    }}
                  >
                    ×
                  </button>
                </div>
                {v.path && <div className="visit-path">{v.path}</div>}
                <div className="visit-meta">
                  <input
                    className="date"
                    type="date"
                    aria-label={t('{name} 的到访日期', { name: v.name })}
                    value={v.date ?? ''}
                    onChange={(e) => update(v.key, { date: e.target.value || undefined })}
                  />
                  <input
                    className="note"
                    type="text"
                    maxLength={200}
                    placeholder={t('补一句当时的记忆…')}
                    aria-label={t('{name} 的备注', { name: v.name })}
                    value={v.note ?? ''}
                    onChange={(e) => update(v.key, { note: e.target.value || undefined })}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
