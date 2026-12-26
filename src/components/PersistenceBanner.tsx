import { usePersistence, authorizeBoundFolder } from '../lib/persistence';
import { useStorageHealth } from '../lib/safeStorage';
import { useUI } from '../lib/store';
import { useT } from '../lib/i18n';

/**
 * 降级 / 异常横幅：仅在需要用户注意时出现（数据文件待授权 / 损坏 / 写入失败 / 浏览器存储不可用）。
 * 未绑定数据文件属于正常默认状态，不打扰用户，可从页脚「数据」进入绑定与说明。
 */
export default function PersistenceBanner() {
  const t = useT();
  const p = usePersistence();
  const health = useStorageHealth();
  const open = useUI((s) => s.openPersistence);
  const showToast = useUI((s) => s.showToast);

  let tone: 'warn' | 'bad' | null = null;
  let text = '';
  let action: 'authorize' | 'open' | null = null;
  let actionLabel = '';

  if (!health.localAvailable) {
    tone = 'bad';
    text = t('本机浏览器存储不可用：改动仅保留在内存，请绑定数据文件夹或在「设置 → 数据导入 / 导出」导出备份。');
    action = 'open';
    actionLabel = t('处理');
  } else if (p.fileState === 'needs-permission') {
    tone = 'warn';
    text = t('数据文件夹需要重新授权才能恢复 / 自动保存。');
    action = 'authorize';
    actionLabel = t('授权');
  } else if (p.fileState === 'corrupt') {
    tone = 'bad';
    text = t('数据文件损坏，自动写入已暂停；可尝试从备份恢复或重建。');
    action = 'open';
    actionLabel = t('查看');
  } else if (p.fileState === 'write-error') {
    tone = 'bad';
    text = t('写入数据文件失败：最新改动仅在本机存储中，请重试或在「设置 → 数据导入 / 导出」导出备份。');
    action = 'open';
    actionLabel = t('查看');
  } else if (p.fileState === 'error') {
    tone = 'bad';
    text = t('数据文件异常：请检查权限或重新绑定文件夹。');
    action = 'open';
    actionLabel = t('查看');
  } else if (health.issue && health.issue.kind === 'quota') {
    tone = 'warn';
    text = t('浏览器本地存储已满：最新改动可能只存在于当前会话，请绑定数据文件夹或导出备份（设置 → 数据导入 / 导出）。');
    action = 'open';
    actionLabel = t('处理');
  } else if (health.issue && health.issue.kind === 'corrupt') {
    tone = 'warn';
    text = t('本机浏览器中的存档损坏，已跳过并以可用数据启动；请检查数据文件或备份。');
    action = 'open';
    actionLabel = t('查看');
  }

  if (!tone) return null;

  return (
    <div className={`persist-banner is-${tone}`} role="status">
      <span className="persist-banner-text">{text}</span>
      {action === 'authorize' && (
        <button
          type="button"
          className="persist-banner-btn"
          onClick={() => {
            void authorizeBoundFolder().then((ok) => {
              if (ok) showToast({ kind: 'info', title: t('数据文件夹已重新授权') });
            });
          }}
        >
          {actionLabel}
        </button>
      )}
      {action === 'open' && (
        <button type="button" className="persist-banner-btn" onClick={open}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
