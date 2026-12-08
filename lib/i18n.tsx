"use client";
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { english } from './messages';
export type Locale = 'zh' | 'en';
const key = 'driverless-language';
let chosen: Locale | null = null;
function snapshot(): Locale {
  if (chosen) return chosen;
  try { const stored = localStorage.getItem(key); if (stored === 'zh' || stored === 'en') return stored; } catch {}
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}
function subscribe(listener: () => void) {
  const storage = () => { chosen = null; listener(); };
  window.addEventListener('storage', storage);
  window.addEventListener('driverless-language', listener);
  return () => { window.removeEventListener('storage', storage); window.removeEventListener('driverless-language', listener); };
}
export function translate(text: string | null | undefined, locale: Locale): string {
  if (!text) return '';
  if (locale === 'zh') return text;
  if (english[text]) return english[text];
  const parameter = text.match(/^(\w+) 参数(无效|超出范围|过长)。$/);
  if (parameter) return `${parameter[1]} ${parameter[2] === '无效' ? 'is invalid' : parameter[2] === '超出范围' ? 'is out of range' : 'is too long'}.`;
  if (text.includes(' · ')) return text.split(' · ').map(part => english[part] || part).join(', ');
  if (text.startsWith('数据校验失败：')) return english['数据校验失败：'] + ' ' + text.slice('数据校验失败：'.length).split('含有非法控制字符').join(english['含有非法控制字符']);
  if (/^请求失败 \(\d+\)$/.test(text)) return text.replace('请求失败', 'Request failed');
  return text;
}
const defaults = { locale: 'zh' as Locale, setLocale: (() => {}) as (locale: Locale) => void, t: (text: string | null | undefined) => text || '' };
const I18nContext = createContext(defaults);
export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribe, snapshot, () => 'zh' as Locale);
  const value = useMemo(() => ({ locale, t: (text: string | null | undefined) => translate(text, locale), setLocale(next: Locale) {
    chosen = next;
    try { localStorage.setItem(key, next); } catch {}
    window.dispatchEvent(new Event('driverless-language'));
  } }), [locale]);
  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
    const mouse = ['/', '/app', '/app/'].includes(window.location.pathname) && new URLSearchParams(window.location.search).get('view') !== 'all';
    document.title = mouse ? (locale === 'zh' ? 'Driverless · 鼠标灵敏度' : 'Driverless · Mouse sensitivity') : locale === 'zh' ? 'Driverless 鼠标与键盘设置' : 'Driverless Mouse and keyboard settings';
    document.querySelector('meta[name="description"]')?.setAttribute('content', mouse ? (locale === 'zh' ? '连接鼠标，调整当前 DPI，查看设备回读结果。' : 'Connect your mouse, adjust its current DPI and check the readback.') : (locale === 'zh' ? '设备设置、使用帮助和设备支持。' : 'Device settings, help and support.'));
  }, [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
export const useI18n = () => useContext(I18nContext);
