'use client';

/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import './mouse-showcase.css';

const mice = [
  { name: 'Pulsar X2 v3', src: '/images/devices/pulsar-x2-v3.webp' },
  { name: 'CRDRAKO KO-ONE', src: '/mice/eloshapes/crdrako-ko-one.webp' },
  { name: 'Razer Viper V3 Pro', src: '/mice/eloshapes/razer-viper-v3-pro.webp' },
  { name: 'Logitech G PRO X SUPERLIGHT', src: '/mice/eloshapes/logitech-g-pro-x-superlight.webp' },
  { name: 'LAMZU Atlantis Mini', src: '/mice/eloshapes/lamzu-atlantis-mini.webp' }
];

/** Swap while the single figure is offscreen, so two mice never overlap. */
export function MouseShowcase() {
  const { locale } = useI18n();
  const [index, setIndex] = useState(0);
  const mouse = mice[index];
  useEffect(() => {
    for (const item of mice) {
      const image = new Image();
      image.src = item.src;
    }
  }, []);
  return (
    <aside className="mouse-showcase" aria-label={locale === 'en' ? 'Mouse showcase' : '鼠标展示'}>
      <figure
        className="mouse-showcase__mouse"
        onAnimationIteration={() => setIndex(previous => (previous + 1) % mice.length)}
      >
        <img src={mouse.src} alt="" width={280} height={240} decoding="async" />
        <figcaption>{mouse.name}</figcaption>
      </figure>
    </aside>
  );
}
