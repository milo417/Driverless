/* eslint-disable @next/next/no-html-link-for-pages -- Standalone Vite entry. */
import { Component, type ReactNode } from 'react';
import { I18nProvider, useI18n } from '../lib/i18n';
import { SiteHeader, SiteFooter } from '../components/site/site-header';

function StatusContent({ failed }: { failed: boolean }) {
  const { locale } = useI18n();
  const en = locale === 'en';
  return <div className="site-page">
    <SiteHeader/>
    <main className="mx-auto min-h-[50vh] max-w-3xl px-6 py-20" aria-busy={!failed}>
      <p role={failed ? 'alert' : 'status'}>{failed
        ? en ? 'This page could not load. Check your connection and reload to try again.' : '页面未能加载。请检查网络连接，然后重新加载。'
        : en ? 'Loading…' : '正在加载…'}</p>
      {failed && <div className="mt-6 flex gap-6">
        <button className="site-text-link" type="button" onClick={() => window.location.reload()}>{en ? 'Reload page' : '重新加载'}</button>
        <a className="site-text-link" href="/">{en ? 'Home' : '首页'}</a>
      </div>}
    </main>
    <SiteFooter/>
  </div>;
}

export function RouteStatus({ failed = false }: { failed?: boolean }) {
  return <I18nProvider><StatusContent failed={failed}/></I18nProvider>;
}

function NotFoundContent() {
  const { locale } = useI18n();
  const en = locale === 'en';
  return <div className="site-page"><SiteHeader/>
    <main className="mx-auto min-h-[50vh] max-w-3xl px-6 py-20">
      <h1>{en ? 'Page not found' : '页面不存在'}</h1>
      <p className="mt-4">{en ? 'Check the address or return to the home page.' : '请检查地址，或返回首页。'}</p>
      <a className="site-text-link mt-6" href="/">{en ? 'Home' : '首页'}</a>
    </main><SiteFooter/></div>;
}

export function RouteNotFound() {
  return <I18nProvider><NotFoundContent/></I18nProvider>;
}

export class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <RouteStatus failed/> : this.props.children; }
}
