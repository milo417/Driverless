"use client";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useEffect, useRef, useState } from 'react';
import { Mouse } from 'lucide-react';
import { DevicePanel } from '@/components/device-panel';
import { Catalog } from '@/components/catalog';
import { CompatibilityCatalog, type CompatibilityData } from '@/components/compatibility-catalog';
import { Guide } from '@/components/guide';

type Tab = 'device' | 'catalog' | 'guide' | 'admin';
const pages = [
  { id: 'device' as const, name: '我的设备' },
  { id: 'catalog' as const, name: '设备库' },
  { id: 'guide' as const, name: '使用指南' },
  { id: 'admin' as const, name: '支持后台' },
];
function WorkbenchContent({ initialTab = 'device', initialCatalog = null }: { initialTab?: Tab; initialCatalog?: CompatibilityData | null }) {
  const { t, locale, setLocale } = useI18n();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [revision, setRevision] = useState(0);
  const searchRequested = useRef(false);
  const [catalogView, setCatalogView] = useState<'models' | 'community'>('models');
  const current = pages.find(page => page.id === tab)!;
  useEffect(() => {
    const sync = () => { const value = location.hash.slice(1); setTab(pages.some(page => page.id === value) ? value as Tab : initialTab); };
    const shortcut = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); searchRequested.current = true; setCatalogView('models'); setTab('catalog'); location.hash = 'catalog'; document.querySelector<HTMLInputElement>('.compatibility-search input')?.focus(); } };
    sync(); window.addEventListener('hashchange', sync); window.addEventListener('keydown', shortcut);
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('keydown', shortcut); };
  }, [initialTab]);
  useEffect(() => {
    if (searchRequested.current && tab === 'catalog' && catalogView === 'models') {
      document.querySelector<HTMLInputElement>('.compatibility-search input')?.focus();
      searchRequested.current = false;
    }
  }, [tab, catalogView]);
  function navigate(next: Tab) { setTab(next); location.hash = next; window.scrollTo(0, 0); }
  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>{t("跳转到主要内容")}</a>
    <div className="main-shell">
      <header className="product-header">
        <a className="product-brand" href="#device" onClick={() => navigate('device')} aria-label={t("Driverless 首页")}><Mouse size={23}/><span>Driverless</span></a>
        <nav aria-label={t("主导航")}>{pages.slice(0, 3).map(({id, name}) => <button key={id} onClick={() => navigate(id)} aria-current={tab === id ? 'page' : undefined}>{t(name)}</button>)}</nav>
        <button className="language-switch" type="button" onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')} aria-label={locale === 'zh' ? 'Switch to English' : '切换为中文'} lang={locale === 'zh' ? 'en' : 'zh-CN'}>{locale === 'zh' ? 'EN' : '中文'}</button>
      </header>
      <main className="workspace" id="main-content" tabIndex={-1}><h1 className="sr-only">{t(current.name)}</h1><div hidden={tab !== 'device'}><DevicePanel active={tab === 'device'} onSubmitted={() => setRevision(value => value + 1)} onNavigate={navigate}/></div>{tab === 'catalog' && <><div className="catalog-view-tabs"><button aria-pressed={catalogView === 'models'} onClick={() => setCatalogView('models')}>{t("型号目录")}</button><button aria-pressed={catalogView === 'community'} onClick={() => setCatalogView('community')}>{t("用户上报")}</button></div>{catalogView === 'models' ? <CompatibilityCatalog initialData={initialCatalog}/> : <Catalog revision={revision}/>}</>}{tab === 'guide' && <Guide/>}{tab === 'admin' && <Catalog admin revision={revision}/>}</main>

    </div>

  </div>;
}

export function Workbench(props: { initialTab?: Tab; initialCatalog?: CompatibilityData | null }) {
  return <I18nProvider><WorkbenchContent {...props}/></I18nProvider>;
}
