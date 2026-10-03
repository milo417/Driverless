/// <reference types="vite/client" />
import type { WriteResult } from '../../lib/protocols/write-result';
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HardwareControls } from '../../components/mouse-controls/hardware-controls';
import { createCorsairSession } from '../../lib/protocols/corsair-session';
import { performHardwareCommand } from '../../lib/protocols/hardware-commands';
import { performHardwareWrite } from '../../lib/protocols/control-actions';
import type { DeviceRuntimeState, MouseSession } from '../../lib/protocols/runtime';
import { CorsairR01Device, corsairR01Api } from './corsair-r01-device';
import { hardwareControlsProps } from './hardware-controls-props';

export const CORSAIR_R01_CASES = [
  'normal',
  'sparse',
  'uninitialized',
  'sniper',
  'ignored',
  'busy',
  'read-only'
] as const;
export function createCorsairR01Fixture(caseName: string) {
  if (!CORSAIR_R01_CASES.some(name => name === caseName)) throw new Error('Unknown Corsair fixture case');
  const device = new CorsairR01Device();
  if (caseName === 'sparse' || caseName === 'uninitialized') device.mask = 11;
  if (caseName === 'uninitialized') device.stages[2] = { x: 0, y: 0, rgb: [23, 45, 67] };
  if (caseName === 'sniper') device.active = 0;
  if (caseName === 'ignored') device.ignoreWrites = true;
  const session = createCorsairSession(device, {
    settleMs: 0,
    timeoutMs: 1000,
    hidApi: corsairR01Api(device)
  });
  return { device, session };
}

export function CorsairR01Fixture({ caseName = 'normal' }: { caseName?: string }) {
  const [fixture] = useState(() => createCorsairR01Fixture(caseName));
  const [controls] = useState(hardwareControlsProps);
  const { device, session } = fixture;
  const [state, setState] = useState<DeviceRuntimeState | null>(null);
  const [working, setWorking] = useState(false),
    [stale, setStale] = useState(false),
    [error, setError] = useState('');
  const [trace, setTrace] = useState('');
  const readOnly = caseName === 'read-only',
    busy = working || caseName === 'busy';
  const observe = useCallback(
    () => ({
      synthetic: true,
      caseName,
      configuration: device.observed(),
      getCount: device.gets.length,
      writes: device.writes.map(packet => Array.from(packet)),
      opened: device.opened
    }),
    [caseName, device]
  );
  useEffect(() => {
    let disposed = false;
    const host = window as Window & { corsairR01?: { observe: typeof observe } };
    host.corsairR01 = { observe };
    session.connect().then(
      next => {
        if (!disposed) {
          setState(next);
          setTrace(JSON.stringify(observe(), null, 2));
        }
      },
      cause => {
        if (!disposed) setError(String(cause));
      }
    );
    return () => {
      disposed = true;
      delete host.corsairR01;
      void session.disconnect();
    };
  }, [observe, session]);
  async function execute<T>(
    operation: (session: MouseSession) => Promise<T>,
    accept: (result: T) => DeviceRuntimeState,
    refresh = false
  ) {
    if (busy || readOnly || (stale && !refresh)) return undefined;
    setWorking(true);
    setError('');
    try {
      const next = await operation(session);
      setState(accept(next));
      setStale(false);
      return next;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setStale(true);
      return undefined;
    } finally {
      setWorking(false);
      setTrace(JSON.stringify(observe(), null, 2));
    }
  }
  return (
    <main>
      <h1>Corsair R01 隔离验收</h1>
      <p>仅内存模拟设备。无实机、无厂商程序、无板载保存。当前场景：{caseName}</p>
      <label>
        场景{' '}
        <select
          aria-label="测试场景"
          value={caseName}
          onChange={event => {
            window.location.search = `?case=${encodeURIComponent(event.target.value)}`;
          }}
        >
          {CORSAIR_R01_CASES.map(name => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <button
        disabled={!state || busy || readOnly}
        onClick={() => {
          device.stages[3].rgb[1]++;
          setTrace(JSON.stringify(observe(), null, 2));
        }}
      >
        模拟外部配置变化
      </button>
      <button
        disabled={!state || busy || readOnly}
        onClick={() =>
          void execute(
            current => current.read(),
            next => next,
            true
          )
        }
      >
        重新读取模拟设备
      </button>
      {error && <p role="alert">{error}</p>}
      <HardwareControls
        {...controls}
        state={state && readOnly ? { ...state, writeMode: 'read-only' } : state}
        connected={!!state}
        readbackStale={stale}
        busy={busy}
        initialTab="performance"
        dpiSessionId={`corsair-r01-${caseName}`}
        onApply={(kind, value, stage) =>
          execute(
            current => performHardwareWrite(current, kind, value, stage),
            result => result.state
          )
        }
        onApplyCommand={(command, onAccepted) =>
          execute(
            current => performHardwareCommand(current, command),
            (result: WriteResult) => {
              onAccepted?.(result);
              return result.state;
            }
          )
        }
      />
      <details open>
        <summary>独立传输记录</summary>
        <pre data-testid="corsair-trace">{trace}</pre>
      </details>
    </main>
  );
}

if (typeof document !== 'undefined' && !import.meta.env.SSR) {
  const target = document.getElementById('corsair-r01-root');
  if (target)
    createRoot(target).render(
      <CorsairR01Fixture caseName={new URLSearchParams(location.search).get('case') ?? 'normal'} />
    );
}
