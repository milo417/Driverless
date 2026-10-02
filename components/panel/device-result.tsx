'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, CheckCircle2, CircleAlert, RefreshCw, Unplug, Upload, Usb } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { catalogListingsFor, loadPublicCatalog, type CatalogListing } from '@/lib/catalog-lookup';
import type { CompatibilityRecord, SupportStatus } from '@/lib/catalog-view';
import { hex } from '@/shared/device-schema.mjs';
import { catalogSupport } from '@/lib/protocols/adapter-metadata';
import type { DeviceSnapshot, HidDevice, RuntimeAdapterMatch } from '@/lib/hid';
import './connect-flow.css';

const STATUS_NAMES: Record<SupportStatus, readonly [string, string]> = {
  supported: ['支持', 'Supported'],
  'experimental-support': ['实验性支持', 'Experimental support'],
  'read-only': ['只读', 'Read-only'],
  'not-adapted': ['暂未支持', 'Not yet supported']
};

/** "FF02:0002", the first top-level collection's usage page and usage. */
function interfaceUsage(device: HidDevice): string {
  const first = device.collections[0];
  return first ? `${hex(first.usagePage)}:${hex(first.usage)}` : '—';
}

/**
 * The end of the connect flow for a device no driver takes for settings: what
 * it is, what the catalog knows about it, and what the user can do next. The
 * research details (children) stay below it for anyone who wants them.
 */
export function DeviceResult({
  snapshot,
  devices,
  selected,
  recognized,
  identificationOnly,
  disconnected,
  shared,
  onSelectInterface,
  onShare,
  onReadSettings,
  onBrowseCatalog,
  onReconnect,
  children
}: {
  snapshot: DeviceSnapshot;
  devices: readonly HidDevice[];
  selected: number;
  /** The driver that accepts this interface, when the catalog entry only asked to identify it. */
  recognized: RuntimeAdapterMatch | null;
  identificationOnly: boolean;
  disconnected: boolean;
  /** This device's details were shared from this page. */
  shared: boolean;
  onSelectInterface: (index: number) => void;
  onShare: () => void;
  onReadSettings: () => void;
  onBrowseCatalog: () => void;
  onReconnect: () => void;
  children?: ReactNode;
}) {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => (locale === 'en' ? en : zh);
  const usbId = `${hex(snapshot.vendorId)}:${hex(snapshot.productId)}`;
  const catalog = useCatalogRecords();
  const listings = useMemo(
    () => catalogListingsFor(catalog.records ?? [], snapshot.vendorId, snapshot.productId),
    [catalog.records, snapshot.vendorId, snapshot.productId]
  );
  const drivers = useMemo(
    () => catalogSupport({ identityKind: 'usb-product', identifiers: [snapshot] }).matches,
    [snapshot]
  );
  const driverModels = [...new Set(drivers.map(driver => driver.model))].join(' / ');
  const canReadSettings = identificationOnly && !!recognized;

  const summary = canReadSettings
    ? {
        tone: 'ready',
        eyebrow: l('已识别', 'Identified'),
        title: l('Driverless 可以读取这个设备的设置', 'Driverless can read this device’s settings'),
        text: l(
          `该目录条目没有 USB 编号，所以本次只识别了设备、没有读取设置。当前接口有对应的驱动（${recognized.model}），读取设置后即可调整。`,
          `This catalog entry has no USB IDs, so the device was only identified and its settings were not read. A driver accepts this interface (${recognized.model}); read its settings to adjust them.`
        )
      }
    : drivers.length
      ? {
          tone: 'attention',
          eyebrow: l('当前接口无法设置', 'This interface has no settings'),
          title: l('换一个接口或连接方式试试', 'Try another interface or connection'),
          text: l(
            `Driverless 有 USB 编号 ${usbId}（${driverModels}）的驱动，但浏览器提供的这个接口无法用于设置。可以试试其他接口，或改用接收器或数据线连接。`,
            `Driverless has a driver for USB ID ${usbId} (${driverModels}), but the interface the browser shared cannot be used for settings. Try another interface, or connect through the receiver or cable.`
          )
        }
      : {
          tone: 'attention',
          eyebrow: l('暂不支持', 'Not supported yet'),
          title: l('Driverless 暂时无法设置这个设备', 'Driverless cannot configure this device yet'),
          text: l(
            `还没有驱动接受 USB 编号 ${usbId}。你仍然可以贡献设备资料，帮助我们适配它。`,
            `No Driverless driver accepts USB ID ${usbId} yet. You can still share its details to help add support.`
          )
        };

  return (
    <>
      <section className="device-result" data-tone={summary.tone} aria-labelledby="device-result-title">
        <p className="device-result__eyebrow">
          {summary.tone === 'ready' ? (
            <CheckCircle2 size={15} aria-hidden="true" />
          ) : (
            <CircleAlert size={15} aria-hidden="true" />
          )}
          {summary.eyebrow}
        </p>
        <h3 id="device-result-title" tabIndex={-1}>
          {summary.title}
        </h3>
        <p className="device-result__text">{summary.text}</p>

        <dl className="device-result__facts">
          <div>
            <dt>{l('设备', 'Device')}</dt>
            <dd>{snapshot.productName || l('未命名设备', 'Unnamed device')}</dd>
          </div>
          <div>
            <dt>{l('USB 编号', 'USB ID')}</dt>
            <dd>
              <code>{usbId}</code>
            </dd>
          </div>
          <div>
            <dt>{l('设备目录', 'Catalog')}</dt>
            <dd data-catalog-state={catalog.state}>
              <CatalogKnowledge listings={listings} state={catalog.state} l={l} />
            </dd>
          </div>
        </dl>
        <p className="device-result__privacy">
          {l(
            '目录在本页整体加载后比对，不会发送这个设备的任何信息。',
            'The catalog is loaded as a whole and matched in this page; nothing about this device is sent.'
          )}
        </p>

        {devices.length > 1 && (
          <div className="device-result__interfaces">
            <p id="device-result-interfaces">
              {l(
                `这个设备有 ${devices.length} 个接口，可以逐个尝试：`,
                `This device has ${devices.length} interfaces. Try another one:`
              )}
            </p>
            <div role="group" aria-labelledby="device-result-interfaces">
              {devices.map((item, index) => (
                <button
                  key={index}
                  type="button"
                  aria-pressed={index === selected}
                  disabled={disconnected}
                  onClick={() => {
                    if (index !== selected) onSelectInterface(index);
                  }}
                >
                  {l(`接口 ${index + 1}`, `Interface ${index + 1}`)}
                  <code>{interfaceUsage(item)}</code>
                </button>
              ))}
            </div>
          </div>
        )}

        {disconnected ? (
          <div className="device-result__actions">
            <p className="device-result__disconnected" role="status">
              <Unplug size={15} aria-hidden="true" />
              {l('设备已断开。重新连接后可以继续。', 'The device disconnected. Reconnect it to continue.')}
            </p>
            <Button className="device-result__primary" onClick={onReconnect}>
              <Usb />
              {l('重新连接', 'Reconnect')}
            </Button>
          </div>
        ) : (
          <div className="device-result__actions">
            {canReadSettings && (
              <Button className="device-result__primary" onClick={onReadSettings}>
                <RefreshCw />
                {l('读取设置', 'Read settings')}
              </Button>
            )}
            <Button
              className="device-result__primary"
              variant={canReadSettings ? 'outline' : 'default'}
              onClick={onShare}
              disabled={shared}
            >
              {shared ? <CheckCircle2 /> : <Upload />}
              {shared ? l('资料已提交', 'Details shared') : l('贡献设备资料', 'Share device details')}
            </Button>
            <button type="button" className="device-text-action" onClick={onBrowseCatalog}>
              {l('浏览支持的鼠标', 'Browse supported mice')}
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
        {shared && (
          <p className="device-result__note" role="status">
            {l(
              '资料已收到。后续适配进度可以在设备目录中查看。',
              'Report received. Follow support progress in the device catalog.'
            )}
          </p>
        )}
      </section>
      {children}
    </>
  );
}

function CatalogKnowledge({
  listings,
  state,
  l
}: {
  listings: readonly CatalogListing[];
  state: CatalogState;
  l: (zh: string, en: string) => string;
}) {
  if (listings.length)
    return (
      <ul className="device-result__listings">
        {listings.slice(0, 3).map(listing => (
          <li key={listing.name}>
            <span>{listing.name}</span>
            <span className="device-result__status" data-status={listing.status}>
              {l(...STATUS_NAMES[listing.status])}
            </span>
          </li>
        ))}
        {listings.length > 3 && (
          <li>{l(`另有 ${listings.length - 3} 个型号`, `${listings.length - 3} more models`)}</li>
        )}
      </ul>
    );
  if (state === 'loading')
    return <span className="device-result__muted">{l('正在查询设备目录…', 'Checking the catalog…')}</span>;
  if (state === 'unavailable')
    return (
      <span className="device-result__muted">
        {l(
          '设备目录暂时无法加载，本地驱动列表中也没有这个 USB 编号。',
          'The catalog could not be loaded, and no local driver lists this USB ID.'
        )}
      </span>
    );
  return <span>{l('目录中还没有这个设备', 'Not in the catalog yet')}</span>;
}

type CatalogState = 'loading' | 'loaded' | 'unavailable';

/** The public catalog's records, loaded once; nothing about the device is sent. */
function useCatalogRecords(): { state: CatalogState; records: CompatibilityRecord[] | null } {
  const [result, setResult] = useState<{ state: CatalogState; records: CompatibilityRecord[] | null }>({
    state: 'loading',
    records: null
  });
  useEffect(() => {
    let current = true;
    loadPublicCatalog()
      .then(data => {
        if (current) setResult({ state: 'loaded', records: data.devices });
      })
      .catch(() => {
        if (current) setResult({ state: 'unavailable', records: null });
      });
    return () => {
      current = false;
    };
  }, []);
  return result;
}
