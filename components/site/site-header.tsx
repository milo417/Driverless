"use client";
/* Full-document links also work in the standalone Vite preview; workspace tabs preserve local state through the supplied handler. */
/* eslint-disable @next/next/no-html-link-for-pages */
import { ArrowUpRight, Mouse } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import './site.css';
export function SiteHeader({active = 'home', onWorkspaceNavigate}: {active?: 'home'|'app'|'devices'|'docs'; onWorkspaceNavigate?: (tab:'device'|'catalog')=>void}) {
  const {locale,setLocale}=useI18n();
  const en=locale==='en';
  return <header className="site-header">
    <div className="site-header__inner">
      <a className="site-brand" href="/" aria-label={en?'Driverless home':'Driverless 首页'}><Mouse size={22} strokeWidth={1.8}/><span>Driverless</span></a>
      <nav aria-label={en?'Main navigation':'主导航'}>
        <a href="/app" aria-current={active==='app'?'page':undefined} onClick={onWorkspaceNavigate?event=>{event.preventDefault();onWorkspaceNavigate('device');}:undefined}><span className="nav-wide">{en?'Workspace':'配置工作台'}</span><span className="nav-short">{en?'App':'配置'}</span></a>
        <a href="/devices" aria-current={active==='devices'?'page':undefined} onClick={onWorkspaceNavigate?event=>{event.preventDefault();onWorkspaceNavigate('catalog');}:undefined}><span className="nav-wide">{en?'Device library':'设备目录'}</span><span className="nav-short">{en?'Mice':'设备'}</span></a>
        <a href="/docs" aria-current={active==='docs'?'page':undefined}>{en?'Docs':'文档'}</a>
      </nav>
      <div className="site-header__actions"><button className="language-switch" type="button" onClick={()=>setLocale(en?'zh':'en')} lang={en?'zh-CN':'en'} aria-label={en?'切换为中文':'Switch to English'}>{en?'中文':'EN'}</button>{active==='home'&&<a className="site-button site-header__open" href="/app">{en?'Open app':'打开工作台'}<ArrowUpRight size={15}/></a>}</div>
    </div>
  </header>;
}
export function SiteFooter(){const {locale}=useI18n();const en=locale==='en';return <footer className="site-footer"><a href="/" className="site-footer__brand">Driverless</a><p>{en?'A browser workspace for your mouse.':'浏览器里的鼠标工作台。'}</p><nav aria-label={en?'Footer':'页脚'}><a href="/docs/privacy">{en?'Privacy':'隐私说明'}</a><a href="/docs/contributing">{en?'Contribute':'参与适配'}</a><a href="/docs/about">{en?'About':'关于'}</a></nav></footer>;}
