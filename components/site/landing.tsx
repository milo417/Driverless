"use client";
/* Native images serve the same optimized public assets in both Cloudflare SSR and the local Vite client. */
/* eslint-disable @next/next/no-img-element, @next/next/no-html-link-for-pages */
import {useState} from 'react';
import {ArrowRight,ChevronRight,Search} from 'lucide-react';
import {I18nProvider,useI18n} from '@/lib/i18n';
import {SiteHeader,SiteFooter} from './site-header';
import './site.css';
// These are product photographs, not a claim of verified hardware support.
const photographs=[
 {name:'Logitech G PRO X SUPERLIGHT 2 SE',src:'/images/devices/logitech-pro-x-superlight-2-se-white.png'},
 {name:'Razer Viper V3 Pro',src:'/images/devices/razer-viper-v3-pro-white.png'},
];
function LandingContent(){
 const {locale}=useI18n();const en=locale==='en';const [photo,setPhoto]=useState(0);
 const mouse=photographs[photo];
 return <div className="site-page"><a className="skip-link" href="#main-content">{en?'Skip to content':'跳转到主要内容'}</a><SiteHeader/>
 <main id="main-content">
  <section className="home-intro site-container">
   <div className="home-intro__copy"><h1>{en?<>Your mouse.<br/>Your settings.</>:<>鼠标设置，<br/>在浏览器里。</>}</h1><p>{en?'Explore your device and tune a configuration that fits. DPI, buttons and sensor settings in one workspace.':'了解你的设备，找到适合自己的配置。DPI、按键和传感器设置，在同一个工作台里。'}</p><div className="home-actions"><a className="site-button site-button--primary" href="/app">{en?'Open workspace':'打开工作台'}<ArrowRight size={16}/></a><a className="site-text-link" href="/app?demo=1">{en?'Try the controls':'体验设置控件'}<ChevronRight size={15}/></a></div><p className="home-availability">{en?'Device identification and interactive demo available. Hardware controls are being adapted by model.':'现已提供设备识别与配置演示，实机控制按型号逐步适配。'}</p></div>
   <div className="home-product"><div className="home-product__image"><img src={mouse.src} alt={mouse.name} width={500} height={500} fetchPriority="high"/></div><div className="home-product__choices" aria-label={en?'Product photograph':'产品图片'}>{photographs.map((item,index)=><button key={item.name} aria-pressed={photo===index} onClick={()=>setPhoto(index)}>{item.name.startsWith('Logitech')?'Logitech':'Razer'}</button>)}</div><p>{mouse.name}<span>{en?'Product photograph · support varies by model':'产品图示 · 不代表已适配'}</span></p></div>
  </section>
  <section className="home-settings site-container" aria-labelledby="settings-title"><div className="home-section-heading"><h2 id="settings-title">{en?'Start with the settings you use.':'从你常用的设置开始。'}</h2><a href="/docs/settings" className="site-text-link">{en?'Understand each setting':'了解每项设置'}<ChevronRight size={15}/></a></div><div className="home-setting-list">{[
   {number:'01',title:en?'Sensitivity & response':'灵敏度与响应',body:en?'Set DPI stages and polling rate. Review the values before applying a change.':'调整 DPI 档位与回报率，修改前后清楚对照。',detail:en?'DPI · Polling rate':'DPI · 回报率'},
   {number:'02',title:en?'Buttons & shortcuts':'按键与快捷操作',body:en?'Assign buttons, build macro steps and keep your configuration together.':'分配按键、编辑宏步骤，把常用操作放在顺手的位置。',detail:en?'Button mapping · Macros':'按键映射 · 宏'},
   {number:'03',title:en?'Sensor & power':'传感器与电源',body:en?'Explore lift-off distance, motion sync, lighting and sleep settings when supported.':'按设备能力提供抬升高度、Motion Sync、灯效和休眠设置。',detail:en?'LOD · Motion Sync · Sleep':'LOD · Motion Sync · 休眠'},
  ].map(item=><a href="/app?demo=1" key={item.number} className="home-setting"><span className="home-setting__number">{item.number}</span><h3>{item.title}</h3><p>{item.body}</p><div>{item.detail}<ArrowRight size={16}/></div></a>)}</div></section>
  <section className="home-library site-container"><div><h2>{en?'Find your mouse first.':'先找到你的鼠标。'}</h2><p>{en?'Search public model records and check their source. A catalog entry does not mean a verified driver.':'搜索公开型号资料，查看标识与来源。目录收录不等于驱动已经验证。'}</p></div><form action="/devices" method="get" className="home-search"><label htmlFor="home-device-search">{en?'Model, brand or USB ID':'型号、品牌或 USB 编号'}</label><div><Search size={18}/><input id="home-device-search" name="query" placeholder={en?'e.g. Finalmouse ULX':'例如 Finalmouse ULX'} maxLength={200}/><button type="submit" aria-label={en?'Search devices':'搜索设备'}><ArrowRight size={18}/></button></div><a href="/devices">{en?'Browse the device library':'浏览全部设备资料'}<ChevronRight size={14}/></a></form></section>
  <section className="home-contribute site-container"><div><h2>{en?'Different hardware. Clear capabilities.':'硬件不同，功能如实呈现。'}</h2><p>{en?'A sensor model alone cannot tell us which settings a mouse supports. Firmware, the MCU and the receiver matter too. Learn how compatibility is checked, or contribute details from your own device.':'同一颗传感器，不代表同一套功能。固件、MCU 和接收器都会影响可用设置。了解适配过程，或提交你手上设备的资料。'}</p></div><a className="site-button" href="/docs/compatibility">{en?'How compatibility works':'了解设备适配'}<ArrowRight size={16}/></a></section>
 </main><SiteFooter/></div>;
}
export function Landing(){return <I18nProvider><LandingContent/></I18nProvider>;}
