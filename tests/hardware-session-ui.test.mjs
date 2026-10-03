import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { visibleMarkup } from './helpers/visible-markup.mjs';
import { mount } from './helpers/component-hook-harness.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { HardwareSession, ReadOnlyTelemetry, observeHardwareWriteProgress } = await vite.ssrLoadModule(
  '/components/hardware-session.tsx'
);
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const sessionDiagnostic = await vite.ssrLoadModule('/lib/session-diagnostic.ts');
const { canApplyHardwareValue, performHardwareWrite } = await vite.ssrLoadModule(
  '/lib/protocols/control-actions.ts'
);
const { acceptsHardwareStatus } = await vite.ssrLoadModule('/components/device-panel.tsx');
const { matchRuntimeAdapter, snapshotDevice, createMouseSession } = await vite.ssrLoadModule('/lib/hid.ts');
const { closeRetainedMouseSessions, retainedMouseSessionsFor } = await vite.ssrLoadModule(
  '/lib/protocols/session-cleanup.ts'
);
const { retainedMacroDraftsFor } = await vite.ssrLoadModule('/lib/protocols/macro-drafts.ts');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const reports = [{ reportId: 0x11, items: [{ reportSize: 8, reportCount: 19 }] }];
const knownDevice = {
  vendorId: 0x046d,
  productId: 0xc084,
  productName: 'G203',
  collections: [
    {
      usagePage: 0xff00,
      usage: 0x02,
      children: [],
      inputReports: reports,
      outputReports: reports,
      featureReports: []
    }
  ]
};
const render = (device, extra = {}) =>
  renderToStaticMarkup(
    React.createElement(HardwareSession, {
      selection: { owner: device, createSession: () => createMouseSession(device), access: 'webhid' },
      adapter: matchRuntimeAdapter(device),
      snapshot: snapshotDevice(device),
      connected: true,
      reportedSupport: null,
      onStatusChange() {},
      ...extra
    })
  );
const renderControls = (state = null, extra = {}) =>
  visibleMarkup(
    renderToStaticMarkup(
      React.createElement(HardwareControls, { ...hardwareControlsProps(), state, connected: true, ...extra })
    )
  );
const mainContent = html => html.split('<details class="hs-technical">')[0];
const inputs = html => html.match(/<(?:input|select)\b[^>]*>/g) || [];
const buttons = html => html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) || [];
const stageButtons = html => buttons(html).filter(button => /aria-label="档位 \d+，[^\"]+ DPI"/.test(button));
const choiceButtons = (html, label) =>
  buttons(
    html.match(new RegExp(`<div[^>]*role="group"[^>]*aria-label="${label}"[^>]*>[\\s\\S]*?<\\/div>`))?.[0] ??
      ''
  );
const dpiSection = html =>
  html.match(/<section\b[^>]*><div[^>]*><h3[^>]*>DPI<\/h3>[\s\S]*?<\/section>/)?.[0] ?? '';
const dpiSave = html => buttons(dpiSection(html)).find(button => />保存<\/button>/.test(button));
function atStage(state, stage) {
  const row = state.telemetry.dpiStages[stage - 1];
  return {
    ...state,
    ...(state.dpi ? { dpi: { ...state.dpi, current: row.x } } : {}),
    ...(state.activeDpiStage ? { activeDpiStage: { ...state.activeDpiStage, current: stage } } : {}),
    telemetry: { ...state.telemetry, activeStage: stage, dpiX: row.x, dpiY: row.y }
  };
}
const fixture = {
  adapterId: 'koone-r11',
  model: 'KO-ONE',
  protocolVersion: 'CompX',
  hardwareVerified: true,
  writeMode: 'experimental-device',
  dpi: { current: 1600, min: 100, max: 26000, step: 100 },
  pollingRate: { current: 1000, options: [125, 250, 500, 1000, 2000, 4000, 8000] },
  telemetry: {
    dpiX: 1600,
    dpiY: 1600,
    dpiStages: [
      { x: 400, y: 400 },
      { x: 800, y: 800 },
      { x: 1600, y: 1600 }
    ],
    activeStage: 3,
    pollingRateHz: 1000,
    activeProfile: 0,
    batteryPercent: 37,
    firmware: '11.4'
  }
};

test('a failed session close blocks replacement until an explicit retry releases it', async () => {
  const closed = [];
  let fail = true;
  const prior = {
    async disconnect() {
      closed.push('prior');
      if (fail) throw new Error('Close refused');
    }
  };
  const later = {
    async disconnect() {
      closed.push('later');
    }
  };
  const pending = new Set([prior, later]);
  let replacementOpened = false;
  const reopen = async () => {
    await closeRetainedMouseSessions(pending);
    replacementOpened = true;
  };
  await assert.rejects(reopen(), /Close refused/);
  assert.equal(replacementOpened, false);
  assert.deepEqual([...pending], [prior, later]);
  assert.deepEqual(closed, ['prior']);
  fail = false;
  await reopen();
  assert.equal(replacementOpened, true);
  assert.equal(pending.size, 0);
  assert.deepEqual(closed, ['prior', 'prior', 'later']);
  await closeRetainedMouseSessions(pending);
  assert.deepEqual(closed, ['prior', 'prior', 'later']);
});

test('a remounted device can retry its retained session without closing another device', async () => {
  const device = {};
  const otherDevice = {};
  let fail = true;
  let closes = 0;
  const prior = {
    async disconnect() {
      closes++;
      if (fail) throw new Error('Close pending');
    }
  };
  retainedMouseSessionsFor(device).add(prior);
  await assert.rejects(closeRetainedMouseSessions(retainedMouseSessionsFor(device)), /Close pending/);
  // A new component instance obtains its state again from the device object.
  const remounted = retainedMouseSessionsFor(device);
  assert.equal(remounted.has(prior), true);
  assert.equal(retainedMouseSessionsFor(otherDevice).size, 0);
  await closeRetainedMouseSessions(retainedMouseSessionsFor(otherDevice));
  assert.equal(closes, 1);
  fail = false;
  await closeRetainedMouseSessions(remounted);
  assert.equal(closes, 2);
  assert.equal(retainedMouseSessionsFor(device).size, 0);
});

test('a matched adapter waits for actual readback before showing settings', () => {
  const html = render(knownDevice);
  const main = mainContent(html);
  assert.equal((main.match(/role="tab"/g) || []).length, 0);
  assert.match(main, /读取设备后，将显示可用设置/);
  assert.doesNotMatch(main, /应用 DPI|应用回报率|宏编辑器|灯光效果/);
  assert.ok(inputs(main).every(input => input.includes('disabled=""')));
  assert.doesNotMatch(main, /实验性|审阅修改|适配器|logitech-hidpp|回读证据|type="number"[^>]*value="\d/);
  assert.match(html, /<details class="hs-technical">/);
  assert.match(html, /logitech-hidpp20-wired/);
  assert.match(html, /查询本身不会创建上报/);
  assert.match(html, /disabled=""[^>]*>[\s\S]*?查询候选型号/);
});

test('a session that ends with a device error shows its sentence and keeps the diagnostic', async () => {
  const { DeviceError } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
  const real = [
    'control-actions',
    'dpi-operations',
    'dpi-drafts',
    'button-drafts',
    'setting-drafts',
    'hardware-commands',
    'macro-drafts',
    'session-cleanup',
    'core/device-error',
    'core/error-text',
    'write-progress'
  ];
  const mocks = Object.fromEntries(
    await Promise.all(
      real.map(async name => [
        `@/lib/protocols/${name}`,
        await vite.ssrLoadModule(`/lib/protocols/${name}.ts`)
      ])
    )
  );
  const sessions = [];
  class Session extends EventTarget {
    async connect() {
      return {
        adapterId: 'logitech-hidpp20-wired',
        protocolVersion: 'HID++ 4.2',
        connection: 'wired',
        writeMode: 'experimental-volatile'
      };
    }
    cancel() {}
    async disconnect() {}
  }
  mocks['@/lib/connect-flow'] = await vite.ssrLoadModule('/lib/connect-flow.ts');
  mocks['@/lib/session-diagnostic'] = sessionDiagnostic;
  mocks['@/lib/hid'] = {
    api() {
      throw new Error('No network expected');
    },
    downloadJson() {},
    createMouseSession: () => {
      const session = new Session();
      sessions.push(session);
      return session;
    }
  };
  const phases = [];
  const adapter = {
    adapterId: 'logitech-hidpp20-wired',
    connection: 'wired',
    writeMode: 'experimental-volatile',
    evidence: []
  };
  const h = await mount(
    'components/hardware-session.tsx',
    'HardwareSession',
    {
      selection: { owner: {}, createSession: mocks['@/lib/hid'].createMouseSession, access: 'webhid' },
      adapter,
      snapshot: { vendorId: 0x046d, productId: 0xc084, collections: [] },
      connected: true,
      reportedSupport: null,
      onStatusChange: phase => phases.push(phase)
    },
    mocks
  );
  await new Promise(resolve => setTimeout(resolve, 0));
  await h.settle();
  assert.equal(sessions.length, 1);
  assert.equal(phases.at(-1), 'ready');

  sessions[0].dispatchEvent(
    new CustomEvent('disconnect', {
      detail: new DeviceError('timeout', 'HID++ feature 0x8100 read timed out.')
    })
  );
  h.flush();
  const text = node =>
    typeof node === 'string'
      ? node
      : Array.isArray(node)
        ? node.map(text).join('')
        : node?.props
          ? text(node.props.children)
          : '';
  const elements = node =>
    Array.isArray(node)
      ? node.flatMap(elements)
      : node?.props
        ? [node, ...elements(node.props.children)]
        : [];
  assert.equal(
    text(h.find(node => node.props?.role === 'alert')),
    'The device did not respond in time, so the session closed. Quit other mouse drivers, then reconnect.'
  );
  const deviceTools = h.find(node => node.type === 'HardwareControls').props.deviceTools;
  const detail = elements(deviceTools).find(node => node.props.className === 'hs-error-detail');
  assert.equal(text(detail), 'Technical detailsHID++ feature 0x8100 read timed out.');
  assert.equal(phases.at(-1), 'failed');
  h.unmount();
});

const deferredSessionResult = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const sessionText = node =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(sessionText).join('')
      : node?.props
        ? sessionText(node.props.children)
        : '';
const sessionElements = node =>
  Array.isArray(node)
    ? node.flatMap(sessionElements)
    : node?.props
      ? [node, ...sessionElements(node.props.children)]
      : [];
const sessionControls = h => h.find(node => node.type === 'HardwareControls').props;
function sessionTool(h, label) {
  const node = sessionElements(sessionControls(h).deviceTools).find(
    node => node.type === 'Button' && sessionText(node) === label
  );
  assert.ok(node, `expected session tool ${label}`);
  return node;
}
async function mountedSession(readback = fixture, options = {}) {
  const names = [
    'control-actions',
    'dpi-operations',
    'dpi-drafts',
    'button-drafts',
    'setting-drafts',
    'hardware-commands',
    'macro-drafts',
    'session-cleanup',
    'core/device-error',
    'core/error-text',
    'write-progress'
  ];
  const mocks = Object.fromEntries(
    await Promise.all(
      names.map(async name => [
        `@/lib/protocols/${name}`,
        await vite.ssrLoadModule(`/lib/protocols/${name}.ts`)
      ])
    )
  );
  const calls = [],
    sessions = [],
    phases = [],
    downloads = [],
    networkCalls = [];
  const behavior = {
    connect: async () => readback,
    read: async () => readback,
    write: async value => ({ state: { ...readback, dpi: { ...readback.dpi, current: value } } }),
    command: async (_id, values) => ({
      state: {
        ...readback,
        settingGroups: readback.settingGroups.map(group => ({
          ...group,
          fields: group.fields.map(field => ({ ...field, current: values[field.key] }))
        }))
      }
    }),
    close: async () => {},
    lookup: async () => {
      throw new Error('No network expected');
    },
    ...options.behavior
  };
  class Session extends EventTarget {
    connect() {
      calls.push('connect');
      return behavior.connect();
    }
    read() {
      calls.push('read');
      return behavior.read();
    }
    setDpi(value, consent) {
      calls.push(['write', value, consent]);
      return behavior.write(value);
    }
    setSettingGroup(id, values, consent) {
      calls.push(['command', id, values, consent]);
      return behavior.command(id, values);
    }
    cancel() {
      calls.push('cancel');
      // Cleanup must detach before cancellation can report a second failure.
      this.dispatchEvent(new CustomEvent('disconnect', { detail: new Error('Cleanup cancellation') }));
    }
    disconnect() {
      calls.push('close');
      return behavior.close();
    }
  }
  mocks['@/lib/connect-flow'] = await vite.ssrLoadModule('/lib/connect-flow.ts');
  mocks['@/lib/session-diagnostic'] = sessionDiagnostic;
  mocks['@/lib/i18n'] = { useI18n: () => ({ locale: options.locale ?? 'en', t: value => value }) };
  mocks['@/lib/hid'] = {
    api: (...args) => {
      networkCalls.push(args);
      return behavior.lookup(...args);
    },
    downloadJson(data, name) {
      downloads.push({ data: JSON.parse(JSON.stringify(data)), name });
    },
    createMouseSession() {
      const current = new Session();
      sessions.push(current);
      return current;
    }
  };
  const selection = {
    owner: {},
    createSession: mocks['@/lib/hid'].createMouseSession,
    access: options.access ?? 'webhid',
    ...(options.access === 'native' ? { source: 'mock' } : {})
  };
  const h = await mount(
    'components/hardware-session.tsx',
    'HardwareSession',
    {
      selection,
      adapter: {
        adapterId: readback.adapterId,
        connection: readback.connection ?? 'receiver',
        writeMode: readback.writeMode,
        evidence: []
      },
      snapshot: { vendorId: 1, productId: 2, collections: [] },
      connected: true,
      reportedSupport: null,
      onStatusChange: phase => phases.push(phase),
      ...options.props
    },
    mocks
  );
  await new Promise(resolve => setTimeout(resolve, 0));
  await h.settle();
  assert.equal(phases.at(-1), options.initialPhase ?? 'ready');
  return { h, behavior, calls, sessions, phases, downloads, networkCalls, selection };
}

const diagnosticButton = h =>
  h.find(node => node.type === 'Button' && sessionText(node) === 'Download session details');

test('session details exclude private settings and arbitrary error data while preserving known values', () => {
  const privateValue = 'PRIVATE-CONTENT-DO-NOT-EXPORT';
  const state = {
    ...fixture,
    model: privateValue,
    settingsTarget: privateValue,
    macros: { slots: [{ events: [{ kind: 'key', value: privateValue }] }] },
    buttonActions: { buttons: [{ keyboard: { usage: privateValue } }] },
    featureIssues: [{ feature: 'macros', message: privateValue }],
    telemetry: {
      ...fixture.telemetry,
      firmware: privateValue,
      batteryPercent: null,
      sleepTimeoutSeconds: null,
      buttonAssignments: [{ id: 1, type: 2, data: [privateValue] }],
      dpiStages: fixture.telemetry.dpiStages.map(stage => ({ ...stage, bytes: privateValue }))
    },
    rawReport: privateValue
  };
  const outcome = sessionDiagnostic.sessionDiagnosticOutcome('write', 'failed', {
    code: 'write-unconfirmed',
    category: 'internal',
    setting: 'dpi',
    terminal: true,
    message: privateValue,
    params: { content: privateValue },
    expected: privateValue,
    observed: privateValue,
    stack: privateValue,
    cause: privateValue
  });
  const result = sessionDiagnostic.sessionDiagnosticExport({
    snapshot: { vendorId: 1, productId: 2, productName: privateValue, serial: privateValue },
    adapter: { adapterId: 'koone-r11', connection: 'receiver', model: privateValue },
    phase: 'closed',
    connected: false,
    readback: state,
    readAt: '2026-10-02T10:00:00.000Z',
    outcome,
    exportedAt: '2026-10-02T10:01:00.000Z'
  });
  const json = JSON.stringify(result);
  assert.doesNotMatch(json, /PRIVATE-CONTENT|macros|keyboard|rawReport|params|stack|firmware/);
  assert.equal(result.lastSuccessfulReadback.acceptedAt, '2026-10-02T10:00:00.000Z');
  assert.equal(result.exportedAt, '2026-10-02T10:01:00.000Z');
  assert.equal(result.lastSuccessfulReadback.values.dpi, 1600);
  assert.equal(result.lastSuccessfulReadback.values.batteryPercent, null);
  assert.equal(result.lastSuccessfulReadback.values.sleepTimeoutSeconds, null);
  assert.deepEqual(result.lastSuccessfulReadback.values.dpiStages, fixture.telemetry.dpiStages);
  assert.deepEqual(result.outcome.failure, {
    code: 'write-unconfirmed',
    category: 'write',
    setting: 'dpi',
    terminal: true
  });
  assert.equal(result.outcome.mayHaveChanged, true);
  assert.equal(result.session.currentValuesConfirmed, false);
  assert.equal(
    sessionDiagnostic.sessionDiagnosticOutcome('write', 'failed', new Error(privateValue)).mayHaveChanged,
    true
  );
  assert.equal(
    sessionDiagnostic.sessionDiagnosticOutcome('write', 'conflict', undefined, false).mayHaveChanged,
    false
  );
});

test('an initial connect failure downloads an absent readback without HID or network activity', async () => {
  const { DeviceError } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
  const { h, calls, networkCalls, downloads } = await mountedSession(fixture, {
    behavior: {
      connect: async () => {
        throw new DeviceError('access-denied', 'Private operating system details');
      }
    },
    initialPhase: 'failed'
  });
  const before = [...calls];
  const button = diagnosticButton(h);
  assert.ok(!button.props.disabled);
  button.props.onClick();
  assert.deepEqual(calls, before);
  assert.deepEqual(networkCalls, []);
  assert.equal(downloads.length, 1);
  const { data, name } = downloads[0];
  assert.equal(name, 'driverless-session-diagnostic.json');
  assert.equal(data.lastSuccessfulReadback, null);
  assert.equal(data.outcome.operation, 'connect');
  assert.equal(data.outcome.failure.code, 'access-denied');
  assert.equal(data.outcome.mayHaveChanged, false);
  assert.deepEqual(data.device, {
    vendorId: 1,
    productId: 2,
    adapterId: 'koone-r11',
    connection: 'receiver'
  });
  assert.doesNotMatch(JSON.stringify(data), /Private operating system details/);
  assert.match(
    sessionText(h.find(node => node.props?.className === 'hs-diagnostic')),
    /No retained settings/
  );
  h.unmount();
  button.props.onClick();
  assert.equal(downloads.length, 1, 'An unmounted callback cannot download');
});

test('unplugging keeps a local diagnostic download while replacing a device invalidates old callbacks', async () => {
  const { h, calls, behavior, sessions, downloads, networkCalls } = await mountedSession();
  sessions[0].dispatchEvent(new CustomEvent('disconnect', { detail: new Error('Lost link') }));
  h.flush();
  const beforeUnplug = diagnosticButton(h).props.onClick;
  h.rerender({ connected: false });
  const before = [...calls];
  beforeUnplug();
  assert.equal(downloads.length, 0, 'A callback with old connection state is invalid');
  assert.ok(!h.nodes().some(node => node.type === 'HardwareControls'));
  diagnosticButton(h).props.onClick();
  assert.deepEqual(calls, before);
  assert.deepEqual(networkCalls, []);
  assert.equal(downloads[0].data.session.connected, false);
  assert.equal(downloads[0].data.lastSuccessfulReadback.values.dpi, 1600);
  assert.equal(downloads[0].data.session.currentValuesConfirmed, false);
  const oldDownload = diagnosticButton(h).props.onClick;
  const pending = deferredSessionResult();
  behavior.connect = () => pending.promise;
  h.rerender({
    selection: { owner: {}, createSession: () => sessions[0], access: 'webhid' },
    snapshot: { vendorId: 7, productId: 8, collections: [] },
    connected: true
  });
  oldDownload();
  assert.equal(downloads.length, 1);
  assert.equal(sessionControls(h).state, null, 'Old readback is hidden immediately on replacement');
  await new Promise(resolve => setTimeout(resolve, 0));
  await h.settle();
  assert.ok(!h.nodes().some(node => sessionText(node) === 'Download session details'));
  pending.reject(new Error('Replacement failed before reading'));
  await h.settle();
  diagnosticButton(h).props.onClick();
  assert.equal(downloads[1].data.device.vendorId, 7);
  assert.equal(downloads[1].data.lastSuccessfulReadback, null);
  oldDownload();
  assert.equal(downloads.length, 2);
  h.unmount();
});

test('failed reconnect and failed close keep write uncertainty until a successful readback', async () => {
  const { DeviceError } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
  const { h, behavior, downloads } = await mountedSession();
  behavior.write = async () => {
    throw new DeviceError('write-unconfirmed', 'Private write details');
  };
  await sessionControls(h).onApply('dpi', 1800);
  await h.settle();
  diagnosticButton(h).props.onClick();
  const readAt = downloads[0].data.lastSuccessfulReadback.acceptedAt;
  const staleDownload = diagnosticButton(h).props.onClick;
  const pending = deferredSessionResult();
  behavior.connect = () => pending.promise;
  h.find(node => node.type === 'button' && sessionText(node) === 'Read again').props.onClick();
  staleDownload();
  assert.equal(downloads.length, 1);
  pending.reject(new DeviceError('transport', 'Private reconnect details'));
  await h.settle();
  staleDownload();
  assert.equal(downloads.length, 1);
  diagnosticButton(h).props.onClick();
  assert.equal(downloads[1].data.outcome.operation, 'connect');
  assert.equal(downloads[1].data.outcome.mayHaveChanged, true);
  assert.equal(downloads[1].data.lastSuccessfulReadback.acceptedAt, readAt);
  assert.equal(downloads[1].data.lastSuccessfulReadback.values.dpi, 1600);
  behavior.close = async () => {
    throw new DeviceError('close-failed', 'Private cleanup details');
  };
  sessionTool(h, 'Close session').props.onClick();
  h.flush();
  assert.equal(sessionControls(h).state, null);
  assert.ok(!h.nodes().some(node => sessionText(node) === 'Download session details'));
  await h.settle();
  diagnosticButton(h).props.onClick();
  assert.equal(downloads[2].data.lastSuccessfulReadback, null);
  assert.equal(downloads[2].data.outcome.failure.code, 'close-failed');
  assert.equal(downloads[2].data.outcome.mayHaveChanged, true);
  behavior.close = async () => {};
  behavior.connect = async () => ({ ...fixture, dpi: { ...fixture.dpi, current: 1800 } });
  h.find(node => node.type === 'button' && sessionText(node) === 'Read again').props.onClick();
  await h.settle();
  assert.equal(sessionControls(h).state.dpi.current, 1800);
  behavior.read = async () => {
    throw new DeviceError('transport', 'Later read failure');
  };
  sessionTool(h, 'Read settings again').props.onClick();
  await h.settle();
  diagnosticButton(h).props.onClick();
  assert.equal(downloads[3].data.outcome.mayHaveChanged, false);
  assert.equal(downloads[3].data.lastSuccessfulReadback.values.dpi, 1800);
  h.unmount();
});

test('the fresh device bar shows exact profile observations in both languages', async () => {
  for (const [locale, label, refresh, connection, charging] of [
    ['zh', '配置编号', '刷新设置', '有线连接', '充电中'],
    ['en', 'Profile number', 'Refresh settings', 'Wired connection', 'Charging']
  ]) {
    const readback = {
      ...fixture,
      connection: 'wired',
      telemetry: { ...fixture.telemetry, activeProfile: 3, batteryPercent: 0, charging: true }
    };
    const { h, behavior, calls } = await mountedSession(readback, { locale });
    const bar = () => h.find(node => node.props?.className === 'hs-devicebar');
    assert.match(sessionText(bar()), new RegExp(`${label} 3`));
    assert.match(sessionText(bar()), new RegExp(`${connection}0% · ${charging}`));
    h.flush();
    assert.deepEqual(calls, ['connect'], 'Rendering does not request another read or write');
    for (const activeProfile of [0, undefined]) {
      behavior.read = async () => ({
        ...readback,
        settingsTarget: 'opaque-target-do-not-display',
        telemetry: { ...readback.telemetry, activeProfile }
      });
      h.find(node => node.type === 'button' && sessionText(node) === refresh).props.onClick();
      await h.settle();
      const values = sessionText(bar());
      if (activeProfile === 0) assert.match(values, new RegExp(`${label} 0`));
      else assert.doesNotMatch(values, new RegExp(label));
      assert.doesNotMatch(values, /opaque-target-do-not-display/);
    }
    behavior.read = async () => {
      throw new Error('Read failed');
    };
    h.find(node => node.type === 'button' && sessionText(node) === refresh).props.onClick();
    await h.settle();
    assert.ok(!h.nodes().some(node => node.props?.className === 'hs-devicebar'));
    assert.equal(sessionControls(h).readbackStale, true);
    h.unmount();
  }
});

const commandFixture = {
  ...fixture,
  settingGroups: [
    {
      id: 'profile-mode',
      label: { zh: '控制模式', en: 'Control mode' },
      section: 'performance',
      draftScope: 'device',
      fields: [
        { key: 'mode', label: { zh: '模式', en: 'Mode' }, kind: 'number', current: 1, options: [1, 2] }
      ]
    }
  ]
};
const settingCommand = { kind: 'settingGroup', groupId: 'profile-mode', values: { mode: 2 } };

test('a command completion accepts once before the session publishes readback', async () => {
  const { h, calls, behavior } = await mountedSession(commandFixture);
  const expected = await behavior.command('profile-mode', { mode: 2 });
  expected.transition = {
    intent: settingCommand,
    before: commandFixture,
    fromTarget: 'onboard:1',
    toTarget: 'software'
  };
  behavior.command = async () => expected;
  const accepted = [];
  const next = await sessionControls(h).onApplyCommand(settingCommand, result => {
    accepted.push(result);
    // Flush any pending parent work: the acceptance boundary still exposes the old readback.
    assert.equal(sessionControls(h).state, commandFixture);
    assert.equal(sessionControls(h).busy, true);
  });
  await h.settle();
  assert.equal(next, expected);
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0], expected);
  assert.equal(sessionControls(h).state, next.state);
  assert.equal(next.state.settingGroups[0].fields[0].current, 2);
  assert.deepEqual(calls, ['connect', ['command', 'profile-mode', { mode: 2 }, { confirm: true }]]);
  h.unmount();
});

for (const outcome of ['refused', 'rejected', 'closed', 'reconnected', 'unmounted'])
  test(`${outcome} command completion never accepts its submitted draft`, async () => {
    const { h, behavior, calls } = await mountedSession(commandFixture);
    const accepted = [];
    const pending = deferredSessionResult();
    behavior.command = () => pending.promise;
    const close = sessionTool(h, 'Close session').props.onClick;
    const command = outcome === 'refused' ? { ...settingCommand, values: { mode: 1 } } : settingCommand;
    const completion = sessionControls(h).onApplyCommand(command, next => accepted.push(next));
    if (outcome === 'closed' || outcome === 'reconnected') close();
    if (outcome === 'reconnected') {
      await h.settle();
      sessionTool(h, 'Read settings again').props.onClick();
      await h.settle();
    }
    if (outcome === 'unmounted') h.unmount();
    if (outcome === 'rejected') pending.reject(new Error('Independent readback failed'));
    else pending.resolve({ state: commandFixture, transition: { before: commandFixture } });
    await completion;
    await h.settle();
    assert.deepEqual(accepted, []);
    assert.equal(
      calls.filter(call => Array.isArray(call) && call[0] === 'command').length,
      outcome === 'refused' ? 0 : 1
    );
    if (outcome === 'unmounted') assert.deepEqual(h.updatesAfterUnmount(), []);
    else h.unmount();
  });

test('the synchronous operation lock blocks a second write and read before React rerenders', async () => {
  const { h, behavior, calls, sessions, phases } = await mountedSession();
  const pending = deferredSessionResult();
  behavior.write = () => pending.promise;
  const beforeRender = sessionControls(h);
  const staleRead = sessionTool(h, 'Read settings again').props.onClick;
  const first = beforeRender.onApply('dpi', 1800);
  const second = beforeRender.onApply('dpi', 1900);
  await beforeRender.onApplyDpi({ operationId: 'unknown' });
  staleRead();
  h.flush();
  assert.ok(!h.nodes().some(node => node.props?.role === 'alert'));
  assert.deepEqual(calls, ['connect', ['write', 1800, { confirm: true }]]);
  for (const phase of ['checking', 'sending', 'verifying']) {
    sessions[0].dispatchEvent(new CustomEvent('writephasechange', { detail: phase }));
    h.flush();
    assert.equal(sessionControls(h).busy, true);
    assert.equal(sessionControls(h).state.dpi.current, 1600);
    assert.equal(phases.at(-1), phase);
  }
  const next = { ...fixture, dpi: { ...fixture.dpi, current: 1800 } };
  pending.resolve({ state: next });
  await Promise.all([first, second]);
  await h.settle();
  assert.equal(sessionControls(h).busy, false);
  assert.equal(sessionControls(h).state, next);
  assert.deepEqual(phases, [
    'usb-selected',
    'reading',
    'ready',
    'applying',
    'checking',
    'sending',
    'verifying',
    'ready'
  ]);
  h.unmount();
});

test('a failed close retains ownership until read again retries it and a completed close can reconnect', async () => {
  const { h, behavior, calls, sessions, phases, downloads, networkCalls } = await mountedSession();
  behavior.close = async () => {
    throw new Error('Close refused');
  };
  sessionTool(h, 'Close session').props.onClick();
  await h.settle();
  assert.equal(sessionControls(h).state, null);
  assert.equal(sessionControls(h).connected, false);
  assert.equal(sessionControls(h).busy, false);
  assert.match(sessionText(h.find(node => node.props?.role === 'alert')), /Close refused.*retry closing/);
  assert.equal(phases.at(-1), 'failed');
  const callsAfterFailedClose = [...calls];
  diagnosticButton(h).props.onClick();
  assert.deepEqual(calls, callsAfterFailedClose);
  assert.deepEqual(networkCalls, []);
  assert.equal(downloads[0].data.lastSuccessfulReadback, null);
  assert.equal(downloads[0].data.outcome.operation, 'close');
  assert.equal(downloads[0].data.outcome.result, 'failed');
  assert.equal(downloads[0].data.outcome.mayHaveChanged, false);
  behavior.close = async () => {};
  h.find(node => node.type === 'button' && sessionText(node) === 'Read again').props.onClick();
  await h.settle();
  assert.equal(sessions.length, 2);
  assert.deepEqual(calls, ['connect', 'close', 'close', 'connect']);
  assert.equal(sessionControls(h).connected, true);
  sessionTool(h, 'Close session').props.onClick();
  await h.settle();
  assert.equal(phases.at(-1), 'closed');
  assert.equal(sessionControls(h).busy, false);
  assert.equal(sessionControls(h).state, null);
  diagnosticButton(h).props.onClick();
  assert.equal(downloads[1].data.lastSuccessfulReadback, null);
  assert.equal(downloads[1].data.outcome.result, 'closed');
  assert.ok(!h.nodes().some(node => node.props?.className === 'hs-devicebar'));
  sessionTool(h, 'Read settings again').props.onClick();
  await h.settle();
  assert.equal(sessions.length, 3);
  assert.equal(sessionControls(h).state, fixture);
  assert.deepEqual(phases, [
    'usb-selected',
    'reading',
    'ready',
    'closing',
    'failed',
    'reading',
    'ready',
    'closing',
    'closed',
    'reading',
    'ready'
  ]);
  h.unmount();
});

for (const interruption of ['disconnect', 'close'])
  test(`${interruption} suppresses old write progress and completion without unlocking a new read`, async () => {
    const { h, behavior, sessions, phases, downloads } = await mountedSession();
    const pendingWrite = deferredSessionResult();
    behavior.write = () => pendingWrite.promise;
    const write = sessionControls(h).onApply('dpi', 1800);
    h.flush();
    sessions[0].dispatchEvent(new CustomEvent('writephasechange', { detail: 'sending' }));
    if (interruption === 'disconnect')
      sessions[0].dispatchEvent(new CustomEvent('disconnect', { detail: new Error('Lost link') }));
    else sessionTool(h, 'Cancel and close').props.onClick();
    await h.settle();
    const stoppedPhase = phases.at(-1);
    assert.equal(stoppedPhase, interruption === 'disconnect' ? 'failed' : 'closed');
    assert.ok(!h.nodes().some(node => node.props?.className === 'hs-devicebar'));
    const stoppedText = h.nodes().map(sessionText).join('');
    assert.match(
      stoppedText,
      interruption === 'disconnect' ? /may already be on the mouse/ : /write may have taken effect/
    );
    const stoppedDownload = diagnosticButton(h).props.onClick;
    stoppedDownload();
    assert.equal(downloads[0].data.outcome.mayHaveChanged, true);
    assert.equal(downloads[0].data.session.currentValuesConfirmed, false);
    if (interruption === 'close') assert.equal(downloads[0].data.lastSuccessfulReadback, null);
    else assert.equal(downloads[0].data.lastSuccessfulReadback.values.dpi, 1600);
    sessions[0].dispatchEvent(new CustomEvent('writephasechange', { detail: 'verifying' }));
    assert.equal(phases.at(-1), stoppedPhase);
    const pendingRead = deferredSessionResult();
    behavior.connect = () => pendingRead.promise;
    const readAgain = h.find(node => node.type === 'button' && sessionText(node) === 'Read again').props
      .onClick;
    readAgain();
    await h.settle();
    assert.equal(sessions.length, 2);
    assert.equal(sessionControls(h).busy, true);
    stoppedDownload();
    assert.equal(downloads.length, 1, 'An earlier outcome cannot download while reconnecting');
    pendingWrite.resolve({
      state: { ...fixture, dpi: { ...fixture.dpi, current: 1800 } },
      transition: { before: fixture }
    });
    await write;
    await h.settle();
    readAgain();
    assert.equal(sessions.length, 2);
    assert.equal(sessionControls(h).busy, true, 'An old finally must not release the new operation');
    assert.equal(phases.at(-1), 'reading');
    const next = { ...fixture, dpi: { ...fixture.dpi, current: 2000 } };
    pendingRead.resolve(next);
    await h.settle();
    assert.equal(sessionControls(h).state, next);
    assert.equal(sessionControls(h).busy, false);
    assert.equal(phases.at(-1), 'ready');
    stoppedDownload();
    assert.equal(downloads.length, 1, 'An old callback cannot export its outcome after fresh readback');
    sessions[0].dispatchEvent(new CustomEvent('writephasechange', { detail: 'checking' }));
    assert.equal(phases.at(-1), 'ready');
    h.unmount();
  });

test('native DPI conflict and stale offers preserve the current session until a fresh read', async () => {
  const { createDpiOperationRegistry, makeDpiSlotRequest } = await vite.ssrLoadModule(
    '/lib/protocols/dpi-operations.ts'
  );
  const registry = createDpiOperationRegistry({
    snapshot: () => ({
      observed: {
        target: {
          kind: 'stored-bank',
          sessionId: 'native',
          deviceId: 'device',
          linkId: 'wired',
          profileId: '1',
          bankId: 'dpi'
        },
        enabledSlots: [{ id: '1', stage: 1, x: 1600 }]
      },
      revision: { config: '1', capability: '1' },
      rules: [{ slotId: '1', axes: 'x-only', domain: { kind: 'values', values: [1600, 1800] } }]
    }),
    write() {
      throw new Error('No device write expected');
    }
  });
  const state = { ...fixture, dpiControl: registry.describe() };
  const { h, sessions, calls, phases } = await mountedSession(state);
  let executions = 0;
  sessions[0].dpiOperations = {
    describe: () => registry.describe(),
    execute: async () => {
      executions++;
      return { kind: 'conflict', reason: 'New device preimage' };
    }
  };
  const request = makeDpiSlotRequest(state.dpiControl.operations[0], 1800);
  await sessionControls(h).onApplyDpi({ ...request, operationId: 'unknown' });
  await h.settle();
  assert.equal(executions, 0);
  assert.equal(phases.at(-1), 'ready', 'Offer validation has no operation status callback');
  sessionTool(h, 'Read settings again').props.onClick();
  await h.settle();
  await sessionControls(h).onApplyDpi(request);
  await h.settle();
  assert.equal(executions, 1);
  assert.equal(sessionControls(h).connected, true);
  assert.equal(sessionControls(h).readbackStale, true);
  assert.equal(sessionControls(h).state, state);
  assert.match(
    sessionText(h.find(node => node.props?.role === 'alert')),
    /settings changed before this edit was written/
  );
  assert.equal(phases.at(-1), 'failed');
  assert.ok(!calls.includes('cancel') && !calls.includes('close'));
  sessionTool(h, 'Read settings again').props.onClick();
  await h.settle();
  assert.equal(sessions.length, 1);
  assert.equal(sessionControls(h).readbackStale, false);
  h.unmount();
});

test('a native confirmed outcome returns the same write result and publishes only its state', async () => {
  const { createDpiOperationRegistry, makeDpiSlotRequest } = await vite.ssrLoadModule(
    '/lib/protocols/dpi-operations.ts'
  );
  const registry = createDpiOperationRegistry({
    snapshot: () => ({
      observed: {
        target: {
          kind: 'stored-bank',
          sessionId: 'native',
          deviceId: 'device',
          linkId: 'wired',
          profileId: '1',
          bankId: 'dpi'
        },
        enabledSlots: [{ id: '1', stage: 1, x: 1600 }]
      },
      revision: { config: '1', capability: '1' },
      rules: [{ slotId: '1', axes: 'x-only', domain: { kind: 'values', values: [1600, 1800] } }]
    }),
    write() {
      throw new Error('No device write expected');
    }
  });
  const state = { ...fixture, dpiControl: registry.describe() };
  const { h, sessions } = await mountedSession(state);
  const next = { ...state, dpi: { ...fixture.dpi, current: 1800 } };
  const result = {
    kind: 'confirmed',
    mutation: 'issued',
    state: next,
    transition: {
      intent: { kind: 'scalar', setting: 'dpi', value: 1800 },
      before: state,
      fromTarget: 'onboard:1',
      toTarget: 'software'
    }
  };
  sessions[0].dpiOperations = { describe: () => registry.describe(), execute: async () => result };
  const accepted = await sessionControls(h).onApplyDpi(
    makeDpiSlotRequest(state.dpiControl.operations[0], 1800)
  );
  await h.settle();
  assert.equal(accepted, result, 'the existing kind check preserves the successful shared result');
  assert.equal(accepted.transition, result.transition);
  assert.equal(sessionControls(h).state, next);
  h.unmount();
});

for (const operation of ['read', 'write'])
  test(`${operation} transport failure preserves readback and diagnostics before detaching and cancelling`, async () => {
    const { DeviceError } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
    const { h, behavior, calls, phases, downloads, networkCalls } = await mountedSession();
    const cause = new DeviceError('transport', 'Synthetic transport failure');
    cause.mayHaveChanged = operation === 'write';
    behavior[operation] = async () => {
      throw cause;
    };
    if (operation === 'write') await sessionControls(h).onApply('dpi', 1800);
    else sessionTool(h, 'Read settings again').props.onClick();
    await h.settle();
    const controls = sessionControls(h);
    assert.equal(controls.state, fixture);
    assert.equal(controls.connected, false);
    assert.equal(controls.readbackStale, true);
    assert.equal(controls.busy, false);
    assert.equal(phases.at(-1), 'failed');
    const alert = sessionText(h.find(node => node.props?.role === 'alert'));
    assert.doesNotMatch(alert, /Cleanup cancellation/);
    if (operation === 'write') assert.match(alert, /device may have changed/);
    else assert.doesNotMatch(alert, /device may have changed/);
    const diagnostic = sessionElements(controls.deviceTools).find(
      node => node.props?.className === 'hs-error-detail'
    );
    assert.equal(sessionText(diagnostic), 'Technical detailsSynthetic transport failure');
    assert.equal(calls.at(-1), 'cancel');
    const beforeDownload = [...calls];
    diagnosticButton(h).props.onClick();
    assert.deepEqual(calls, beforeDownload);
    assert.deepEqual(networkCalls, []);
    const first = downloads[0].data;
    assert.equal(first.lastSuccessfulReadback.values.dpi, 1600);
    assert.ok(Date.parse(first.lastSuccessfulReadback.acceptedAt) <= Date.parse(first.exportedAt));
    assert.equal(first.outcome.operation, operation);
    assert.equal(first.outcome.failure.code, 'transport');
    assert.equal(first.outcome.mayHaveChanged, operation === 'write');
    assert.doesNotMatch(JSON.stringify(first), /Synthetic transport failure|Cleanup cancellation/);
    await new Promise(resolve => setTimeout(resolve, 2));
    diagnosticButton(h).props.onClick();
    assert.equal(
      downloads[1].data.lastSuccessfulReadback.acceptedAt,
      first.lastSuccessfulReadback.acceptedAt
    );
    assert.notEqual(downloads[1].data.exportedAt, first.exportedAt);
    h.unmount();
  });

test('a pending lookup remains valid across an unrelated session operation', async () => {
  const { h, behavior } = await mountedSession();
  const pending = deferredSessionResult();
  behavior.lookup = () => pending.promise;
  const consent = sessionElements(sessionControls(h).deviceTools).find(
    node => node.type === 'Checkbox' && node.props.id.endsWith('lookup-consent')
  );
  consent.props.onCheckedChange(true);
  h.flush();
  sessionTool(h, 'Find candidate models').props.onClick();
  sessionTool(h, 'Read settings again').props.onClick();
  await h.settle();
  pending.resolve({ fingerprint: 'independent-request', candidates: [], knownDescriptor: true });
  await h.settle();
  assert.match(sessionText(sessionControls(h).deviceTools), /independent-request/);
  h.unmount();
});

for (const outcome of ['resolve', 'reject'])
  test(`unmount invalidates a lookup ${outcome} independently of the session generation`, async () => {
    const { h, behavior, sessions, phases } = await mountedSession();
    const pending = deferredSessionResult();
    let lookups = 0;
    behavior.lookup = () => {
      lookups++;
      return pending.promise;
    };
    const consent = sessionElements(sessionControls(h).deviceTools).find(
      node => node.type === 'Checkbox' && node.props.id.endsWith('lookup-consent')
    );
    consent.props.onCheckedChange(true);
    h.flush();
    const staleRead = sessionTool(h, 'Read settings again').props.onClick;
    sessionTool(h, 'Find candidate models').props.onClick();
    h.flush();
    assert.equal(sessionTool(h, 'Looking up').props.disabled, true);
    const beforeUnmount = [...phases];
    h.unmount();
    staleRead();
    if (outcome === 'resolve')
      pending.resolve({ fingerprint: 'fixture', candidates: [], knownDescriptor: false });
    else pending.reject(new Error('Lookup failed after unmount'));
    await h.settle();
    sessions[0].dispatchEvent(new CustomEvent('writephasechange', { detail: 'verifying' }));
    assert.deepEqual(h.updatesAfterUnmount(), []);
    assert.deepEqual(phases, beforeUnmount);
    assert.equal(lookups, 1);
    assert.equal(sessions.length, 1);
  });

test('write progress exposes real phases without treating a sent write or readback start as success', () => {
  const current = new EventTarget();
  const context = { generation: 7, session: current, operation: 'write' };
  const seen = [];
  let status = 'applying';
  const stop = observeHardwareWriteProgress(
    current,
    7,
    () => context,
    phase => {
      status = phase;
      seen.push(phase);
    }
  );
  const emit = phase => current.dispatchEvent(new CustomEvent('writephasechange', { detail: phase }));
  assert.equal(status, 'applying', 'A session without phase events retains the generic fallback');
  for (const phase of ['checking', 'sending', 'verifying']) {
    emit(phase);
    assert.equal(status, phase);
    assert.notEqual(status, 'ready');
  }
  for (const invalid of ['ready', 'failed', 'applying', null, { phase: 'checking' }]) emit(invalid);
  assert.deepEqual(seen, ['checking', 'sending', 'verifying']);
  stop();
  status = 'ready'; // Only the completed action, outside this observer, accepts readback.
  emit('checking');
  assert.equal(status, 'ready');
});

test('stale write events cannot replace failure, a newer action or a replacement device', () => {
  const current = new EventTarget();
  const context = { generation: 7, session: current, operation: 'write' };
  let status = 'failed';
  const stop = observeHardwareWriteProgress(
    current,
    7,
    () => context,
    phase => {
      status = phase;
    }
  );
  const emit = () => current.dispatchEvent(new CustomEvent('writephasechange', { detail: 'verifying' }));
  for (const [key, value] of [
    ['operation', 'unmounted'],
    ['generation', 8],
    ['session', new EventTarget()],
    ['operation', 'close'],
    ['operation', null]
  ]) {
    const before = context[key];
    context[key] = value;
    emit();
    assert.equal(status, 'failed', `An invalid ${key} must suppress the event`);
    context[key] = before;
  }
  stop();
});

test('only the current connected device epoch can update the top hardware status', () => {
  const currentDevice = {};
  const replacement = {};
  assert.equal(acceptsHardwareStatus(4, 4, currentDevice, currentDevice, false), true);
  assert.equal(acceptsHardwareStatus(5, 4, currentDevice, currentDevice, false), false);
  assert.equal(acceptsHardwareStatus(4, 4, replacement, currentDevice, false), false);
  assert.equal(acceptsHardwareStatus(4, 4, currentDevice, currentDevice, true), false);
});

test('a current-DPI-only capability shows all stored slots and one editable current-slot field', () => {
  const html = renderControls(fixture);
  const dpiFields = inputs(html).filter(input => input.includes('type="number"') && input.includes('DPI'));
  assert.equal(dpiFields.length, 1);
  assert.match(dpiFields[0], /aria-label="当前 DPI"/);
  assert.match(dpiFields[0], /value="1600"/);
  assert.doesNotMatch(dpiFields[0], /disabled=""/);
  const stages = stageButtons(html);
  assert.equal(stages.length, 3);
  for (const [index, value] of [400, 800, 1600].entries())
    assert.match(stages[index], new RegExp(`档位 ${index + 1}，${value} DPI`));
  assert.match(stages[2], /aria-pressed="true"/);
  assert.ok(
    stages.every(button => !button.includes('disabled=""')),
    'Read-only slots can still be selected for viewing'
  );
  assert.match(html, /档位切换暂不可用/);
  assert.equal(canApplyHardwareValue(fixture, 'activeDpiStage', 1), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpiStage', 500, 1), false);
  assert.doesNotMatch(html, /确认真实设备写入|审阅修改|实验性/);
  assert.match(
    choiceButtons(html, '回报率').find(button => button.includes('aria-pressed="true"')),
    />1,000 Hz<\/button>/
  );
});

test('disconnected and busy controls are disabled, and disconnection removes current read values', () => {
  for (const extra of [{ connected: false }, { busy: true }]) {
    const html = renderControls(fixture, extra);
    assert.equal((html.match(/role="tab"/g) || []).length, extra.connected === false ? 0 : 3);
    assert.ok(inputs(html).every(input => input.includes('disabled=""')));
    if (extra.connected === false) assert.doesNotMatch(html, /value="(?:400|800|1600|1000)"/);
  }
  assert.match(render(knownDevice, { connected: false }), /设备已断开，设置操作已停止/);
  // Unplugged, the stale controls go, but unsaved macro drafts stay downloadable.
  const unplugged = { ...knownDevice };
  assert.doesNotMatch(render(unplugged, { connected: false }), /data-hardware-controls|下载宏草稿/);
  retainedMacroDraftsFor(unplugged).set(1, { baseline: [], events: [{ type: 'down', key: 4, delayMs: 10 }] });
  assert.match(render(unplugged, { connected: false }), /下载宏草稿 JSON/);
  assert.match(render(unplugged, { connected: false, onReconnect() {} }), /重新连接/);
});

test('a failed readback retains explicitly stale settings without enabling another write', () => {
  for (const connected of [false, true]) {
    const html = renderControls(fixture, { connected, readbackStale: true });
    assert.match(html, /aria-label="上次读取的设置"/);
    assert.match(html, /data-readback-stale="true"/);
    assert.equal((html.match(/role="tab"/g) || []).length, 3);
    assert.match(html, /value="1600"/);
    assert.match(
      choiceButtons(html, '回报率').find(button => button.includes('aria-pressed="true"')),
      />1,000 Hz<\/button>/
    );
    assert.ok(inputs(html).length > 0);
    assert.ok(inputs(html).every(input => input.includes('disabled=""')));
    for (const button of buttons(html).filter(button => !button.includes('role="tab"')))
      assert.match(button, /disabled=""/);
    assert.doesNotMatch(html, /连接鼠标以查看设置|读取设备后，将显示可用设置/);
  }
  assert.match(renderControls(null, { readbackStale: true }), /data-empty="true"/);
});

test('linked-axis DPI actions disclose both axes while independent-Y Pulsar keeps its behavior', () => {
  for (const adapterId of [
    'razer-viper-v4-config',
    'compx-page-config',
    'atk-eeprom-config',
    'vgn-eeprom-config',
    'gwolves-htx-config'
  ]) {
    const html = renderControls({
      ...fixture,
      adapterId,
      dpi: { ...fixture.dpi, axes: 'xy' },
      telemetry: { ...fixture.telemetry, dpiY: 850, dpiStages: [{ x: 1600, y: 850 }], activeStage: 1 }
    });
    assert.match(dpiSection(html), />当前 DPI · 双轴<\/label>/);
    assert.match(dpiSection(html), /读取值: X 1,600 · Y 850<\/span>/);
    assert.match(dpiSection(html), /保存将 X、Y 轴同时设为输入值/);
  }
  for (const state of [
    { ...fixture, adapterId: 'pulsar-vmouse-config' },
    { ...fixture, adapterId: 'compx-page-config', writeMode: 'read-only' }
  ]) {
    assert.doesNotMatch(renderControls(state), /X、Y 灵敏度同时设为输入值/);
  }
});

test('scalar DPI observations follow the current source even when a stored row is selected', () => {
  const scalar = {
    ...fixture,
    dpi: { ...fixture.dpi, current: 800, axes: 'xy' },
    telemetry: { dpiX: 800, dpiY: 1600 }
  };
  for (const telemetry of [
    scalar.telemetry,
    { ...scalar.telemetry, activeStage: 1, dpiStages: [{ x: 400, y: 500 }] }
  ]) {
    const html = dpiSection(renderControls({ ...scalar, telemetry }));
    assert.match(html, /aria-label="当前 DPI"[^>]*value="800"/);
    assert.match(html, /读取值: X 800 · Y 1,600<\/span>/);
    assert.doesNotMatch(html, /读取值: X 400|Y 500/);
    assert.doesNotMatch(dpiSave(html), /disabled=""/);
    assert.equal(inputs(html).length, 1);
  }
  const xOnly = dpiSection(renderControls({ ...scalar, dpi: { ...scalar.dpi, axes: 'x' } }));
  assert.match(xOnly, />当前 DPI · X 轴<\/label>/);
  assert.match(xOnly, /读取值: X 800 · Y 1,600<\/span>/);
  assert.doesNotMatch(xOnly, /保存将 X、Y/);
  assert.match(dpiSave(xOnly), /disabled=""/);
  const xOnlyEqual = dpiSection(
    renderControls({ ...scalar, dpi: { ...scalar.dpi, axes: 'x' }, telemetry: { dpiX: 800, dpiY: 800 } })
  );
  assert.match(xOnlyEqual, /读取值: X 800 · Y 800<\/span>/);
  for (const telemetry of [{ dpiX: 800, dpiY: 800 }, { dpiX: 800 }]) {
    const html = dpiSection(renderControls({ ...scalar, telemetry }));
    assert.doesNotMatch(html, /读取值:|undefined|NaN/);
    assert.match(dpiSave(html), /disabled=""/);
  }
});

test('stored-stage editing keeps independent current DPI visible without borrowing its Y', () => {
  const staged = {
    ...fixture,
    dpi: { ...fixture.dpi, current: 1800, axes: 'xy', editableStages: [1, 2] },
    activeDpiStage: { current: 2, options: [1, 2] },
    telemetry: {
      dpiX: 1800,
      dpiY: 2400,
      activeStage: 2,
      dpiStages: [
        { x: 400, y: 400 },
        { x: 800, y: 900 }
      ]
    }
  };
  const html = dpiSection(renderControls(staged));
  assert.match(html, />档位 2 DPI · 双轴<\/label>/);
  assert.match(html, /aria-label="档位 2 DPI"[^>]*value="800"/);
  assert.match(html, /读取值: X 800 · Y 900<\/span>/);
  assert.match(html, /当前 DPI: X 1,800 · Y 2,400/);
  assert.equal(inputs(html).length, 1);
  assert.doesNotMatch(dpiSave(html), /disabled=""/);
  const sameX = dpiSection(
    renderControls({
      ...staged,
      dpi: { ...staged.dpi, current: 800 },
      telemetry: { ...staged.telemetry, dpiX: 800 }
    })
  );
  assert.match(sameX, /当前 DPI: X 800 · Y 2,400/);
  const equal = dpiSection(renderControls(atStage(staged, 2)));
  assert.doesNotMatch(equal, /当前 DPI:/);
  const noStageY = dpiSection(
    renderControls({ ...staged, telemetry: { ...staged.telemetry, dpiStages: [{ x: 400 }, { x: 800 }] } })
  );
  assert.doesNotMatch(noStageY, /读取值:|Y 900/);
  assert.match(noStageY, /当前 DPI: X 1,800 · Y 2,400/);
  const sameXNoStageY = dpiSection(
    renderControls({
      ...staged,
      dpi: { ...staged.dpi, current: 800 },
      telemetry: { ...staged.telemetry, dpiX: 800, dpiStages: [{ x: 400 }, { x: 800 }] }
    })
  );
  assert.doesNotMatch(sameXNoStageY, /读取值:/);
  assert.match(sameXNoStageY, /当前 DPI: X 800 · Y 2,400/);
  const explicitStageValue = dpiSection(
    renderControls({
      ...staged,
      dpiStageControls: {
        min: 100,
        max: 26000,
        step: 100,
        axes: 'xy',
        stages: [{ stage: 2, value: 1000 }]
      }
    })
  );
  assert.match(explicitStageValue, /aria-label="档位 2 DPI"[^>]*value="1000"/);
  assert.match(explicitStageValue, /读取值: X 1,000 · Y 900/);
});

test('read-only sessions show only reported values while retaining unavailable editable controls', () => {
  const readonly = { ...fixture, dpi: undefined, pollingRate: undefined, writeMode: 'read-only' };
  const html = renderControls(readonly);
  assert.match(html, /value="1600"/);
  assert.match(
    choiceButtons(html, '回报率').find(button => button.includes('aria-pressed="true"')),
    />1,000 Hz<\/button>/
  );
  assert.ok(inputs(html).every(input => input.includes('disabled=""')));
  assert.equal(stageButtons(html).length, 3);
  assert.match(dpiSave(html), /disabled=""/);
  assert.match(html, /档位切换暂不可用/);
  const device = {
    vendorId: 0x373e,
    productId: 0x001d,
    productName: 'Receiver',
    collections: [
      {
        usagePage: 0xffff,
        usage: 0,
        children: [],
        inputReports: [],
        outputReports: [],
        featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }]
      }
    ]
  };
  const session = render(device);
  assert.match(session, /compx-page-config/);
  assert.doesNotMatch(mainContent(session), /实验性只读|接收器连接的实际型号仍需核验/);
});

test('DPI and polling write validation reject unsupported, noninteger and out-of-range values', () => {
  assert.equal(canApplyHardwareValue(fixture, 'dpi', 1700), true);
  assert.equal(canApplyHardwareValue(fixture, 'dpi', 1750), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpi', 26100), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpi', Number.NaN), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpi', -100), false);
  assert.equal(canApplyHardwareValue(fixture, 'pollingRate', 500), true);
  assert.equal(canApplyHardwareValue(fixture, 'pollingRate', 750), false);
  assert.equal(canApplyHardwareValue(null, 'dpi', 1600), false);
  assert.equal(canApplyHardwareValue({ ...fixture, writeMode: 'read-only' }, 'dpi', 1700), false);
  assert.equal(canApplyHardwareValue({ ...fixture, dpi: undefined }, 'dpi', 1700), false);
  const discrete = { ...fixture, dpi: { ...fixture.dpi, values: [400, 800, 1600] } };
  assert.equal(canApplyHardwareValue(discrete, 'dpi', 800), true);
  assert.equal(canApplyHardwareValue(discrete, 'dpi', 1700), false);
});

test('power and profile tabs preserve real zero values and never invent an unread battery', () => {
  const zeroBattery = { ...fixture, telemetry: { ...fixture.telemetry, batteryPercent: 0 } };
  assert.match(renderControls(zeroBattery, { initialTab: 'power' }), /0%/);
  const unavailable = renderControls(
    { ...fixture, telemetry: { ...fixture.telemetry, batteryPercent: null } },
    { initialTab: 'power' }
  );
  assert.doesNotMatch(unavailable, />\d+%/);
  const config = renderControls(fixture, { initialTab: 'config' });
  assert.match(config, /配置编号<\/dt><dd>0<\/dd>/);
  assert.match(config, /11\.4/);
});

test('report evidence remains in technical details and rejects executable source URLs', () => {
  const support = {
    fingerprint: 'a'.repeat(64),
    status: 'catalog-candidate',
    knownDescriptor: true,
    candidates: [
      {
        id: 'test-1',
        sourceId: 'test',
        brand: 'Example',
        model: 'Mouse One',
        protocol: 'unverified',
        sourceUrl: 'https://example.com/evidence',
        upstreamStatus: 'unknown'
      },
      {
        id: 'test-2',
        sourceId: 'test',
        brand: 'Example',
        model: 'Mouse Two',
        protocol: 'unverified',
        sourceUrl: 'javascript:alert(1)',
        upstreamStatus: 'unknown'
      }
    ]
  };
  const html = render(knownDevice, { reportedSupport: support });
  assert.match(html, /Example Mouse One/);
  assert.match(html, /href="https:\/\/example.com\/evidence"/);
  assert.match(html, /目录线索，未授权控制/);
  assert.match(html, /数据库中已有相同描述指纹/);
  assert.doesNotMatch(html, /javascript:/);
  assert.doesNotMatch(mainContent(html), /Example Mouse|目录线索|查询型号/);
});

test('partial readback renders only returned fields and handles unavailable battery', () => {
  const renderTelemetry = telemetry =>
    renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry }));
  const finalmouse = renderTelemetry({ dpiX: 800, dpiY: 800, pollingRateHz: 1000 });
  assert.match(finalmouse, /800 \/ 800/);
  assert.match(finalmouse, /1000 Hz/);
  assert.doesNotMatch(finalmouse, /电量|固件|活动档位|设备返回的 DPI 档位/);
  const unavailable = renderTelemetry({ batteryPercent: null });
  assert.match(unavailable, /设备尚未提供/);
  assert.doesNotMatch(unavailable, /%/);
  const emptyBattery = renderTelemetry({ batteryPercent: 0, activeProfile: 0 });
  assert.match(emptyBattery, /0%/);
  assert.match(emptyBattery, /配置/);
  // An X-only readback (G-Wolves HTM) shows X without inventing Y.
  const xOnly = renderTelemetry({ dpiX: 800, activeProfile: 2, pollingRateHz: 1000 });
  assert.match(xOnly, /<dt>DPI X<\/dt><dd>800<\/dd>/);
  assert.doesNotMatch(xOnly, /DPI X \/ Y|undefined|NaN/);
  assert.match(xOnly, /1000 Hz/);
  assert.doesNotMatch(xOnly, /<button|<input|<select/);
  const stages = renderTelemetry({
    dpiX: 800,
    dpiY: 1600,
    dpiStages: [
      { x: 100, y: 200 },
      { x: 800, y: 1600 }
    ],
    activeStage: 2
  });
  assert.match(stages, /<table>/);
  const sleepOff = renderTelemetry({ sleepTimeoutSeconds: null });
  assert.match(sleepOff, /自动休眠/);
  assert.match(sleepOff, /关闭/);
  assert.doesNotMatch(renderTelemetry({}), /自动休眠|关闭/);
});

const performanceFixture = {
  ...fixture,
  dpi: { ...fixture.dpi, editableStages: [1, 2, 3] },
  liftOffDistance: { current: 1, options: [0.7, 1, 2] },
  debounce: { current: 5, min: 0, max: 30, step: 1 },
  activeDpiStage: { current: 3, options: [1, 2, 3] }
};

test('verified performance capabilities enable only reported LOD, debounce and stage choices', () => {
  const html = renderControls(performanceFixture);
  const lod = choiceButtons(html, '标称停止高度');
  assert.equal(lod.length, 3);
  for (const [index, value] of [0.7, 1, 2].entries())
    assert.match(lod[index], new RegExp(`>${value} mm<\\/button>`));
  assert.match(lod[1], /aria-pressed="true"/);
  assert.ok(lod.every(button => !button.includes('disabled=""')));
  assert.doesNotMatch(html, /应用 LOD|<select/);
  assert.match(html, /aria-label="应用去抖"/);
  const stages = stageButtons(html);
  assert.equal(stages.length, 3);
  assert.ok(stages.every(button => !button.includes('disabled=""')));
  assert.match(stages[2], /aria-pressed="true"/);
  assert.ok(
    inputs(html).some(
      input => input.includes('value="5"') && input.includes('max="30"') && !input.includes('disabled=""')
    )
  );
  const subsetState = { ...performanceFixture, activeDpiStage: { current: 3, options: [2, 3] } };
  assert.equal(
    stageButtons(renderControls(subsetState)).length,
    3,
    'Every observed slot remains inspectable'
  );
  assert.equal(canApplyHardwareValue(subsetState, 'activeDpiStage', 1), false);
  assert.equal(canApplyHardwareValue(subsetState, 'activeDpiStage', 2), true);
});

test('shared LOD renders named levels for any driver without inventing millimeter measurements', () => {
  for (const adapterId of ['ninjutso-sora-v2', 'future-mouse-driver']) {
    const named = {
      ...performanceFixture,
      adapterId,
      liftOffDistance: { current: 1, options: [0, 1, 2], levels: { 0: 'ultra-low', 1: 'low', 2: 'medium' } }
    };
    const html = renderControls(named);
    const options = choiceButtons(html, '停止追踪等级');
    assert.equal(options.length, 3);
    for (const [index, label] of ['超低', '低', '中'].entries())
      assert.match(options[index], new RegExp(`>${label}<\\/button>`));
    assert.match(options[1], /aria-pressed="true"/);
    assert.doesNotMatch(html, /[012] mm/);
    assert.ok(options.every(button => !button.includes('disabled=""')));
  }
  const millimeters = renderControls({
    ...performanceFixture,
    liftOffDistance: { current: 0.7, options: [0.7, 1, 2] }
  });
  assert.match(choiceButtons(millimeters, '标称停止高度')[0], /aria-pressed="true"[^>]*>0\.7 mm<\/button>/);
});

test('linked-axis Save stays enabled when X matches the draft but Y still needs normalization', () => {
  const scalar = {
    ...fixture,
    dpi: { ...fixture.dpi, axes: 'xy' },
    telemetry: {
      ...fixture.telemetry,
      dpiY: 850,
      dpiStages: fixture.telemetry.dpiStages.map((row, index) => (index === 2 ? { x: 1600, y: 850 } : row))
    }
  };
  assert.doesNotMatch(dpiSave(renderControls(scalar)), /disabled=""/);
  const scalarEqual = {
    ...scalar,
    telemetry: { ...scalar.telemetry, dpiY: 1600, dpiStages: fixture.telemetry.dpiStages }
  };
  assert.match(dpiSave(renderControls(scalarEqual)), /disabled=""/);
  assert.match(dpiSave(renderControls({ ...scalar, dpi: { ...scalar.dpi, axes: 'x' } })), /disabled=""/);

  const staged = atStage(
    {
      ...performanceFixture,
      dpi: { ...performanceFixture.dpi, axes: 'xy' },
      telemetry: {
        ...performanceFixture.telemetry,
        dpiStages: performanceFixture.telemetry.dpiStages.map((row, index) =>
          index === 1 ? { x: 800, y: 850 } : row
        )
      }
    },
    2
  );
  assert.match(inputs(renderControls(staged))[0], /aria-label="档位 2 DPI"/);
  assert.doesNotMatch(dpiSave(renderControls(staged)), /disabled=""/);
  const stagedEqual = atStage(
    { ...staged, telemetry: { ...staged.telemetry, dpiStages: performanceFixture.telemetry.dpiStages } },
    2
  );
  assert.match(dpiSave(renderControls(stagedEqual)), /disabled=""/);
});

test('LOD allows exactly advertised fractional millimeters and each new write kind rejects missing or invalid bounds', () => {
  for (const value of [0.7, 1, 2])
    assert.equal(canApplyHardwareValue(performanceFixture, 'liftOffDistance', value), true);
  for (const value of [0, 0.8, 1.5, NaN, Infinity])
    assert.equal(canApplyHardwareValue(performanceFixture, 'liftOffDistance', value), false);
  for (const value of [0, 5, 30])
    assert.equal(canApplyHardwareValue(performanceFixture, 'debounce', value), true);
  for (const value of [-1, 31, 5.5, NaN])
    assert.equal(canApplyHardwareValue(performanceFixture, 'debounce', value), false);
  assert.equal(
    canApplyHardwareValue(
      { ...performanceFixture, debounce: { current: 5, min: 1, max: 9, step: 2 } },
      'debounce',
      6
    ),
    false
  );
  assert.equal(
    canApplyHardwareValue(
      { ...performanceFixture, debounce: { current: 5, min: 1, max: 9, step: 0 } },
      'debounce',
      5
    ),
    false
  );
  for (const kind of ['liftOffDistance', 'debounce', 'activeDpiStage']) {
    assert.equal(canApplyHardwareValue({ ...performanceFixture, [kind]: undefined }, kind, 1), false);
    assert.equal(canApplyHardwareValue({ ...performanceFixture, writeMode: 'read-only' }, kind, 1), false);
  }
  for (const value of [0, 4, 1.5, NaN])
    assert.equal(canApplyHardwareValue(performanceFixture, 'activeDpiStage', value), false);
  assert.equal(canApplyHardwareValue(performanceFixture, 'activeDpiStage', 2), true);
  assert.equal(canApplyHardwareValue({ ...performanceFixture, telemetry: {} }, 'activeDpiStage', 2), false);
});

test('one selected DPI editor preserves each advertised slot boundary and never enables unadvertised writes', () => {
  const html = renderControls(performanceFixture);
  assert.equal(stageButtons(html).length, 3);
  assert.equal(buttons(dpiSection(html)).filter(button => />保存<\/button>/.test(button)).length, 1);
  const fields = inputs(html).filter(input => input.includes('type="number"') && input.includes('DPI'));
  assert.equal(fields.length, 1);
  assert.ok(fields.every(input => !input.includes('disabled=""')));
  assert.equal(canApplyHardwareValue(performanceFixture, 'dpiStage', 1700, 1), true);
  for (const stage of [undefined, 0, -1, 4, 1.5, NaN])
    assert.equal(canApplyHardwareValue(performanceFixture, 'dpiStage', 1700, stage), false);
  assert.equal(canApplyHardwareValue(fixture, 'dpiStage', 1700, 1), false);
  assert.equal(canApplyHardwareValue(performanceFixture, 'dpiStage', 1750, 1), false);
  const partial = { ...performanceFixture, dpi: { ...fixture.dpi, editableStages: [2, 3] } };
  assert.equal(canApplyHardwareValue(partial, 'dpiStage', 1700, 1), false);
  const partialHtml = renderControls(partial);
  assert.equal(stageButtons(partialHtml).length, 3);
  assert.equal(
    inputs(partialHtml).find(input => input.includes('aria-label="档位 1 DPI"')),
    undefined,
    'An unselected slot has no duplicate editor'
  );
  const noActive = {
    ...partial,
    activeDpiStage: undefined,
    telemetry: { ...partial.telemetry, activeStage: undefined }
  };
  assert.match(
    inputs(renderControls(noActive)).find(input => input.includes('aria-label="档位 1 DPI"')),
    /disabled=""/
  );
});

test('direct Apply routes one operation with explicit consent and never writes other stage drafts', async () => {
  const calls = [];
  const session = Object.fromEntries(
    ['setDpi', 'setPollingRate', 'setLiftOffDistance', 'setDebounce', 'setActiveDpiStage', 'setDpiStage'].map(
      name => [
        name,
        async (...args) => {
          calls.push([name, ...args]);
          return { state: performanceFixture };
        }
      ]
    )
  );
  const cases = [
    ['dpi', 1700, undefined, ['setDpi', 1700, { confirm: true }]],
    ['pollingRate', 500, undefined, ['setPollingRate', 500, { confirm: true }]],
    ['liftOffDistance', 0.7, undefined, ['setLiftOffDistance', 0.7, { confirm: true }]],
    ['debounce', 7, undefined, ['setDebounce', 7, { confirm: true }]],
    ['activeDpiStage', 2, undefined, ['setActiveDpiStage', 2, { confirm: true }]],
    ['dpiStage', 1700, 1, ['setDpiStage', 1, 1700, { confirm: true }]]
  ];
  for (const [kind, value, stage, expected] of cases) {
    calls.length = 0;
    assert.equal((await performHardwareWrite(session, kind, value, stage)).state, performanceFixture);
    assert.deepEqual(calls, [expected]);
  }
  for (const kind of ['liftOffDistance', 'debounce', 'activeDpiStage', 'dpiStage']) {
    calls.length = 0;
    await assert.rejects(
      performHardwareWrite({ setDpi: session.setDpi, setPollingRate: session.setPollingRate }, kind, 1, 1)
    );
    assert.equal(calls.length, 0);
  }
});

test('stored DPI drafts survive stale rendering and show conflicts after a fresh external edit', async () => {
  const { createDpiDraftStore, dpiScalarSource } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  const selected = atStage(performanceFixture, 1);
  const store = createDpiDraftStore(),
    src = dpiScalarSource(selected, 'session', 1);
  store.dispatch({ type: 'edit', source: src, raw: '600' });
  const stale = renderControls(selected, { dpiDraftStore: store, readbackStale: true, connected: false });
  assert.match(
    inputs(stale).find(input => input.includes('档位 1 DPI')),
    /disabled=""[^>]*value="600"/
  );
  const changed = atStage(
    {
      ...selected,
      telemetry: {
        ...selected.telemetry,
        dpiStages: selected.telemetry.dpiStages.map((row, i) => (i === 0 ? { ...row, x: 1000 } : row))
      }
    },
    1
  );
  const html = renderControls(changed, { dpiDraftStore: store });
  assert.match(
    inputs(html).find(input => input.includes('档位 1 DPI')),
    /value="600"/
  );
  assert.match(html, /设备值或编辑规则已改变/);
  assert.match(html, /采用设备值/);
  assert.match(html, /保留草稿并重新确认/);
  assert.match(dpiSave(html), /disabled=""/);
});

test('native DPI UI uses registered offers even when legacy write capabilities cannot be read', async () => {
  const { createDpiOperationRegistry } = await vite.ssrLoadModule('/lib/protocols/dpi-operations.ts');
  const target = {
    kind: 'stored-bank',
    sessionId: 'native',
    deviceId: 'test',
    linkId: 'receiver',
    profileId: '2',
    bankId: 'dpi'
  };
  const port = createDpiOperationRegistry({
    snapshot: () => ({
      observed: {
        target,
        enabledSlots: [
          { id: '1', stage: 1, x: 800, y: 850 },
          { id: '2', stage: 2, x: 653, y: 1600 }
        ]
      },
      revision: { config: '1', capability: '1' },
      rules: [{ slotId: '1', axes: 'x-only', domain: { kind: 'values', values: [800, 10000, 10100] } }]
    }),
    write() {
      throw Error('SSR must not write');
    }
  });
  const native = {
    adapterId: 'fixture',
    model: 'Mouse',
    protocolVersion: 'test',
    writeMode: 'experimental-device',
    hardwareVerified: false,
    dpiControl: port.describe()
  };
  for (const key of ['dpi', 'dpiStageControls', 'dpiTable'])
    Object.defineProperty(native, key, {
      get() {
        throw Error(`Native UI read legacy capability: ${key}`);
      }
    });
  const html = renderControls(native, {
    onApplyDpi() {
      throw Error('SSR must not write');
    }
  });
  const fields = inputs(html).filter(input => input.includes('type="number"'));
  assert.equal(fields.length, 1);
  assert.match(fields[0], /value="800"/);
  assert.doesNotMatch(fields[0], /disabled=""/);
  assert.match(fields[0], /step="any"/);
  assert.equal(stageButtons(html).length, 2);
  assert.match(stageButtons(html)[1], /档位 2，653 DPI/);
  assert.doesNotMatch(html, /type="radio"|>当前<\/span>/);
  assert.match(dpiSection(html), />档位 1 DPI · X 轴<\/label>/);
  assert.match(dpiSection(html), /读取值: X 800 · Y 850<\/span>/);
  assert.doesNotMatch(dpiSection(html), /当前 DPI:/);
  assert.match(html, /档位切换暂不可用/);
  assert.equal(canApplyHardwareValue(native, 'activeDpiStage', 2), false);
  assert.equal(canApplyHardwareValue(native, 'dpiStage', 800, 2), false);
  native.dpiControl = {
    ...native.dpiControl,
    observed: { ...native.dpiControl.observed, activeSlotId: '2' }
  };
  const unbound = renderControls(native, {
    onApplyDpi() {
      throw Error('SSR must not write');
    }
  });
  assert.match(
    inputs(unbound).find(input => input.includes('type="number"')),
    /aria-label="档位 2 DPI"[^>]*disabled=""[^>]*value="653"/
  );
  assert.match(dpiSave(unbound), /disabled=""/);
});

test('a table draft hidden by remote stage removal stays visible in the archive until explicitly re-added', async () => {
  const { createDpiDraftStore, dpiTableSource } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  const before = {
    ...fixture,
    dpiTable: { min: 100, max: 26000, step: 100, minStages: 1, maxStages: 6, axes: 'independent' }
  };
  const store = createDpiDraftStore(),
    source = dpiTableSource(before, 'session', { stage: 3, axis: 'x' });
  store.dispatch({ type: 'edit', source, raw: '1800' });
  const state = {
    ...before,
    telemetry: { ...before.telemetry, activeStage: 1, dpiStages: before.telemetry.dpiStages.slice(0, 2) }
  };
  const props = {
    dpiDraftStore: store,
    dpiSessionId: 'session',
    onApplyCommand() {
      throw Error('SSR must not write');
    }
  };
  const archived = renderControls(state, props);
  assert.match(archived, /已隐藏档位的 DPI 草稿/);
  assert.match(archived, /DPI 3 X: 1800/);
  assert.doesNotMatch(archived, /aria-label="档位 3 X"/);
  store.dispatch({ type: 'edit', source: dpiTableSource(state, 'session', 'count'), raw: '3' });
  const visible = renderControls(state, props);
  assert.match(
    stageButtons(visible).find(button => button.includes('档位 3，')),
    /档位 3，1800 DPI/
  );
  assert.match(
    stageButtons(visible).find(button => button.includes('档位 3，')),
    />未保存<\/span>/
  );
  assert.equal(
    inputs(visible).find(input => input.includes('aria-label="档位 3 X"')),
    undefined,
    'Re-adding a slot preserves its draft without replacing the selected editor'
  );
  assert.doesNotMatch(visible, /hc-dpi-retained/);
});

const advancedFixture = {
  ...performanceFixture,
  motionSync: { current: false },
  angleSnapping: { current: false },
  angleTuning: { current: 0, min: -30, max: 30, step: 1 },
  sleepTimeout: { current: 5, min: 1, max: 30, step: 1 },
  telemetry: { ...performanceFixture.telemetry, sleepTimeoutSeconds: 300 }
};

test('device-reported discrete controls render exact debounce and sleep choices', () => {
  const state = {
    ...advancedFixture,
    debounce: { current: 4, min: 0, max: 20, step: 1, values: [0, 1, 2, 4, 8, 15, 20] },
    sleepTimeout: { current: 0.5, min: 0, max: 30, step: 1, values: [0, 1 / 6, 0.5, 1, 5, 10, 30] }
  };
  const performance = renderControls(state);
  const debounce = choiceButtons(performance, '去抖时间');
  assert.equal(debounce.length, 7);
  assert.match(debounce[3], /aria-pressed="true"[^>]*>4 ms<\/button>/);
  assert.doesNotMatch(debounce.join(''), />3 ms<\/button>/);
  const power = renderControls(state, { initialTab: 'power' });
  const sleep = choiceButtons(power, '闲置时间');
  assert.equal(sleep.length, 7);
  for (const label of ['关闭', '10 秒', '30 秒', '1 分钟', '30 分钟'])
    assert.ok(
      sleep.some(button => button.endsWith(`>${label}</button>`)),
      label
    );
  assert.match(sleep[2], /aria-pressed="true"[^>]*>30 秒<\/button>/);
  assert.doesNotMatch(sleep.join(''), />2 分钟<\/button>/);
  const busy = renderControls(state, { busy: true, initialTab: 'power' });
  assert.ok(choiceButtons(busy, '闲置时间').every(button => button.includes('disabled=""')));
  assert.doesNotMatch(performance + power, /<select/);
});

test('mixed stage axis bindings show the target behavior and do not offer an unbound Y-only change', () => {
  const state = {
    ...performanceFixture,
    dpi: { ...performanceFixture.dpi, axes: 'xy', stageAxes: { 1: 'xy', 2: 'x', 3: 'xy' } },
    telemetry: {
      ...performanceFixture.telemetry,
      dpiStages: [
        { x: 400, y: 400 },
        { x: 800, y: 850 },
        { x: 1600, y: 1500 }
      ]
    }
  };
  const linked = renderControls(atStage(state, 3));
  assert.match(dpiSection(linked), />档位 3 DPI · 双轴<\/label>/);
  assert.match(dpiSection(linked), /读取值: X 1,600 · Y 1,500<\/span>/);
  assert.doesNotMatch(dpiSave(linked), /disabled=""/);
  const xOnly = renderControls(atStage(state, 2));
  assert.match(dpiSection(xOnly), />档位 2 DPI · X 轴<\/label>/);
  assert.match(dpiSection(xOnly), /读取值: X 800 · Y 850<\/span>/);
  assert.equal(inputs(dpiSection(xOnly)).length, 1, 'An X-only operation must not invent a Y editor');
  assert.match(dpiSave(xOnly), /disabled=""/);
});

test('advanced controls preserve actual false and zero values and do not infer missing capabilities', () => {
  const html = renderControls(advancedFixture);
  const toggles = inputs(html).filter(input => input.includes('type="checkbox"'));
  assert.equal(toggles.length, 2);
  for (const toggle of toggles) {
    assert.match(toggle, /aria-checked="false"/);
    assert.doesNotMatch(toggle, /disabled=""/);
  }
  assert.match(html, /点击即应用/);
  const angle = inputs(html).find(input => input.includes('aria-label="调整角度"'));
  assert.match(angle, /value="0"/);
  assert.match(angle, /min="-30"/);
  assert.doesNotMatch(angle, /disabled=""/);
  assert.match(html, /应用角度/);
  const power = renderControls(advancedFixture, { initialTab: 'power' });
  const sleep = inputs(power).find(input => input.includes('aria-label="闲置时间"'));
  assert.match(sleep, /value="5"/);
  assert.doesNotMatch(sleep, /disabled=""/);
  assert.match(power, /应用休眠时间/);
  const unknown = renderControls(fixture);
  assert.ok(
    inputs(unknown)
      .filter(input => input.includes('type="checkbox"'))
      .every(input => input.includes('aria-checked="mixed"') && input.includes('disabled=""'))
  );
  assert.equal(
    inputs(unknown).find(input => input.includes('aria-label="调整角度"')),
    undefined
  );
});

test('advanced controls and actions stay disabled while busy, read-only or disconnected', () => {
  for (const [state, extra] of [
    [advancedFixture, { busy: true }],
    [advancedFixture, { connected: false }],
    [{ ...advancedFixture, writeMode: 'read-only' }, {}]
  ]) {
    for (const initialTab of ['performance', 'power']) {
      const html = renderControls(state, { ...extra, initialTab });
      assert.ok(inputs(html).every(input => input.includes('disabled=""')));
      const actions = buttons(html).filter(
        button => !button.includes('role="tab"') && !stageButtons(html).includes(button)
      );
      assert.ok(actions.every(button => button.includes('disabled=""')));
      if (extra.busy) assert.ok(stageButtons(html).every(button => button.includes('disabled=""')));
      if (extra.connected === false) assert.doesNotMatch(html, /aria-checked="false"|value="5"/);
    }
  }
});

test('a sleep sentinel shows as off in the power tab, never as an editable value', () => {
  const off = {
    ...advancedFixture,
    sleepTimeout: undefined,
    telemetry: { ...advancedFixture.telemetry, sleepTimeoutSeconds: null }
  };
  const power = renderControls(off, { initialTab: 'power' });
  assert.match(power, />关闭<\/span>/);
  assert.match(
    inputs(power).find(input => input.includes('aria-label="闲置时间"')),
    /disabled=""[^>]*value=""/
  );
  assert.doesNotMatch(power, /value="0"|value="5"/);
  const unknown = renderControls({ ...off, telemetry: {} }, { initialTab: 'power' });
  assert.doesNotMatch(unknown, />关闭<\/span>/);
});

const buttonFixture = {
  ...advancedFixture,
  buttonMappings: {
    buttons: [
      { id: 1, current: 1, options: [1] },
      { id: 2, current: 3, options: [1, 2, 3, 4, 5] },
      { id: 3, current: 2, options: [1, 2, 3, 4, 5] },
      { id: 4, current: 5, options: [1, 2, 3, 4, 5] },
      { id: 5, current: 4, options: [1, 2, 3, 4, 5] }
    ]
  }
};
const selectElements = html => html.match(/<select\b[^>]*>[\s\S]*?<\/select>/g) || [];

test('button mappings display each actual action independently without an unimplemented DPI button', () => {
  const html = renderControls(buttonFixture, { initialTab: 'buttons' });
  const selectors = selectElements(html);
  assert.equal(selectors.length, 5);
  const expected = [
    [1, '左键'],
    [3, '中键'],
    [2, '右键'],
    [5, '前进'],
    [4, '后退']
  ];
  expected.forEach(([action, label], index) => {
    assert.match(selectors[index], new RegExp(`<option value="${action}" selected="">${label}</option>`));
    assert.doesNotMatch(selectors[index], /disabled=""/);
  });
  assert.doesNotMatch(html, /DPI 键动作/);
  assert.match(html, /应用侧后键/);
  assert.match(html, /应用侧前键/);
  assert.doesNotMatch(html, />键盘动作<|>执行宏</);
  assert.equal((selectors[0].match(/<option /g) || []).length, 1); // Runtime protects the sole left-click mapping.
});

test('missing, unknown, busy, read-only and disconnected button mappings never gain defaults or writable rows', () => {
  const unknown = renderControls(fixture, { initialTab: 'buttons' });
  assert.doesNotMatch(unknown, /按键映射|左键动作|侧后键动作/);
  const partial = {
    ...buttonFixture,
    buttonMappings: { buttons: buttonFixture.buttonMappings.buttons.filter(button => button.id !== 3) }
  };
  assert.match(
    selectElements(renderControls(partial, { initialTab: 'buttons' }))[2],
    /disabled=""[^>]*>[\s\S]*value=""/
  );
  for (const [state, extra] of [
    [buttonFixture, { busy: true }],
    [buttonFixture, { connected: false }],
    [{ ...buttonFixture, writeMode: 'read-only' }, {}]
  ]) {
    const html = renderControls(state, { ...extra, initialTab: 'buttons' });
    assert.ok(inputs(html).every(input => input.includes('disabled=""')));
    const actions = (html.match(/<button\b[^>]*>/g) || []).filter(button => !button.includes('role="tab"'));
    assert.ok(actions.every(button => button.includes('disabled=""')));
  }
});

test('button write guards require the exact physical row, its advertised action, and only basic mouse actions', () => {
  assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', 4, 4), true);
  assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', 2, 1), false);
  assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', 1, 1), true);
  for (const button of [undefined, 0, -1, 6, 1.5, NaN])
    assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', 2, button), false);
  for (const action of [0, -1, 6, 0x1234, 1.5, NaN, Infinity, true])
    assert.equal(canApplyHardwareValue(buttonFixture, 'buttonMapping', action, 4), false);
  assert.equal(canApplyHardwareValue(fixture, 'buttonMapping', 4, 4), false);
  assert.equal(
    canApplyHardwareValue({ ...buttonFixture, writeMode: 'read-only' }, 'buttonMapping', 4, 4),
    false
  );
  const unsupported = {
    ...buttonFixture,
    buttonMappings: { buttons: [{ id: 4, current: 99, options: [1, 2, 3, 4, 5, 99] }] }
  };
  assert.equal(canApplyHardwareValue(unsupported, 'buttonMapping', 4, 4), false);
  assert.match(
    selectElements(renderControls(unsupported, { initialTab: 'buttons' }))[3],
    /disabled=""[^>]*>[\s\S]*value=""/
  );
  const ambiguous = {
    ...buttonFixture,
    buttonMappings: {
      buttons: [buttonFixture.buttonMappings.buttons[3], buttonFixture.buttonMappings.buttons[3]]
    }
  };
  assert.equal(canApplyHardwareValue(ambiguous, 'buttonMapping', 4, 4), false);
});

const storedStageFixture = {
  adapterId: 'endgame-op1-config',
  model: 'Endgame',
  protocolVersion: 'fixture',
  hardwareVerified: false,
  writeMode: 'experimental-device',
  dpiStageControls: {
    min: 50,
    max: 19000,
    step: 50,
    axes: 'xy',
    stages: [
      { stage: 1, value: 400 },
      { stage: 2, value: 800 },
      { stage: 3, value: 1600 },
      { stage: 4, value: 3200 }
    ]
  },
  telemetry: {
    firmware: 'fixture',
    dpiStages: [
      { x: 400, y: 400 },
      { x: 800, y: 850 },
      { x: 1600, y: 1600 },
      { x: 3200, y: 3200 }
    ]
  }
};
test('stored DPI stages remain editable without inventing a current stage or scalar DPI', () => {
  const html = renderControls(storedStageFixture);
  assert.match(html, /档位切换暂不可用/);
  assert.match(dpiSection(html), />档位 1 DPI · 双轴<\/label>/);
  assert.doesNotMatch(html, /type="radio"|>当前<\/span>/);
  const stages = stageButtons(html);
  assert.equal(stages.length, 4);
  assert.match(stages[0], /aria-pressed="true"/);
  assert.ok(stages.every(button => !button.includes('disabled=""')));
  for (const stage of [1, 2, 3, 4]) {
    assert.match(stages[stage - 1], new RegExp(`aria-label="档位 ${stage}，`));
    assert.equal(canApplyHardwareValue(storedStageFixture, 'dpiStage', 850, stage), true);
  }
  const fields = inputs(html).filter(input => input.includes('type="number"') && input.includes('DPI'));
  assert.equal(fields.length, 1);
  assert.ok(fields.every(input => !input.includes('disabled=""')));
  assert.match(fields[0], /aria-label="档位 1 DPI"[^>]*value="400"/);
  assert.equal(canApplyHardwareValue(storedStageFixture, 'dpi', 850), false);
  assert.equal(canApplyHardwareValue(storedStageFixture, 'activeDpiStage', 2), false);
  for (const stage of [undefined, 0, 5, 1.5, NaN])
    assert.equal(canApplyHardwareValue(storedStageFixture, 'dpiStage', 850, stage), false);
  for (const value of [0, 825, 19050, NaN])
    assert.equal(canApplyHardwareValue(storedStageFixture, 'dpiStage', value, 2), false);
  assert.equal(
    canApplyHardwareValue({ ...storedStageFixture, writeMode: 'read-only' }, 'dpiStage', 850, 2),
    false
  );
  const duplicate = {
    ...storedStageFixture,
    dpiStageControls: {
      ...storedStageFixture.dpiStageControls,
      stages: [
        { stage: 2, value: 800 },
        { stage: 2, value: 1600 }
      ]
    }
  };
  assert.equal(canApplyHardwareValue(duplicate, 'dpiStage', 850, 2), false);
  const sparseValues = {
    ...storedStageFixture,
    dpiStageControls: { ...storedStageFixture.dpiStageControls, values: [400, 800, 1600] }
  };
  assert.equal(canApplyHardwareValue(sparseValues, 'dpiStage', 850, 2), false);
  assert.equal(canApplyHardwareValue(sparseValues, 'dpiStage', 1600, 2), true);
});

test('stored editable stages retain explicitly reported stage switching when the current DPI is outside writable steps', () => {
  const state = {
    ...storedStageFixture,
    adapterId: 'future-mouse-driver',
    dpiStageControls: {
      ...storedStageFixture.dpiStageControls,
      axes: 'x',
      stages: [
        { stage: 1, value: 400 },
        { stage: 3, value: 1600 }
      ]
    },
    activeDpiStage: { current: 2, options: [1, 2, 3] },
    telemetry: {
      ...storedStageFixture.telemetry,
      activeStage: 2,
      dpiX: 653,
      dpiY: 850,
      dpiStages: [
        { x: 400, y: 400 },
        { x: 653, y: 850 },
        { x: 1600, y: 1600 }
      ]
    }
  };
  const html = renderControls(state);
  const stages = stageButtons(html);
  assert.equal(stages.length, 3, 'The observed active slot must not disappear behind the editable subset');
  assert.match(stages[1], /aria-pressed="true"/);
  assert.match(stages[1], />当前<\/span>/);
  assert.doesNotMatch(html, /档位切换暂不可用/);
  assert.ok(stages.every(button => !button.includes('disabled=""')));
  assert.match(
    inputs(html).find(input => input.includes('aria-label="当前 DPI"')),
    /disabled=""[^>]*value="653"/
  );
  for (const stage of [1, 3]) assert.equal(canApplyHardwareValue(state, 'dpiStage', 850, stage), true);
  assert.equal(canApplyHardwareValue(state, 'dpiStage', 800, 2), false);
  assert.equal(canApplyHardwareValue(state, 'activeDpiStage', 1), true);
  assert.equal(canApplyHardwareValue(state, 'dpi', 800), false);
});

test('selection factory and callback rerenders retain the live session; a new owner closes and reads once', async () => {
  const { h, selection, sessions, calls } = await mountedSession();
  h.rerender({
    selection: {
      ...selection,
      createSession: () => {
        throw Error('A live session must not be reset');
      }
    },
    onStatusChange: () => {}
  });
  await h.settle();
  assert.equal(sessions.length, 1);
  assert.equal(calls.filter(x => x === 'cancel').length, 0);
  h.rerender({ selection: { ...selection, owner: {} } });
  assert.equal(sessionControls(h).state, null);
  await new Promise(resolve => setTimeout(resolve, 0));
  await h.settle();
  assert.equal(sessions.length, 2);
  assert.equal(calls.filter(x => x === 'cancel').length, 1);
  assert.equal(calls.filter(x => x === 'close').length, 1);
  h.unmount();
  await h.settle();
  assert.equal(calls.filter(x => x === 'cancel').length, 2);
});

test('native ownership loss keeps disabled stale controls and diagnostic export with accurate provenance', async () => {
  const { h, downloads } = await mountedSession(fixture, { access: 'native' });
  h.rerender({ connected: false });
  const controls = sessionControls(h);
  assert.equal(controls.connected, false);
  assert.equal(controls.readbackStale, true);
  assert.equal(controls.state.dpi.current, 1600);
  assert.match(h.nodes().map(sessionText).join(''), /local Bridge session stopped/);
  assert.doesNotMatch(h.nodes().map(sessionText).join(''), /USB device disconnected/);
  diagnosticButton(h).props.onClick();
  assert.equal(downloads[0].data.source, 'mock');
  assert.equal(downloads[0].data.identityVerified, false);
  assert.equal(downloads[0].data.hardwareVerified, false);
  assert.equal(downloads[0].data.lastSuccessfulReadback.values.dpi, 1600);
  h.unmount();
});

test('existing Firmware display shows a fresh canonical observation and omits unavailable firmware', () => {
  const observed = { ...fixture, telemetry: { ...fixture.telemetry, firmware: '1.12' } };
  assert.match(renderControls(observed, { initialTab: 'config' }), /1\.12/);
  const omitted = { ...observed, telemetry: { ...observed.telemetry } };
  delete omitted.telemetry.firmware;
  assert.doesNotMatch(renderControls(omitted, { initialTab: 'config' }), /1\.12/);
  assert.match(
    renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry: observed.telemetry })),
    /1\.12/
  );
  assert.doesNotMatch(
    renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry: omitted.telemetry })),
    /1\.12/
  );
});

test('both existing Firmware readers show canonical HID++ case/build and clear the unavailable value', () => {
  const observed = {
    ...fixture,
    adapterId: 'logitech-hidpp20-wired',
    telemetry: { ...fixture.telemetry, firmware: 'aBc 34.56.B0000' }
  };
  assert.match(renderControls(observed, { initialTab: 'config' }), /aBc 34\.56\.B0000/);
  assert.match(
    renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry: observed.telemetry })),
    /aBc 34\.56\.B0000/
  );
  const omitted = {
    ...observed,
    telemetry: { ...observed.telemetry },
    featureIssues: [
      { feature: 'sensor', kind: 'read', message: 'HID++ active application firmware is unavailable.' }
    ]
  };
  delete omitted.telemetry.firmware;
  assert.doesNotMatch(renderControls(omitted, { initialTab: 'config' }), /aBc 34\.56\.B0000/);
  assert.doesNotMatch(
    renderToStaticMarkup(React.createElement(ReadOnlyTelemetry, { telemetry: omitted.telemetry })),
    /aBc 34\.56\.B0000/
  );
});
