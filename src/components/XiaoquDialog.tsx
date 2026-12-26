import { useEffect, useRef, useState } from 'react';
import { ctxPathFor } from '../lib/keys';
import { fullPathOf, nameOf } from '../lib/registry';
import { useBootStore, useTrips, useUI, type XqDialogState } from '../lib/store';
import { XIAOQU_CATEGORIES } from '../lib/xiaoqu';
import { useT } from '../lib/i18n';

interface FormState {
  name: string;
  category: string;
  builtYear: string;
  households: string;
  address: string;
  developer: string;
}

const EMPTY_FORM: FormState = { name: '', category: '', builtYear: '', households: '', address: '', developer: '' };

function XiaoquDialogInner({ dlg, onClose }: { dlg: XqDialogState; onClose: () => void }) {
  const t = useT();
  const meta = useBootStore((s) => s.meta)!;
  const navigate = useUI((s) => s.navigate);
  const showToast = useUI((s) => s.showToast);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const addXiaoqu = useTrips((s) => s.addXiaoqu);
  const updateXiaoqu = useTrips((s) => s.updateXiaoqu);
  const removeXiaoqu = useTrips((s) => s.removeXiaoqu);

  const existing = dlg.editKey ? xiaoqu[dlg.editKey] : undefined;
  const villageFull =
    existing?.villagePath || fullPathOf('v:' + dlg.villageCode) || `中国 / ${nameOf('v:' + dlg.villageCode)}`;
  const villageName = existing?.villageName || villageFull.split(' / ').pop() || nameOf('v:' + dlg.villageCode);

  const [form, setForm] = useState<FormState>(() =>
    existing
      ? {
          name: existing.name,
          category: existing.category ?? '',
          builtYear: existing.builtYear ?? '',
          households: existing.households != null ? String(existing.households) : '',
          address: existing.address ?? '',
          developer: existing.developer ?? '',
        }
      : EMPTY_FORM
  );
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const set = (patch: Partial<FormState>) => {
    setForm((f) => ({ ...f, ...patch }));
    if (error) setError(null);
  };

  const validate = (): { name: string; builtYear?: string; households?: number } | null => {
    const name = form.name.trim();
    if (!name) {
      setError(t('请填写小区名称'));
      nameRef.current?.focus();
      return null;
    }
    const year = form.builtYear.trim();
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > new Date().getFullYear() + 1)) {
      setError(t('建成年份请填写 4 位年份，如 2012'));
      return null;
    }
    const hh = form.households.trim();
    if (hh && !/^\d{1,6}$/.test(hh)) {
      setError(t('户数请填写不超过 6 位的整数'));
      return null;
    }
    return { name, builtYear: year || undefined, households: hh ? Number(hh) : undefined };
  };

  const save = (stamp: boolean) => {
    const base = validate();
    if (!base) return;
    const payload = {
      name: base.name,
      category: form.category || undefined,
      builtYear: base.builtYear,
      households: base.households,
      address: form.address.trim() || undefined,
      developer: form.developer.trim() || undefined,
    };
    if (existing) {
      updateXiaoqu(existing.key, payload);
      showToast({ kind: 'info', title: t('已更新小区资料'), sub: base.name });
      navigate(ctxPathFor(existing.key, meta.special), existing.key);
      onClose();
      return;
    }
    const q = addXiaoqu(
      {
        villageCode: dlg.villageCode,
        villageName,
        villagePath: villageFull,
        ...payload,
      },
      stamp
    );
    if (stamp) showToast({ kind: 'seal', title: t('已盖章'), sub: q.name });
    else showToast({ kind: 'info', title: t('已录入小区'), sub: q.name });
    navigate(ctxPathFor(q.key, meta.special), q.key);
    onClose();
  };

  const del = () => {
    if (!existing) return;
    const ok = window.confirm(t('删除小区「{name}」？\n它的盖章记录与日期备注也会一并移除，此操作不可恢复。', { name: existing.name }));
    if (!ok) return;
    const villageKey = 'v:' + existing.villageCode;
    removeXiaoqu(existing.key);
    showToast({ kind: 'info', title: t('已删除小区'), sub: existing.name });
    navigate(ctxPathFor(villageKey, meta.special), villageKey);
    onClose();
  };

  return (
    <div
      className="xq-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="xq-dialog" role="dialog" aria-modal="true" aria-labelledby="xq-dialog-title">
        <p className="eyebrow">{t('Residential Community · 小区档案')}</p>
        <h2 id="xq-dialog-title" className="xq-title">
          {existing ? t('编辑小区') : t('新增小区')}
        </h2>
        <p className="xq-belong">
          {t('归属：')}{villageFull}
          <span className="xq-belong-tag">{t('名录级 · 不绘制边界')}</span>
        </p>

        <div className="xq-grid">
          <label className="xq-field xq-field-wide">
            <span className="xq-label">
              {t('小区名称')} <i>*</i>
            </span>
            <input
              ref={nameRef}
              type="text"
              value={form.name}
              maxLength={60}
              placeholder={t('如：北山雅苑')}
              onChange={(e) => set({ name: e.target.value })}
            />
          </label>

          <label className="xq-field">
            <span className="xq-label">{t('类别')}</span>
            <select value={form.category} onChange={(e) => set({ category: e.target.value })}>
              <option value="">{t('未填写')}</option>
              {XIAOQU_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(c)}
                </option>
              ))}
            </select>
          </label>

          <label className="xq-field">
            <span className="xq-label">{t('建成年份')}</span>
            <input
              type="text"
              inputMode="numeric"
              value={form.builtYear}
              maxLength={4}
              placeholder={t('如 2012')}
              onChange={(e) => set({ builtYear: e.target.value.replace(/[^\d]/g, '').slice(0, 4) })}
            />
          </label>

          <label className="xq-field">
            <span className="xq-label">{t('户数')}</span>
            <input
              type="text"
              inputMode="numeric"
              value={form.households}
              maxLength={6}
              placeholder={t('如 800')}
              onChange={(e) => set({ households: e.target.value.replace(/[^\d]/g, '').slice(0, 6) })}
            />
          </label>

          <label className="xq-field">
            <span className="xq-label">{t('开发商 / 物业')}</span>
            <input
              type="text"
              value={form.developer}
              maxLength={60}
              placeholder={t('可选')}
              onChange={(e) => set({ developer: e.target.value })}
            />
          </label>

          <label className="xq-field xq-field-wide">
            <span className="xq-label">{t('详细地址')}</span>
            <input
              type="text"
              value={form.address}
              maxLength={120}
              placeholder={t('街道 / 门牌，如：北山街道上保社区北山街 18 号')}
              onChange={(e) => set({ address: e.target.value })}
            />
          </label>
        </div>

        {error && (
          <p className="xq-error" role="alert">
            {error}
          </p>
        )}

        <div className="xq-actions">
          {existing ? (
            <>
              <button type="button" className="btn primary" onClick={() => save(false)}>
                {t('保存修改')}
              </button>
              <button type="button" className="btn" onClick={onClose}>
                {t('取消')}
              </button>
              <button type="button" className="btn danger xq-del" onClick={del}>
                {t('删除该小区')}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn primary" onClick={() => save(true)}>
                {t('保存并盖章')}
              </button>
              <button type="button" className="btn" onClick={() => save(false)}>
                {t('仅保存')}
              </button>
              <button type="button" className="btn" onClick={onClose}>
                {t('取消')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function XiaoquDialog() {
  const dlg = useUI((s) => s.xqDialog);
  const close = useUI((s) => s.closeXiaoquDialog);
  if (!dlg) return null;
  const key = dlg.editKey ?? 'new:' + dlg.villageCode;
  return <XiaoquDialogInner key={key} dlg={dlg} onClose={close} />;
}
