'use client';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { SiteHeader } from '@/components/site/site-header';
import { DevicePanel, type DevicePanelHandle } from '@/components/device-panel';
import type { CatalogConnectTarget } from '@/lib/catalog-connection';
import { Catalog } from '@/components/catalog';
import { CompatibilityCatalog, type CompatibilityData } from '@/components/compatibility-catalog';
import { Guide } from '@/components/guide';

type Tab = 'device' | 'catalog' | 'guide' | 'admin';
const pages = [
  { id: 'device' as const, name: '我的设备' },
  { id: 'catalog' as const, name: '设备库' },
  { id: 'guide' as const, name: '使用指南' },
  { id: 'admin' as const, name: '支持后台' }
];
function WorkbenchContent({
  initialTab = 'device',
  initialCatalog = null,
  initialQuery = '',
  initialDemo = false
}: {
  initialTab?: Tab;
  initialCatalog?: CompatibilityData | null;
  initialQuery?: string;
  initialDemo?: boolean;
}) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [catalogMounted, setCatalogMounted] = useState(initialTab === 'catalog');
  const [revision, setRevision] = useState(0);
  const [searchFocusRequest, setSearchFocusRequest] = useState(0);
  const devicePanel = useRef<DevicePanelHandle>(null);
  const [catalogView, setCatalogView] = useState<'models' | 'community'>('models');
  const current = pages.find(page => page.id === tab)!;
  useEffect(() => {
    const sync = () => {
      const value = location.hash.slice(1);
      const next = pages.some(page => page.id === value) ? (value as Tab) : initialTab;
      setTab(next);
      if (next === 'catalog') setCatalogMounted(true);
    };
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setSearchFocusRequest(request => request + 1);
      setCatalogView('models');
      setCatalogMounted(true);
      setTab('catalog');
      location.hash = 'catalog';
    };
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('keydown', shortcut);
    };
  }, [initialTab]);
  function navigate(next: Tab) {
    setTab(next);
    if (next === 'catalog') setCatalogMounted(true);
    location.hash = next;
    window.scrollTo(0, 0);
  }
  function connectCatalogTarget(target: CatalogConnectTarget) {
    // The mounted panel invokes WebHID within this same user click.
    devicePanel.current?.connectTarget(target);
    navigate('device');
  }
  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={event => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        {t('跳转到主要内容')}
      </a>
      <div className="main-shell">
        <SiteHeader
          active={tab === 'catalog' ? 'devices' : tab === 'guide' ? 'docs' : 'app'}
          onWorkspaceNavigate={navigate}
        />
        <main className="workspace" id="main-content" tabIndex={-1}>
          <h1 className="sr-only">{t(current.name)}</h1>
          <div hidden={tab !== 'device'}>
            <DevicePanel
              ref={devicePanel}
              initialDemo={initialDemo}
              active={tab === 'device'}
              onSubmitted={() => setRevision(value => value + 1)}
              onNavigate={navigate}
            />
          </div>
          <div hidden={tab !== 'catalog'}>
            <div>
              <div className="workspace-heading">
                <h2>{locale === 'en' ? 'Device support' : '设备支持'}</h2>
              </div>
              <div className="catalog-view-tabs">
                <button aria-pressed={catalogView === 'models'} onClick={() => setCatalogView('models')}>
                  {t('型号目录')}
                </button>
                <button
                  aria-pressed={catalogView === 'community'}
                  onClick={() => setCatalogView('community')}
                >
                  {t('用户上报')}
                </button>
              </div>
            </div>
            <div hidden={catalogView !== 'models'}>
              {catalogMounted && (
                <CompatibilityCatalog
                  initialData={initialCatalog}
                  initialQuery={initialQuery}
                  onConnect={connectCatalogTarget}
                  searchFocusRequest={searchFocusRequest}
                  searchActive={tab === 'catalog' && catalogView === 'models'}
                />
              )}
            </div>
            {tab === 'catalog' && catalogView === 'community' && <Catalog revision={revision} />}
          </div>
          {tab === 'guide' && <Guide />}
          {tab === 'admin' && <Catalog admin revision={revision} />}
        </main>
      </div>
    </div>
  );
}

export function Workbench(props: {
  initialTab?: Tab;
  initialCatalog?: CompatibilityData | null;
  initialQuery?: string;
  initialDemo?: boolean;
}) {
  return (
    <I18nProvider>
      <WorkbenchContent {...props} />
    </I18nProvider>
  );
}
