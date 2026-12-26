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
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function tick(ms = 16): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

function integrityLabel(i: ParsedUserData['integrity']): string {
  if (i === 'verified') return 'SHA-256 校验通过';
  if (i === 'mismatch') return '校验摘要不一致（按有效字段恢复）';
  return '无校验摘要（旧格式）';
}

function exportNameHint(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `xingji-footprints-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
}

function describeError(e: unknown): { title: string; hint: string } {
  if (e instanceof UserDataParseError) {
    if (e.code === 'invalid-json') {
      return { title: '文件不是有效的 JSON', hint: e.message + '。请确认选择的是从「行迹」导出的 .json 文件，未被文本编辑器改坏。' };
    }
    if (e.code === 'corrupt') {
      return { title: '文件中的记录全部无效', hint: e.message + '。字段可能被改动或文件已损坏，建议改用其他备份文件。' };
    }
    return { title: '文件格式不符合要求', hint: e.message + '。需要「行迹」导出的备份，或包含 visits / xiaoqu 数组的旧版 JSON。' };
  }
  return { title: '导入失败', hint: e instanceof Error ? e.message : String(e) };
}

export default function DataTransferSection() {
  const visits = useTrips((s) => s.visits);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>('merge');
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [flow, setFlow] = useState<ImportFlow>({ phase: 'idle', mode: 'merge' });

  const visitCount = Object.keys(visits).length;
  const xiaoquCount = Object.keys(xiaoqu).length;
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
        title: '已导出数据文件',
        sub: `${r.filename} · ${r.visitCount} 条足迹${r.xiaoquCount ? ` · ${r.xiaoquCount} 个小区` : ''}`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setExportError(msg);
      setExportResult(null);
      useUI.getState().showToast({ kind: 'info', title: '导出失败', sub: msg });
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
        errorTitle: '文件类型不支持',
        errorHint: `仅支持 .json 备份文件，当前选择的是「${file.name}」。请重新选择从「行迹」导出的 JSON 文件。`,
      });
      return;
    }
    if (file.size === 0) {
      setFlow({
        phase: 'error',
        mode: chosenMode,
        fileName: file.name,
        fileSize: 0,
        errorTitle: '文件为空',
        errorHint: '该文件为 0 字节，没有可读取的内容。请确认文件完整复制或重新导出。',
      });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFlow({
        phase: 'error',
        mode: chosenMode,
        fileName: file.name,
        fileSize: file.size,
        errorTitle: '文件过大',
        errorHint: `文件 ${fmtBytes(file.size)} 超过 ${fmtBytes(MAX_FILE_BYTES)} 上限，已停止读取以免页面卡顿。`,
      });
      return;
    }
    const large = file.size > LARGE_FILE_BYTES;
    setFlow({ phase: 'working', mode: chosenMode, fileName: file.name, fileSize: file.size, step: '读取文件…', pct: 6, large });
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
        errorTitle: '读取文件失败',
        errorHint: e instanceof Error ? e.message : String(e),
      });
      return;
    }

    // 3) 解析 JSON 并逐条校验字段（大文件分片并回报进度）
    setFlow({ phase: 'working', mode: chosenMode, fileName: file.name, fileSize: file.size, step: '解析并校验字段…', pct: 18, large });
    await tick();
    let parsed: ParsedUserData;
    try {
      parsed = await parseUserDataText(text, {
        onProgress: (f) => {
          setFlow((prev) =>
            prev.phase === 'working'
              ? { ...prev, step: '解析并校验字段…', pct: Math.min(78, Math.round(18 + f * 58)) }
              : prev,
          );
        },
      });
    } catch (e) {
      const d = describeError(e);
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
    setFlow({ phase: 'working', mode: chosenMode, fileName: file.name, fileSize: file.size, step: '对比本机数据…', pct: 86, large });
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
      step: '等待确认',
      pct: 100,
    });
  };

  const onConfirmImport = async () => {
    const parsed = flow.parsed;
    if (!parsed || flow.phase !== 'preview') return;
    const chosenMode = flow.mode;
    setFlow((prev) => ({ ...prev, phase: 'working', step: chosenMode === 'replace' ? '替换本机数据…' : '合并写入数据…', pct: 90 }));
    await tick(24);
    try {
      const result = await applyUserDataImport(parsed, chosenMode);
      setFlow((prev) => ({ ...prev, phase: 'done', result, step: '完成', pct: 100, preview: undefined }));
      const changed = result.visitsAdded + result.visitsUpdated + result.xiaoquAdded + result.xiaoquUpdated + result.visitsRemoved + result.xiaoquRemoved;
      useUI.getState().showToast({
        kind: 'info',
        title: chosenMode === 'replace' ? '已用文件替换本机数据' : changed > 0 ? '合并导入完成' : '没有变更',
        sub: `${result.visitsAdded} 新增 · ${result.visitsUpdated} 更新 · ${result.visitsUnchanged} 未变化${result.visitsRemoved ? ` · ${result.visitsRemoved} 移除` : ''}`,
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
        errorTitle: '写入数据失败',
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
        <h3 id="st-data-title">数据导入 / 导出</h3>
        <p>
          导出 JSON 备份文件，或从备份文件恢复本机数据。所有解析与写入均在本机完成，不会上传。
        </p>
      </div>

      {/* 导出 */}
      <div className="dt-card" aria-label="导出数据">
        <div className="dt-card-head">
          <h4>导出备份</h4>
          <span className="dt-count">
            当前 {visitCount} 条足迹 · {xiaoquCount} 个小区
          </span>
        </div>
        <dl className="dt-rules">
          <div>
            <dt>文件格式</dt>
            <dd>
              JSON <code>version 3</code>，含 <code>app</code>、<code>updatedAt</code>、<code>savedAt</code> 与 SHA-256 校验摘要
              <code>integrity</code>
            </dd>
          </div>
          <div>
            <dt>导出字段</dt>
            <dd>
              足迹：<code>key</code>、<code>name</code>、<code>path</code>、<code>level</code>、<code>date?</code>、<code>note?</code>、
              <code>createdAt</code>；小区：<code>key</code>、<code>villageCode</code>、<code>villageName</code>、<code>villagePath</code>、
              <code>name</code>、<code>category?</code>、<code>builtYear?</code>、<code>households?</code>、<code>address?</code>、
              <code>developer?</code>、<code>createdAt</code>、<code>updatedAt?</code>
            </dd>
          </div>
          <div>
            <dt>排序规则</dt>
            <dd>
              足迹按层级 国→境外一级→省→市→县→乡镇→村→小区，同层级按 <code>key</code> 字典序；小区按 <code>key</code> 字典序；重复导出顺序稳定
            </dd>
          </div>
          <div>
            <dt>文件命名</dt>
            <dd>
              <code>{exportNameHint()}</code>（本地时间 <code>YYYYMMDD-HHmmss</code>；同一秒内重复导出自动追加 <code>-2</code>、<code>-3</code>… 不覆盖旧文件）
            </dd>
          </div>
        </dl>
        <div className="dt-actions">
          <button type="button" className="btn primary" onClick={() => void onExport()} disabled={exporting}>
            {exporting ? '正在生成…' : '导出 JSON 文件'}
          </button>
          {visitCount + xiaoquCount === 0 && <span className="dt-note">当前没有数据，将导出空备份（仍可再次导入）。</span>}
        </div>
        {exportResult && (
          <p className="dt-result is-ok" role="status">
            ✓ 已导出 <b>{exportResult.filename}</b> · {exportResult.visitCount} 条足迹 · {exportResult.xiaoquCount} 个小区 ·{' '}
            {fmtBytes(exportResult.bytes)}
          </p>
        )}
        {exportError && (
          <p className="dt-result is-bad" role="alert">
            导出失败：{exportError}
          </p>
        )}
      </div>

      {/* 导入 */}
      <div className="dt-card" aria-label="导入数据">
        <div className="dt-card-head">
          <h4>导入备份</h4>
          <span className="dt-count">支持 v0 裸数组 / v1 / v2 / v3</span>
        </div>

        <div className="dt-mode" role="radiogroup" aria-label="导入方式">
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
            合并导入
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
            替换本机
          </button>
          <span className="dt-mode-hint">
            {mode === 'merge'
              ? '保留本机现有记录；key 相同的记录以文件为准更新，不同 key 的新增，重复导入不会产生重复记录。'
              : '用文件内容整体覆盖本机足迹与小区；文件里没有的本机记录会被移除（建议先导出当前数据）。'}
          </span>
        </div>

        <div className="dt-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {flow.phase === 'idle' ? '选择 JSON 文件…' : '重新选择文件…'}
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
          <span className="dt-note">单个文件最大 {fmtBytes(MAX_FILE_BYTES)}；选择后先解析校验并预览，确认后才会写入。</span>
        </div>

        {flow.phase === 'working' && (
          <div className="st-progress dt-progress" role="status" aria-live="polite">
            <div className="st-progress-text">
              <span>
                {flow.step || '处理中…'}
                {flow.fileName ? ` · ${flow.fileName}` : ''}
              </span>
              <span>{pct}%</span>
            </div>
            <div className="st-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <i style={{ width: `${pct}%` }} />
            </div>
            {flow.large && <p className="dt-note">文件较大，已分片校验，请稍候且不要关闭页面。</p>}
          </div>
        )}

        {flow.phase === 'error' && (
          <div className="dt-error" role="alert">
            <strong>{flow.errorTitle || '导入失败'}</strong>
            <p>{flow.errorHint}</p>
            <ul className="dt-error-tips">
              <li>确认文件来自「行迹」的「导出 JSON 文件」，或为包含 <code>visits</code> / <code>xiaoqu</code> 数组的旧版备份。</li>
              <li>确认文件未被文本编辑器截断或改写扩展名。</li>
              <li>本机数据未被修改；可重新选择文件或更换备份。</li>
            </ul>
            <div className="dt-actions">
              <button type="button" className="btn" onClick={() => resetImport()}>
                重新选择文件
              </button>
            </div>
          </div>
        )}

        {flow.phase === 'preview' && parsed && preview && (
          <div className="dt-preview" role="region" aria-label="导入预览">
            <div className="dt-preview-head">
              <strong>导入预览</strong>
              <span>
                {flow.fileName} · {fmtBytes(flow.fileSize ?? 0)} · 原文件 v{parsed.version}
                {parsed.legacy ? '（裸数组）' : ''}
              </span>
            </div>
            <div className={'dt-integrity is-' + parsed.integrity}>
              校验：{integrityLabel(parsed.integrity)}
            </div>
            {flow.large && (
              <p className="dt-note">
                文件较大（{fmtBytes(flow.fileSize ?? 0)}，{parsed.inputVisits + parsed.inputXiaoqu} 条原始记录），已分片校验完成；确认导入时请勿关闭页面。
              </p>
            )}
            {flow.large && (
              <p className="dt-note">
                文件较大（{fmtBytes(flow.fileSize ?? 0)}，{parsed.inputVisits + parsed.inputXiaoqu} 条原始记录），已分片校验完成；确认导入时请勿关闭页面。
              </p>
            )}
            <dl className="dt-preview-facts">
              <div>
                <dt>文件记录</dt>
                <dd>
                  有效足迹 <b>{parsed.visitCount}</b> 条 · 小区 <b>{parsed.xiaoquCount}</b> 个
                  {parsed.inputVisits + parsed.inputXiaoqu > parsed.visitCount + parsed.xiaoquCount
                    ? `（原始共 ${parsed.inputVisits + parsed.inputXiaoqu} 条）`
                    : ''}
                </dd>
              </div>
              <div>
                <dt>无效 / 重复</dt>
                <dd>
                  无效足迹 {parsed.skippedVisits} 条 · 无效小区 {parsed.skippedXiaoqu} 个 · 文件内重复 key{' '}
                  {parsed.duplicateVisits + parsed.duplicateXiaoqu} 条
                </dd>
              </div>
              <div>
                <dt>{flow.mode === 'merge' ? '合并变化' : '替换结果'}</dt>
                <dd>
                  足迹：新增 {preview.visitsAdded} · 更新 {preview.visitsUpdated} · 未变化 {preview.visitsUnchanged}
                  {flow.mode === 'replace' ? ` · 移除 ${preview.visitsRemoved}` : ''}
                  <br />
                  小区：新增 {preview.xiaoquAdded} · 更新 {preview.xiaoquUpdated} · 未变化 {preview.xiaoquUnchanged}
                  {flow.mode === 'replace' ? ` · 移除 ${preview.xiaoquRemoved}` : ''}
                </dd>
              </div>
            </dl>

            {parsed.issues.length > 0 && (
              <div className="dt-issues">
                <p className="dt-issues-title">
                  无效记录原因（共 {parsed.skippedVisits + parsed.skippedXiaoqu} 条
                  {parsed.skippedVisits + parsed.skippedXiaoqu > parsed.issues.length ? `，仅列前 ${MAX_ISSUE_SHOWN} 条` : ''}）：
                </p>
                <ul>
                  {parsed.issues.slice(0, MAX_ISSUE_SHOWN).map((it, i) => (
                    <li key={i}>
                      第 {it.index + 1} 条{it.kind === 'visit' ? '足迹' : '小区'}：{it.reason}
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

            {parsed.visitCount + parsed.xiaoquCount === 0 && (
              <p className={'dt-notice' + (flow.mode === 'replace' ? ' is-bad' : '')}>
                {flow.mode === 'replace'
                  ? `文件里没有任何有效记录。确认替换会清空当前本机的 ${visitCount} 条足迹与 ${xiaoquCount} 个小区。`
                  : '文件里没有任何可导入的有效记录，合并不会改动本机数据。'}
              </p>
            )}
            {flow.mode === 'merge' &&
              parsed.visitCount + parsed.xiaoquCount > 0 &&
              preview.visitsAdded + preview.visitsUpdated + preview.xiaoquAdded + preview.xiaoquUpdated === 0 && (
                <p className="dt-notice">文件内容与本机完全一致，没有需要新增或更新的记录；重复导入不会产生重复项。</p>
              )}
            {flow.mode === 'replace' && visitCount + xiaoquCount > 0 && (
              <p className="dt-notice is-bad">
                替换将覆盖当前本机的 {visitCount} 条足迹与 {xiaoquCount} 个小区；其中 {preview.visitsRemoved} 条足迹、
                {preview.xiaoquRemoved} 个小区会因文件里没有而被移除。
              </p>
            )}

            <div className="dt-actions">
              <button
                type="button"
                className={'btn ' + (flow.mode === 'replace' ? 'danger' : 'primary')}
                disabled={
                  flow.mode === 'merge' &&
                  preview.visitsAdded + preview.visitsUpdated + preview.xiaoquAdded + preview.xiaoquUpdated === 0
                }
                title={
                  flow.mode === 'merge' &&
                  preview.visitsAdded + preview.visitsUpdated + preview.xiaoquAdded + preview.xiaoquUpdated === 0
                    ? '没有需要新增或更新的内容'
                    : undefined
                }
                onClick={() => void onConfirmImport()}
              >
                {flow.mode === 'replace'
                  ? parsed.visitCount + parsed.xiaoquCount === 0
                    ? '确认清空并替换'
                    : '确认替换本机'
                  : '确认合并导入'}
              </button>
              <button type="button" className="btn" onClick={() => resetImport()}>
                取消
              </button>
            </div>
          </div>
        )}

        {flow.phase === 'done' && result && (
          <div className="dt-result-box" role="status">
            <p className="dt-result is-ok">
              ✓ {result.mode === 'replace' ? '已用文件替换本机数据' : '合并导入完成'}（原文件 v{result.version}
              {result.legacy ? ' 裸数组' : ''}，校验：{integrityLabel(result.integrity)}）
            </p>
            <ul className="dt-result-list">
              <li>
                足迹：新增 <b>{result.visitsAdded}</b> · 更新 <b>{result.visitsUpdated}</b> · 未变化 <b>{result.visitsUnchanged}</b>
                {result.mode === 'replace' ? ` · 移除 ${result.visitsRemoved}` : ''}
              </li>
              <li>
                小区：新增 <b>{result.xiaoquAdded}</b> · 更新 <b>{result.xiaoquUpdated}</b> · 未变化 <b>{result.xiaoquUnchanged}</b>
                {result.mode === 'replace' ? ` · 移除 ${result.xiaoquRemoved}` : ''}
              </li>
              {result.skippedVisits + result.skippedXiaoqu > 0 && (
                <li>
                  跳过无效记录：足迹 {result.skippedVisits} 条 · 小区 {result.skippedXiaoqu} 个
                </li>
              )}
              {result.duplicateVisits + result.duplicateXiaoqu > 0 && (
                <li>文件内重复 key：{result.duplicateVisits + result.duplicateXiaoqu} 条（已保留最后一条）</li>
              )}
            </ul>
            {result.issues.length > 0 && (
              <div className="dt-issues">
                <p className="dt-issues-title">无效记录原因示例：</p>
                <ul>
                  {result.issues.slice(0, 5).map((it, i) => (
                    <li key={i}>
                      第 {it.index + 1} 条{it.kind === 'visit' ? '足迹' : '小区'}：{it.reason}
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
              当前本机：{Object.keys(useTrips.getState().visits).length} 条足迹 · {Object.keys(useTrips.getState().xiaoqu).length} 个小区。
              {result.mode === 'merge' ? '再次导入同一文件时全部记录会显示为「未变化」，不会重复添加。' : '可随时再次导入其他备份替换。'}
            </p>
            <div className="dt-actions">
              <button type="button" className="btn" onClick={() => resetImport()}>
                继续导入 / 返回
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
