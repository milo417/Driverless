"use client";

/* eslint-disable @next/next/no-html-link-for-pages */
/* eslint-disable @next/next/no-img-element */
import type { MouseEvent, ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import './panel-shell.css';

export type PanelStatusTone = '' | 'connected' | 'unsupported' | 'failed';

export function handlePanelCatalogNavigation(event: MouseEvent<HTMLAnchorElement>, onNavigate?: () => void) {
  if (!onNavigate || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
      (event.currentTarget.target && event.currentTarget.target !== '_self') || event.currentTarget.hasAttribute('download')) return;
  event.preventDefault();
  onNavigate();
}

export function PanelShell({
  title,
  status,
  statusTone = '',
  actions,
  onCatalogNavigate,
  children,
}: {
  title: string;
  status?: string;
  statusTone?: PanelStatusTone;
  actions?: ReactNode;
  onCatalogNavigate?: () => void;
  children: ReactNode;
}) {
  const { locale, setLocale } = useI18n();
  const en = locale === 'en';

  return <section className="panel-shell">
    <header className="panel-shell__header">
      <div className="panel-shell__brand">
        <a href="/" aria-label={en ? 'Driverless home' : 'Driverless 首页'}>
          <img src="/brand/driverless-symbol.svg?v=2" width={30} height={15} alt=""/>
          <strong>Driverless</strong>
        </a>
      </div>
      <div className="panel-shell__device">
        <h1>{title}</h1>
      </div>
      <div className="panel-shell__header-actions">
        {status && <span className={`connection-status${statusTone ? ` ${statusTone}` : ''}`} role="status" aria-live="polite"><span aria-hidden="true"/>{status}</span>}
        {actions}
        <a className="panel-shell__catalog-link" href="/devices" onClick={event => handlePanelCatalogNavigation(event, onCatalogNavigate)}>{en ? 'Device support' : '设备支持'}</a>
        <button className="panel-shell__language" type="button" onClick={() => setLocale(en ? 'zh' : 'en')} lang={en ? 'zh-CN' : 'en'} aria-label={en ? '切换为中文' : 'Switch to English'}>{en ? '中文' : 'EN'}</button>
      </div>
    </header>

    <div className="panel-shell__content">{children}</div>
  </section>;
}
