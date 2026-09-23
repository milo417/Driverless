"use client";
import { translate, useI18n } from "@/lib/i18n";
import { forwardRef, useImperativeHandle, useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { Usb, ArrowRight, Info, Unplug, LoaderCircle, ChevronRight, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MouseControls } from '@/components/mouse-controls';
import { HardwareSession, hardwareSessionPhaseLabel, type HardwareSessionPhase, type SupportMatch } from '@/components/hardware-session';
import { DeviceResearch, type DeviceResearchHandle } from '@/components/panel/device-research';
import { MouseShowcase } from '@/components/panel/mouse-showcase';
import { UnsupportedDevice } from '@/components/panel/unsupported-device';
import { getHid, snapshotDevice, matchRuntimeAdapter, prepareMouseChooserSelection, type HidApi, type HidDevice, type DeviceSnapshot } from '@/lib/hid';
import { hidDeviceIncludes } from '@/lib/protocols/hid-feature-group';
import { CatalogDeviceMismatchError, requestCatalogDevices, type CatalogConnectTarget } from '@/lib/catalog-connection';
import { mouseChooserFilters } from '@/lib/mouse-chooser';
import { DEMO_DEVICE } from '@/shared/device-schema.mjs';

const subscribeToEnvironment = () => () => {};
const readHidSupport = () => !!getHid() && window.isSecureContext;

export type DevicePanelHandle = { connectTarget: (target: CatalogConnectTarget) => void };
type DevicePanelProps = { initialDemo?: boolean; active: boolean; onSubmitted: () => void; onNavigate: (tab: 'catalog' | 'guide') => void };

export function acceptsHardwareStatus(currentEpoch: number, callbackEpoch: number, selectedDevice: HidDevice | null, callbackDevice: HidDevice | undefined, disconnected: boolean): boolean {
  return !disconnected && currentEpoch === callbackEpoch && selectedDevice === callbackDevice;
}

/**
 * What a connect click asks for: the chooser filtered to mice Driverless can
 * configure ('mice', the default) or every HID device ('all'), the devices
 * this site is already allowed to open (restore), or a catalog entry's USB IDs.
 */
type ConnectRequest = { chooser?: 'mice' | 'all'; restore?: boolean; target?: CatalogConnectTarget };
type Selection = { devices: HidDevice[]; identificationOnly: boolean };

/** Text in both languages. A panel notice with `showAll` offers the unfiltered chooser. */
type Localized = { zh: string; en: string };
type PanelNotice = Localized & { showAll?: boolean };
const text = (zh: string, en: string): Localized => ({ zh, en });

const LABELS = {
  showAll: text('显示所有 HID 设备', 'Show all HID devices'),
  chooserScope: text('列表只显示 Driverless 能设置的鼠标。', 'The list only shows mice Driverless can set up.'),
  reconnect: text('重新连接', 'Reconnect'),
  backToCatalog: text('返回设备目录', 'Back to catalog'),
  otherSettings: text('其他设置', 'Other settings'),
};

const NOTICES = {
  browserUnsupported: text('请在桌面 Chrome 或 Edge 中打开页面，再连接 USB 接收器或数据线。', 'Open this page in desktop Chrome or Edge, then connect a USB receiver or cable.'),
  noAuthorizedDevice: text('没有已授权的设备。点击「连接鼠标」选择设备。', 'No authorized devices found. Choose Connect mouse to select one.'),
  nothingSelected: text('未选择设备。可以重新连接，或查看使用指南。', 'No device selected. Try again or check the guide.'),
  mouseNotListed: { ...text('未选择设备。如果列表里没有你的鼠标，可以显示所有 HID 设备后再选择。', 'No device was selected. If your mouse was not in the list, show all HID devices and pick it there.'), showAll: true },
  catalogNothingSelected: text('未选择设备，当前设备资料和目录筛选已保留。', 'No device was selected. Your device details and catalog filters are unchanged.'),
  cancelled: text('已取消选择，设备信息没有改变。', 'Selection cancelled. Your device details are unchanged.'),
  catalogCancelled: text('已取消选择，当前设备资料和目录筛选已保留。', 'Selection cancelled. Your device details and catalog filters are unchanged.'),
  catalogMismatch: text('所选设备与该产品的 USB 编号不匹配。当前设备资料未改变，请返回目录重新选择。', 'The selected device does not match this product’s USB IDs. Your current device details are unchanged; return to the catalog to try again.'),
  accessDenied: text('浏览器未允许访问设备。请检查本站的 HID 设备权限后重试。', 'The browser did not allow device access. Check this site’s HID device permissions, then try again.'),
  connectFailed: text('连接未完成，请检查设备连接后重试。', 'Connection did not finish. Check the device connection and try again.'),
  catalogIdentifiedOnly: text('已读取设备资料。该目录条目没有 USB 编号，本次仅识别设备；如需尝试设置，请点击「连接其他设备」。', 'Device details loaded. This catalog entry has no USB IDs, so this connection only identifies the device. Use “Connect another device” to try its settings.'),
  catalogNoSettings: text('已读取设备资料，当前接口暂时无法使用设置。可以尝试 USB 接收器或有线连接。', 'Device details loaded, but this interface has no available settings. Try its USB receiver or cable connection.'),
  catalogConnected: text('已按所选 USB 编号连接。设备名称和可用设置以实际识别为准，共享接收器可能配对其他型号。', 'Connected using the selected USB IDs. The device name and available settings come from actual device identification; a shared receiver may be paired with a different model.'),
  disconnected: text('设备已断开，重新连接后可继续调整设置。', 'Device disconnected. Reconnect to continue adjusting settings.'),
} satisfies Record<string, PanelNotice>;

const catalogPrompt = (name: string) => text(`请选择 ${name} 对应的 USB 接收器或有线设备。`, `Select a receiver or cable connection for ${name}.`);

/**
 * Opens the browser chooser, or lists the devices this site may already open.
 * requestDevice() runs before the first await, so it stays inside the click's
 * user activation; never call this from an effect.
 */
async function requestSelection(hid: HidApi, { chooser = 'mice', restore = false, target }: ConnectRequest): Promise<Selection> {
  if (target) return withChooserGroups(await requestCatalogDevices(hid, target));
  if (restore) return { devices: await hid.getDevices(), identificationOnly: false };
  const filters = chooser === 'all' ? [] : mouseChooserFilters();
  return withChooserGroups({ devices: await hid.requestDevice({ filters }), identificationOnly: false });
}

/** Interfaces one chooser action returned together may form one device; a restored list never does. */
const withChooserGroups = (selection: Selection): Selection => ({ ...selection, devices: prepareMouseChooserSelection(selection.devices) });

function emptySelectionNotice({ chooser = 'mice', restore, target }: ConnectRequest): PanelNotice {
  if (restore) return NOTICES.noAuthorizedDevice;
  if (target) return NOTICES.catalogNothingSelected;
  return chooser === 'mice' ? NOTICES.mouseNotListed : NOTICES.nothingSelected;
}

function connectErrorNotice(error: unknown, { chooser = 'mice', target }: ConnectRequest): PanelNotice {
  if (error instanceof CatalogDeviceMismatchError) return NOTICES.catalogMismatch;
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotFoundError') return target ? NOTICES.catalogCancelled : chooser === 'mice' ? NOTICES.mouseNotListed : NOTICES.cancelled;
  if (name === 'NotAllowedError' || name === 'SecurityError') return NOTICES.accessDenied;
  return NOTICES.connectFailed;
}

function catalogResultNotice(identificationOnly: boolean, hasSettings: boolean): PanelNotice {
  if (identificationOnly) return NOTICES.catalogIdentifiedOnly;
  return hasSettings ? NOTICES.catalogConnected : NOTICES.catalogNoSettings;
}

export const DevicePanel = forwardRef<DevicePanelHandle, DevicePanelProps>(function DevicePanel({ active, onSubmitted, onNavigate, initialDemo = false }, ref) {
  const { t, locale } = useI18n();
  const en = locale === 'en';
  const say = (value: Localized) => en ? value.en : value.zh;
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(initialDemo ? DEMO_DEVICE as DeviceSnapshot : null);
  const [devices, setDevices] = useState<HidDevice[]>([]);
  const [selected, setSelected] = useState(0);
  const [demo, setDemo] = useState(initialDemo);
  const supported = useSyncExternalStore(subscribeToEnvironment, readHidSupport, () => null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<PanelNotice | null>(null);
  const [fromCatalog, setFromCatalog] = useState(false);
  const [identificationOnly, setIdentificationOnly] = useState(false);
  const [catalogSelectionUnresolved, setCatalogSelectionUnresolved] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [submissionId, setSubmissionId] = useState(initialDemo ? 'demo-local-preview' : '');
  const [sharedSubmission, setSharedSubmission] = useState('');
  const [knownDevices, setKnownDevices] = useState(0);
  const [supportMatch, setSupportMatch] = useState<SupportMatch | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [hardwarePhase, setHardwarePhase] = useState<HardwareSessionPhase | null>(null);
  const research = useRef<DeviceResearchHandle>(null);
  const requestVersion = useRef(0);
  const mounted = useRef(true);
  const connectLock = useRef(false);
  const sessionEpochRef = useRef(0);
  const selectedDeviceRef = useRef<HidDevice | null>(null);
  const disconnectedRef = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; requestVersion.current += 1; };
  }, []);
  useEffect(() => {
    if (!active || !supported) return;
    let current = true;
    getHid()?.getDevices().then(list => { if (current) setKnownDevices(list.length); }).catch(() => {});
    return () => { current = false; };
  }, [active, supported]);
  useEffect(() => {
    const hid = getHid(); if (!hid) return;
    const handler = (event: Event) => {
      if (!hidDeviceIncludes(selectedDeviceRef.current, (event as Event & { device: HidDevice }).device)) return;
      // The session stays mounted and generation-stable: it owns the notice
      // about a write the unplug interrupted, and disconnectedRef already
      // stops its later status callbacks.
      requestVersion.current += 1;
      connectLock.current = false;
      disconnectedRef.current = true;
      setHardwarePhase(null);
      setBusy(false);
      setDisconnected(true);
      setNotice(NOTICES.disconnected);
    };
    hid.addEventListener('disconnect', handler); return () => hid.removeEventListener('disconnect', handler);
  }, []);

  /** Starts a new session generation; callbacks from earlier sessions are ignored from now on. */
  function startSessionEpoch(phase: HardwareSessionPhase | null) {
    const epoch = ++sessionEpochRef.current;
    setSessionEpoch(epoch);
    setHardwarePhase(phase);
  }

  /** Shows one interface of a chooser result and starts its session. Throws for a descriptor it cannot report. */
  function choose(list: HidDevice[], index: number, identifyOnly = false) {
    const info = snapshotDevice(list[index]);
    const sameDevice = !demo && list[index] === devices[selected];
    selectedDeviceRef.current = list[index];
    disconnectedRef.current = false;
    startSessionEpoch(identifyOnly ? null : 'usb-selected');
    setDevices(list);
    setSelected(index);
    setSnapshot(info);
    setDemo(false);
    setDisconnected(false);
    setNotice(null);
    setIdentificationOnly(identifyOnly);
    if (!sameDevice) { setSubmissionId(crypto.randomUUID()); setSupportMatch(null); }
  }

  /** Switches to another interface of the current selection. */
  function selectInterface(index: number) {
    try { choose(devices, index, identificationOnly); }
    catch (error) { const message = (error as Error).message; setNotice({ zh: message, en: translate(message, 'en') }); }
  }

  /** A catalog connect replaces the shown device: a cancelled choice must not restart its read or present its controls as the requested product. */
  function detachForCatalog() {
    selectedDeviceRef.current = null;
    startSessionEpoch(null);
    setCatalogSelectionUnresolved(true);
  }

  /** Shows the interface a driver can read, or else the first one. */
  function showSelection(selection: Selection, target?: CatalogConnectTarget) {
    // A receiver exposes mouse/keyboard input interfaces before its vendor
    // configuration interface. Prefer a reviewed channel without sending IO.
    const preferred = selection.devices.findIndex(device => matchRuntimeAdapter(device) !== null);
    setKnownDevices(selection.devices.length);
    choose(selection.devices, Math.max(preferred, 0), selection.identificationOnly);
    setCatalogSelectionUnresolved(false);
    if (target) setNotice(catalogResultNotice(selection.identificationOnly, preferred >= 0));
  }

  const isCurrentRequest = (version: number) => mounted.current && version === requestVersion.current;

  async function connect(request: ConnectRequest = {}) {
    if (connectLock.current) return;
    const { target } = request;
    setFromCatalog(!!target);
    if (target) detachForCatalog();
    const hid = getHid();
    if (!hid || !window.isSecureContext) { setNotice(NOTICES.browserUnsupported); return; }
    connectLock.current = true;
    const version = ++requestVersion.current;
    setBusy(true);
    setNotice(target ? catalogPrompt(target.name) : null);
    try {
      const selection = await requestSelection(hid, request);
      if (!isCurrentRequest(version)) return;
      if (selection.devices.length) showSelection(selection, target);
      else setNotice(emptySelectionNotice(request));
    } catch (error) {
      if (isCurrentRequest(version)) setNotice(connectErrorNotice(error, request));
    } finally {
      if (isCurrentRequest(version)) { connectLock.current = false; setBusy(false); }
    }
  }
  useImperativeHandle(ref, () => ({ connectTarget: target => { void connect({ target }); } }));

  /** Drops the selected device and any connect in progress, then shows `next`. */
  function resetPanel(next: { snapshot: DeviceSnapshot | null; demo: boolean }) {
    requestVersion.current += 1;
    connectLock.current = false;
    selectedDeviceRef.current = null;
    disconnectedRef.current = false;
    startSessionEpoch(null);
    setBusy(false);
    setFromCatalog(false);
    setIdentificationOnly(false);
    setCatalogSelectionUnresolved(false);
    setSupportMatch(null);
    setSnapshot(next.snapshot);
    setDevices([]);
    setDemo(next.demo);
    setDisconnected(false);
    setNotice(null);
  }
  function explore() { resetPanel({ snapshot: DEMO_DEVICE as DeviceSnapshot, demo: true }); setSubmissionId('demo-local-preview'); }
  function clear() { resetPanel({ snapshot: null, demo: false }); }

  const device = devices[selected];
  const handleHardwareStatus = useCallback((phase: HardwareSessionPhase) => {
    if (!mounted.current || !acceptsHardwareStatus(sessionEpochRef.current, sessionEpoch, selectedDeviceRef.current, device, disconnectedRef.current)) return;
    setHardwarePhase(phase);
  }, [device, sessionEpoch]);

  function statusLabel() {
    if (demo) return en ? 'Demo · browser only' : '演示 · 仅当前页面';
    if (disconnected) return t('已断开');
    if (!snapshot) return t('未连接');
    if (catalogSelectionUnresolved) return en ? 'Details retained' : '资料已保留';
    if (identificationOnly) return en ? 'Identified' : '已识别';
    return hardwareSessionPhaseLabel(hardwarePhase ?? 'usb-selected', locale);
  }
  const statusTone = disconnected || hardwarePhase === 'failed' ? 'failed' : hardwarePhase === 'unsupported' ? 'unsupported' : hardwarePhase === 'ready' ? 'connected' : '';

  const panelTitle = snapshot
    ? demo ? en ? 'Configuration demo' : '配置演示' : snapshot.productName || t('未命名设备')
    : en ? 'Mouse' : '鼠标';
  const connectAgainLabel = busy ? t('正在连接') : disconnected ? say(LABELS.reconnect) : t('连接其他设备');
  const panelActions = !snapshot ? undefined : demo
    ? <button className="device-text-action" onClick={clear}><Unplug size={14}/>{t('退出演示')}</button>
    : <button className="device-text-action" onClick={() => connect()} disabled={busy || supported === false}>{busy ? <LoaderCircle className="animate-spin" size={14}/> : <Usb size={14}/>}{connectAgainLabel}</button>;

  const deviceTools = snapshot ? <DeviceResearch
        ref={research}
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
        onSelectDevice={selectInterface}
        onClear={clear}
        onSubmitted={() => { setSharedSubmission(submissionId); onSubmitted(); }}
        onSupportMatch={setSupportMatch}
      /> : null;

  // Shown by the session only when no driver matches the selected interface.
  const unsupportedResult = snapshot && !demo ? <UnsupportedDevice
      snapshot={snapshot}
      interfaceIndex={selected}
      interfaceCount={devices.length}
      support={supportMatch}
      shared={sharedSubmission === submissionId}
      onShare={() => research.current?.openReport()}
      onTryAnotherInterface={() => selectInterface((selected + 1) % devices.length)}
      onBrowseSupported={() => onNavigate('catalog')}
    /> : undefined;

  const readsSettings = !catalogSelectionUnresolved && !identificationOnly && !!device && active;
  const sessionBody = !snapshot ? null
    : demo ? <MouseControls key={`controls-${submissionId}`} demo={true} connected={!disconnected} deviceName={snapshot.productName} deviceTools={deviceTools}/>
    // Not keyed on `disconnected`: an unplug must not remount the session and lose its notice.
    : readsSettings ? <HardwareSession key={`hardware-${submissionId}-${sessionEpoch}-${selected}`}
        device={device}
        snapshot={snapshot}
        connected={!disconnected}
        reportedSupport={supportMatch}
        onStatusChange={handleHardwareStatus}
        deviceTools={deviceTools}
        unsupported={unsupportedResult}
      />
    : <details className="device-tools-only"><summary>{say(LABELS.otherSettings)}</summary>{deviceTools}</details>;

  const welcome = <section className="device-welcome" aria-labelledby="connect-title">
    <div className="device-welcome__copy">
      <h2 id="connect-title">{t("连接你的鼠标")}</h2>
      <p>{t("接入 USB 接收器或数据线，即可读取设备资料。")}</p>
      <Button className="connect-button" onClick={() => connect()} disabled={busy || supported === false}>{busy ? <LoaderCircle className="animate-spin"/> : <Usb/>}{busy ? t("正在连接") : t("连接鼠标")}<ArrowRight/></Button>
      {supported !== false && <div className="device-welcome__chooser">
        <span>{say(LABELS.chooserScope)}</span>
        <button type="button" className="device-text-action" onClick={() => connect({ chooser: 'all' })} disabled={busy}>{say(LABELS.showAll)}</button>
      </div>}
      <button className="device-text-action device-demo" onClick={explore}>{t("体验演示")}<ArrowRight size={13}/></button>
    </div>
    <MouseShowcase/>
    <div className="device-welcome__help">
      <button onClick={() => onNavigate('guide')}>{t("连接遇到问题？")}</button>
      {knownDevices > 0 && <button onClick={() => connect({ restore: true })} disabled={busy}><RotateCcw size={13}/>{t("恢复已授权设备")}</button>}
    </div>
  </section>;

  const session = snapshot && <section className="device-session">
    <header className="device-session-header"><h2>{panelTitle}</h2><div className="device-session__status"><span className={`connection-status ${statusTone}`} role="status">{statusLabel()}</span>{panelActions}</div></header>
    {!demo && catalogSelectionUnresolved && <p className="device-session__description">{en ? 'These are your previous device’s details. Select a device to resume reading its settings.' : '这里保留的是先前设备的资料。重新选择设备后再读取设置。'}</p>}
    {identificationOnly && <p className="device-session__description">{en ? 'Identification only: this catalog entry has no USB IDs. Use “Connect another device” to try the selected device’s settings.' : '本次仅识别设备：该目录条目没有 USB 编号。如需尝试当前设备的设置，请点击「连接其他设备」。'}</p>}
    {sessionBody}
  </section>;

  const noticeAction = notice?.showAll
    ? <button onClick={() => connect({ chooser: 'all' })} disabled={busy}>{say(LABELS.showAll)}<ChevronRight size={14}/></button>
    : fromCatalog
      ? <button onClick={() => onNavigate('catalog')}>{say(LABELS.backToCatalog)}<ArrowRight size={14}/></button>
      : <button onClick={() => onNavigate('guide')}>{t("连接帮助")}<ChevronRight size={14}/></button>;

  return <div className={`device-workspace ${snapshot ? 'device-workspace--configured' : 'device-workspace--quiet'}${demo ? ' device-workspace--demo' : ''}`}>
    {session || welcome}
    {notice && <div className="device-notice" role="status"><Info size={17}/><span>{say(notice)}</span>{noticeAction}</div>}
    {supported === false && !snapshot && <div className="device-notice" role="status"><Info size={17}/><span>{t("连接设备需要桌面 Chrome / Edge。当前浏览器可以查看设备库或体验演示。")}</span></div>}
  </div>;
});
