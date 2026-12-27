import { useEffect, useRef } from 'react';
import { LANGUAGES, type Language } from '../lib/i18n';
import { useSettings } from '../lib/settings';

/**
 * 首次打开：先选择界面语言，再进入对应语言的新手导览。
 * 选择后写入 language + languageChosen；App 检测到 languageChosen 且未看过导览时自动打开导览。
 */
export default function FirstRunLanguageDialog() {
  const chosen = useSettings((s) => s.settings.languageChosen);
  const current = useSettings((s) => s.settings.language);
  const setSetting = useSettings((s) => s.setSetting);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chosen) ref.current?.focus();
  }, [chosen]);

  if (chosen) return null;

  const choose = (id: Language) => {
    setSetting('language', id);
    setSetting('languageChosen', true);
  };

  return (
    <div className="xq-overlay firstrun-overlay" role="dialog" aria-modal="true" aria-labelledby="fr-title">
      <div className="xq-dialog firstrun-dialog" tabIndex={-1} ref={ref}>
        <p className="eyebrow">Welcome · 欢迎 · ようこそ · 환영합니다</p>
        <h2 id="fr-title" className="xq-title">
          Choose your language · 选择语言
        </h2>
        <p className="xq-belong">
          选择后将立即使用所选语言显示界面与新手导览，之后可在设置中随时更改。
          <br />
          The interface and beginner tour will use your language immediately; you can change it later in Settings.
        </p>
        <div className="fr-grid" role="listbox" aria-label="Language">
          {LANGUAGES.map((l) => (
            <button
              key={l.id}
              type="button"
              role="option"
              aria-selected={current === l.id}
              className={'fr-option' + (current === l.id ? ' is-current' : '')}
              lang={l.id}
              onClick={() => choose(l.id)}
            >
              <span className="fr-native">{l.native}</span>
              <span className="fr-name">{l.name}</span>
            </button>
          ))}
        </div>
        <p className="fr-hint">
          Click any language to continue · 点击任意语言即可开始
        </p>
      </div>
    </div>
  );
}
