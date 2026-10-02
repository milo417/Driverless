'use client';
import { translate, useI18n } from '@/lib/i18n';
import {
  forwardRef,
  useImperativeHandle,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode
} from 'react';
import { Usb, ArrowRight, Info, Unplug, LoaderCircle, ChevronRight, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MouseControls } from '@/components/mouse-controls';
import {
  HardwareSession,
  hardwareSessionPhaseLabel,
  type HardwareSessionPhase,
  type SupportMatch
} from '@/components/hardware-session';
import { DeviceResearch, type DeviceResearchHandle } from '@/components/panel/device-research';
import { DeviceResult } from '@/components/panel/device-result';
import { ConnectSteps } from '@/components/panel/connect-steps';
import { MouseShowcase } from '@/components/panel/mouse-showcase';
import {
  getHid,
  snapshotDevice,
  matchRuntimeAdapter,
  prepareMouseChooserSelection,
  type HidApi,
  type HidDevice,
  type DeviceSnapshot
} from '@/lib/hid';
import { hidDeviceIncludes } from '@/lib/protocols/hid-feature-group';
import { requestCatalogDevices, type CatalogConnectTarget } from '@/lib/catalog-connection';
import { MOUSE_CHOOSER_FILTERS } from '@/lib/chooser-filters';
import {
  CATALOG_MATCH_NOTICE,
  NO_WEBHID_NOTICE,
  chooserErrorNotice,
  connectSteps,
  emptyChoiceNotice,
  type ChooserMode,
  type ConnectStepId,
  type PanelNotice
} from '@/lib/connect-flow';
import { DEMO_DEVICE, hex } from '@/shared/device-schema.mjs';

const subscribeToEnvironment = () => () => {};
const readHidSupport = () => !!getHid() && window.isSecureContext;
const DEMO_SUBMISSION = 'demo-local-preview';

export type DevicePanelHandle = { connectTarget: (target: CatalogConnectTarget) => void };
type DevicePanelProps = {
  initialDemo?: boolean;
  active: boolean;
  onSubmitted: () => void;
  onNavigate: (tab: 'catalog' | 'guide') => void;
};
type Chosen = { devices: HidDevice[]; identificationOnly: boolean };

export function acceptsHardwareStatus(
  currentEpoch: number,
  callbackEpoch: number,
  selectedDevice: HidDevice | null,
  callbackDevice: HidDevice | undefined,
  disconnected: boolean
): boolean {
  return !disconnected && currentEpoch === callbackEpoch && selectedDevice === callbackDevice;
}

/**
 * Opens the chooser for `mode` and returns what the user picked. requestDevice
 * runs before the first await, so the click's user activation still holds.
 * Never call this from an effect.
 */
async function chooseDevices(hid: HidApi, mode: ChooserMode, target?: CatalogConnectTarget): Promise<Chosen> {
  if (mode === 'restore') return { devices: await hid.getDevices(), identificationOnly: false };
  const selection =
    mode === 'catalog' && target
      ? await requestCatalogDevices(hid, target)
      : {
          devices: await hid.requestDevice({ filters: mode === 'all' ? [] : [...MOUSE_CHOOSER_FILTERS] }),
          identificationOnly: false
        };
  return { ...selection, devices: prepareMouseChooserSelection(selection.devices) };
}

export const DevicePanel = forwardRef<DevicePanelHandle, DevicePanelProps>(function DevicePanel(
  { active, onSubmitted, onNavigate, initialDemo = false },
  ref
) {
  const { t, locale } = useI18n();
  const l = useCallback((zh: string, en: string) => (locale === 'en' ? en : zh), [locale]);
  const [snapshot, setSnapshot] = useState<DeviceSnapshot | null>(
    initialDemo ? (DEMO_DEVICE as DeviceSnapshot) : null
  );
  const [devices, setDevices] = useState<HidDevice[]>([]);
  const [selected, setSelected] = useState(0);
  const [demo, setDemo] = useState(initialDemo);
  const supported = useSyncExternalStore(
    subscribeToEnvironment,
    demo ? () => false : readHidSupport,
    () => null
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<PanelNotice | null>(null);
  const [identificationOnly, setIdentificationOnly] = useState(false);
  const [catalogSelectionUnresolved, setCatalogSelectionUnresolved] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [submissionId, setSubmissionId] = useState(initialDemo ? DEMO_SUBMISSION : '');
  const [sharedSubmission, setSharedSubmission] = useState('');
  const [knownDevices, setKnownDevices] = useState(0);
  const [supportMatch, setSupportMatch] = useState<SupportMatch | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [hardwarePhase, setHardwarePhase] = useState<HardwareSessionPhase | null>(null);
  const requestVersion = useRef(0);
  const current = useRef(true);
  const connectLock = useRef(false);
  const sessionEpochRef = useRef(0);
  const selectedDeviceRef = useRef<HidDevice | null>(null);
  const disconnectedRef = useRef(false);
  const research = useRef<DeviceResearchHandle>(null);
  const sessionTitle = useRef<HTMLHeadingElement>(null);
  const focusNewDevice = useRef(false);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
      requestVersion.current += 1;
    };
  }, []);
  useEffect(() => {
    if (demo || !active || !supported) return;
    let current = true;
    getHid()
      ?.getDevices()
      .then(list => {
        if (current) setKnownDevices(list.length);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [active, supported, demo]);
  useEffect(() => {
    if (demo) return;
    const hid = getHid();
    if (!hid) return;
    // The session stays mounted: it knows whether a write was in flight and
    // says so. An open chooser keeps going, since the user may be replugging.
    const markDisconnected = (event: Event) => {
      if (!hidDeviceIncludes(selectedDeviceRef.current, (event as Event & { device: HidDevice }).device))
        return;
      disconnectedRef.current = true;
      setHardwarePhase(null);
      setDisconnected(true);
    };
    hid.addEventListener('disconnect', markDisconnected);
    return () => hid.removeEventListener('disconnect', markDisconnected);
  }, [demo]);
  // The button that led here (Connect mouse, Show all HID devices, Read
  // settings) is usually gone once a device is on screen, and focus would fall
  // back to the page. Keyboard and screen-reader users continue from the result
  // card's heading, or from the device name above its settings.
  useEffect(() => {
    if (!focusNewDevice.current) return;
    focusNewDevice.current = false;
    (document.getElementById('device-result-title') ?? sessionTitle.current)?.focus();
  });

  /** A new epoch makes every status report from the previous session stale. */
  const startEpoch = useCallback((phase: HardwareSessionPhase | null) => {
    const epoch = ++sessionEpochRef.current;
    setSessionEpoch(epoch);
    setHardwarePhase(phase);
  }, []);

  /** Shows interface `index` of a chooser result and starts recognizing it. */
  const choose = useCallback(
    (list: HidDevice[], index: number, identifyOnly = false) => {
      const chosen = list[index];
      const info = snapshotDevice(chosen);
      const sameDevice = !demo && chosen === devices[selected];
      selectedDeviceRef.current = chosen;
      disconnectedRef.current = false;
      startEpoch(identifyOnly ? null : matchRuntimeAdapter(chosen) ? 'usb-selected' : 'unsupported');
      setDevices(list);
      setSelected(index);
      setSnapshot(info);
      setDemo(false);
      setDisconnected(false);
      setNotice(null);
      setIdentificationOnly(identifyOnly);
      if (!sameDevice) {
        setSubmissionId(crypto.randomUUID());
        setSupportMatch(null);
      }
    },
    [demo, devices, selected, startEpoch]
  );

  /**
   * A catalog choice replaces the device only once the user picks one. Until
   * then the previous details stay, but a cancelled choice must not restart
   * that device's automatic read or present its controls as the requested product.
   */
  function retainDetailsForCatalogChoice() {
    selectedDeviceRef.current = null;
    startEpoch(null);
    setCatalogSelectionUnresolved(true);
  }

  /** Chooses an interface, or says why its descriptor cannot be shown. */
  function showInterface(list: HidDevice[], index: number, identifyOnly: boolean): boolean {
    try {
      choose(list, index, identifyOnly);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNotice({ zh: message, en: translate(message, 'en'), action: 'guide' });
      return false;
    }
  }

  /** Puts the chooser's result on screen, preferring the interface a driver takes. */
  function showChosen({ devices: list, identificationOnly: identifyOnly }: Chosen, mode: ChooserMode) {
    if (!list.length) {
      setNotice(emptyChoiceNotice(mode, !!snapshot && !demo));
      return;
    }
    // A receiver exposes mouse/keyboard input interfaces before its vendor
    // configuration interface. Prefer a reviewed channel without sending IO.
    const preferred = list.findIndex(device => matchRuntimeAdapter(device) !== null);
    setKnownDevices(list.length);
    if (!showInterface(list, preferred < 0 ? 0 : preferred, identifyOnly)) return;
    setCatalogSelectionUnresolved(false);
    focusNewDevice.current = true;
    // An unrecognized or identify-only device ends in the result card, which explains itself.
    if (mode === 'catalog' && preferred >= 0 && !identifyOnly) setNotice(CATALOG_MATCH_NOTICE);
  }

  async function connect(mode: ChooserMode = 'supported', target?: CatalogConnectTarget) {
    if (demo || connectLock.current) return;
    const hid = getHid();
    if (!hid || !window.isSecureContext) {
      setNotice(NO_WEBHID_NOTICE);
      return;
    }
    if (target) retainDetailsForCatalogChoice();
    connectLock.current = true;
    const version = ++requestVersion.current;
    setBusy(true);
    setNotice(
      target
        ? {
            zh: `请选择 ${target.name} 对应的 USB 接收器或有线设备。`,
            en: `Select a receiver or cable connection for ${target.name}.`,
            action: 'catalog'
          }
        : null
    );
    const stillWanted = () => current.current && version === requestVersion.current;
    try {
      const chosen = await chooseDevices(hid, mode, target);
      if (stillWanted()) showChosen(chosen, mode);
    } catch (error) {
      if (stillWanted()) setNotice(chooserErrorNotice(error, mode, !!snapshot && !demo));
    } finally {
      if (stillWanted()) {
        connectLock.current = false;
        setBusy(false);
      }
    }
  }
  useImperativeHandle(ref, () => ({
    connectTarget: target => {
      void connect('catalog', target);
    }
  }));

  /** Forgets the current device and anything still waiting on it. */
  function detachDevice() {
    requestVersion.current += 1;
    connectLock.current = false;
    selectedDeviceRef.current = null;
    disconnectedRef.current = false;
    startEpoch(null);
    setBusy(false);
    setIdentificationOnly(false);
    setCatalogSelectionUnresolved(false);
    setSupportMatch(null);
    setDevices([]);
    setDisconnected(false);
    setNotice(null);
  }
  function explore() {
    detachDevice();
    setSnapshot(DEMO_DEVICE as DeviceSnapshot);
    setDemo(true);
    setSubmissionId(DEMO_SUBMISSION);
  }
  function clear() {
    detachDevice();
    setSnapshot(null);
    setDemo(false);
    setSubmissionId('');
  }
  /** Switches to another interface the chooser returned for the same device. */
  function selectInterface(index: number) {
    showInterface(devices, index, identificationOnly);
  }
  /** An identify-only catalog choice has a driver: read its settings now. */
  function readSettings() {
    focusNewDevice.current = showInterface(devices, selected, false);
  }

  const device = devices[selected];
  const adapter = useMemo(() => (device && !demo ? matchRuntimeAdapter(device) : null), [device, demo]);
  const handleHardwareStatus = useCallback(
    (phase: HardwareSessionPhase) => {
      if (
        !current.current ||
        !acceptsHardwareStatus(
          sessionEpochRef.current,
          sessionEpoch,
          selectedDeviceRef.current,
          device,
          disconnectedRef.current
        )
      )
        return;
      setHardwarePhase(phase);
    },
    [device, sessionEpoch]
  );

  const steps = connectSteps({
    choosing: busy && catalogSelectionUnresolved,
    chosen: !!device && !demo,
    retained: catalogSelectionUnresolved,
    recognized: !!adapter,
    identificationOnly,
    disconnected,
    settings:
      hardwarePhase === 'ready' || hardwarePhase === 'failed' || hardwarePhase === 'closed'
        ? hardwarePhase
        : 'working'
  });
  const stage: ConnectStepId = steps[2].id;
  const statusText = disconnected
    ? t('已断开')
    : catalogSelectionUnresolved
      ? busy
        ? l('请在浏览器窗口中选择', 'Pick a device in the browser window')
        : l('资料已保留', 'Details retained')
      : identificationOnly
        ? l('已识别', 'Identified')
        : hardwarePhase
          ? hardwareSessionPhaseLabel(hardwarePhase, locale)
          : hardwareSessionPhaseLabel(adapter ? 'usb-selected' : 'unsupported', locale);
  const statusTone =
    disconnected || hardwarePhase === 'failed'
      ? 'failed'
      : stage === 'result'
        ? adapter
          ? ''
          : 'unsupported'
        : hardwarePhase === 'ready'
          ? 'connected'
          : '';
  const working =
    !disconnected &&
    (catalogSelectionUnresolved ? busy : stage === 'settings' && steps[2].state === 'active');

  const deviceTools =
    snapshot && !demo ? (
      <DeviceResearch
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
        onSubmitted={() => {
          setSharedSubmission(submissionId);
          onSubmitted();
        }}
        onSupportMatch={setSupportMatch}
      />
    ) : null;

  const noticeView = notice && (
    <div className="device-notice" role="status">
      <Info size={17} />
      <span>{l(notice.zh, notice.en)}</span>
      {notice.action === 'show-all' ? (
        <button onClick={() => connect('all')} disabled={busy}>
          {l('显示全部 HID 设备', 'Show all HID devices')}
          <ChevronRight size={14} />
        </button>
      ) : notice.action === 'catalog' ? (
        <button onClick={() => onNavigate('catalog')}>
          {l('返回设备目录', 'Back to catalog')}
          <ArrowRight size={14} />
        </button>
      ) : (
        <button onClick={() => onNavigate('guide')}>
          {t('连接帮助')}
          <ChevronRight size={14} />
        </button>
      )}
    </div>
  );

  // Step 1, before any device: what is about to happen, and the two ways to choose.
  if (!snapshot)
    return (
      <div className="device-workspace device-workspace--quiet">
        <section className="device-welcome" aria-labelledby="connect-title">
          <div className="device-welcome__copy">
            <h2 id="connect-title">{t('连接你的鼠标')}</h2>
            <p>{t('接入 USB 接收器或数据线，即可读取设备资料。')}</p>
            {/* Without WebHID there is no chooser to describe; the notice below says what to use instead. */}
            {supported !== false && (
              <ConnectSteps
                layout="intro"
                busy={busy}
                steps={steps}
                details={{
                  choose: busy
                    ? l('请在浏览器窗口中选择你的鼠标', 'Pick your mouse in the browser window')
                    : l(
                        '浏览器只列出 Driverless 能设置的设备',
                        'The browser lists only devices Driverless can configure'
                      ),
                  recognize: l(
                    '只读取设备资料，不写入任何内容',
                    'Driverless reads its details and writes nothing'
                  ),
                  settings: l(
                    '暂不支持的设备会显示已知信息',
                    'Unsupported devices show what is known about them'
                  )
                }}
              />
            )}
            <Button
              className="connect-button"
              onClick={() => connect()}
              disabled={busy || supported !== true}
            >
              {busy ? <LoaderCircle className="animate-spin" /> : <Usb />}
              {busy ? t('正在连接') : t('连接鼠标')}
              <ArrowRight />
            </Button>
            {supported === false ? (
              <div className="device-notice" role="status">
                <Info size={17} />
                <span>{t('连接设备需要桌面 Chrome / Edge。当前浏览器可以查看设备库或体验演示。')}</span>
              </div>
            ) : (
              notice?.action !== 'show-all' && (
                <p className="device-welcome__all">
                  {l('列表里没有你的鼠标？', 'Mouse not in the list?')}
                  <button type="button" onClick={() => connect('all')} disabled={busy || supported !== true}>
                    {l('显示全部 HID 设备', 'Show all HID devices')}
                  </button>
                </p>
              )
            )}
            {noticeView}
            <button className="device-text-action device-demo" onClick={explore}>
              {t('体验演示')}
              <ArrowRight size={13} />
            </button>
          </div>
          <MouseShowcase />
          <div className="device-welcome__help">
            <button onClick={() => onNavigate('guide')}>{t('连接遇到问题？')}</button>
            {knownDevices > 0 && (
              <button onClick={() => connect('restore')} disabled={busy}>
                <RotateCcw size={13} />
                {t('恢复已授权设备')}
              </button>
            )}
          </div>
        </section>
      </div>
    );

  const title = demo ? l('配置演示', 'Configuration demo') : snapshot.productName || t('未命名设备');
  const headerAction = demo ? (
    <button className="device-text-action" onClick={clear}>
      <Unplug size={14} />
      {t('退出演示')}
    </button>
  ) : (
    <button
      className="device-text-action"
      onClick={() => connect()}
      disabled={busy || supported === false}
      aria-label={busy ? t('正在连接') : t('连接其他设备')}
    >
      {busy ? <LoaderCircle className="animate-spin" size={14} /> : <Usb size={14} />}
      <span className="device-action-full">{busy ? t('正在连接') : t('连接其他设备')}</span>
      <span className="device-action-short" aria-hidden="true">
        {busy ? l('连接中', 'Connecting') : l('换设备', 'Change device')}
      </span>
    </button>
  );

  // Step 3: the settings when a driver took the device, otherwise the result card.
  let body: ReactNode;
  if (demo) body = <MouseControls key={`controls-${submissionId}`} />;
  else if (catalogSelectionUnresolved)
    body = (
      <>
        <p className="device-session__description">
          {l(
            '这里保留的是先前设备的资料。重新选择设备后再读取设置。',
            'These are your previous device’s details. Select a device to resume reading its settings.'
          )}
        </p>
        <details className="device-tools-only">
          <summary>{l('其他设置', 'Other settings')}</summary>
          {deviceTools}
        </details>
      </>
    );
  else if (stage === 'result')
    body = (
      <DeviceResult
        snapshot={snapshot}
        devices={devices}
        selected={selected}
        recognized={adapter}
        identificationOnly={identificationOnly}
        disconnected={disconnected}
        shared={sharedSubmission === submissionId}
        onSelectInterface={selectInterface}
        onShare={() => research.current?.openReport()}
        onReadSettings={readSettings}
        onBrowseCatalog={() => onNavigate('catalog')}
        onReconnect={() => connect()}
      >
        {deviceTools}
      </DeviceResult>
    );
  // Not keyed on `disconnected`: after an unplug the session stays mounted and says whether a write was cut off.
  else
    body =
      adapter && active ? (
        <HardwareSession
          key={`hardware-${submissionId}-${sessionEpoch}-${selected}`}
          device={device}
          adapter={adapter}
          snapshot={snapshot}
          connected={!disconnected}
          reportedSupport={supportMatch}
          onStatusChange={handleHardwareStatus}
          onReconnect={() => connect()}
          deviceTools={deviceTools}
        />
      ) : (
        <details className="device-tools-only">
          <summary>{l('其他设置', 'Other settings')}</summary>
          {deviceTools}
        </details>
      );

  const usbLabel = device && `USB ${hex(device.vendorId)}:${hex(device.productId)}`;
  const interfaceLabel =
    devices.length > 1
      ? l(` · 接口 ${selected + 1}/${devices.length}`, ` · interface ${selected + 1} of ${devices.length}`)
      : '';
  return (
    <div className={`device-workspace device-workspace--configured${demo ? ' device-workspace--demo' : ''}`}>
      <section className="device-session" data-stage={demo ? 'demo' : stage}>
        <header className="device-session-header">
          <h2 ref={sessionTitle} tabIndex={-1}>
            {title}
          </h2>
          <div className="device-session__status">
            {demo && (
              <span className="connection-status" role="status">
                {l('演示 · 仅当前页面', 'Demo · browser only')}
              </span>
            )}
            {headerAction}
          </div>
        </header>
        {!demo && (
          <ConnectSteps
            layout="row"
            steps={steps}
            busy={working}
            live={{ text: statusText, tone: statusTone }}
            details={{
              choose: usbLabel ? usbLabel + interfaceLabel : undefined,
              recognize: adapter ? adapter.model : l('没有对应的驱动', 'No driver for this interface')
            }}
          />
        )}
        {body}
      </section>
      {noticeView}
    </div>
  );
});
