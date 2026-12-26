import { useCallback } from 'react';
import { getSettings, useSettings } from './settings';
import { EN } from './locales/en';

export type Language = 'zh' | 'en';
export const LANGUAGES: Array<{ id: Language; name: string; native: string }> = [
  { id: 'zh', name: '简体中文', native: '简体中文' },
  { id: 'en', name: 'English', native: 'English' },
];

type Vars = Record<string, string | number | undefined | null>;

/** 翻译：默认语言为简体中文；缺少对应译文时回退到中文源文案，避免出现 key 或空白 */
export function translate(lang: Language, zh: string, vars?: Vars): string {
  let s = lang === 'en' ? (EN[zh] ?? zh) : zh;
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

/** 名称本地化：英文优先英文名，缺失时回退默认语言（中文） */
export function localizeName(lang: Language, zh: string | undefined, en: string | undefined, fallback = ''): string {
  if (lang === 'en') return (en && en.trim()) || zh || fallback;
  return zh || en || fallback;
}

export function localeTag(lang: Language): string {
  return lang === 'en' ? 'en-US' : 'zh-CN';
}
