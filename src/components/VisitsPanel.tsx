import { useMemo, useRef } from 'react';
import { DEMO_VISITS, DEMO_XIAOQU } from '../lib/demoData';
import type { Visit } from '../lib/data';
import { LEVEL_GRAIN, LEVEL_LABEL } from '../lib/keys';
import { useTrips, useUI } from '../lib/store';

export default function VisitsPanel() {
  const visits = useTrips((s) => s.visits);
  const update = useTrips((s) => s.update);
  const remove = useTrips((s) => s.remove);
  const xiaoqu = useTrips((s) => s.xiaoqu);
  const openXiaoquDialog = useUI((s) => s.openXiaoquDialog);
  const fileRef = useRef<HTMLInputElement>(null);

  const list = useMemo(() => Object.values(visits).sort((a, b) => b.createdAt - a.createdAt), [visits]);
  const countryCount = list.filter((v) => v.level === 'country').length;

  const notify = (title: string, sub?: string) => useUI.getState().showToast({ kind: 'info', title, sub });

  const exportJson = () => {
    const payload = {
      app: 'xingji-atlas',
      version: 2,
      exportedAt: new Date().toISOString(),
      visits: list,
      xiaoqu: Object.values(useTrips.getState().xiaoqu),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `xingji-footprints-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    const xqCount = Object.keys(useTrips.getState().xiaoqu).length;
    notify('已导出备份', `${list.length} 条足迹${xqCount ? ` · ${xqCount} 个小区` : ''}`);
  };

  const importJson = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as { visits?: unknown; xiaoqu?: unknown } | unknown[];
      const arr = Array.isArray(data) ? data : Array.isArray(data?.visits) ? data.visits : null;
      const xqArr = !Array.isArray(data) && Array.isArray(data?.xiaoqu) ? data.xiaoqu : [];
      if (!arr && xqArr.length === 0) throw new Error('bad format');
      // 先导入小区实体，再导入足迹，保证足迹能挂到已注册的名册上
      const nx = useTrips.getState().importXiaoqu(xqArr);
      const n = useTrips.getState().importMany(arr ?? []);
      if (n === 0 && nx === 0) notify('没有可导入的内容', '请检查文件格式');
      else notify('导入完成', `已合并 ${n} 条足迹${nx ? ` · ${nx} 个小区` : ''}`);
      useUI.getState().setTab('visits');
    } catch {
      notify('导入失败', '文件不是有效的足迹 JSON');
    }
  };

  const seed = () => {
    useTrips.getState().seedXiaoqu(DEMO_XIAOQU);
    useTrips.getState().seed(DEMO_VISITS);
    notify('已载入示例足迹', `${DEMO_VISITS.length} 处盖章 · ${DEMO_XIAOQU.length} 个小区`);
    useUI.getState().navigate([], null);
  };

  const clearAll = () => {
    if (list.length === 0) return;
    if (window.confirm(`确定清空全部 ${list.length} 条足迹？\n此操作不可恢复，建议先「导出备份」。`)) {
      useTrips.getState().clear();
      notify('已清空全部足迹');
    }
  };

  return (
    <div className="visits">
      <div className="visits-actions">
        <button type="button" className="btn" onClick={exportJson} disabled={list.length === 0}>
          导出备份
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          导入合并
        </button>
        <button type="button" className="btn" onClick={seed}>
          载入示例足迹
        </button>
        <button type="button" className="btn danger" onClick={clearAll} disabled={list.length === 0}>
          清空
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importJson(f);
            e.target.value = '';
          }}
        />
      </div>

      {list.length === 0 ? (
        <div className="empty">
          <div className="empty-seal" aria-hidden="true">
            未 盖 章
          </div>
          <h3>还没有任何足迹</h3>
          <p>
            在「探索」里点任意地名右侧的圆圈即可盖章；中国的足迹可以逐级深入到乡镇与村。
            <br />
            数据只保存在这台电脑的浏览器里，随时可以导出成 JSON。
          </p>
          <button type="button" className="btn primary" onClick={seed}>
            载入一组示例足迹看看
          </button>
        </div>
      ) : (
        <>
          <div className="visits-summary">
            共 <b>{list.length}</b> 处盖章 · 其中 {countryCount} 个国家 / 地区
          </div>
          <ul className="visit-list">
            {list.map((v: Visit) => (
              <li className="visit-item" key={v.key}>
                <div className="visit-head">
                  <span className="visit-name">{v.name}</span>
                  <span className={'chip' + (LEVEL_GRAIN[v.level] === 'directory' ? ' dir' : '')}>
                    {v.level === 'country' ? '国家' : LEVEL_LABEL[v.level]}
                  </span>
                  {v.level === 'xiaoqu' && xiaoqu[v.key] && (
                    <button
                      type="button"
                      className="visit-edit"
                      title="编辑小区基础字段"
                      onClick={() => openXiaoquDialog(xiaoqu[v.key].villageCode, v.key)}
                    >
                      编辑资料
                    </button>
                  )}
                  <button
                    type="button"
                    className="visit-del"
                    title="移除这条足迹"
                    aria-label={`移除 ${v.name}`}
                    onClick={() => {
                      remove(v.key);
                      notify('已移除', v.name);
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
                    aria-label={`${v.name} 的到访日期`}
                    value={v.date ?? ''}
                    onChange={(e) => update(v.key, { date: e.target.value || undefined })}
                  />
                  <input
                    className="note"
                    type="text"
                    maxLength={200}
                    placeholder="补一句当时的记忆…"
                    aria-label={`${v.name} 的备注`}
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
