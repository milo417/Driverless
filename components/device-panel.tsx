"use client";
import { useI18n } from "@/lib/i18n";
import { forwardRef, useImperativeHandle, useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { Usb, ArrowRight, Info, Unplug, LoaderCircle, ChevronRight, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MouseControls } from '@/components/mouse-controls';
import { HardwareSession, hardwareSessionPhaseLabel, hostStatusPhase, type HardwareSessionPhase, type SupportMatch } from '@/components/hardware-session';
import { activeDeviceHosts, deviceHostsVersion, existingDeviceHost, markSamePhysicalDevice, notifyDeviceUnplugged, releaseDeviceHost, sharesPhysicalDevice, subscribeDeviceHosts } from '@/lib/device-app/session-host';
import { PanelShell } from '@/components/panel/panel-shell';
import { DeviceResearch } from '@/components/panel/device-research';
import { getHid, snapshotDevice, matchRuntimeAdapter, prepareMouseChooserSelection, type HidDevice, type DeviceSnapshot } from '@/lib/hid-client';
import { hidDeviceIncludes } from '@/lib/protocols/hid-feature-group';
import { CatalogDeviceMismatchError, requestCatalogDevices, type CatalogConnectTarget } from '@/lib/catalog-connection';
import { DEMO_DEVICE } from '@/shared/device-schema.mjs';

const subscribeToEnvironment = () => () => {};
const readHidSupport = () => !!getHid() && window.isSecureContext;

export type DevicePanelHandle = { connectTarget: (target: CatalogConnectTarget) => void };

/** One device chosen on this page: the list it was chosen from and the object in use. */
type PageDevice = { list: HidDevice[]; index: number };

/**
 * Keep one entry per device. Two selections share an entry only when they are
 * the same object or proven interfaces of one physical device (one chooser
 * result, or a group and its member). A restored getDevices() list proves
 * nothing: each object chosen from it keeps its own entry, whatever its VID/PID or name.
 */
export function rememberPageDevice(entries: readonly PageDevice[], list: HidDevice[], index: number, samePhysical: (a: HidDevice, b: HidDevice) => boolean = sharesPhysicalDevice): PageDevice[] {
  const chosen = list[index];
  const position = entries.findIndex(entry => {
    const shown = entry.list[entry.index];
    return shown === chosen || samePhysical(shown, chosen);
  });
  const next = { list, index };
  if (position < 0) return [...entries, next];
  return entries.map((entry, i) => i === position ? next : entry);
}
type DevicePanelProps = { initialDemo?: boolean; active: boolean; onSubmitted: () => void; onNavigate: (tab: 'catalog' | 'guide') => void };

export function acceptsHardwareStatus(currentEpoch: number, callbackEpoch: number, selectedDevice: HidDevice | null, callbackDevice: HidDevice | undefined, disconnected: boolean): boolean {
  return !disconnected && currentEpoch === callbackEpoch && selectedDevice === callbackDevice;
}

export const DevicePanel = forwardRef<DevicePanelHandle, DevicePanelProps>(function DevicePanel({ active, onSubmitted, onNavigate, initialDemo = false }, ref) {
  const { t, locale } = useI18n();
  const en = locale === 'en';
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(initialDemo ? DEMO_DEVICE as DeviceSnapshot : null);
  const [devices, setDevices] = useState<HidDevice[]>([]);
  const [selected, setSelected] = useState(0);
  const [demo, setDemo] = useState(initialDemo);
  const supported = useSyncExternalStore(subscribeToEnvironment, readHidSupport, () => null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [fromCatalog, setFromCatalog] = useState(false);
  const [identificationOnly, setIdentificationOnly] = useState(false);
  const [catalogSelectionUnresolved, setCatalogSelectionUnresolved] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [submissionId, setSubmissionId] = useState(initialDemo ? 'demo-local-preview' : '');
  const [knownDevices, setKnownDevices] = useState(0);
  const [supportMatch, setSupportMatch] = useState<SupportMatch | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [hardwarePhase, setHardwarePhase] = useState<HardwareSessionPhase | null>(null);
  const [pageDevices, setPageDevices] = useState<PageDevice[]>([]);
  // Re-render the device switcher when any device host changes phase.
  useSyncExternalStore(subscribeDeviceHosts, deviceHostsVersion, deviceHostsVersion);
  const requestVersion = useRef(0);
  const currentSubmission = useRef(submissionId);
  const current = useRef(true);
  const connectLock = useRef(false);
  const sessionEpochRef = useRef(0);
  const selectedDeviceRef = useRef<HidDevice | null>(null);
  const disconnectedRef = useRef(false);
  useEffect(() => {
    current.current = true;
    return () => { current.current = false; requestVersion.current += 1; };
  }, []);
  useEffect(() => {
    if (!active || !supported) return;
    let current = true;
    getHid()?.getDevices().then(list => { if (current) setKnownDevices(list.length); }).catch(() => {});
    return () => { current = false; };
  }, [active, supported]);
  useEffect(() => {
    const hid = getHid(); if (!hid) return;
    const handler = (event: Event) => { notifyDeviceUnplugged((event as Event & { device: HidDevice }).device); if (hidDeviceIncludes(selectedDeviceRef.current,(event as Event & { device: HidDevice }).device)) {
      // This event belongs to the selected device, not an outstanding chooser
      // for its replacement. Keep that request and its lock until it settles.
      disconnectedRef.current = true;
      const epoch = ++sessionEpochRef.current; setSessionEpoch(epoch); setHardwarePhase(null);
      setDisconnected(true); setMessage('设备已断开，重新连接后可继续调整设置。');
    } };
    hid.addEventListener('disconnect', handler); return () => hid.removeEventListener('disconnect', handler);
  }, []);
  const choose = useCallback((list: HidDevice[], index: number, identifyOnly = false) => {
    const info = snapshotDevice(list[index]);
    const sameDevice = !demo && list[index] === devices[selected];
    selectedDeviceRef.current = list[index]; disconnectedRef.current = false;
    const epoch = ++sessionEpochRef.current; setSessionEpoch(epoch); setHardwarePhase(identifyOnly ? null : 'usb-selected');
    setDevices(list); setSelected(index); setSnapshot(info); setDemo(false); setDisconnected(false); setMessage(''); setIdentificationOnly(identifyOnly);
    if (!identifyOnly) setPageDevices(entries => rememberPageDevice(entries, list, index));
    if (!sameDevice) { const nextId = crypto.randomUUID(); currentSubmission.current = nextId; setSubmissionId(nextId); setSupportMatch(null); }
  }, [demo, devices, selected]);
  async function connect(restore = false, target?: CatalogConnectTarget) {
    if (connectLock.current) return;
    setFromCatalog(!!target);
    // A cancelled catalog choice must not restart the previous device's
    // automatic read or present its controls as the requested product.
    const previousDevice = target ? selectedDeviceRef.current : null;
    // The previous device's host keeps its session, so returning to it never re-reads it.
    const keepPrevious = () => {
      if (!previousDevice || selectedDeviceRef.current !== null) return;
      selectedDeviceRef.current = previousDevice;
      const epoch = ++sessionEpochRef.current; setSessionEpoch(epoch);
      setCatalogSelectionUnresolved(false);
    };
    if (target) {
      selectedDeviceRef.current = null;
      const epoch = ++sessionEpochRef.current; setSessionEpoch(epoch); setHardwarePhase(null);
      setCatalogSelectionUnresolved(true);
    }
    const hid = getHid(); if (!hid || !window.isSecureContext) { setMessage(en ? 'Open this page in desktop Chrome or Edge, then connect a USB receiver or cable.' : '请在桌面 Chrome 或 Edge 中打开页面，再连接 USB 接收器或数据线。'); return; }
    connectLock.current = true;
    const version = ++requestVersion.current;
    setBusy(true); setMessage(target ? en ? `Select a receiver or cable connection for ${target.name}.` : `请选择 ${target.name} 对应的 USB 接收器或有线设备。` : '');
    try {
      const selection = target ? await requestCatalogDevices(hid, target) : { devices: restore ? await hid.getDevices() : await hid.requestDevice({ filters: [] }), identificationOnly: false };
      const list = restore ? selection.devices : prepareMouseChooserSelection(selection.devices);
      if (!restore) markSamePhysicalDevice(list);
      if (!current.current || version !== requestVersion.current) return;
      if (!list.length) { keepPrevious(); setMessage(restore ? '没有已授权的设备。点击「连接鼠标」选择设备。' : target ? en ? 'No device was selected. Your device details and catalog filters are unchanged.' : '未选择设备，当前设备资料和目录筛选已保留。' : '未选择设备。可以重新连接，或查看使用指南。'); return; }
      // A receiver exposes mouse/keyboard input interfaces before its vendor
      // configuration interface. Prefer a reviewed channel without sending IO.
      const preferred = list.findIndex(device => matchRuntimeAdapter(device) !== null);
      setKnownDevices(list.length); choose(list, preferred < 0 ? 0 : preferred, selection.identificationOnly);
      setCatalogSelectionUnresolved(false);
      if (target) setMessage(selection.identificationOnly
        ? en ? 'Device details loaded. This catalog entry has no USB IDs, so this connection only identifies the device. Use “Connect another device” to try its settings.' : '已读取设备资料。该目录条目没有 USB 编号，本次仅识别设备；如需尝试设置，请点击「连接其他设备」。'
        : preferred < 0
          ? en ? 'Device details loaded, but this interface has no available settings. Try its USB receiver or cable connection.' : '已读取设备资料，当前接口暂时无法使用设置。可以尝试 USB 接收器或有线连接。'
          : en ? 'Connected using the selected USB IDs. The device name and available settings come from actual device identification; a shared receiver may be paired with a different model.' : '已按所选 USB 编号连接。设备名称和可用设置以实际识别为准，共享接收器可能配对其他型号。');
    } catch (error) { if (current.current && version === requestVersion.current) keepPrevious(); if (current.current && version === requestVersion.current) setMessage(error instanceof CatalogDeviceMismatchError
      ? en ? 'The selected device does not match this product’s USB IDs. Your current device details are unchanged; return to the catalog to try again.' : '所选设备与该产品的 USB 编号不匹配。当前设备资料未改变，请返回目录重新选择。'
      : error instanceof Error && error.name === 'NotFoundError'
        ? target ? en ? 'Selection cancelled. Your device details and catalog filters are unchanged.' : '已取消选择，当前设备资料和目录筛选已保留。' : en ? 'Selection cancelled. Your device details are unchanged.' : '已取消选择，设备信息没有改变。'
        : error instanceof Error && ['NotAllowedError', 'SecurityError'].includes(error.name)
          ? en ? 'The browser did not allow device access. Check this site’s HID device permissions, then try again.' : '浏览器未允许访问设备。请检查本站的 HID 设备权限后重试。'
          : en ? 'Connection did not finish. Check the device connection and try again.' : '连接未完成，请检查设备连接后重试。'); }
    finally { if (current.current && version === requestVersion.current) { connectLock.current = false; setBusy(false); } }
  }
  useImperativeHandle(ref, () => ({ connectTarget: target => { void connect(false, target); } }));
  function explore() { requestVersion.current += 1; connectLock.current = false; selectedDeviceRef.current = null; disconnectedRef.current = false; const epoch = ++sessionEpochRef.current; setSessionEpoch(epoch); setHardwarePhase(null); currentSubmission.current = 'demo-local-preview'; setBusy(false); setFromCatalog(false); setIdentificationOnly(false); setCatalogSelectionUnresolved(false); setSupportMatch(null); setSnapshot(DEMO_DEVICE as DeviceSnapshot); setDevices([]); setDemo(true); setDisconnected(false); setMessage(''); setSubmissionId('demo-local-preview'); }
  function clear() { for (const host of activeDeviceHosts()) void releaseDeviceHost(host); setPageDevices([]); requestVersion.current += 1; connectLock.current = false; selectedDeviceRef.current = null; disconnectedRef.current = false; const epoch = ++sessionEpochRef.current; setSessionEpoch(epoch); setHardwarePhase(null); currentSubmission.current = ''; setBusy(false); setFromCatalog(false); setIdentificationOnly(false); setCatalogSelectionUnresolved(false); setSupportMatch(null); setSnapshot(null); setDevices([]); setDemo(false); setDisconnected(false); setMessage(''); }
  const device = devices[selected];
  const handleHardwareStatus = useCallback((phase: HardwareSessionPhase) => {
    if (!current.current || !acceptsHardwareStatus(sessionEpochRef.current, sessionEpoch, selectedDeviceRef.current, device, disconnectedRef.current)) return;
    setHardwarePhase(phase);
  }, [device, sessionEpoch]);
  const stateLabel = demo ? en ? 'Demo · browser only' : '演示 · 仅当前页面' : disconnected ? t('已断开') : snapshot && catalogSelectionUnresolved ? en ? 'Details retained' : '资料已保留' : snapshot && identificationOnly ? en ? 'Identified' : '已识别' : snapshot ? hardwareSessionPhaseLabel(hardwarePhase ?? 'usb-selected', locale) : t('未连接');
  const statusTone = disconnected || hardwarePhase === 'failed' ? 'failed' : hardwarePhase === 'unsupported' ? 'unsupported' : hardwarePhase === 'ready' ? 'connected' : '';

  const panelTitle = snapshot
    ? demo ? en ? 'Configuration demo' : '配置演示' : snapshot.productName || t('未命名设备')
    : en ? 'Mouse' : '鼠标';
  const panelActions = snapshot ? demo
    ? <button className="device-text-action" onClick={clear}><Unplug size={14}/>{t('退出演示')}</button>
    : <button className="device-text-action" onClick={() => connect()} disabled={busy || supported === false} aria-label={busy ? t('正在连接') : t('连接其他设备')}>{busy ? <LoaderCircle className="animate-spin" size={14}/> : <Usb size={14}/>}<span className="device-action-full">{busy ? t('正在连接') : t('连接其他设备')}</span><span className="device-action-short" aria-hidden="true">{busy ? en ? 'Connecting' : '连接中' : en ? 'Device' : '换设备'}</span></button>
    : undefined;

  const deviceTools = snapshot ? <DeviceResearch
        key={`research-${submissionId}`}
        active={active}
        demo={demo}
        snapshot={snapshot}
        device={device}
        devices={devices}
        selected={selected}
        disconnected={disconnected}
        submissionId={submissionId}
        sessionEpoch={sessionEpoch}
        onSelectDevice={index => { try { choose(devices, index, identificationOnly); } catch (error) { setMessage((error as Error).message); } }}
        onClear={clear}
        onSubmitted={onSubmitted}
        onSupportMatch={setSupportMatch}
      /> : null;

  return <PanelShell title={panelTitle} status={snapshot ? stateLabel : undefined} statusTone={statusTone} actions={<>{panelActions}<a className="device-text-action" href="/keyboard">{en ? 'Keyboard' : '键盘'}</a></>} onCatalogNavigate={() => onNavigate('catalog')}>
  <div className={`device-workspace ${snapshot ? 'device-workspace--configured' : 'device-workspace--quiet'}${demo ? ' device-workspace--demo' : ''}`}>
    {!snapshot ? <section className="device-connect" aria-label={t("连接鼠标")}>
      <div className="device-connect__actions">
        <Button className="connect-button" onClick={() => connect()} disabled={busy || supported === false}>{busy ? <LoaderCircle className="animate-spin"/> : <Usb/>}{busy ? t("正在连接") : t("连接鼠标")}</Button>
        {knownDevices > 0 && <button className="device-text-action" onClick={() => connect(true)} disabled={busy}><RotateCcw size={13}/>{t("恢复已授权设备")}</button>}
        <button className="device-text-action" onClick={explore}>{t("体验演示")}</button>
        <button className="device-text-action" onClick={() => onNavigate('guide')}>{t("连接帮助")}</button>
      </div>
      <p>{t("接入 USB 接收器或数据线，即可读取设备资料。")}</p>
    </section> : <section className="device-session">
      {!demo && pageDevices.length > 1 && <nav className="device-switcher" aria-label={en ? 'Devices on this page' : '本页设备'}>
        {pageDevices.map((entry, position) => {
          const entryDevice = entry.list[entry.index];
          const name = entryDevice.productName || t('未命名设备');
          const sameName = pageDevices.filter(other => (other.list[other.index].productName || t('未命名设备')) === name);
          const label = sameName.length > 1 ? `${name} #${sameName.indexOf(entry) + 1}` : name;
          const host = existingDeviceHost(entryDevice);
          // Same test as rememberPageDevice: the exact object, or a proven interface of the same device.
          const current = !!device && (entryDevice === device || sharesPhysicalDevice(entryDevice, device));
          const status = host ? hardwareSessionPhaseLabel(hostStatusPhase(host.getSnapshot(), true), locale) : t('未连接');
          return <button key={position} type="button" className="device-switcher__item" aria-current={current ? 'true' : undefined} disabled={current || busy} onClick={() => choose(entry.list, entry.index)}>
            <span className="device-switcher__name">{label}</span>
            <span className="device-switcher__status">{status}</span>
          </button>;
        })}
      </nav>}
      {!demo && catalogSelectionUnresolved && <p className="device-session__description">{en ? 'These are your previous device’s details. Select a device to resume reading its settings.' : '这里保留的是先前设备的资料。重新选择设备后再读取设置。'}</p>}
      {identificationOnly && <p className="device-session__description">{en ? 'Identification only: this catalog entry has no USB IDs. Use “Connect another device” to try the selected device’s settings.' : '本次仅识别设备：该目录条目没有 USB 编号。如需尝试当前设备的设置，请点击「连接其他设备」。'}</p>}
      {demo ? <MouseControls key={`controls-${submissionId}`} demo={true} connected={!disconnected} deviceName={snapshot.productName} deviceTools={deviceTools}/> : !catalogSelectionUnresolved && !identificationOnly && device ? <HardwareSession key={`hardware-${submissionId}-${sessionEpoch}-${selected}-${disconnected}`} device={device} snapshot={snapshot} connected={!disconnected} reportedSupport={supportMatch} onStatusChange={handleHardwareStatus} deviceTools={deviceTools} visible={active}/> : <details className="device-tools-only"><summary>{en ? 'Other settings' : '其他设置'}</summary>{deviceTools}</details>}

    </section>}
    {message && <div className="device-notice" role="status"><Info size={17}/><span>{t(message)}</span>{fromCatalog ? <button onClick={() => onNavigate('catalog')}>{en ? 'Back to catalog' : '返回设备目录'}<ArrowRight size={14}/></button> : <button onClick={() => onNavigate('guide')}>{t("连接帮助")}<ChevronRight size={14}/></button>}</div>}
    {supported === false && !snapshot && <div className="device-notice" role="status"><Info size={17}/><span>{t("连接设备需要桌面 Chrome / Edge。当前浏览器可以查看设备库或体验演示。")}</span></div>}
  </div>
  </PanelShell>;
});
