import { useCallback } from 'react';
import { getSettings, useSettings } from './settings';
import { EN } from './locales/en';
import { ZH_TW } from './locales/zhTW';
import { JA } from './locales/ja';
import { KO } from './locales/ko';
import { ES } from './locales/es';
import { FR } from './locales/fr';
import { DE } from './locales/de';

export type Language = 'zh' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'es' | 'fr' | 'de';

export const LANGUAGES: Array<{ id: Language; name: string; native: string }> = [
  { id: 'zh', name: 'Simplified Chinese', native: '简体中文' },
  { id: 'zh-TW', name: 'Traditional Chinese', native: '繁體中文' },
  { id: 'en', name: 'English', native: 'English' },
  { id: 'ja', name: 'Japanese', native: '日本語' },
  { id: 'ko', name: 'Korean', native: '한국어' },
  { id: 'es', name: 'Spanish', native: 'Español' },
  { id: 'fr', name: 'French', native: 'Français' },
  { id: 'de', name: 'German', native: 'Deutsch' },
];

export const LANGUAGE_IDS: Language[] = LANGUAGES.map((l) => l.id);

const DICTS: Record<Exclude<Language, 'zh'>, Record<string, string>> = {
  'zh-TW': ZH_TW,
  en: EN,
  ja: JA,
  ko: KO,
  es: ES,
  fr: FR,
  de: DE,
};

type Vars = Record<string, string | number | undefined | null>;

/** 翻译：默认语言为简体中文；缺少对应译文时回退到中文源文案，避免出现 key 或空白 */
export function translate(lang: Language, zh: string, vars?: Vars): string {
  let s = lang === 'zh' ? zh : DICTS[lang]?.[zh] ?? zh;
  if (vars) {
    s = s.replace(/\{(\w+)\}/g, (_, k: string) => {
      const v = vars[k];
      return v == null ? '' : String(v);
    });
  }
  return s;
}

/** 非 React 环境（store / 事件回调 / 持久化提示）读取当前语言 */
export function t(zh: string, vars?: Vars): string {
  return translate(getSettings().language, zh, vars);
}

/** 组件内使用：订阅语言设置，切换后立即重渲染 */
export function useT(): (zh: string, vars?: Vars) => string {
  const lang = useSettings((s) => s.settings.language);
  return useCallback((zh: string, vars?: Vars) => translate(lang, zh, vars), [lang]);
}

export function useLang(): Language {
  return useSettings((s) => s.settings.language);
}

/** 名称本地化：简体中文保留中文名，其他语言优先英文名；缺失时回退中文 */
export function usesWesternNames(lang: Language): boolean {
  return lang !== 'zh' && lang !== 'zh-TW';
}

export function localizeName(lang: Language, zh: string | undefined, en: string | undefined, fallback = ''): string {
  if (!usesWesternNames(lang)) return zh || en || fallback;
  return (en && en.trim()) || zh || fallback;
}

export function localeTag(lang: Language): string {
  switch (lang) {
    case 'zh':
      return 'zh-CN';
    case 'zh-TW':
      return 'zh-TW';
    case 'en':
      return 'en-US';
    case 'ja':
      return 'ja-JP';
    case 'ko':
      return 'ko-KR';
    case 'es':
      return 'es-ES';
    case 'fr':
      return 'fr-FR';
    case 'de':
      return 'de-DE';
  }
}
