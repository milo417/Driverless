"use client";
import { useEffect, useState } from 'react';
import { Mouse, Grid2X2, BookOpen, Search, ShieldCheck, ArrowRight } from 'lucide-react';
import { DevicePanel } from '@/components/device-panel';
import { Catalog } from '@/components/catalog';
import { CompatibilityCatalog, type CompatibilityData } from '@/components/compatibility-catalog';
import { Guide } from '@/components/guide';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

type Tab = 'device' | 'catalog' | 'guide' | 'admin';
const pages = [
  { id: 'device' as const, name: '我的设备', icon: Mouse, description: '连接鼠标，查看设备资料' },
  { id: 'catalog' as const, name: '设备库', icon: Grid2X2, description: '查看社区设备与适配进度' },
  { id: 'guide' as const, name: '使用指南', icon: BookOpen, description: '连接方式与常见问题' },
  { id: 'admin' as const, name: '支持后台', icon: ShieldCheck, description: '审核设备资料与测试证据' },
];
export function Workbench({ initialTab = 'device', initialCatalog = null }: { initialTab?: Tab; initialCatalog?: CompatibilityData | null }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [revision, setRevision] = useState(0);
  const [quickOpen, setQuickOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [catalogView, setCatalogView] = useState<'models' | 'community'>('models');
  const current = pages.find(page => page.id === tab)!;
  useEffect(() => {
    const sync = () => { const value = location.hash.slice(1); setTab(pages.some(page => page.id === value) ? value as Tab : initialTab); };
    const shortcut = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setQuickOpen(value => !value); } };
    sync(); window.addEventListener('hashchange', sync); window.addEventListener('keydown', shortcut);
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('keydown', shortcut); };
  }, [initialTab]);
  function navigate(next: Tab) { setTab(next); location.hash = next; setQuickOpen(false); setQuery(''); window.scrollTo(0, 0); }
  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>跳转到主要内容</a>
    <div className="main-shell">
      <header className="product-header">
        <a className="product-brand" href="#device" onClick={() => navigate('device')} aria-label="MouseLab 首页"><Mouse size={23}/><span>MouseLab</span></a>
        <nav aria-label="主导航">{pages.slice(0, 3).map(({id, name}) => <button key={id} onClick={() => navigate(id)} aria-current={tab === id ? 'page' : undefined}>{name}</button>)}</nav>
        <button className="product-search" aria-label="快速跳转" onClick={() => setQuickOpen(true)}><Search size={19}/></button>
      </header>
      <main className="workspace" id="main-content" tabIndex={-1}><h1 className="sr-only">{current.name}</h1><div hidden={tab !== 'device'}><DevicePanel active={tab === 'device'} onSubmitted={() => setRevision(value => value + 1)} onNavigate={navigate}/></div>{tab === 'catalog' && <><div className="catalog-view-tabs"><button aria-pressed={catalogView === 'models'} onClick={() => setCatalogView('models')}>型号目录</button><button aria-pressed={catalogView === 'community'} onClick={() => setCatalogView('community')}>用户上报</button></div>{catalogView === 'models' ? <CompatibilityCatalog initialData={initialCatalog}/> : <Catalog revision={revision}/>}</>}{tab === 'guide' && <Guide/>}{tab === 'admin' && <Catalog admin revision={revision}/>}</main>

    </div>
    <Dialog open={quickOpen} onOpenChange={setQuickOpen}><DialogContent className="quick-dialog"><DialogTitle className="sr-only">快速跳转</DialogTitle><DialogDescription className="sr-only">搜索 MouseLab 页面，选择后跳转。</DialogDescription><div className="quick-search"><Search size={19}/><input autoFocus aria-label="搜索页面" placeholder="前往哪个页面？" value={query} onChange={event => setQuery(event.target.value)}/><kbd>esc</kbd></div><div className="quick-results">{pages.filter(page => `${page.name}${page.description}`.includes(query.trim())).map(({ id, name, description, icon: Icon }) => <button key={id} onClick={() => navigate(id)}><Icon size={20}/><span><strong>{name}</strong><small>{description}</small></span><ArrowRight size={16}/></button>)}{!pages.some(page => `${page.name}${page.description}`.includes(query.trim())) && <p>没有找到页面，试试「设备」或「指南」。</p>}</div></DialogContent></Dialog>
  </div>;
}
