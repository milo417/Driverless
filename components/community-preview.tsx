"use client";

import { useEffect, useId, useState } from 'react';
import { AlertCircle, ArrowRight, Database, Mouse, RefreshCw } from 'lucide-react';
import type { DeviceRecord } from '@/components/catalog';
import { api } from '@/lib/hid-client';
import { STATUSES, hex } from '@/shared/device-schema.mjs';
import './community-preview.css';

type PreviewResult =
  | { key: string; status: 'ready'; devices: DeviceRecord[] }
  | { key: string; status: 'error' };

export function CommunityPreview({ revision, onOpen }: { revision: number; onOpen: () => void }) {
  const titleId = useId();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const requestKey = `${revision}:${attempt}`;
  const current = result?.key === requestKey ? result : null;

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const data = await api<{ devices: DeviceRecord[] }>('/devices');
        if (!Array.isArray(data.devices)) throw new Error('Invalid device response');
        if (active) {
          // The endpoint orders devices by last_seen, newest first.
          setResult({ key: requestKey, status: 'ready', devices: data.devices.slice(0, 3) });
        }
      } catch {
        if (active) setResult({ key: requestKey, status: 'error' });
      }
    }

    void load();
    return () => { active = false; };
  }, [requestKey]);

  return (
    <section className="community-preview" aria-labelledby={titleId}>
      <header className="community-preview__header">
        <h2 id={titleId}>社区设备</h2>
        <button type="button" className="community-preview__link" onClick={onOpen}>
          查看全部 <ArrowRight size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="community-preview__body" aria-busy={!current}>
        {!current ? (
          <div role="status" aria-label="正在加载社区设备">
            {[0, 1, 2].map(index => (
              <div className="community-preview__skeleton-row" key={index} aria-hidden="true">
                <span className="community-preview__skeleton community-preview__skeleton-icon" />
                <span className="community-preview__skeleton-copy">
                  <span className="community-preview__skeleton community-preview__skeleton-name" />
                  <span className="community-preview__skeleton community-preview__skeleton-id" />
                </span>
                <span className="community-preview__skeleton community-preview__skeleton-status" />
              </div>
            ))}
          </div>
        ) : current.status === 'error' ? (
          <div className="community-preview__message" role="alert">
            <span className="community-preview__message-icon"><AlertCircle size={20} aria-hidden="true" /></span>
            <div className="community-preview__message-copy">
              <p>设备库暂时无法加载</p>
              <span>请稍后重试。</span>
            </div>
            <button type="button" className="community-preview__button" onClick={() => setAttempt(value => value + 1)}>
              <RefreshCw size={15} aria-hidden="true" /> 重试
            </button>
          </div>
        ) : current.devices.length === 0 ? (
          <div className="community-preview__message" role="status">
            <span className="community-preview__message-icon"><Database size={20} aria-hidden="true" /></span>
            <div className="community-preview__message-copy">
              <p>还没有设备资料</p>
              <span>连接鼠标并共享资料，帮助更多设备完成适配。</span>
            </div>
            <button type="button" className="community-preview__button" onClick={onOpen}>
              查看设备库 <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <ul className="community-preview__list" aria-label="最近上报的设备">
            {current.devices.map(device => (
              <li className="community-preview__row" key={device.fingerprint}>
                <span className="community-preview__device-icon"><Mouse size={20} aria-hidden="true" /></span>
                <div className="community-preview__device">
                  <strong title={device.display_name}>{device.display_name}</strong>
                  <code aria-label={`USB 标识 ${hex(device.vendor_id)}:${hex(device.product_id)}`}>
                    {hex(device.vendor_id)}:{hex(device.product_id)}
                  </code>
                </div>
                <span className={`community-preview__status community-preview__status--${device.status}`}>
                  <span aria-hidden="true" />{STATUSES[device.status]}
                </span>
                <span className="community-preview__reports">
                  <span>{device.reports_count.toLocaleString('zh-CN')}</span> 次上报
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
