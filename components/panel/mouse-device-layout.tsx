'use client';

/* eslint-disable @next/next/no-img-element */
import { useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { resolveDeviceImage } from '@/lib/device-images';
import './mouse-device-layout.css';

/** Reserve space only for a matched, locally hosted photograph. */
export function MouseDeviceLayout({ model, children }: { model: string; children: ReactNode }) {
  const { locale } = useI18n();
  const picture = resolveDeviceImage(model);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!picture || picture.src === failedSrc) return <>{children}</>;
  return (
    <div className="mouse-device-layout">
      <div className="mouse-device-layout__settings">{children}</div>
      <aside className="mouse-device-picture" aria-label={locale === 'en' ? 'Mouse image' : '鼠标图片'}>
        <figure>
          <img
            src={picture.src}
            alt={picture.model}
            width={220}
            height={240}
            decoding="async"
            onError={() => setFailedSrc(picture.src)}
          />
        </figure>
      </aside>
    </div>
  );
}
