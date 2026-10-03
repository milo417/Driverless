import type { WriteResult } from '../../lib/protocols/write-result';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HardwareControls } from '../../components/mouse-controls/hardware-controls';
import { performHardwareCommand } from '../../lib/protocols/hardware-commands';
import { performHardwareWrite } from '../../lib/protocols/control-actions';
import { createSteelSeriesAerox3Session } from '../../lib/protocols/steelseries-aerox-session';
import type { DeviceRuntimeState } from '../../lib/protocols/runtime';
import type { HidApi } from '../../lib/hid';
import { AeroxDevice, fixtureKind } from '../helpers/steelseries-aerox-device.mjs';
import { hardwareControlsProps } from '../helpers/hardware-controls-props';

const device = new AeroxDevice();
const session = createSteelSeriesAerox3Session(device, { hidApi: new EventTarget() as unknown as HidApi });
const record = {
  ready: false,
  busy: false,
  stale: false,
  error: '',
  successes: 0,
  commands: [] as unknown[],
  state: null as DeviceRuntimeState | null
};
const bridge: Record<string, unknown> = {
  snapshot: () =>
    structuredClone({
      ...record,
      fixtureKind,
      raw: device.snapshot(),
      sent: device.sent.map(frame => [...frame]),
      saveCalls: device.saveCalls
    }),
  disconnect: () => session.disconnect()
};
Object.assign(window, { steelseriesUI: bridge });

function App() {
  const [state, setState] = useState<DeviceRuntimeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [forcedBusy, forceBusy] = useState(false);
  const [forcedStale, forceStale] = useState(false);
  const [error, setError] = useState('');
  const [controls] = useState(hardwareControlsProps);
  Object.assign(record, { state, busy: busy || forcedBusy, stale: stale || forcedStale, error });
  useEffect(() => {
    session
      .connect()
      .then(next => {
        setState(next);
        record.ready = true;
      })
      .catch(error => setError(String(error)));
    return () => {
      void session.disconnect();
    };
  }, []);
  async function execute<T>(
    operation: () => Promise<T>,
    command: unknown,
    accept: (result: T) => DeviceRuntimeState,
    recovery = false
  ) {
    if (record.busy || (record.stale && !recovery)) return;
    setBusy(true);
    setError('');
    record.commands.push(command);
    try {
      const next = await operation();
      record.successes++;
      setState(accept(next));
      setStale(false);
      return next;
    } catch (error) {
      setError(String(error));
      setStale(true);
    } finally {
      setBusy(false);
    }
  }
  Object.assign(bridge, {
    setBusy: forceBusy,
    setStale: forceStale,
    read: () =>
      execute(
        () => session.read(),
        { kind: 'read' },
        next => next,
        true
      ),
    setOptionalValues: (pollingCode: number, brightness: number) => {
      device.poll = pollingCode;
      device.brightness = brightness;
    },
    ignoreNextSettings: (commands: number[]) => {
      device.ignoreSettings = new Set(commands);
    }
  });
  return (
    <main style={{ maxWidth: 1060, margin: '20px auto', padding: 24 }}>
      <h1>SteelSeries Aerox 3: isolated UI verification</h1>
      <p>{fixtureKind}</p>
      <output id="fixture-status">
        {state ? 'ready' : 'connecting'}; {record.successes} completed actions
      </output>
      {error && (
        <p id="fixture-error" role="alert">
          {error}
        </p>
      )}
      <HardwareControls
        {...controls}
        state={state}
        connected={!!state}
        busy={busy || forcedBusy}
        readbackStale={stale || forcedStale}
        initialTab="performance"
        dpiSessionId="steelseries-aerox-ui-only"
        onApply={(kind, value, stage) =>
          execute(
            () => performHardwareWrite(session, kind, value, stage),
            { kind, value, stage },
            result => result.state
          )
        }
        onApplyCommand={(command, onAccepted) =>
          execute(
            () => performHardwareCommand(session, command),
            command,
            (result: WriteResult) => {
              onAccepted?.(result);
              return result.state;
            }
          )
        }
      />
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
