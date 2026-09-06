"use client";

import { useState } from 'react';
import './mouse-preview.css';

const finishes = [
  { id: 'ceramic', label: '陶瓷白' },
  { id: 'graphite', label: '石墨黑' },
  { id: 'titanium', label: '钛银' },
] as const;

export function MousePreview() {
  const [finish, setFinish] = useState<(typeof finishes)[number]>(finishes[0]);
  return (
    <div className="mouse-preview" role="group" aria-label="KO ONE 鼠标材质预览">
      <div className="mouse-preview__stage">
        {/* Static local product images do not need an image optimization server. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/images/mouse/${finish.id === 'graphite' ? 'graphite-v2' : finish.id}.png`} alt={`KO ONE · ${finish.label}`} width={559} height={419} draggable={false} />
      </div>
      <div className="mouse-preview__controls">
        <div className="mouse-preview__swatches" role="group" aria-label="选择预览材质">
          {finishes.map((option) => (
            <button key={option.id} className="mouse-preview__finish" type="button" data-finish={option.id} aria-pressed={finish.id === option.id} onClick={() => setFinish(option)}>
              <span className="mouse-preview__swatch" aria-hidden="true" />
              <span>{option.label}</span>
            </button>
          ))}
        </div>
        <span className="mouse-preview__note">KO ONE · 材质预览</span>
      </div>
    </div>
  );
}
