'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, LoaderCircle, RefreshCw, Search, Unplug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { HostOperation } from '@/lib/device-app/session-host';
import { api } from '@/lib/api-client';
import { downloadJson } from '@/lib/download-json';
import { type DeviceRuntimeState, type DeviceSnapshot, type HidDevice, type RuntimeAdapterMatch } from '@/lib/hid-client';
import { useI18n } from '@/lib/i18n';

export interface SupportMatch {
  fingerprint: string;
  status: string;
  knownDescriptor: boolean;
  registryStatus?: string | null;
  candidates: Array<{
    sourceId: string;
    id: string;
    brand: string;
    model: string;
    protocol: string;
    sourceUrl: string;
    upstreamStatus: string;
  }>;
}

function sourceLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export function ReadOnlyTelemetry({ telemetry, readOnly = true }: {
  readOnly?: boolean;
  telemetry: NonNullable<DeviceRuntimeState['telemetry']>;
}) {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  return <>
    <dl className="hs-telemetry">
      {telemetry.dpiX !== undefined && telemetry.dpiY !== undefined &&
        <div><dt>DPI X / Y</dt><dd>{telemetry.dpiX} / {telemetry.dpiY}</dd></div>}
      {telemetry.dpiX !== undefined && telemetry.dpiY === undefined &&
        <div><dt>DPI X</dt><dd>{telemetry.dpiX}</dd></div>}
      {telemetry.dpiX === undefined && telemetry.dpiY !== undefined &&
        <div><dt>DPI Y</dt><dd>{telemetry.dpiY}</dd></div>}
      {telemetry.pollingRateHz !== undefined &&
        <div><dt>{l('回报率', 'Polling rate')}</dt><dd>{telemetry.pollingRateHz} Hz</dd></div>}
      {telemetry.batteryPercent != null &&
        <div><dt>{l('电量', 'Battery')}</dt><dd>{telemetry.batteryPercent}%{telemetry.charging ? l(' / 充电中', ' / Charging') : ''}</dd></div>}
      {telemetry.batteryPercent === null &&
        <div><dt>{l('电量', 'Battery')}</dt><dd>{l('设备尚未提供', 'Not yet reported')}</dd></div>}
      {telemetry.firmware !== undefined &&
        <div><dt>{l('固件', 'Firmware')}</dt><dd>{telemetry.firmware}</dd></div>}
      {telemetry.sleepTimeoutSeconds !== undefined &&
        <div><dt>{l('自动休眠', 'Automatic sleep')}</dt><dd>{telemetry.sleepTimeoutSeconds === null ? l('关闭', 'Off') : `${telemetry.sleepTimeoutSeconds} ${l('秒', 'seconds')}`}</dd></div>}
      {telemetry.activeProfile !== undefined &&
        <div><dt>{l('配置', 'Profile')}</dt><dd>{telemetry.activeProfile}</dd></div>}
      {telemetry.activeStage !== undefined &&
        <div><dt>{l('活动档位', 'Active stage')}</dt><dd>{telemetry.activeStage}</dd></div>}
    </dl>
    <p className="hs-notice">{readOnly ? l('以上为只读回读值，本适配器不开放修改。', 'Readback values only. This adapter does not enable changes.') : l('设置显示设备回读结果。', 'Settings show the values read back from the device.')}</p>
    {telemetry.dpiStages && <div className="hs-stage-table"><table>
      <caption>{l('设备返回的 DPI 档位', 'DPI stages returned by the device')}</caption>
      <thead><tr><th>{l('档位', 'Stage')}</th><th>X</th><th>Y</th></tr></thead>
      <tbody>{telemetry.dpiStages.map((stage, index) => <tr key={index}>
        <th scope="row">{index + 1}{index + 1 === telemetry.activeStage ? ' ✓' : ''}</th>
        <td>{stage.x}</td><td>{stage.y}</td>
      </tr>)}</tbody>
    </table></div>}
  </>;
}

interface TechnicalSessionToolsProps {
  device: HidDevice;
  snapshot: DeviceSnapshot;
  reportedSupport: SupportMatch | null;
  adapter: RuntimeAdapterMatch | null;
  state: DeviceRuntimeState | null;
  connected: boolean;
  operation: HostOperation | null;
  readbackCurrent: boolean;
  driverLoadFailed: boolean;
  onRead: () => void;
  onClose: () => void;
}

export function TechnicalSessionTools({
  device, snapshot, reportedSupport, adapter, state, connected, operation,
  readbackCurrent, driverLoadFailed, onRead, onClose,
}: TechnicalSessionToolsProps) {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  const busy = operation !== null;
  const connection = state?.connection ?? adapter?.connection;
  const writeMode = state?.writeMode ?? adapter?.writeMode;
  const { vendorId, productId, collections } = snapshot;

  function exportReadback(current: DeviceRuntimeState) {
    downloadJson({
      schemaVersion: 1,
      evidenceKind: 'user-readback-unreviewed',
      observedAt: new Date().toISOString(),
      device: { vendorId, productId, collections },
      state: current,
    }, 'driverless-readback.json');
  }

  return <details className="hs-technical">
    <summary>{l('会话、回读与导出', 'Session, readback and export')}</summary>
    <div className="hs-technical-body">
      {adapter && <>
        <dl className="hs-identity">
          <div><dt>{l('适配器', 'Adapter')}</dt><dd><code>{adapter.adapterId}</code></dd></div>
          <div><dt>{l('连接方式', 'Connection')}</dt><dd>{connection === 'receiver' ? l('接收器', 'Receiver') : connection === 'wired' ? l('有线', 'Wired') : l('未知', 'Unknown')}</dd></div>
          <div><dt>{l('读写范围', 'Control scope')}</dt><dd>{writeMode === 'read-only' ? l('只读', 'Read only') : writeMode === 'experimental-device' ? l('设备当前配置', 'Current device configuration') : l('当前活动会话', 'Active session')}</dd></div>
        </dl>
        <div className="hs-toolbar">
          <Button variant="outline" disabled={!connected || busy} onClick={onRead}>
            <RefreshCw/>{driverLoadFailed ? l('重新载入页面', 'Reload page') : l('重新读取设置', 'Read settings again')}
          </Button>
          {(state || busy) && <Button variant="outline" onClick={onClose} disabled={operation === 'close'}>
            <Unplug/>{busy ? l('取消并关闭', 'Cancel and close') : l('关闭会话', 'Close session')}
          </Button>}
        </div>
      </>}
      {state && readbackCurrent && <div className="hs-readback" aria-label={l('设备回读值', 'Device readback values')}>
        <p className="hs-readback-caption"><CheckCircle2 size={15}/>{l('本次设备响应', 'Current device response')}<span>{state.protocolVersion}</span></p>
        {state.telemetry && <ReadOnlyTelemetry telemetry={state.telemetry} readOnly={state.writeMode === 'read-only'}/>}
        <Button variant="outline" disabled={busy} onClick={() => exportReadback(state)}>
          <Download/>{l('导出本次回读证据', 'Export this readback')}
        </Button>
      </div>}
      {!!adapter?.evidence.length && <details className="hs-evidence">
        <summary>{l('协议来源与适配范围', 'Protocol sources and scope')}</summary>
        <p>{l('来源资料与当前设备的实机验证分别记录。', 'Source evidence and validation of this device are recorded separately.')}</p>
        {adapter.evidence.map((source, index) => {
          const url = sourceLink(source);
          return url
            ? <a key={source} href={url} target="_blank" rel="noreferrer">{l('协议来源', 'Protocol source')} {index + 1}<ExternalLink size={13}/></a>
            : <p key={source}>{source}</p>;
        })}
      </details>}
      <ReceiverPairingHelp/>
      <SupportLookup device={device} snapshot={snapshot} reportedSupport={reportedSupport}/>
    </div>
  </details>;
}

function ReceiverPairingHelp() {
  const { locale } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  return <details className="hs-pairing">
    <summary>{l('接收器对码与连接帮助', 'Receiver pairing and connection help')}</summary>
    <p>{l('浏览器授权只允许网站访问 HID 接口，不会把鼠标与接收器配对。本版本没有经过实机验证的对码适配器，因此对码命令保持关闭。', 'Browser permission grants access to a HID interface. It does not pair a mouse with its receiver. This version has no hardware-verified pairing adapter, so pairing commands remain disabled.')}</p>
    <ol>
      <li>{l('确认鼠标与接收器属于相同品牌、型号和无线代际。', 'Confirm the mouse and receiver share the correct brand, model and wireless generation.')}</li>
      <li>{l('优先使用厂商官方配对工具，或用 USB 数据线接入鼠标。', 'Use the manufacturer’s official pairing tool, or connect the mouse with a USB data cable.')}</li>
      <li>{l('完成后关闭厂商工具，回到本页重新选择设备。共用 VID:PID 的接收器仍需核验内部型号。', 'Close the vendor tool afterward and select the device again here. Receivers with shared VID:PID values still require internal model verification.')}</li>
    </ol>
    <div className="hs-pairing-tools">
      <a href="https://support.logi.com/hc/en-us/articles/4410826049303-Using-the-Device-Pairing-Tool-in-G-HUB" target="_blank" rel="noreferrer">Logitech LIGHTSPEED / G HUB<ExternalLink size={13}/></a>
      <a href="https://logiwebconnect.com/" target="_blank" rel="noreferrer">Logitech Bolt / Web Connect<ExternalLink size={13}/></a>
      <a href="https://bbb.pulsar.gg/" target="_blank" rel="noreferrer">Pulsar Bibimbap<ExternalLink size={13}/></a>
    </div>
    <p>{l('Bolt 工具不适用于 LIGHTSPEED；Bibimbap 仅适用于官网明确列出的型号。请先在对应官网核对兼容性。', 'The Bolt tool does not support LIGHTSPEED. Bibimbap is limited to models explicitly listed by its official site. Verify compatibility there first.')}</p>
  </details>;
}

function SupportLookup({ device, snapshot, reportedSupport }: {
  device: HidDevice;
  snapshot: DeviceSnapshot;
  reportedSupport: SupportMatch | null;
}) {
  const { locale, t } = useI18n();
  const l = (zh: string, en: string) => locale === 'en' ? en : zh;
  const id = useId();
  const alive = useRef(true);
  const lookupRequest = useRef(0);
  const lookupLock = useRef(false);
  const [lookupConsent, setLookupConsent] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookup, setLookup] = useState<SupportMatch | null>(null);
  const support = reportedSupport || lookup;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; lookupRequest.current += 1; };
  }, [device]);

  async function findCandidates() {
    if (!lookupConsent || lookupLock.current) return;
    lookupLock.current = true;
    const token = ++lookupRequest.current;
    setLookupBusy(true);
    setLookupError('');
    try {
      const result = await api<SupportMatch>('/support/match', { method: 'POST', body: JSON.stringify({
        schemaVersion: 1, consentVersion: 'support-lookup-v1', consent: true,
        device: { vendorId: snapshot.vendorId, productId: snapshot.productId, collections: snapshot.collections },
      }) });
      if (alive.current && token === lookupRequest.current) setLookup(result);
    } catch (cause) {
      if (alive.current && token === lookupRequest.current) setLookupError(cause instanceof Error ? cause.message : l('查询失败，请重试。', 'Lookup failed. Please try again.'));
    } finally {
      if (alive.current && token === lookupRequest.current) {
        lookupLock.current = false;
        setLookupBusy(false);
      }
    }
  }

  return <section className="hs-support" aria-labelledby={`${id}-support-title`}>
    <h4 id={`${id}-support-title`}>{l('查询型号', 'Model lookup')}</h4>
    {support ? <>
      <p className="hs-support-summary">
        {support.knownDescriptor ? l('数据库中已有相同描述指纹。', 'The database already contains this descriptor fingerprint.') : l('当前描述指纹尚未归入已知记录。', 'This descriptor fingerprint has not yet been grouped into a known record.')}{' '}
        {support.candidates.length ? l('以下是 USB 编号相符的候选资料，不能作为开启控制的依据。', 'These catalog candidates share USB IDs. They do not authorize hardware controls.') : l('暂未找到 USB 编号匹配的目录候选，可通过上方「贡献设备资料」加入研究队列。', 'No catalog candidates match these USB IDs yet. Use Share device details above to join the research queue.')}
      </p>
      {!!support.candidates.length && <ul className="hs-candidates">
        {support.candidates.map(candidate => {
          const url = sourceLink(candidate.sourceUrl);
          return <li key={`${candidate.sourceId}:${candidate.id}`}>
            <div>
              <strong>{candidate.brand} {candidate.model}</strong>
              <span>{candidate.protocol} / {l('目录线索，未授权控制', 'Catalog hint, controls not authorized')}</span>
            </div>
            {url && <a href={url} target="_blank" rel="noreferrer" aria-label={`${l('查看来源', 'View source')}: ${candidate.model}`}><ExternalLink size={15}/></a>}
          </li>;
        })}
      </ul>}
      <p className="hs-support-fingerprint"><span>{l('结构指纹', 'Descriptor fingerprint')}</span><code>{support.fingerprint}</code></p>
    </> : <>
      <p>{l('查询仅上传 USB 编号和 HID 报告格式，不包含设备名、序列号、按键或移动数据。查询本身不会创建上报；贡献资料需要另行确认。', 'Lookup sends only USB IDs and HID report formats. It excludes device names, serial numbers, button presses and movement. Lookup does not create a report; contributing one requires separate confirmation.')}</p>
      <div className="hs-consent">
        <Checkbox id={`${id}-lookup-consent`} checked={lookupConsent} onCheckedChange={value => setLookupConsent(value === true)} disabled={lookupBusy}/>
        <Label htmlFor={`${id}-lookup-consent`}>{l('同意发送这些描述信息进行兼容性查询', 'I agree to send these descriptors for compatibility lookup')}</Label>
      </div>
      <Button variant="outline" onClick={() => void findCandidates()} disabled={!lookupConsent || lookupBusy}>
        {lookupBusy ? <LoaderCircle className="animate-spin"/> : <Search/>}{lookupBusy ? l('查询中', 'Looking up') : l('查询候选型号', 'Find candidate models')}
      </Button>
    </>}
    {lookupError && <p className="hs-error" role="alert">{t(lookupError)}</p>}
  </section>;
}
