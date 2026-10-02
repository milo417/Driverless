'use client';
import { SUPPORT_OVERVIEW } from '@/lib/support-overview';
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Pause, Play } from 'lucide-react';
import useEmblaCarousel from 'embla-carousel-react';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { SiteHeader, SiteFooter } from './site-header';
import './site.css';

const photographs = [
  {
    name: 'Logitech G PRO X SUPERLIGHT 2 SE',
    src: '/images/devices/logitech-pro-x-superlight-2-se-white.webp',
    query: 'PRO X SUPERLIGHT 2'
  },
  { name: 'Razer Viper V3 Pro', src: '/images/devices/razer-viper-v3-pro-white.webp', query: 'Viper V3 Pro' },
  { name: 'Pulsar X2 v3', src: '/images/devices/pulsar-x2-v3.webp', query: 'X2' },
  { name: 'WLMOUSE Beast X', src: '/images/devices/wlmouse-beast-x.webp', query: 'Beast X' },
  { name: 'Endgame Gear XM2w 4k', src: '/images/devices/endgame-gear-xm2w-4k.webp', query: 'XM2' },
  { name: 'Pulsar X2H', src: '/images/devices/pulsar-x2h.webp', query: 'X2H' },
  { name: 'WLMOUSE Sword X', src: '/images/devices/wlmouse-sword-x.webp', query: 'Sword X' },
  { name: 'Endgame Gear OP1w 4k', src: '/images/devices/endgame-gear-op1w-4k.webp', query: 'OP1' }
];
function ProductCarousel({ en }: { en: boolean }) {
  const [viewport, carousel] = useEmblaCarousel({ loop: true, align: 'center' });
  const [selected, setSelected] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => {
      setReduced(preference.matches);
      setPlaying(!preference.matches);
    };
    change();
    preference.addEventListener('change', change);
    return () => preference.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (!carousel) return;
    const update = () => setSelected(carousel.selectedScrollSnap());
    const pause = () => setPlaying(false);
    update();
    carousel.on('select', update);
    carousel.on('reInit', update);
    carousel.on('pointerDown', pause);
    return () => {
      carousel.off('select', update);
      carousel.off('reInit', update);
      carousel.off('pointerDown', pause);
    };
  }, [carousel]);
  useEffect(() => {
    if (!carousel || !playing || hovered || reduced) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (carousel.canScrollNext()) carousel.scrollNext();
      else carousel.scrollTo(0);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [carousel, playing, hovered, reduced]);
  function step(direction: number, instant = reduced) {
    setPlaying(false);
    carousel?.scrollTo(
      (carousel.selectedScrollSnap() + direction + photographs.length) % photographs.length,
      instant
    );
  }
  return (
    <section
      className="home-showcase"
      aria-label={en ? 'Mouse photographs' : '鼠标图片展示'}
      aria-roledescription={en ? 'carousel' : '轮播'}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPlaying(false);
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          step(event.key === 'ArrowLeft' ? -1 : 1, true);
        }
      }}
    >
      <div className="home-showcase__viewport" ref={viewport}>
        <div className="home-showcase__track" aria-live={playing ? 'off' : 'polite'}>
          {photographs.map((photo, index) => (
            <figure
              className="home-showcase__slide"
              key={photo.src}
              aria-hidden={selected !== index}
              aria-roledescription={en ? 'slide' : '幻灯片'}
            >
              <img
                src={photo.src}
                alt={photo.name}
                width={500}
                height={500}
                fetchPriority={index === 0 ? 'high' : 'auto'}
                draggable={false}
              />
            </figure>
          ))}
        </div>
      </div>
      <div className="home-showcase__footer">
        <div className="home-showcase__caption">
          <p>{photographs[selected].name}</p>
          <a href={`/support?query=${encodeURIComponent(photographs[selected].query)}`}>
            {en ? 'Check support' : '查看适配状态'}
            <ArrowRight size={14} />
          </a>
        </div>
        <div className="home-showcase__controls">
          <button
            type="button"
            aria-label={en ? 'Previous mouse' : '上一个鼠标'}
            onClick={event => step(-1, reduced || event.detail === 0)}
          >
            <ArrowLeft size={16} />
          </button>
          <button
            type="button"
            aria-label={playing ? (en ? 'Pause slideshow' : '暂停轮播') : en ? 'Play slideshow' : '播放轮播'}
            disabled={reduced}
            onClick={() => setPlaying(value => !value)}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button
            type="button"
            aria-label={en ? 'Next mouse' : '下一个鼠标'}
            onClick={event => step(1, reduced || event.detail === 0)}
          >
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
function LandingContent() {
  const { locale } = useI18n();
  const en = locale === 'en';
  return (
    <div className="site-page">
      <a className="skip-link" href="#main-content">
        {en ? 'Skip to content' : '跳转到主要内容'}
      </a>
      <SiteHeader />
      <main id="main-content" className="site-container">
        <section className="home-hero" aria-labelledby="home-title">
          <h1 id="home-title">
            {en ? (
              <>
                Mouse and keyboard settings,
                <br />
                in your browser.
              </>
            ) : (
              '在浏览器里设置鼠标与键盘。'
            )}
          </h1>
          <p className="home-introduction">
            {en
              ? 'Driverless is a browser-based tool for mouse and keyboard settings. Read parameters from adapted mice, adjust DPI and polling rate on select models, and remap individual keys on VIA keyboards. No desktop client required.'
              : 'Driverless 是在网页中使用的鼠标与键盘设置工具。读取已适配鼠标的参数，调节部分型号的 DPI 和回报率，或修改 VIA 键盘的单个键位，无需安装客户端。'}
          </p>
          <div className="home-actions">
            <a className="site-button site-button--primary" href="/mouse">
              {en ? 'Open the app' : '打开工作台'}
              <ArrowRight size={16} />
            </a>
            <a className="site-button" href="/support">
              {en ? 'Check device support' : '查看设备支持'}
            </a>
          </div>
          <p className="home-support-note">
            {en
              ? 'Hardware adapters are experimental and have not been validated on physical devices.'
              : '硬件适配处于实验阶段，尚未通过实机验证。'}
          </p>
        </section>
        <ProductCarousel en={en} />
        <section className="home-brand-support" aria-labelledby="home-brands-title">
          <h2 id="home-brands-title">{en ? 'Find your mouse.' : '找到你的鼠标。'}</h2>
          <p>
            {en
              ? 'Choose a brand to browse models and their supported features.'
              : '选择品牌，查看支持型号和可调节的功能。'}
          </p>
          <ul>
            {SUPPORT_OVERVIEW.map(row => (
              <li key={row.brand}>
                <a href={`/support?query=${encodeURIComponent(row.query)}`}>{row.brand}</a>
              </li>
            ))}
          </ul>
          <a className="site-text-link" href="/docs/compatibility">
            {en ? 'Features by brand' : '查看各品牌功能说明'}
            <ArrowRight size={16} />
          </a>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
export function Landing() {
  return (
    <I18nProvider>
      <LandingContent />
    </I18nProvider>
  );
}
