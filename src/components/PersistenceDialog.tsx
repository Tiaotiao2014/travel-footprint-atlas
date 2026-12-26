import { useEffect, useRef, useState } from 'react';
import {
  authorizeBoundFolder,
  bindDataFolder,
  DATA_BACKUP,
  DATA_FILE,
  dismissPersistenceError,
  downloadUserDataFile,
  importUserDataText,
  readFromBoundFolder,
  rebuildDataFile,
  saveToBoundFolderNow,
  unbindDataFolder,
  usePersistence,
  type ImportResult,
} from '../lib/persistence';
import { useStorageHealth } from '../lib/safeStorage';
import { useTrips, useUI } from '../lib/store';

function fmtTime(ts: number | null): string {
  if (!ts) return '—';
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${d.toLocaleTimeString('zh-CN', { hour12: false })}`;
}

const SOURCE_LABEL: Record<string, string> = {
  file: '数据文件',
  backup: '备份文件（已自动恢复）',
  local: '本机浏览器存储',
  none: '空数据',
  'local-newer': '本机较新数据（已写入数据文件）',
  import: '导入文件',
};

export default function PersistenceDialog() {
  const open = useUI((s) => s.persistenceOpen);
  const close = useUI((s) => s.closePersistence);
  const showToast = useUI((s) => s.showToast);
  const visits = useTrips((s) => s.visits);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const updatedAt = useTrips((s) => s.updatedAt);

  const p = usePersistence();
  const health = useStorageHealth();
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importModeRef = useRef<'replace' | 'merge'>('replace');
  const [localError, setLocalError] = useState<string | null>(null);
  const [lastImport, setLastImport] = useState<ImportResult | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    setLocalError(null);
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

  const visitCount = Object.keys(visits).length;
  const xiaoquCount = Object.keys(xiaoqu).length;

  const run = async (name: string, fn: () => Promise<unknown>, okMsg?: string, okSub?: string): Promise<void> => {
    setBusyAction(name);
    setLocalError(null);
    try {
      const r = await fn();
      if (r === false) {
        // 具体错误已写入 store
        return;
      }
      if (okMsg) showToast({ kind: 'info', title: okMsg, sub: okSub });
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const onImportFile = async (file: File) => {
    const mode = importModeRef.current;
    setBusyAction('import');
    setLocalError(null);
    try {
      const text = await file.text();
      const r = await importUserDataText(text, mode);
      setLastImport(r);
      showToast({
        kind: 'info',
        title: mode === 'replace' ? '已从数据文件恢复' : '已合并导入',
        sub: `${mode === 'replace' ? r.visitsAdded : r.visitsAdded} 条足迹 · ${r.xiaoquAdded} 个小区${r.warnings.length ? ` · ${r.warnings.length} 条提示` : ''}`,
      });
      useUI.getState().setTab('visits');
    } catch (e) {
      setLocalError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const statusTone =
    p.fileState === 'ready' && p.handlePersisted
      ? 'ok'
      : p.fileState === 'ready'
        ? 'warn'
        : p.fileState === 'unbound' || p.fileState === 'unsupported'
          ? 'local'
          : 'bad';

  return (
    <div
      className="xq-overlay st-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="xq-dialog settings-dialog pd-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pd-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <p className="eyebrow">Data & Persistence · 数据与备份</p>
        <h2 id="pd-title" className="xq-title">
          数据持久化
        </h2>
        <p className="xq-belong">
          磁盘数据文件为主 · 浏览器存储为兜底
          <span className="xq-belong-tag">纯本地 · 无云端</span>
        </p>

        {/* 当前状态 */}
        <section className={`pd-status is-${statusTone}`} aria-label="持久化状态">
          <div className="pd-status-head">
            <span className="pd-status-dot" aria-hidden="true" />
            <strong>
              {p.fileState === 'ready'
                ? p.handlePersisted
                  ? '本地数据文件已连接，改动自动写入磁盘'
                  : '本地数据文件已连接（仅本次会话）'
                : p.fileState === 'needs-permission'
                  ? '数据文件夹需要重新授权'
                  : p.fileState === 'corrupt'
                    ? '数据文件损坏，自动写入已暂停'
                    : p.fileState === 'write-error'
                      ? '写入数据文件失败'
                      : p.fileState === 'error'
                        ? '数据文件异常'
                        : p.fileState === 'unsupported'
                          ? '当前浏览器不支持文件夹绑定'
                          : '仅保存在此浏览器（未绑定数据文件）'}
            </strong>
          </div>
          <p className="pd-status-desc">
            {p.fileState === 'ready' && p.handlePersisted && (
              <>
                修改会在约 0.35 秒内自动写入所选文件夹的 <code>{DATA_FILE}</code>（旧版保留为 <code>{DATA_BACKUP}</code>）。刷新、重新打开应用、清理浏览器缓存或站点数据后，只要数据文件还在，重新授权或重新绑定该文件夹即可恢复。换浏览器 / 换设备不会自动发现文件，需在新浏览器中绑定同一文件夹或导入 JSON。
              </>
            )}
            {p.fileState === 'ready' && !p.handlePersisted && (
              <>本次会话内会持续写入该文件夹；但文件夹句柄未能保存到浏览器（可能处于无痕模式或禁用了 IndexedDB），下次打开需要重新绑定文件夹。</>
            )}
            {p.fileState === 'needs-permission' && (
              <>浏览器在重开或清理站点数据后可能收回文件夹权限。点击「授权并恢复」后，将从磁盘文件读取；若文件比本机新则以文件为准，否则把本机数据写回文件。</>
            )}
            {p.fileState === 'unbound' && (
              <>当前数据仅存于本机浏览器 localStorage：刷新或重开通常可用，但清理站点数据、换浏览器 / 换设备后会丢失。绑定一个本地文件夹即可把数据写入独立于浏览器的磁盘文件。</>
            )}
            {p.fileState === 'unsupported' && (
              <>当前浏览器不支持 File System Access API（需桌面 Chromium 内核且通过 https / localhost 打开）。请用下方「导出 / 导入数据文件」手动备份恢复；浏览器存储不可用或清理站点数据时，无法自动恢复。</>
            )}
            {p.fileState === 'corrupt' && (
              <>主文件与备份均无法通过校验。损坏原件已尽量另存为 <code>xingji-atlas-corrupt-*.json</code>；为防止覆盖可恢复内容，已暂停自动写入。可导入备份、用本机数据重建文件，或导出当前数据另存。</>
            )}
            {p.fileState === 'write-error' && (
              <>最新改动仍尽量保留在内存与本机浏览器存储中；请检查磁盘空间、文件权限或文件是否被其他程序占用，然后点「立即写入」重试。</>
            )}
            {p.fileState === 'error' && <>请查看下方错误信息；可以重新绑定文件夹，或继续使用浏览器存储并导出备份。</>}
          </p>

          {p.error && (
            <p className="pd-alert" role="alert">
              {p.error.message}
              <button type="button" className="pd-link" onClick={() => dismissPersistenceError()}>
                知道了
              </button>
            </p>
          )}
          {!health.localAvailable && (
            <p className="pd-alert" role="alert">
              本机浏览器存储当前不可用{health.issue ? `（${health.issue.message}）` : ''}：刷新或关闭页面后，未写入数据文件 / 未导出的改动会丢失。
            </p>
          )}
          {health.localAvailable && health.issue && (
            <p className="pd-alert" role="alert">
              本机浏览器存储提示：{health.issue.message}
            </p>
          )}
          {p.warnings.length > 0 && (
            <ul className="pd-warnings">
              {p.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </section>

        {/* 数据概况 */}
        <dl className="pd-facts">
          <div>
            <dt>本机数据</dt>
            <dd>
              {visitCount} 条足迹 · {xiaoquCount} 个小区 · 最后修改 {fmtTime(updatedAt || null)}
            </dd>
          </div>
          <div>
            <dt>数据文件</dt>
            <dd>
              {p.fileState === 'ready' || p.fileState === 'write-error' || p.fileState === 'corrupt'
                ? `${p.dirName || '已选文件夹'} / ${DATA_FILE}`
                : '尚未绑定（可随时绑定）'}
              {p.dirty && p.fileState === 'ready' && !p.saving ? ' · 有改动待写入' : ''}
              {p.saving ? ' · 正在写入…' : ''}
            </dd>
          </div>
          <div>
            <dt>上次保存</dt>
            <dd>{fmtTime(p.lastSavedAt)}</dd>
          </div>
          <div>
            <dt>上次读取</dt>
            <dd>
              {fmtTime(p.lastLoadedAt)}
              {p.lastLoadedAt ? ` · 来源：${SOURCE_LABEL[p.lastLoadedSource] || p.lastLoadedSource}` : ''}
            </dd>
          </div>
        </dl>

        {/* 文件操作 */}
        <section className="pd-section" aria-label="数据文件操作">
          <h3>本地数据文件夹</h3>
          <div className="pd-actions">
            {!p.supported || p.fileState === 'unsupported' ? (
              <button type="button" className="btn primary" disabled title="当前浏览器不支持文件夹绑定">
                绑定数据文件夹…
              </button>
            ) : p.fileState === 'needs-permission' ? (
              <button
                type="button"
                className="btn primary"
                disabled={!!busyAction}
                onClick={() => run('auth', authorizeBoundFolder, '已重新授权数据文件夹')}
              >
                授权并恢复
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                disabled={!!busyAction || p.fileState === 'ready'}
                onClick={() => run('bind', bindDataFolder, '已绑定数据文件夹', `${DATA_FILE} 将在改动时自动更新`)}
                title={p.fileState === 'ready' ? '已绑定；如需更换请先解除绑定' : '选择一个本地文件夹，数据将自动保存到其中的 xingji-atlas.json'}
              >
                绑定数据文件夹…
              </button>
            )}
            {(p.fileState === 'ready' || p.fileState === 'write-error' || p.fileState === 'corrupt') && (
              <>
                <button
                  type="button"
                  className="btn"
                  disabled={!!busyAction || p.saving || p.fileState === 'corrupt'}
                  onClick={() => run('save', () => saveToBoundFolderNow().then((ok) => (ok ? true : false)), '已写入数据文件')}
                >
                  立即写入
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!!busyAction}
                  onClick={() => run('read', () => readFromBoundFolder().then((ok) => (ok ? true : false)), '已按文件内容重新载入')}
                >
                  重新从文件读取
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!!busyAction}
                  onClick={() => run('unbind', unbindDataFolder, '已解除绑定', '磁盘文件保留；后续不再自动写入')}
                >
                  解除绑定
                </button>
              </>
            )}
            {p.fileState === 'corrupt' && p.dirName && (
              <button
                type="button"
                className="btn"
                disabled={!!busyAction}
                onClick={() => run('rebuild', rebuildDataFile, '已用本机数据重建数据文件')}
              >
                用本机数据重建数据文件
              </button>
            )}
          </div>
          {p.fileState !== 'ready' && p.fileState !== 'unsupported' && p.fileState !== 'needs-permission' && p.dirName && (
            <p className="pd-hint">上次绑定目录：{p.dirName}</p>
          )}
        </section>

        {/* 导出导入 */}
        <section className="pd-section" aria-label="导出导入">
          <h3>导出 / 导入数据文件（JSON v3）</h3>
          <div className="pd-actions">
            <button
              type="button"
              className="btn"
              disabled={!!busyAction}
              onClick={() => void run('export', async () => {
                await downloadUserDataFile();
                return true;
              }, '已导出数据文件', `${visitCount} 条足迹 · ${xiaoquCount} 个小区`)}
            >
              导出数据文件
            </button>
            <button
              type="button"
              className="btn"
              disabled={!!busyAction}
              onClick={() => {
                importModeRef.current = 'replace';
                fileRef.current?.click();
              }}
            >
              导入并替换本机
            </button>
            <button
              type="button"
              className="btn"
              disabled={!!busyAction}
              onClick={() => {
                importModeRef.current = 'merge';
                fileRef.current?.click();
              }}
            >
              导入并合并
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onImportFile(f);
                e.target.value = '';
              }}
            />
          </div>
          <p className="pd-hint">
            兼容 v1 / v2 旧备份与裸足迹数组；文件内含 SHA-256 校验摘要。导入替换会覆盖当前数据（建议先导出当前数据）；导入合并按 key 合并。
          </p>
          {localError && (
            <p className="st-error" role="alert">
              操作失败：{localError}
            </p>
          )}
          {lastImport && (
            <p className="pd-hint">
              最近导入：{lastImport.visitsAdded} 条足迹 · {lastImport.xiaoquAdded} 个小区（原文件 v{lastImport.version}，校验：
              {lastImport.integrity === 'verified'
                ? '通过'
                : lastImport.integrity === 'mismatch'
                  ? '不一致（已按有效记录恢复）'
                  : '无摘要（旧格式）'}
              ）{lastImport.skippedVisits + lastImport.skippedXiaoqu > 0 ? `；跳过无效记录 ${lastImport.skippedVisits + lastImport.skippedXiaoqu} 条` : ''}
            </p>
          )}
        </section>

        {/* 数据范围 */}
        <section className="pd-section" aria-label="数据范围与字段">
          <h3>持久化范围与字段</h3>
          <dl className="pd-schema">
            <div>
              <dt>足迹 <code>visits</code></dt>
              <dd>
                <code>key</code>（层级前缀 c/r/p/m/a/s/v/x）、<code>name</code>、<code>path</code>、<code>level</code>、<code>date?</code>（YYYY-MM-DD）、
                <code>note?</code>（≤500 字）、<code>createdAt</code>
              </dd>
            </div>
            <div>
              <dt>小区 <code>xiaoqu</code></dt>
              <dd>
                <code>key</code>（x:村代码:本地id）、<code>villageCode</code>、<code>villageName</code>、<code>villagePath</code>、<code>name</code>、
                <code>category?</code>、<code>builtYear?</code>、<code>households?</code>、<code>address?</code>、<code>developer?</code>、<code>createdAt</code>、<code>updatedAt?</code>
              </dd>
            </div>
            <div>
              <dt>不包含</dt>
              <dd>偏好设置（底图 / 启动视图等）、离线底图缓存、区划 / 地标 / 地域介绍等只读静态数据。这些保存在浏览器或随应用版本提供，清理站点数据后会恢复默认。</dd>
            </div>
          </dl>
        </section>

        {/* 规则与边界 */}
        <section className="pd-section" aria-label="规则与边界">
          <h3>读写规则与清理边界</h3>
          <ul className="pd-rules">
            <li>
              <b>初始化</b>：先同步读取浏览器 localStorage 热副本；再异步检查已绑定文件夹。自动恢复时数据文件与本机都有数据以 <code>updatedAt</code> 新者为准；文件较新或本机为空则载入文件，本机较新则回写文件；时间相同以文件为准。
            </li>
            <li>
              <b>更新</b>：盖章、改日期 / 备注、小区增删改、导入、载入示例、清空等任何改动都会更新 <code>updatedAt</code>，同步写入 localStorage，并在 0.35 秒防抖后写入数据文件；页面隐藏 / 离开时立即冲刷未写入改动。
            </li>
            <li>
              <b>版本与校验</b>：当前文件格式 v3；启动与导入逐条校验（key 前缀、字段类型 / 长度、日期格式），无效记录跳过并计数提示；v0 裸数组 / v1（仅 visits）/ v2 自动升级；高于 v3 的文件尽力读取已知字段并提示。写入前保留旧版为 <code>{DATA_BACKUP}</code>，主文件带 SHA-256 摘要；摘要不一致仍按有效字段恢复并提示。
            </li>
            <li>
              <b>损坏处理</b>：主文件 JSON 解析 / 格式校验失败 → 另存损坏副本 → 尝试 <code>{DATA_BACKUP}</code> 自动恢复；备份也损坏则暂停自动写入并保留现场，等待导入 / 重建 / 导出。localStorage 损坏时忽略该存档、保留 <code>xingji.atlas.v1.corrupt</code> 副本并以空数据启动。
            </li>
            <li>
              <b>清理站点数据的保留边界</b>：磁盘上的 <code>{DATA_FILE}</code> 与 <code>{DATA_BACKUP}</code> 不受浏览器清缓存 / 清站点数据影响；被清理的是 localStorage 热副本、IndexedDB 中的文件夹句柄、偏好设置与离线瓦片缓存。若只清缓存且句柄仍在，重新打开可自动恢复；若句柄被清或权限被收回，需重新绑定 / 授权同一文件夹（文件仍在）；若同时删除磁盘文件且没有导出备份，则数据不可恢复。
            </li>
            <li>
              <b>换浏览器 / 换设备</b>：纯本地网页无法跨浏览器自动发现文件。请在新浏览器中打开应用 → 「数据」→「绑定数据文件夹」选择同一文件夹（或「导入并替换本机」选择导出的 JSON）。本项目不提供账号、云同步或任何上传；也不保证在移动端 / 不支持 File System Access API 的浏览器中自动写盘，这些环境仅 localStorage + 手动导出 / 导入。
            </li>
          </ul>
        </section>

        <div className="st-foot">
          <span className="st-saved" role="status">
            {p.saving ? '正在写入数据文件…' : p.dirty && p.fileState === 'ready' ? '有改动待写入' : '数据已落盘 · 可安全关闭'}
          </span>
          <div className="st-actions">
            <button type="button" className="btn primary" onClick={close}>
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
