import { useEffect } from 'react';
import { useSettings } from '../lib/settings';
import { useT } from '../lib/i18n';
import { useUI } from '../lib/store';

export default function SealToast() {
  const t = useT();
  const toast = useUI((s) => s.toast);
  const sealAnimation = useSettings((s) => s.settings.sealAnimation);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => useUI.getState().clearToast(toast.id), 1750);
    return () => window.clearTimeout(t);
  }, [toast]);

  if (!toast) return null;

  if (toast.kind === 'seal' && sealAnimation) {
    return (
      <div className="seal-toast" key={toast.id} role="status" aria-live="polite">
        {/* 印章顺序从右列起读：右列 已/到，左列 此/地 → “已到此地” */}
        <div className="seal-face" aria-hidden="true">
          <span>此</span>
          <span>地</span>
          <span>已</span>
          <span>到</span>
        </div>
        <div className="seal-caption">{t('已盖戳')} · {toast.sub}</div>
      </div>
    );
  }

  return (
    <div className={'mini-toast' + (toast.kind === 'undo' ? ' is-undo' : '')} key={toast.id} role="status" aria-live="polite">
      <b>{toast.title}</b>
      {toast.sub && <span>{toast.sub}</span>}
    </div>
  );
}
