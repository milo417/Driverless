"use client";

import { useId } from 'react';
import { ArrowLeftRight, ArrowRight, Check, CheckCircle2, CircleDashed, Eye, Info, Minus, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SUPPORT_STATUSES } from '@/components/compatibility-catalog';
import type { SupportMatch } from '@/components/hardware-session';
import { hex, usbSupportStatus, type SupportStatus } from '@/lib/catalog-view';
import type { DeviceSnapshot } from '@/lib/hid';
import { useI18n } from '@/lib/i18n';
import './unsupported-device.css';

const statusIcons: Record<SupportStatus, typeof Check> = { supported: Check, 'experimental-support': CircleDashed, 'read-only': Eye, 'not-adapted': Minus };

/**
 * The result of connecting a device no driver can read: who it is, what the
 * catalog says about its USB ID, and what the user can do next.
 */
export function UnsupportedDevice({ snapshot, interfaceIndex, interfaceCount, support, shared, onShare, onTryAnotherInterface, onBrowseSupported }: {
  snapshot: DeviceSnapshot;
  interfaceIndex: number;
  interfaceCount: number;
  /** Catalog records for this USB ID, known once the user shared details or ran the model lookup. */
  support: SupportMatch | null;
  shared: boolean;
  onShare: () => void;
  onTryAnotherInterface: () => void;
  onBrowseSupported: () => void;
}) {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  const titleId = useId();
  const usbId = `${hex(snapshot.vendorId)}:${hex(snapshot.productId)}`;
  const catalog = usbSupportStatus(snapshot.vendorId, snapshot.productId);
  const listedModel = catalog.matches[0]?.model;
  const statusLabel = SUPPORT_STATUSES.find(item => item.value === catalog.status)!;
  const StatusIcon = statusIcons[catalog.status];
  const severalInterfaces = interfaceCount > 1;
  const candidates = support?.candidates ?? [];
  const candidateNames = candidates.slice(0, 3).map(candidate => `${candidate.brand} ${candidate.model}`).join(locale === 'en' ? ', ' : '、');

  const title = listedModel ? l('当前接口无法读取设置', 'Settings are not available on this interface') : l('这台设备暂未支持', 'This device is not supported yet');
  const lead = listedModel
    ? l(`目录中这个 USB 编号对应 ${listedModel}，但所选接口没有 Driverless 读取设置所需的通道。`, `The catalog lists this USB ID as ${listedModel}, but the selected interface does not have the channel Driverless reads settings from.`)
      + ' ' + (severalInterfaces ? l('可以尝试其他接口，或重新连接并选择接收器或有线连接。', 'Try another interface, or reconnect and pick the receiver or cable entry.') : l('可以重新连接，并在浏览器列表中选择接收器或有线连接。', 'Reconnect and pick the receiver or cable entry in the browser list.'))
    : l('Driverless 没有向设备发送任何数据。可以贡献设备资料帮助适配，或查看已经支持的鼠标。', 'Driverless sent nothing to the device. Share its details to help add support, or browse the mice that are already supported.');

  return <section className="unsupported-device" aria-labelledby={titleId} data-unsupported-device="true">
    <div className="unsupported-device__head">
      <Info size={18} aria-hidden="true"/>
      <div>
        <h3 id={titleId}>{title}</h3>
        <p className="unsupported-device__lead">{lead}</p>
      </div>
    </div>
    <dl className="unsupported-device__facts">
      <div><dt>{l('设备', 'Device')}</dt><dd>{snapshot.productName || l('未命名设备', 'Unnamed device')}</dd></div>
      <div><dt>{l('USB 编号', 'USB ID')}</dt><dd><code>{usbId}</code>{severalInterfaces && <span className="unsupported-device__interface">{l(`接口 ${interfaceIndex + 1} / ${interfaceCount}`, `Interface ${interfaceIndex + 1} of ${interfaceCount}`)}</span>}</dd></div>
      <div><dt>{l('目录状态', 'Catalog status')}</dt><dd>
        <span className="unsupported-device__status" data-status={catalog.status}><StatusIcon size={15} aria-hidden="true"/>{l(statusLabel.zh, statusLabel.en)}</span>
        <span className="unsupported-device__status-note">{listedModel ? l(`已收录为 ${listedModel}`, `Listed as ${listedModel}`) : l('目录中没有适配器使用这个 USB 编号', 'No adapter in the catalog uses this USB ID')}</span>
      </dd></div>
    </dl>
    {!!candidates.length && <p className="unsupported-device__note">{l(`目录中相同 USB 编号的记录：${candidateNames}${candidates.length > 3 ? ` 等 ${candidates.length} 条` : ''}。这些只是研究线索，不会开启设置。`, `Catalog records with this USB ID: ${candidateNames}${candidates.length > 3 ? ` and ${candidates.length - 3} more` : ''}. They are research leads and do not enable settings.`)}</p>}
    {shared && <p className="unsupported-device__note" role="status"><CheckCircle2 size={15} aria-hidden="true"/>{l('资料已收到。后续适配进度可以在设备库中查看。', 'Report received. Follow support progress in the device library.')}</p>}
    <div className="unsupported-device__actions">
      <Button className="unsupported-device__share" onClick={onShare} disabled={shared}>{shared ? <CheckCircle2/> : <Upload/>}{shared ? l('资料已提交', 'Report submitted') : l('贡献设备资料', 'Share device details')}</Button>
      {severalInterfaces && <Button variant="outline" onClick={onTryAnotherInterface}><ArrowLeftRight/>{l('尝试其他接口', 'Try another interface')}</Button>}
      <button type="button" className="device-text-action" onClick={onBrowseSupported}>{l('查看已支持的鼠标', 'Browse supported mice')}<ArrowRight size={14} aria-hidden="true"/></button>
    </div>
  </section>;
}
