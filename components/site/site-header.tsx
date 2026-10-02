'use client';
/* Full-document links also work in the standalone Vite preview; workspace tabs preserve local state through the supplied handler. */
/* eslint-disable @next/next/no-img-element -- Tiny local SVG brand assets are also used by the standalone Vite preview. */
import type { MouseEvent } from 'react';
import { useI18n } from '@/lib/i18n';
import './site.css';
export function handleWorkspaceNavigation(event: MouseEvent<HTMLAnchorElement>, onNavigate?: () => void) {
  if (
    !onNavigate ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    (event.currentTarget.target && event.currentTarget.target !== '_self') ||
    event.currentTarget.hasAttribute('download')
  )
    return;
  event.preventDefault();
  onNavigate();
}

export function SiteHeader({
  active = 'home',
  onWorkspaceNavigate
}: {
  active?: 'home' | 'app' | 'keyboard' | 'devices' | 'docs';
  onWorkspaceNavigate?: (tab: 'device' | 'catalog') => void;
}) {
  const { locale, setLocale } = useI18n();
  const en = locale === 'en';
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <a className="site-brand" href="/" aria-label={en ? 'Driverless home' : 'Driverless 首页'}>
          <img
            className="site-brand__mark"
            src="/brand/driverless-symbol.svg?v=2"
            width={32}
            height={16}
            alt=""
          />
          <span>Driverless</span>
        </a>
        <nav aria-label={en ? 'Main navigation' : '主导航'}>
          <a
            href="/mouse"
            aria-current={active === 'app' ? 'page' : undefined}
            onClick={event =>
              handleWorkspaceNavigation(
                event,
                onWorkspaceNavigate ? () => onWorkspaceNavigate('device') : undefined
              )
            }
          >
            <span className="nav-wide">{en ? 'Mouse' : '鼠标'}</span>
            <span className="nav-short">{en ? 'Mouse' : '鼠标'}</span>
          </a>
          <a
            href="/support"
            aria-current={active === 'devices' ? 'page' : undefined}
            onClick={event =>
              handleWorkspaceNavigation(
                event,
                onWorkspaceNavigate ? () => onWorkspaceNavigate('catalog') : undefined
              )
            }
          >
            <span className="nav-wide">{en ? 'Device support' : '设备支持'}</span>
            <span className="nav-short">{en ? 'Devices' : '设备'}</span>
          </a>
          <a href="/keyboard" aria-current={active === 'keyboard' ? 'page' : undefined}>
            {en ? 'Keyboard' : '键盘'}
          </a>
          <a href="/docs" aria-current={active === 'docs' ? 'page' : undefined}>
            {en ? 'Docs' : '文档'}
          </a>
        </nav>
        <div className="site-header__actions">
          <button
            className="language-switch"
            type="button"
            onClick={() => setLocale(en ? 'zh' : 'en')}
            lang={en ? 'zh-CN' : 'en'}
            aria-label={en ? '切换为中文' : 'Switch to English'}
          >
            {en ? '中文' : 'EN'}
          </button>
        </div>
      </div>
    </header>
  );
}
export function SiteFooter() {
  const { locale } = useI18n();
  const en = locale === 'en';
  return (
    <footer className="site-footer">
      <a href="/" className="site-footer__brand">
        <img src="/brand/driverless-symbol.svg?v=2" width={24} height={12} alt="" />
        Driverless
      </a>
      <nav aria-label={en ? 'Footer' : '页脚'}>
        <a href="/docs/privacy">{en ? 'Privacy' : '隐私说明'}</a>
        <a href="/docs/contributing">{en ? 'Contribute' : '参与适配'}</a>
        <a href="/docs/about">{en ? 'About' : '关于'}</a>
      </nav>
    </footer>
  );
}
