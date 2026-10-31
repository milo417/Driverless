import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HardwareControls } from '../../components/mouse-controls/hardware-controls';
import { performHardwareCommand } from '../../lib/protocols/hardware-commands';
import { performHardwareWrite } from '../../lib/protocols/control-actions';
import { createSteelSeriesAerox3Session } from '../../lib/protocols/steelseries-aerox-session';
import type { DeviceRuntimeState } from '../../lib/protocols/runtime';
import type { HidApi } from '../../lib/hid';
import { AeroxDevice, fixtureKind } from '../helpers/steelseries-aerox-device.mjs';

const device = new AeroxDevice();
const session = createSteelSeriesAerox3Session(device, { confirmRead: true, hidApi: new EventTarget() as unknown as HidApi });
const record = { ready: false, busy: false, stale: false, error: '', successes: 0, commands: [] as unknown[], state: null as DeviceRuntimeState | null };
const bridge: Record<string, unknown> = {
  snapshot: () => structuredClone({ ...record, fixtureKind, raw: device.snapshot(), sent: device.sent.map(frame => [...frame]), saveCalls: device.saveCalls }),
  disconnect: () => session.disconnect(),
  // Explicit controls on the mutable in-memory device, separate from React state.
  setOptionalValues: (pollingCode: number, brightness: number) => { device.poll = pollingCode; device.brightness = brightness; },
  ignoreNextSettings: (commands: number[]) => { device.ignoreSettings = new Set(commands); },
};
Object.assign(window, { steelseriesUI: bridge });

function App() {
  const [state, setState] = useState<DeviceRuntimeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [forcedBusy, forceBusy] = useState(false);
  const [forcedStale, forceStale] = useState(false);
  const [error, setError] = useState('');
  const [successes, setSuccesses] = useState(0);
  useEffect(() => {
    Object.assign(record, { state, busy: busy || forcedBusy, stale: stale || forcedStale, error, successes });
  }, [state, busy, forcedBusy, stale, forcedStale, error, successes]);
  useEffect(() => {
    const receive = (event: Event) => setState((event as CustomEvent<DeviceRuntimeState>).detail);
    session.addEventListener('statechange', receive);
    session.connect().then(() => { record.ready = true; }).catch(error => setError(String(error)));
    return () => { session.removeEventListener('statechange', receive); void session.disconnect(); };
  }, []);
  const execute = useCallback(async (operation: () => Promise<DeviceRuntimeState>, command: unknown, recovery = false) => {
    if (record.busy || record.stale && !recovery) return;
    setBusy(true); setError(''); record.commands.push(command);
    try {
      const next = await operation();
      setSuccesses(count => count + 1); setState(next); setStale(false);
      return next;
    } catch (error) { setError(String(error)); setStale(true); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => {
    Object.assign(bridge, {
      setBusy: forceBusy, setStale: forceStale,
      read: () => execute(() => session.read(), { kind: 'read' }, true),
    });
    return () => { delete bridge.setBusy; delete bridge.setStale; delete bridge.read; };
  }, [execute]);
  return <main style={{ maxWidth: 1060, margin: '20px auto', padding: 24 }}>
    <h1>SteelSeries Aerox 3: isolated UI verification</h1>
    <p>{fixtureKind}</p>
    <output id="fixture-status">{state ? 'ready' : 'connecting'}; {successes} completed actions</output>
    {error && <p id="fixture-error" role="alert">{error}</p>}
    <HardwareControls state={state} connected={!!state} busy={busy || forcedBusy} readbackStale={stale || forcedStale}
      initialTab="performance" dpiSessionId="steelseries-aerox-ui-only"
      onApply={(kind, value, stage) => execute(() => performHardwareWrite(session, kind, value, stage), { kind, value, stage })}
      onApplyCommand={command => execute(() => performHardwareCommand(session, command), command)} />
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
