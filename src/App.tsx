import { useEffect, useRef } from 'react';
import FocusCard from './components/FocusCard';
import PersistenceDialog from './components/PersistenceDialog';
import MapView from './components/MapView';
import SealToast from './components/SealToast';
import Sidebar from './components/Sidebar';
import SettingsDialog from './components/SettingsDialog';
import XiaoquDialog from './components/XiaoquDialog';
import OnboardingTour from './components/OnboardingTour';
import FirstRunLanguageDialog from './components/FirstRunLanguageDialog';
import GuideDialog from './components/GuideDialog';
import TimelineDialog from './components/TimelineDialog';
import { useSettings } from './lib/settings';
import { CHINA } from './lib/keys';
import { getSettings } from './lib/settings';
import { useT, t as tr } from './lib/i18n';
import { initPersistence } from './lib/persistence';
import { boot, useBootStore, useTrips, useUI } from './lib/store';

export default function App() {
  const t = useT();
  const ready = useBootStore((s) => s.ready);
  const error = useBootStore((s) => s.error);
  const tourSeen = useSettings((s) => s.settings.tourSeen);
  const languageChosen = useSettings((s) => s.settings.languageChosen);

  const homeAppliedRef = useRef(false);

  useEffect(() => {
    void boot();
    void initPersistence();
  }, []);

  // 首次打开先选语言，选定后再自动开始对应语言的新手导览（仅一次；跳过或完成后写入设置）
  useEffect(() => {
    if (!ready || !languageChosen || tourSeen || useUI.getState().tourOpen) return;
    useUI.getState().openTour();
  }, [ready, languageChosen, tourSeen]);

  // 启动视图偏好：仅在本次打开后首次就绪时应用一次
  useEffect(() => {
    if (!ready || homeAppliedRef.current) return;
    homeAppliedRef.current = true;
    if (getSettings().homeView === 'china') useUI.getState().navigate([CHINA], CHINA);
  }, [ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUI.getState();
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      const overlayOpen = !!(ui.xqDialog || ui.settingsOpen || ui.persistenceOpen || ui.guideOpen || ui.tourOpen || ui.timelineOpen);
      // 撤销 / 重做快捷键（输入框内保留原生撤销）
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !typing && !overlayOpen) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          if (useTrips.getState().undo()) useUI.getState().showToast({ kind: 'info', title: tr('已撤销上一步') });
          return;
        }
        if ((key === 'z' && e.shiftKey) || key === 'y') {
          e.preventDefault();
          if (useTrips.getState().redo()) useUI.getState().showToast({ kind: 'info', title: tr('已重做') });
          return;
        }
      }
      if (e.key !== 'Escape') return;
      if (overlayOpen) return; // 弹窗自行处理 Esc
      if (typing) return;
      useUI.getState().select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (error) {
    return (
      <div className="splash">
        <div className="splash-inner">
          <p className="eyebrow">{t('Travel Footprint Atlas')}</p>
          <h1>{t('行迹')}</h1>
          <p className="splash-msg">{t('数据载入失败：{err}', { err: error })}</p>
          <p className="splash-hint">{t('请通过 npm run dev 或 npm run preview 启动（直接双击 index.html 无法读取本地数据文件）。')}</p>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              useBootStore.setState({ error: null });
              void boot();
            }}
          >
            {t('重新载入')}
          </button>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="splash">
        <div className="splash-inner">
          <p className="eyebrow">{t('Travel Footprint Atlas')}</p>
          <h1>{t('行迹')}</h1>
          <p className="splash-msg">{t('正在展开图志…')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <Sidebar />
      <main className="stage">
        <MapView />
        <FocusCard />
        <SealToast />
        <XiaoquDialog />
        <SettingsDialog />
        <PersistenceDialog />
        <FirstRunLanguageDialog />
        <GuideDialog />
        <TimelineDialog />
        <OnboardingTour />
      </main>
    </div>
  );
}
