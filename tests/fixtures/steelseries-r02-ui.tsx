import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HardwareSession } from '../../components/hardware-session';
import type { HardwareSessionPhase } from '../../lib/connect-flow';
import { createMouseSession, matchRuntimeAdapter, snapshotDevice } from '../../lib/hid';
import { AeroxDevice } from '../helpers/steelseries-aerox-device.mjs';
import vectors from './steelseries-aerox-buttons.json';

const device = new AeroxDevice();
device.buttonBytes = Uint8Array.from(vectors.records.flat());
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'normal';
if (scenario === 'wrong-firmware') device.firmware = '1.0.22 +00000000';
if (scenario === 'optional-values') {
  device.poll = 9;
  device.brightness = 101;
}
const observations = { phase: 'not-mounted', phases: [] as string[], apiRequests: 0, hidRequests: 0 };
const fakeHid = Object.assign(new EventTarget(), {
  requestDevice: async () => {
    observations.hidRequests++;
    throw new Error('Physical HID is disabled in this fixture.');
  },
  getDevices: async () => {
    observations.hidRequests++;
    throw new Error('Physical HID is disabled in this fixture.');
  }
});
Object.defineProperty(navigator, 'hid', { value: fakeHid, configurable: true });
const fetchAsset = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) {
    observations.apiRequests++;
    return Promise.reject(new Error('Server APIs and external requests are disabled in this fixture.'));
  }
  return fetchAsset(input, init);
};
const snapshot = snapshotDevice(device);
const adapter = matchRuntimeAdapter(device)!;
const selection = {
  owner: device,
  createSession: () => createMouseSession(device),
  access: 'webhid' as const
};
Object.assign(window, {
  steelseriesR02: {
    snapshot: () => ({
      ...structuredClone(observations),
      scenario,
      source: 'production HardwareSession and registry with synthetic transport',
      raw: { ...device.snapshot(), buttons: [...device.buttonBytes] },
      sent: device.sent.map(frame => [...frame]),
      openCalls: device.openCalls,
      closeCalls: device.closeCalls,
      saveCalls: device.saveCalls,
      hardwareVerified: false
    })
  }
});

function App() {
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState('not-mounted');
  const [ignored, setIgnored] = useState(false);
  const onStatusChange = useCallback((next: HardwareSessionPhase) => {
    observations.phase = next;
    observations.phases.push(next);
    setPhase(next);
  }, []);
  return (
    <main style={{ maxWidth: 1100, margin: '20px auto', padding: 20 }}>
      <h1>SteelSeries R02 隔离验收</h1>
      <p>真实 HardwareSession、registry 和统一控件，内存模拟设备。物理 HID 与服务器 API 已在本页面禁用。</p>
      <p>
        场景：{scenario}；<output id="r02-phase">{phase}</output>
      </p>
      <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
        <button id="r02-connect" disabled={mounted} onClick={() => setMounted(true)}>
          连接模拟 Aerox 3
        </button>
        <button
          id="r02-unmount"
          disabled={!mounted}
          onClick={() => {
            setMounted(false);
            observations.phase = 'not-mounted';
            setPhase('not-mounted');
          }}
        >
          卸载模拟设备
        </button>
        <label>
          <input
            id="r02-ignore"
            type="checkbox"
            checked={ignored}
            onChange={event => {
              setIgnored(event.target.checked);
              if (event.target.checked) device.ignoreSettings.add(0x2a);
              else device.ignoreSettings.delete(0x2a);
            }}
          />
          模拟忽略按键 SET
        </label>
        <button
          id="r02-external-change"
          onClick={() => {
            device.buttonBytes[39] ^= 1;
          }}
        >
          模拟外部按键参数变化
        </button>
      </div>
      {mounted && (
        <HardwareSession
          selection={selection}
          adapter={adapter}
          snapshot={snapshot}
          connected={true}
          reportedSupport={null}
          onStatusChange={onStatusChange}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
