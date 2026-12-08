"use client";

/* eslint-disable @next/next/no-img-element, @next/next/no-html-link-for-pages -- Shared with the standalone browser entry. */
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, ChevronLeft, MousePointer2, Usb } from 'lucide-react';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { getHid, snapshotDevice, type HidDevice } from '@/lib/hid-browser';
import type { RuntimeAdapterMatch } from '@/lib/protocols/runtime';
import { hidDeviceIncludes } from '@/lib/protocols/hid-feature-group';
import { existingDeviceHost, markSamePhysicalDevice, notifyDeviceUnplugged, releaseDeviceHost, subscribeDeviceHosts, writesInFlight } from '@/lib/device-app/session-host';
import { installWriteUnloadGuard } from '@/lib/device-app/unload-guard';
import './mouse-home.css';

const CurrentMouseDpi = lazy(() => import('./current-mouse-dpi').then(module => ({ default: module.CurrentMouseDpi })));
const Advanced = lazy(() => import('./hardware-session').then(module => ({ default: module.HardwareSession })));
const ignoreStatus = () => {};
const noWrites = () => 0;
const noSubscription = () => () => {};
const canUseHid = () => !!getHid() && window.isSecureContext;
const unknownSupport = () => null;
type MouseSelection = { device: HidDevice; adapter: RuntimeAdapterMatch | null; demo: boolean; connected: boolean };

function MousePage({ initialDemo }: { initialDemo: boolean }) {
  const { locale, setLocale } = useI18n();
  const en = locale === 'en';
  const [selected, setSelected] = useState<MouseSelection | null>(null);
  const [authorized, setAuthorized] = useState<HidDevice | null>(null);
  const supported = useSyncExternalStore(noSubscription, canUseHid, unknownSupport);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<'cancelled' | 'denied' | 'failed' | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const connectionRequest = useRef<AbortController | null>(null);
  const writes = useSyncExternalStore(subscribeDeviceHosts, writesInFlight, noWrites);
  const device = selected?.device;
  const locked = pending || writes > 0;

  useEffect(() => installWriteUnloadGuard(window), []);
  useEffect(() => {
    // Old workspace bookmarks used fragments. The server only sees the pathname.
    if (location.pathname.replace(/\/$/, '') === '/app' && ['#catalog', '#guide', '#admin'].includes(location.hash)) {
      const target = new URL(location.href);
      target.searchParams.set('view', 'all');
      location.replace(target);
    }
  }, []);
  useEffect(() => {
    let mounted = true;
    let request = 0;
    const hid = getHid();
    // getDevices can include unrelated mice. A shortcut is safe only for a
    // single recognized interface. Group interfaces only after an actual chooser.
    async function listAuthorized() {
      const version = ++request;
      try {
        const list = await hid?.getDevices();
        const candidate = list?.length === 1 ? list[0] : null;
        const match = candidate && (await import('@/lib/protocols/driver-discovery')).matchRuntimeAdapter(candidate);
        if (mounted && request === version) setAuthorized(match ? candidate : null);
      } catch { if (mounted && request === version) setAuthorized(null); }
    }
    function unplug(event: Event) {
      const removed = (event as Event & { device: HidDevice }).device;
      notifyDeviceUnplugged(removed);
      setSelected(item => item && !item.demo && hidDeviceIncludes(item.device, removed) ? { ...item, connected: false } : item);
      void listAuthorized();
    }
    void listAuthorized();
    hid?.addEventListener('disconnect', unplug);
    hid?.addEventListener('connect', listAuthorized);
    return () => {
      mounted = false;
      connectionRequest.current?.abort();
      connectionRequest.current = null;
      hid?.removeEventListener('disconnect', unplug);
      hid?.removeEventListener('connect', listAuthorized);
    };
  }, []);
  useEffect(() => () => {
    const host = device && existingDeviceHost(device);
    if (host) void releaseDeviceHost(host);
  }, [device]);

  async function connect(method: 'chooser' | 'authorized' | 'demo') {
    if (connectionRequest.current || writesInFlight()) return;
    const request = new AbortController();
    connectionRequest.current = request;
    setError(null);
    setPending(true);
    try {
      let target: HidDevice | undefined;
      if (method === 'demo') {
        const { Rival5Device } = await import('@/lib/demo/rival5-device.mjs');
        const sample = new Rival5Device();
        // An unrecognized polling selector must not block independent DPI control.
        sample.poll = 255;
        target = sample;
      } else if (method === 'authorized' && authorized) {
        target = authorized;
      } else {
        const hid = getHid();
        if (!hid || !window.isSecureContext) throw new Error('WebHID unavailable');
        const picked = await hid.requestDevice({ filters: [] });
        const { prepareMouseChooserSelection, matchRuntimeAdapter } = await import('@/lib/protocols/driver-discovery');
        const options = prepareMouseChooserSelection(picked);
        markSamePhysicalDevice(options);
        target = options.find(item => matchRuntimeAdapter(item)) ?? options[0];
      }
      const adapter = target ? (await import('@/lib/protocols/driver-discovery')).matchRuntimeAdapter(target) : null;
      if (request.signal.aborted) return;
      if (!target) { setError('cancelled'); return; }
      setAdvanced(false);
      setSelected({ device: target, adapter, demo: method === 'demo', connected: true });
    } catch (cause) {
      if (request.signal.aborted) return;
      const name = cause instanceof Error ? cause.name : '';
      setError(name === 'NotFoundError' ? 'cancelled' : ['NotAllowedError', 'SecurityError'].includes(name) ? 'denied' : 'failed');
    } finally {
      if (!request.signal.aborted) { setPending(false); connectionRequest.current = null; }
    }
  }
  useEffect(() => {
    if (!initialDemo) return;
    const timer = setTimeout(() => void connect('demo'), 0);
    return () => clearTimeout(timer);
    // The query starts one simulated device per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDemo]);

  const name = selected?.demo ? 'SteelSeries Rival 5' : device?.productName || (en ? 'USB mouse' : 'USB 鼠标');
  const errorText = error === 'cancelled' ? (en ? 'No mouse selected. You can try again.' : '未选择鼠标，可以重新连接。')
    : error === 'denied' ? (en ? 'Check this site’s HID permission, then try again.' : '请检查浏览器对本站的 HID 设备权限，再试一次。')
    : error ? (en ? 'Could not connect. Check the receiver or USB cable and try again.' : '连接未完成。请检查接收器或 USB 数据线后重试。') : '';
  return <div className="mouse-home">
    <header className="mouse-home__header">
      <a className="mouse-home__brand" href="/"><img src="/brand/driverless-symbol.svg?v=2" alt="" width="34" height="18"/>Driverless</a>
      <button type="button" className="mouse-home__language" onClick={() => setLocale(en ? 'zh' : 'en')} aria-label={en ? '切换为中文' : 'Switch to English'}>{en ? '中文' : 'EN'}</button>
    </header>
    <main className="mouse-home__main">
      <h1>{advanced ? (en ? 'Mouse settings' : '鼠标设置') : (en ? 'Mouse sensitivity' : '鼠标灵敏度')}</h1>
      <div className="mouse-home__panel">
        {selected && device ? <>
          <div className="mouse-home__device">
            <MousePointer2 size={20} aria-hidden="true"/>
            <div><strong>{name}</strong>{selected.demo
              ? <span>{en ? 'Demo mouse · simulated on this page' : '演示鼠标 · 仅模拟设备响应'}</span>
              : selected.adapter?.writeMode.startsWith('experimental-') && <span>{en ? 'Experimental hardware controls' : '实验性硬件调节'}</span>}</div>
            <button className="mouse-home__text" type="button" disabled={locked} onClick={() => {
              setError(null); setAdvanced(false); setSelected(null);
            }}>{selected.demo ? (en ? 'Exit demo' : '退出演示') : (en ? 'Change mouse' : '更换鼠标')}</button>
          </div>
          <Suspense fallback={<p role="status">{en ? 'Reading settings…' : '正在读取设置…'}</p>}>
            {advanced && selected.connected
              ? <Advanced device={device} snapshot={snapshotDevice(device)} connected reportedSupport={null} onStatusChange={ignoreStatus}/>
              : <CurrentMouseDpi device={device} connected={selected.connected}/>}
          </Suspense>
          {selected.connected && selected.adapter && <div className="mouse-home__more">
            <button type="button" className="mouse-home__text" disabled={locked} onClick={() => setAdvanced(!advanced)}>
              {advanced && <ChevronLeft size={14}/>} {advanced ? (en ? 'Back to current DPI' : '返回当前 DPI') : (en ? 'More mouse settings' : '更多鼠标设置')} {!advanced && <ArrowRight size={14}/>}
            </button>
          </div>}
          {!selected.connected && <button className="mouse-home__primary" type="button" disabled={locked || !supported} onClick={() => void connect('chooser')}>{en ? 'Reconnect mouse' : '重新连接鼠标'}</button>}
        </> : <section className="mouse-home__connect">
          <div className="mouse-home__usb"><Usb size={28} strokeWidth={1.65} aria-hidden="true"/></div>
          <h2>{authorized ? authorized.productName : en ? 'Connect your mouse' : '接入你的鼠标'}</h2>
          <p>{authorized ? (en ? 'This browser has permission to read this mouse.' : '这个浏览器已经获得了此鼠标的访问权限。')
            : en ? 'Plug in the USB cable or receiver to read and change the current DPI.' : '插上 USB 数据线或接收器，即可读取和调整当前 DPI。'}</p>
          <div className="mouse-home__actions">
            <button className="mouse-home__primary" type="button" disabled={locked || supported === false} onClick={() => void connect(authorized ? 'authorized' : 'chooser')}>
              {pending ? (en ? 'Connecting…' : '正在连接…') : authorized ? (en ? 'Read current DPI' : '读取当前 DPI') : (en ? 'Connect mouse' : '连接鼠标')}<ArrowRight size={16}/>
            </button>
            <button className="mouse-home__text" type="button" disabled={locked} onClick={() => void connect('demo')}>{en ? 'Try a demo mouse' : '试用演示鼠标'}</button>
          </div>
          {authorized && <button className="mouse-home__text" type="button" disabled={locked} onClick={() => void connect('chooser')}>{en ? 'Choose another mouse' : '选择其他鼠标'}</button>}
          {supported === false && <p role="status">{en ? 'To use your mouse, open this page in desktop Chrome or Edge.' : '连接真实鼠标，请用桌面版 Chrome 或 Edge 打开此页。'}</p>}
        </section>}
        {errorText && <p role="status" className="mouse-home__error">{errorText}</p>}
      </div>
      <footer className="mouse-home__footer"><a href="/devices">{en ? 'Device support' : '设备支持'}</a><a href="/docs">{en ? 'Help' : '使用帮助'}</a></footer>
    </main>
  </div>;
}

export function MouseHome({ initialDemo = false }: { initialDemo?: boolean }) {
  return <I18nProvider><MousePage initialDemo={initialDemo}/></I18nProvider>;
}
