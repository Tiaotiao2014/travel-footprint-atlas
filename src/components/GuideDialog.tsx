import { useEffect, useRef } from 'react';
import { useT } from '../lib/i18n';
import { useUI } from '../lib/store';

const SECTIONS: Array<{ title: string; items: string[] }> = [
  {
    title: '快速开始',
    items: [
      '在世界视图点击任意国家即可盖章；点击国家名称或列表条目可进入下一级（部分国家有 Natural Earth 一级行政区）。',
      '点击「中国」或搜索中国省 / 市 / 区县，可逐级下钻：省 → 地市 → 区县 → 乡镇 / 街道 → 村 / 社区 → 小区。',
      '想先看看效果：切到「足迹」页，点击「载入示例足迹」。',
      'Ctrl+Z 撤销 / Ctrl+Shift+Z 重做最近改动；左侧 ★ 可收藏常用地点，最近访问会自动出现在搜索框下方。',
    ],
  },
  {
    title: '搜索与导航',
    items: [
      '搜索框支持国家、省、市、区县、乡镇、村名以及拼音 / 首字母；上下方向键选择，回车跳转。',
      '侧栏面包屑和地图左上角「← 上一级」都可以逐级返回上级。',
      '点击地图上的区域或侧栏条目会选中并显示详情卡片，可在卡片中盖章、改日期与备注。',
    ],
  },
  {
    title: '盖章、足迹与统计',
    items: [
      '点击条目右侧圆圈或详情卡片中的「盖章」即可标记到访，再点一次撤销。',
      '给下级盖章会自动点亮其所属上级；左上角统计按国家、省级、地市、区县、乡镇、村、小区实时汇总。',
      '「足迹」页列出全部已盖章记录，可补日期、备注，或编辑 / 删除本地录入的小区。',
      '详情卡片里的「☆ 想去」把地点加入愿望清单，地图以金色虚线描边标出；愿望清单也会随数据文件保存与导出。',
      '「足迹」页的「年度回顾 · 时间线」按年份 / 月份查看足迹，解锁成就徽章，并可导出 PNG 海报。',
    ],
  },
  {
    title: '地图与图层',
    items: [
      '地图左上提供世界 / 中国切换、返回上一级、指北针（点回正北）、缩放，以及乡镇界 / 村界开关；按住右键拖动可旋转。',
      '境外地图提供 10m 国界、一级行政区、主要公路、聚落标注与名称；中国内置省 / 市 / 区县边界，杭州市域还可叠加乡镇界与村界。',
      '在线底图包含道路、水系与地形晕渲；图例位于地图左下角。',
    ],
  },
  {
    title: '设置',
    items: [
      '界面语言：简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch，切换后立即生效并自动保存。',
      '底图样式、启动视图、已点亮项置顶、盖章动效、区划边界叠加、地图每日自动更新开关。',
      '离线底图：选择当前视野 / 中国 / 世界与细节层级，下载底图样式、瓦片与字形后断网也可浏览。',
    ],
  },
  {
    title: '数据保存与备份',
    items: [
      '默认保存在本机浏览器；页脚「数据」可绑定本地数据文件夹，改动自动写入 xingji-atlas.json 并保留备份。',
      '「设置 → 数据导入 / 导出」可导出 JSON 备份（含校验摘要），或选择文件先校验预览再合并导入 / 替换本机。',
      '清理浏览器缓存 / 站点数据后，若磁盘数据文件仍在，重新授权或重新绑定同一文件夹即可恢复；换浏览器 / 换设备需绑定同一文件夹或导入备份。',
      '数据文件夹内会保留最近 10 个历史版本（xingji-atlas-hist-*.json），在页脚「数据」中可一键回滚；导出文件格式为 v4，兼容 v0–v3。',
    ],
  },
  {
    title: '常见问题',
    items: [
      '地图空白或只有底色：检查网络与底图样式，或在设置中切换为「纸面离线」；离线包只覆盖已下载范围与细节。',
      '地名或译文缺失：缺少译文时自动回退简体中文；境外道路 / 小区等仅覆盖已收录范围。',
      '需要重新查看引导：随时在「设置 → 帮助与使用说明」点击「重新查看新手导览」。',
    ],
  },
];

export default function GuideDialog() {
  const t = useT();
  const open = useUI((s) => s.guideOpen);
  const close = useUI((s) => s.closeGuide);
  const openTour = useUI((s) => s.openTour);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    dialogRef.current?.scrollTo({ top: 0 });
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

  return (
    <div
      className="xq-overlay st-overlay guide-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="xq-dialog settings-dialog guide-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <p className="eyebrow">{t('User Guide · 使用说明')}</p>
        <h2 id="guide-title" className="xq-title">
          {t('使用说明')}
        </h2>
        <p className="xq-belong">
          {t('从探索盖章到数据备份，几分钟了解全部功能')}
          <span className="xq-belong-tag">{t('随时可在此重看')}</span>
        </p>

        <div className="guide-body">
          {SECTIONS.map((sec, i) => (
            <section className="guide-section" key={sec.title}>
              <h3>
                <span className="guide-num" aria-hidden="true">
                  {i + 1}
                </span>
                {t(sec.title)}
              </h3>
              <ul>
                {sec.items.map((it) => (
                  <li key={it}>{t(it)}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="st-foot">
          <span className="st-saved" role="status">
            {t('也可以随时重新播放交互式新手导览')}
          </span>
          <div className="st-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                close();
                openTour();
              }}
            >
              {t('重新查看新手导览')}
            </button>
            <button type="button" className="btn primary" onClick={close}>
              {t('完成')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
