"use client";
/* The shared pages use native links and public images in both Cloudflare SSR and the standalone Vite client. */
/* eslint-disable @next/next/no-img-element */
import { ArrowRight, Search } from 'lucide-react';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { SiteHeader, SiteFooter } from './site-header';
import { LandingPreview } from './landing-preview';
import './landing.css';

function LandingContent(){
  const {locale}=useI18n();const en=locale==='en';
  return <div className="site-page landing-page"><a className="skip-link" href="#main-content">{en?'Skip to content':'跳转到主要内容'}</a><SiteHeader/>
    <main id="main-content" className="landing-main site-container">
      <section className="landing-intro">
        <div><h1>{en?'Mouse settings, in your browser.':'浏览器里的鼠标设置'}</h1><p>{en?'Connect a mouse to read its details, or explore the controls below.':'连接鼠标读取资料，或先试试下面的配置控件。'}</p></div>
        <div className="landing-intro__actions"><a className="site-button site-button--primary" href="/app">{en?'Open workspace':'打开工作台'}<ArrowRight size={16}/></a><a href="/devices">{en?'Device library':'查看设备目录'}</a></div>
      </section>
      <LandingPreview/>
      <section className="landing-library" aria-labelledby="landing-library-title">
        <div className="landing-library__heading"><div><h2 id="landing-library-title">{en?'Find your mouse':'查找你的鼠标'}</h2><p>{en?'Browse public model records. Hardware controls are still being adapted.':'查询公开型号资料。实机控制功能仍在逐款适配。'}</p></div><form action="/devices" method="get"><label className="sr-only" htmlFor="home-device-search">{en?'Model, brand or USB ID':'型号、品牌或 USB 编号'}</label><Search size={17}/><input id="home-device-search" name="query" type="search" placeholder={en?'Model, brand or USB ID':'型号、品牌或 USB 编号'} maxLength={200}/><button type="submit" aria-label={en?'Search devices':'搜索设备'}><ArrowRight size={17}/></button></form></div>
        <div className="landing-device-links">{[
          {brand:'Logitech',name:'Logitech G PRO X SUPERLIGHT 2 SE',src:'/images/devices/logitech-pro-x-superlight-2-se-white.png',query:'Logitech'},
          {brand:'Razer',name:'Razer Viper V3 Pro',src:'/images/devices/razer-viper-v3-pro-white.png',query:'Razer'},
        ].map(mouse=><a key={mouse.name} href={`/devices?query=${encodeURIComponent(mouse.query)}`}><img src={mouse.src} alt={mouse.name} width={96} height={96} loading="lazy"/><span>{mouse.brand}<small>{en?'Browse model records':'浏览品牌型号资料'}</small></span><ArrowRight size={17}/></a>)}</div>
      </section>
      <section className="landing-docs" aria-labelledby="landing-docs-title"><h2 id="landing-docs-title">{en?'Using Driverless':'使用 Driverless'}</h2><div>{[
        {href:'/docs',title:en?'Connect your first mouse':'第一次连接鼠标',body:en?'Browser support, device permissions and connection help.':'浏览器支持、设备授权与连接排查。'},
        {href:'/docs/settings',title:en?'Understand the settings':'了解每项设置',body:en?'DPI, polling rate, buttons, macros and power.':'DPI、回报率、按键、宏与电源管理。'},
        {href:'/docs/compatibility',title:en?'Check model compatibility':'型号怎样适配',body:en?'Why sensors, firmware and receivers affect available controls.':'传感器、固件和接收器如何影响可用功能。'},
      ].map(item=><a key={item.href} href={item.href}><h3>{item.title}</h3><p>{item.body}</p><ArrowRight size={17}/></a>)}</div></section>
    </main><SiteFooter/>
  </div>;
}
export function Landing(){return <I18nProvider><LandingContent/></I18nProvider>;}
