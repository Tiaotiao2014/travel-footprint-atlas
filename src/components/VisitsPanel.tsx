import { useMemo } from 'react';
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

  const list = useMemo(() => Object.values(visits).sort((a, b) => b.createdAt - a.createdAt), [visits]);
  const countryCount = list.filter((v) => v.level === 'country').length;

  const notify = (title: string, sub?: string) => useUI.getState().showToast({ kind: 'info', title, sub });

  const seed = () => {
    useTrips.getState().seedXiaoqu(DEMO_XIAOQU);
    useTrips.getState().seed(DEMO_VISITS);
    notify('已载入示例足迹', `${DEMO_VISITS.length} 处盖章 · ${DEMO_XIAOQU.length} 个小区`);
    useUI.getState().navigate([], null);
  };

  const clearAll = () => {
    if (list.length === 0) return;
    if (window.confirm(`确定清空全部 ${list.length} 条足迹？\n此操作不可恢复，建议先到「设置 → 数据导入 / 导出」导出备份。`)) {
      useTrips.getState().clear();
      notify('已清空全部足迹');
    }
  };

  return (
    <div className="visits">
      <div className="visits-actions">
        <button type="button" className="btn" onClick={seed}>
          载入示例足迹
        </button>
        <button type="button" className="btn danger" onClick={clearAll} disabled={list.length === 0}>
          清空
        </button>
      </div>
      <p className="visits-hint">
        备份导出与导入恢复已统一移至页脚「设置 → 数据导入 / 导出」；本页只负责查看、编辑与清空足迹。
      </p>

      {list.length === 0 ? (
        <div className="empty">
          <div className="empty-seal" aria-hidden="true">
            未 盖 章
          </div>
          <h3>还没有任何足迹</h3>
          <p>
            在「探索」里点任意地名右侧的圆圈即可盖章；中国的足迹可以逐级深入到乡镇与村。
            <br />
            数据保存在本机浏览器；页脚「数据」可绑定本地数据文件夹长期保存，「设置 → 数据导入 / 导出」可导出备份或从备份恢复。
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
