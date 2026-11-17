import { useEffect, useState } from 'react';
import de from './locales/de.js';

// UI language: 'en' | 'de'. Source strings are English and double as keys; a missing
// German entry falls back to the English text. Default comes from the browser, an explicit
// choice is remembered in localStorage.
const KEY = 'evlogger-lang';
export const LANGS = ['en', 'de'];
export const LANG_LABELS = { en: 'English', de: 'Deutsch' };
const DICTS = { en: {}, de };

function browserLang() {
  const list = navigator.languages?.length ? navigator.languages : [navigator.language || 'en'];
  for (const l of list) {
    const base = String(l).toLowerCase().split('-')[0];
    if (LANGS.includes(base)) return base;
  }
  return 'en';
}

function initialLang() {
  try {
    const v = localStorage.getItem(KEY);
    if (LANGS.includes(v)) return v;
  } catch {
    // storage blocked: fall through to the browser language
  }
  return browserLang();
}

let current = initialLang();
document.documentElement.lang = current;

export function getLang() {
  return current;
}

export function setLang(lang) {
  if (!LANGS.includes(lang) || lang === current) return;
  current = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // private mode etc.: still switch for this page view
  }
  document.documentElement.lang = lang;
  window.dispatchEvent(new Event('evlogger-lang'));
}

// t('Edit {name}', { name }) — looks up the English text, then fills {placeholders}
export function t(text, vars) {
  const s = DICTS[current][text] ?? text;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

// Plural helper: tn(n, '{n} session', '{n} sessions')
export function tn(n, one, other, vars) {
  return t(n === 1 ? one : other, { n, ...vars });
}

// Re-renders the caller on language changes; returns the current language
export function useLang() {
  const [lang, setState] = useState(current);
  useEffect(() => {
    const on = () => setState(current);
    window.addEventListener('evlogger-lang', on);
    return () => window.removeEventListener('evlogger-lang', on);
  }, []);
  return lang;
}
