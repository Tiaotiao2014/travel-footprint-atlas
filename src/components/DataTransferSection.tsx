import { useRef, useState } from 'react';
import {
  applyUserDataImport,
  downloadUserDataFile,
  parseUserDataText,
  previewUserDataImport,
  UserDataParseError,
  type ExportResult,
  type ImportPreview,
  type ImportResult,
  type ParsedUserData,
} from '../lib/persistence';
import { useTrips, useUI } from '../lib/store';
import { useT } from '../lib/i18n';

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const LARGE_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ISSUE_SHOWN = 10;

type Mode = 'merge' | 'replace';
type Phase = 'idle' | 'working' | 'preview' | 'done' | 'error';

interface ImportFlow {
  phase: Phase;
  mode: Mode;
  fileName?: string;
  fileSize?: number;
  step?: string;
  pct?: number;
  large?: boolean;
  parsed?: ParsedUserData;
  preview?: ImportPreview;
  result?: ImportResult;
  errorTitle?: string;
  errorHint?: string;
}

function fmtBytes(n: number): string {
  // 单位统一使用国际符号，数值格式随当前语言
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function tick(ms = 16): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

function integrityLabel(i: ParsedUserData['integrity'], t: (s: string) => string): string {
  if (i === 'verified') return t('SHA-256 校验通过');
  if (i === 'mismatch') return t('校验摘要不一致（按有效字段恢复）');
  return t('无校验摘要（旧格式）');
}

function exportNameHint(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `xingji-footprints-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
}

function describeError(e: unknown, t: (s: string, vars?: Record<string, string | number | undefined | null>) => string): { title: string; hint: string } {
  if (e instanceof UserDataParseError) {
    if (e.code === 'invalid-json') {
      return { title: t('文件不是有效的 JSON'), hint: e.message + t('。请确认选择的是从「行迹」导出的 .json 文件，未被文本编辑器改坏。') };
    }
    if (e.code === 'corrupt') {
      return { title: t('文件中的记录全部无效'), hint: e.message + t('。字段可能被改动或文件已损坏，建议改用其他备份文件。') };
    }
    return { title: t('文件格式不符合要求'), hint: e.message + t('。需要「行迹」导出的备份，或包含 visits / xiaoqu 数组的旧版 JSON。') };
  }
  return { title: t('导入失败'), hint: e instanceof Error ? e.message : String(e) };
}

export default function DataTransferSection() {
  const t = useT();
  const visits = useTrips((s) => s.visits);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const wishlist = useTrips((s) => s.wishlist);
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>('merge');
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [flow, setFlow] = useState<ImportFlow>({ phase: 'idle', mode: 'merge' });

  const visitCount = Object.keys(visits).length;
  const xiaoquCount = Object.keys(xiaoqu).length;
  const wishCount = Object.keys(wishlist).length;
  const busy = flow.phase === 'working';

  const onExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await tick(0);
      const r = await downloadUserDataFile();
      setExportResult(r);
      useUI.getState().showToast({
        kind: 'info',
        title: t('已导出数据文件'),
        sub: `${r.filename} · ${r.visitCount} ${t('条足迹')}${r.xiaoquCount ? ` · ${r.xiaoquCount} ${t('个小区')}` : ''}`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setExportError(msg);
      setExportResult(null);
      useUI.getState().showToast({ kind: 'info', title: t('导出失败'), sub: msg });
    } finally {
      setExporting(false);
    }
  };

  const resetImport = (nextMode: Mode = mode) => {
    setFlow({ phase: 'idle', mode: nextMode });
    if (fileRef.current) fileRef.current.value = '';
  };

  const onPickFile = async (file: File) => {
    const chosenMode = mode;
    setExportResult((r) => r);
    // 1) 文件级预检
    if (!/\.json$/i.test(file.name)) {
      setFlow({
        phase: 'error',
        mode: chosenMode,
        fileName: file.name,
        fileSize: file.size,
        errorTitle: t('文件类型不支持'),
        errorHint: t('仅支持 .json 备份文件，当前选择的是「{name}」。请重新选择从「行迹」导出的 JSON 文件。', { name: file.name }),
      });
      return;
    }
    if (file.size === 0) {
      setFlow({
        phase: 'error',
        mode: chosenMode,
        fileName: file.name,
        fileSize: 0,
        errorTitle: t('文件为空'),
        errorHint: t('该文件为 0 字节，没有可读取的内容。请确认文件完整复制或重新导出。'),
      });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFlow({
        phase: 'error',
        mode: chosenMode,
        fileName: file.name,
        fileSize: file.size,
        errorTitle: t('文件过大'),
        errorHint: t('文件 {size} 超过 {max} 上限，已停止读取以免页面卡顿。', { size: fmtBytes(file.size), max: fmtBytes(MAX_FILE_BYTES) }),
      });
      return;
    }
    const large = file.size > LARGE_FILE_BYTES;
    setFlow({ phase: 'working', mode: chosenMode, fileName: file.name, fileSize: file.size, step: t('读取文件…'), pct: 6, large });
    await tick();

    // 2) 读取文件
    let text: string;
    try {
      text = await file.text();
    } catch (e) {
      setFlow({
        phase: 'error',
        mode: chosenMode,
        fileName: file.name,
        fileSize: file.size,
        errorTitle: t('读取文件失败'),
        errorHint: e instanceof Error ? e.message : String(e),
      });
      return;
    }

    // 3) 解析 JSON 并逐条校验字段（大文件分片并回报进度）
    setFlow({ phase: 'working', mode: chosenMode, fileName: file.name, fileSize: file.size, step: t('解析并校验字段…'), pct: 18, large });
    await tick();
    let parsed: ParsedUserData;
    try {
      parsed = await parseUserDataText(text, {
        onProgress: (f) => {
          setFlow((prev) =>
            prev.phase === 'working'
              ? { ...prev, step: t('解析并校验字段…'), pct: Math.min(78, Math.round(18 + f * 58)) }
              : prev,
          );
        },
      });
    } catch (e) {
      const d = describeError(e, t);
      setFlow({
        phase: 'error',
        mode: chosenMode,
        fileName: file.name,
        fileSize: file.size,
        errorTitle: d.title,
        errorHint: d.hint,
      });
      return;
    }

    // 4) 与本机数据对比，生成预览（不修改数据）
    setFlow({ phase: 'working', mode: chosenMode, fileName: file.name, fileSize: file.size, step: t('对比本机数据…'), pct: 86, large });
    await tick();
    const preview = previewUserDataImport(parsed, chosenMode);
    setFlow({
      phase: 'preview',
      mode: chosenMode,
      fileName: file.name,
      fileSize: file.size,
      large,
      parsed,
      preview,
      step: t('等待确认'),
      pct: 100,
    });
  };

  const onConfirmImport = async () => {
    const parsed = flow.parsed;
    if (!parsed || flow.phase !== 'preview') return;
    const chosenMode = flow.mode;
    setFlow((prev) => ({ ...prev, phase: 'working', step: chosenMode === 'replace' ? t('替换本机数据…') : t('合并写入数据…'), pct: 90 }));
    await tick(24);
    try {
      const result = await applyUserDataImport(parsed, chosenMode);
      setFlow((prev) => ({ ...prev, phase: 'done', result, step: t('完成'), pct: 100, preview: undefined }));
      const changed =
        result.visitsAdded + result.visitsUpdated + result.xiaoquAdded + result.xiaoquUpdated + result.wishlistAdded + result.wishlistUpdated + result.visitsRemoved + result.xiaoquRemoved + result.wishlistRemoved;
      useUI.getState().showToast({
        kind: 'info',
        title: chosenMode === 'replace' ? t('已用文件替换本机数据') : changed > 0 ? t('合并导入完成') : t('没有变更'),
        sub: `${result.visitsAdded} ${t('新增')} · ${result.visitsUpdated} ${t('更新')} · ${result.visitsUnchanged} ${t('未变化')}${result.visitsRemoved ? ` · ${result.visitsRemoved} ${t('移除')}` : ''}`,
      });
      if (changed > 0) {
        // 与旧入口一致：导入后切到「足迹」页方便核对结果；弹窗保持打开展示结果
        useUI.getState().setTab('visits');
      }
    } catch (e) {
      setFlow((prev) => ({
        ...prev,
        phase: 'error',
        parsed: undefined,
        errorTitle: t('写入数据失败'),
        errorHint: e instanceof Error ? e.message : String(e),
      }));
    }
  };

  const preview = flow.preview;
  const parsed = flow.parsed;
  const result = flow.result;
  const pct = flow.pct ?? 0;

  return (
    <section className="st-section dt-section" aria-labelledby="st-data-title">
      <div className="st-head">
        <h3 id="st-data-title">{t('数据导入 / 导出')}</h3>
        <p>
          {t('导出 JSON 备份文件，或从备份文件恢复本机数据。所有解析与写入均在本机完成，不会上传。')}
        </p>
      </div>

      {/* 导出 */}
      <div className="dt-card" aria-label={t('导出数据')}>
        <div className="dt-card-head">
          <h4>{t('导出备份')}</h4>
          <span className="dt-count">
            {t('当前 {v} 条足迹 · {x} 个小区 · {w} 条愿望', { v: visitCount, x: xiaoquCount, w: wishCount })}
          </span>
        </div>
        <dl className="dt-rules">
          <div>
            <dt>{t('文件格式')}</dt>
            <dd>
              {t('JSON version 4，含 app、updatedAt、savedAt、visits、xiaoqu、wishlist 与 SHA-256 校验摘要 integrity（兼容 v0–v3）')}
            </dd>
          </div>
          <div>
            <dt>{t('导出字段')}</dt>
            <dd>
              {t('足迹：key、name、path、level、date?、note?、createdAt；小区：key、villageCode、villageName、villagePath、name、category?、builtYear?、households?、address?、developer?、createdAt、updatedAt?；愿望清单：key、name、path、level、note?、createdAt')}
            </dd>
          </div>
          <div>
            <dt>{t('排序规则')}</dt>
            <dd>
              {t('足迹按层级 国→境外一级→省→市→县→乡镇→村→小区，同层级按 key 字典序；小区与愿望清单按 key 字典序；重复导出顺序稳定')}
            </dd>
          </div>
          <div>
            <dt>{t('文件命名')}</dt>
            <dd>
              <code>{exportNameHint()}</code>{t('（本地时间 YYYYMMDD-HHmmss；同一秒内重复导出自动追加 -2、-3… 不覆盖旧文件）')}
            </dd>
          </div>
        </dl>
        <div className="dt-actions">
          <button type="button" className="btn primary" onClick={() => void onExport()} disabled={exporting}>
            {exporting ? t('正在生成…') : t('导出 JSON 文件')}
          </button>
          {visitCount + xiaoquCount + wishCount === 0 && <span className="dt-note">{t('当前没有数据，将导出空备份（仍可再次导入）。')}</span>}
        </div>
        {exportResult && (
          <p className="dt-result is-ok" role="status">
            ✓ {t('已导出')} <b>{exportResult.filename}</b> · {exportResult.visitCount} {t('条足迹')} · {exportResult.xiaoquCount} {t('个小区')} ·{' '}
            {fmtBytes(exportResult.bytes)}
          </p>
        )}
        {exportError && (
          <p className="dt-result is-bad" role="alert">
            {t('导出失败：')}{exportError}
          </p>
        )}
      </div>

      {/* 导入 */}
      <div className="dt-card" aria-label={t('导入数据')}>
        <div className="dt-card-head">
          <h4>{t('导入备份')}</h4>
          <span className="dt-count">{t('支持 v0 裸数组 / v1 / v2 / v3 / v4')}</span>
        </div>

        <div className="dt-mode" role="radiogroup" aria-label={t('导入方式')}>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'merge'}
            className={'st-seg-btn' + (mode === 'merge' ? ' is-on' : '')}
            disabled={busy}
            onClick={() => {
              setMode('merge');
              if (flow.phase !== 'idle') resetImport('merge');
            }}
          >
            {t('合并导入')}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'replace'}
            className={'st-seg-btn' + (mode === 'replace' ? ' is-on' : '')}
            disabled={busy}
            onClick={() => {
              setMode('replace');
              if (flow.phase !== 'idle') resetImport('replace');
            }}
          >
            {t('替换本机')}
          </button>
          <span className="dt-mode-hint">
            {mode === 'merge'
              ? t('保留本机现有记录；key 相同的记录以文件为准更新，不同 key 的新增，重复导入不会产生重复记录。')
              : t('用文件内容整体覆盖本机足迹与小区；文件里没有的本机记录会被移除（建议先导出当前数据）。')}
          </span>
        </div>

        <div className="dt-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {flow.phase === 'idle' ? t('选择 JSON 文件…') : t('重新选择文件…')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void onPickFile(f);
            }}
          />
          <span className="dt-note">{t('单个文件最大 {max}；选择后先解析校验并预览，确认后才会写入。', { max: fmtBytes(MAX_FILE_BYTES) })}</span>
        </div>

        {flow.phase === 'working' && (
          <div className="st-progress dt-progress" role="status" aria-live="polite">
            <div className="st-progress-text">
              <span>
                {flow.step || t('处理中…')}
                {flow.fileName ? ` · ${flow.fileName}` : ''}
              </span>
              <span>{pct}%</span>
            </div>
            <div className="st-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <i style={{ width: `${pct}%` }} />
            </div>
            {flow.large && <p className="dt-note">{t('文件较大，已分片校验，请稍候且不要关闭页面。')}</p>}
          </div>
        )}

        {flow.phase === 'error' && (
          <div className="dt-error" role="alert">
            <strong>{flow.errorTitle || t('导入失败')}</strong>
            <p>{flow.errorHint}</p>
            <ul className="dt-error-tips">
              <li>{t('确认文件来自「行迹」的「导出 JSON 文件」，或为包含 visits / xiaoqu 数组的旧版备份。')}</li>
              <li>{t('确认文件未被文本编辑器截断或改写扩展名。')}</li>
              <li>{t('本机数据未被修改；可重新选择文件或更换备份。')}</li>
            </ul>
            <div className="dt-actions">
              <button type="button" className="btn" onClick={() => resetImport()}>
                {t('重新选择文件')}
              </button>
            </div>
          </div>
        )}

        {flow.phase === 'preview' && parsed && preview && (
          <div className="dt-preview" role="region" aria-label={t('导入预览')}>
            <div className="dt-preview-head">
              <strong>{t('导入预览')}</strong>
              <span>
                {flow.fileName} · {fmtBytes(flow.fileSize ?? 0)} · {t('原文件 v{v}', { v: parsed.version })}
                {parsed.legacy ? t('（裸数组）') : ''}
              </span>
            </div>
            <div className={'dt-integrity is-' + parsed.integrity}>
              {t('校验：')}{integrityLabel(parsed.integrity, t)}
            </div>
            {flow.large && (
              <p className="dt-note">
                {t('文件较大（{size}，{n} 条原始记录），已分片校验完成；确认导入时请勿关闭页面。', { size: fmtBytes(flow.fileSize ?? 0), n: parsed.inputVisits + parsed.inputXiaoqu + parsed.inputWishlist })}
              </p>
            )}
            <dl className="dt-preview-facts">
              <div>
                <dt>{t('文件记录')}</dt>
                <dd>
                  {t('有效足迹')} <b>{parsed.visitCount}</b> {t('条')} · {t('小区')} <b>{parsed.xiaoquCount}</b> {t('个')} · {t('愿望')} <b>{parsed.wishCount}</b> {t('条')}
                  {parsed.inputVisits + parsed.inputXiaoqu + parsed.inputWishlist > parsed.visitCount + parsed.xiaoquCount + parsed.wishCount
                    ? t('（原始共 {n} 条）', { n: parsed.inputVisits + parsed.inputXiaoqu + parsed.inputWishlist })
                    : ''}
                </dd>
              </div>
              <div>
                <dt>{t('无效 / 重复')}</dt>
                <dd>
                  {t('无效足迹 {v} 条 · 无效小区 {x} 个 · 无效愿望 {w} 条 · 文件内重复 key {d} 条', { v: parsed.skippedVisits, x: parsed.skippedXiaoqu, w: parsed.skippedWishlist, d: parsed.duplicateVisits + parsed.duplicateXiaoqu + parsed.duplicateWishlist })}
                </dd>
              </div>
              <div>
                <dt>{flow.mode === 'merge' ? t('合并变化') : t('替换结果')}</dt>
                <dd>
                  {t('足迹：新增 {a} · 更新 {u} · 未变化 {s}', { a: preview.visitsAdded, u: preview.visitsUpdated, s: preview.visitsUnchanged })}
                  {flow.mode === 'replace' ? ` · ${t('移除')} ${preview.visitsRemoved}` : ''}
                  <br />
                  {t('小区：新增 {a} · 更新 {u} · 未变化 {s}', { a: preview.xiaoquAdded, u: preview.xiaoquUpdated, s: preview.xiaoquUnchanged })}
                  {flow.mode === 'replace' ? ` · ${t('移除')} ${preview.xiaoquRemoved}` : ''}
                  <br />
                  {t('愿望清单：新增 {a} · 更新 {u} · 未变化 {s}', { a: preview.wishlistAdded, u: preview.wishlistUpdated, s: preview.wishlistUnchanged })}
                  {flow.mode === 'replace' ? ` · ${t('移除')} ${preview.wishlistRemoved}` : ''}
                </dd>
              </div>
            </dl>

            {parsed.issues.length > 0 && (
              <div className="dt-issues">
                <p className="dt-issues-title">
                  {t('无效记录原因（共 {n} 条', { n: parsed.skippedVisits + parsed.skippedXiaoqu + parsed.skippedWishlist })}
                  {parsed.skippedVisits + parsed.skippedXiaoqu + parsed.skippedWishlist > parsed.issues.length ? t('，仅列前 {n} 条', { n: MAX_ISSUE_SHOWN }) : ''}）：
                </p>
                <ul>
                  {parsed.issues.slice(0, MAX_ISSUE_SHOWN).map((it, i) => (
                    <li key={i}>
                      {t('第 {n} 条{kind}：{reason}', { n: it.index + 1, kind: it.kind === 'visit' ? t('足迹') : it.kind === 'xiaoqu' ? t('小区') : t('愿望'), reason: it.reason })}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {parsed.warnings.length > 0 && (
              <ul className="dt-warnings">
                {parsed.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}

            {parsed.visitCount + parsed.xiaoquCount + parsed.wishCount === 0 && (
              <p className={'dt-notice' + (flow.mode === 'replace' ? ' is-bad' : '')}>
                {flow.mode === 'replace'
                  ? t('文件里没有任何有效记录。确认替换会清空当前本机的 {v} 条足迹与 {x} 个小区。', { v: visitCount, x: xiaoquCount })
                  : t('文件里没有任何可导入的有效记录，合并不会改动本机数据。')}
              </p>
            )}
            {flow.mode === 'merge' &&
              parsed.visitCount + parsed.xiaoquCount + parsed.wishCount > 0 &&
              preview.visitsAdded + preview.visitsUpdated + preview.xiaoquAdded + preview.xiaoquUpdated + preview.wishlistAdded + preview.wishlistUpdated === 0 && (
                <p className="dt-notice">{t('文件内容与本机完全一致，没有需要新增或更新的记录；重复导入不会产生重复项。')}</p>
              )}
            {flow.mode === 'replace' && visitCount + xiaoquCount + wishCount > 0 && (
              <p className="dt-notice is-bad">
                {t('替换将覆盖当前本机的 {v} 条足迹与 {x} 个小区；其中 {rv} 条足迹、{rx} 个小区会因文件里没有而被移除。', { v: visitCount, x: xiaoquCount, rv: preview.visitsRemoved, rx: preview.xiaoquRemoved })}
              </p>
            )}

            <div className="dt-actions">
              <button
                type="button"
                className={'btn ' + (flow.mode === 'replace' ? 'danger' : 'primary')}
                disabled={
                  flow.mode === 'merge' &&
                  preview.visitsAdded + preview.visitsUpdated + preview.xiaoquAdded + preview.xiaoquUpdated + preview.wishlistAdded + preview.wishlistUpdated === 0
                }
                title={
                  flow.mode === 'merge' &&
                  preview.visitsAdded + preview.visitsUpdated + preview.xiaoquAdded + preview.xiaoquUpdated + preview.wishlistAdded + preview.wishlistUpdated === 0
                    ? t('没有需要新增或更新的内容')
                    : undefined
                }
                onClick={() => void onConfirmImport()}
              >
                {flow.mode === 'replace'
                  ? parsed.visitCount + parsed.xiaoquCount + parsed.wishCount === 0
                    ? t('确认清空并替换')
                    : t('确认替换本机')
                  : t('确认合并导入')}
              </button>
              <button type="button" className="btn" onClick={() => resetImport()}>
                {t('取消')}
              </button>
            </div>
          </div>
        )}

        {flow.phase === 'done' && result && (
          <div className="dt-result-box" role="status">
            <p className="dt-result is-ok">
              ✓ {result.mode === 'replace' ? t('已用文件替换本机数据') : t('合并导入完成')}{t('（原文件 v{v}', { v: result.version })}
              {result.legacy ? t(' 裸数组') : ''}{t('，校验：')}{integrityLabel(result.integrity, t)}）
            </p>
            <ul className="dt-result-list">
              <li>
                {t('足迹：新增')} <b>{result.visitsAdded}</b> · {t('更新')} <b>{result.visitsUpdated}</b> · {t('未变化')} <b>{result.visitsUnchanged}</b>
                {result.mode === 'replace' ? ` · ${t('移除')} ${result.visitsRemoved}` : ''}
              </li>
              <li>
                {t('小区：新增')} <b>{result.xiaoquAdded}</b> · {t('更新')} <b>{result.xiaoquUpdated}</b> · {t('未变化')} <b>{result.xiaoquUnchanged}</b>
                {result.mode === 'replace' ? ` · ${t('移除')} ${result.xiaoquRemoved}` : ''}
              </li>
              <li>
                {t('愿望清单：新增')} <b>{result.wishlistAdded}</b> · {t('更新')} <b>{result.wishlistUpdated}</b> · {t('未变化')} <b>{result.wishlistUnchanged}</b>
                {result.mode === 'replace' ? ` · ${t('移除')} ${result.wishlistRemoved}` : ''}
              </li>
              {result.skippedVisits + result.skippedXiaoqu + result.skippedWishlist > 0 && (
                <li>
                  {t('跳过无效记录：足迹 {v} 条 · 小区 {x} 个 · 愿望 {w} 条', { v: result.skippedVisits, x: result.skippedXiaoqu, w: result.skippedWishlist })}
                </li>
              )}
              {result.duplicateVisits + result.duplicateXiaoqu + result.duplicateWishlist > 0 && (
                <li>{t('文件内重复 key：{n} 条（已保留最后一条）', { n: result.duplicateVisits + result.duplicateXiaoqu + result.duplicateWishlist })}</li>
              )}
            </ul>
            {result.issues.length > 0 && (
              <div className="dt-issues">
                <p className="dt-issues-title">{t('无效记录原因示例：')}</p>
                <ul>
                  {result.issues.slice(0, 5).map((it, i) => (
                    <li key={i}>
                      {t('第 {n} 条{kind}：{reason}', { n: it.index + 1, kind: it.kind === 'visit' ? t('足迹') : it.kind === 'xiaoqu' ? t('小区') : t('愿望'), reason: it.reason })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.warnings.length > 0 && (
              <ul className="dt-warnings">
                {result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            <p className="dt-note">
              {t('当前本机：{v} 条足迹 · {x} 个小区 · {w} 条愿望。', { v: Object.keys(useTrips.getState().visits).length, x: Object.keys(useTrips.getState().xiaoqu).length, w: Object.keys(useTrips.getState().wishlist).length })}
              {result.mode === 'merge' ? t('再次导入同一文件时全部记录会显示为「未变化」，不会重复添加。') : t('可随时再次导入其他备份替换。')}
            </p>
            <div className="dt-actions">
              <button type="button" className="btn" onClick={() => resetImport()}>
                {t('继续导入 / 返回')}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
