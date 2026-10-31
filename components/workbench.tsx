"use client";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useEffect, useRef, useState } from 'react';
import { SiteHeader } from '@/components/site/site-header';
import { DevicePanel, type DevicePanelHandle } from '@/components/device-panel';
import type { CatalogConnectTarget } from '@/lib/catalog-connection';
import { Catalog } from '@/components/catalog';
import { CompatibilityCatalog, type CompatibilityData } from '@/components/compatibility-catalog';
import { Guide } from '@/components/guide';
import { installWriteUnloadGuard } from '@/lib/device-app/unload-guard';

type Tab = 'device' | 'catalog' | 'guide' | 'admin';
const pages = [
  { id: 'device' as const, name: '我的设备' },
  { id: 'catalog' as const, name: '设备库' },
  { id: 'guide' as const, name: '使用指南' },
  { id: 'admin' as const, name: '支持后台' },
];
function WorkbenchContent({ initialTab = 'device', initialCatalog = null, initialQuery = '', initialDemo = false }: { initialTab?: Tab; initialCatalog?: CompatibilityData | null; initialQuery?: string; initialDemo?: boolean }) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [catalogMounted, setCatalogMounted] = useState(initialTab === 'catalog');
  const [revision, setRevision] = useState(0);
  const searchRequested = useRef(false);
  const devicePanel = useRef<DevicePanelHandle>(null);
  const [catalogView, setCatalogView] = useState<'models' | 'community'>('models');
  const current = pages.find(page => page.id === tab)!;
  // Leaving the page while any device write is in flight asks for confirmation,
  // whichever tab is shown and whether or not a device view is mounted.
  useEffect(() => installWriteUnloadGuard(window), []);
  useEffect(() => {
    const sync = () => { const value = location.hash.slice(1); const next = pages.some(page => page.id === value) ? value as Tab : initialTab; setTab(next); if (next === 'catalog') setCatalogMounted(true); };
    const shortcut = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); searchRequested.current = true; setCatalogView('models'); setCatalogMounted(true); setTab('catalog'); location.hash = 'catalog'; document.querySelector<HTMLInputElement>('.compatibility-search input')?.focus(); } };
    sync(); window.addEventListener('hashchange', sync); window.addEventListener('keydown', shortcut);
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('keydown', shortcut); };
  }, [initialTab]);
  useEffect(() => {
    if (searchRequested.current && tab === 'catalog' && catalogView === 'models') {
      document.querySelector<HTMLInputElement>('.compatibility-search input')?.focus();
      searchRequested.current = false;
    }
  }, [tab, catalogView]);
  function navigate(next: Tab) { setTab(next); if (next === 'catalog') setCatalogMounted(true); location.hash = next; window.scrollTo(0, 0); }
  function connectCatalogTarget(target: CatalogConnectTarget) {
    // The mounted panel invokes WebHID within this same user click.
    devicePanel.current?.connectTarget(target);
    navigate('device');
  }
  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>{t("跳转到主要内容")}</a>
    <div className={`main-shell${tab === 'device' ? ' main-shell--panel' : ''}`}>
      {tab !== 'device' && <SiteHeader active={tab === 'catalog' ? 'devices' : tab === 'guide' ? 'docs' : 'app'} onWorkspaceNavigate={navigate}/>}
      <main className={`workspace${tab === 'device' ? ' workspace--panel' : ''}`} id="main-content" tabIndex={-1}>
        <h1 className="sr-only">{t(current.name)}</h1>
        <div hidden={tab !== 'device'}><DevicePanel ref={devicePanel} initialDemo={initialDemo} active={tab === 'device'} onSubmitted={() => setRevision(value => value + 1)} onNavigate={navigate}/></div>
        <div hidden={tab !== 'catalog'}>
          <div className="catalog-heading"><div className="workspace-heading"><h2>{locale === 'en' ? 'Device support' : '设备支持'}</h2><p>{locale === 'en' ? 'View controls by model and connection.' : '按型号和连接方式查看功能范围。'}</p></div>
          <div className="catalog-view-tabs"><button aria-pressed={catalogView === 'models'} onClick={() => setCatalogView('models')}>{t("型号目录")}</button><button aria-pressed={catalogView === 'community'} onClick={() => setCatalogView('community')}>{t("用户上报")}</button></div></div>
          <div hidden={catalogView !== 'models'}>{catalogMounted && <CompatibilityCatalog initialData={initialCatalog} initialQuery={initialQuery} onConnect={connectCatalogTarget}/>}</div>
          {tab === 'catalog' && catalogView === 'community' && <Catalog revision={revision}/>}
        </div>
        {tab === 'guide' && <Guide/>}{tab === 'admin' && <Catalog admin revision={revision}/>}
      </main>

    </div>

  </div>;
}

export function Workbench(props: { initialTab?: Tab; initialCatalog?: CompatibilityData | null; initialQuery?: string; initialDemo?: boolean }) {
  return <I18nProvider><WorkbenchContent {...props}/></I18nProvider>;
}
