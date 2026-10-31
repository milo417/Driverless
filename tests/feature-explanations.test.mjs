// Explanatory metadata never supplies capabilities or write authority. Real
// controls are rendered from actual sessions using existing synthetic devices;
// there is no browser, USB device, firmware execution or E2E test here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { visibleMarkup } from './helpers/visible-markup.mjs';
import { Rival5Device } from './helpers/steelseries-rival5-device.mjs';
import { InzoneInfoDevice } from './helpers/inzone-info-device.mjs';
import { BequietInfoDevice } from './helpers/bequiet-info-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const bundle = await build({ absWorkingDir: root, bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  external: ['react', 'react-dom', 'react-dom/server'], loader: { '.css': 'empty' },
  stdin: { sourcefile: 'feature-explanations-test.tsx', resolveDir: root, loader: 'tsx', contents: `
    export {featureExplanation} from './lib/device-app/feature-explanations';
    export {HardwareControls} from './components/mouse-controls/hardware-controls';
    export {canApplyHardwareValue,canDispatchHardwareWrite,performHardwareWrite} from './lib/protocols/control-actions';
    export {createSteelSeriesRival5Session} from './lib/protocols/steelseries-rival5-session';
    export {createInzoneInfoSession} from './lib/protocols/inzone-info-session';
    export {createBequietInfoSession} from './lib/protocols/bequiet-info-session';
  ` },
  plugins: [{ name: 'source-alias', setup(builder) { builder.onResolve({ filter: /^@\// }, args => builder.resolve(`./${args.path.slice(2)}`, { resolveDir: root, kind: args.kind })); } }],
});
const bundleModule = { exports: {} }; new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(bundleModule, bundleModule.exports, require);
const { featureExplanation, HardwareControls, canApplyHardwareValue, canDispatchHardwareWrite, performHardwareWrite, createSteelSeriesRival5Session, createInzoneInfoSession, createBequietInfoSession } = bundleModule.exports;
const annotation = (extra = {}) => ({ schemaVersion: 1, observation: 'configuration-response', evidenceIds: ['fixture/source-evidence.json'], ...extra });
const writable = (extra = {}) => ({ adapterId: 'steelseries-rival5', model: 'Rival 5', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device',
  dpi: { current: 800, min: 100, max: 18000, step: 100 }, pollingRate: { current: 1000, options: [125, 500, 1000] }, telemetry: { dpiX: 800, pollingRateHz: 1000, batteryPercent: 78 }, ...extra });
const annotations = () => ({ dpi: annotation(), pollingRate: annotation(), telemetry: { dpiX: annotation(), pollingRateHz: annotation(), batteryPercent: annotation({ observation: 'cached-response' }) } });
function render(state, extra = {}) {
  const calls = [];
  const html = visibleMarkup(renderToStaticMarkup(React.createElement(HardwareControls, { state, connected: true,
    onApply: (...args) => calls.push(args), onApplyDpi: async (...args) => { calls.push(args); }, onApplyCommand: (...args) => calls.push(args), ...extra })));
  assert.deepEqual(calls, [], 'rendering is not a write action');
  return new JSDOM(html).window.document;
}
const textAndTitles = document => document.body.textContent + [...document.querySelectorAll('[title]')].map(node => node.title).join(' ');

async function readFixture(create, device, action) {
  const session = create(device, { confirmRead: true, timeoutMs: 1000 });
  try { const state = await session.connect(); return await action(state, session); }
  finally { await session.disconnect(); }
}

test('formatter returns bilingual configuration, source save-sequence and cached-reading explanations without mutation', () => {
  const state = writable({ featureMeta: annotations() }), before = structuredClone(state);
  for (const feature of ['dpi', 'pollingRate']) {
    const result = featureExplanation(state, feature); assert.equal(result.kind, 'configuration');
    assert.match(result.zh, feature === 'dpi' ? /当前配置的 DPI.*未测量传感器实际输出/ : /配置中的回报率.*未测量 USB 实际回报率/);
    assert.match(result.en, feature === 'dpi' ? /configuration; sensor output has not been measured/ : /configuration; the actual USB report rate has not been measured/);
    assert.match(result.zh, /尚未实机验证/); assert.match(result.en, /Not verified on physical hardware/);
  }
  state.featureMeta.dpi = annotation({ writeSequence: 'set-readback-save-readback', powerCyclePersistence: 'unverified' });
  const sequence = featureExplanation(state, 'dpi'); assert.equal(sequence.kind, 'save-sequence');
  assert.match(sequence.zh, /回读、发送保存命令并再次回读.*尚未验证断电后保留/);
  assert.match(sequence.en, /reads the setting back, sends a save command, then reads it back again.*Retention after power loss has not been verified/);
  const battery = featureExplanation(state, 'battery'); assert.equal(battery.kind, 'cached');
  assert.match(battery.zh, /缓存电量.*不是此刻的新采样/); assert.match(battery.en, /cached battery reading.*may not be a new sample/);
  state.featureMeta.dpi = before.featureMeta.dpi; assert.deepEqual(state, before, 'formatting leaves the published state and metadata unchanged');
});

test('absent, malformed and unknown-version metadata produce no explanation or verification claim', () => {
  assert.equal(featureExplanation(null, 'dpi'), null);
  const state = writable(); for (const feature of ['dpi', 'pollingRate', 'battery']) assert.equal(featureExplanation(state, feature), null);
  for (const malformed of [null, false, 1, 'configuration-response', {}, annotation({ schemaVersion: 2 }), annotation({ schemaVersion: '1' }),
    annotation({ evidenceIds: [] }), annotation({ evidenceIds: 'evidence' }), annotation({ evidenceIds: [''] }), annotation({ evidenceIds: ['source', 1] }),
    annotation({ observation: 'measured-sensor-output' }), annotation({ writeSequence: 'write-verified' }), annotation({ powerCyclePersistence: 'verified' })]) {
    for (const feature of ['dpi', 'pollingRate', 'battery']) {
      const meta = { dpi: malformed, pollingRate: malformed, telemetry: { batteryPercent: malformed } };
      assert.equal(featureExplanation(writable({ featureMeta: meta }), feature), null, `${feature}: ${JSON.stringify(malformed)}`);
    }
  }
  const untrusted = writable({ featureMeta: { dpi: annotation({ schemaVersion: 99 }) } });
  assert.equal(render(untrusted).querySelector('[data-feature-explanation]'), null, 'unknown metadata is not displayed as supported or verified');
});

test('unannotated fields are not read, including legacy controls beside telemetry annotations', () => {
  const state = { writeMode: 'read-only', telemetry: { dpiX: 800, pollingRateHz: 1000 } };
  for (const key of ['dpi', 'pollingRate']) Object.defineProperty(state, key, { get() { throw new Error(`Unannotated legacy field read: ${key}`); } });
  for (const feature of ['dpi', 'pollingRate', 'battery']) assert.equal(featureExplanation(state, feature), null);
  state.featureMeta = { telemetry: { dpiX: annotation(), pollingRateHz: annotation() } };
  for (const feature of ['dpi', 'pollingRate']) assert.equal(featureExplanation(state, feature).kind, 'configuration');
  assert.equal(featureExplanation(state, 'battery'), null);
});

test('annotations for missing or non-finite values are omitted rather than manufacturing readings', () => {
  const meta = annotations();
  for (const value of [undefined, null, NaN, Infinity, '800']) {
    const state = writable({ dpi: undefined, pollingRate: undefined, featureMeta: meta, telemetry: { dpiX: value, pollingRateHz: value, batteryPercent: value } });
    for (const feature of ['dpi', 'pollingRate', 'battery']) assert.equal(featureExplanation(state, feature), null, `${feature}: ${String(value)}`);
  }
  const state = writable({ dpi: undefined, pollingRate: undefined, telemetry: {}, featureMeta: meta });
  const document = render(state); assert.equal(document.querySelector('[data-feature-explanation]'), null);
  assert.doesNotMatch(textAndTitles(document), /缓存电量|当前电量|发送保存命令|实际回报率|cached battery/);
  const control = writable({ featureMeta: { dpi: annotation({ observation: 'cached-response' }), pollingRate: annotation({ observation: 'cached-response' }) } });
  assert.equal(featureExplanation(control, 'dpi'), null); assert.equal(featureExplanation(control, 'pollingRate'), null, 'battery cache prose cannot be applied to another field');
});

test('metadata cannot authorize a read-only Sony write or revoke a writable Rival control', async () => {
  const device = new InzoneInfoDevice();
  await readFixture(createInzoneInfoSession, device, async (state, session) => {
    const forged = { ...state, featureMeta: { dpi: annotation({ writeSequence: 'set-readback-save-readback', powerCyclePersistence: 'unverified' }), pollingRate: annotation({ writeSequence: 'set-readback-save-readback' }) } };
    const before = device.sends.length;
    for (const [kind, value] of [['dpi', 1600], ['pollingRate', 500]]) {
      assert.equal(canApplyHardwareValue(forged, kind, value), false); assert.equal(canDispatchHardwareWrite(forged, session, kind, value), false);
      // Even a caller that bypassed the UI authority check meets the adapter's own guard.
      await assert.rejects(performHardwareWrite(session, kind, value), /read-only/);
    }
    assert.equal(device.sends.length, before, 'forged explanatory save flow issues no setting command');
    const noMeta = writable(), fakeSession = { setDpi() { throw Error('Authority checks cannot dispatch'); }, setPollingRate() { throw Error('Authority checks cannot dispatch'); } };
    for (const [kind, value] of [['dpi', 1600], ['pollingRate', 500]]) {
      assert.equal(canApplyHardwareValue(noMeta, kind, value), true); assert.equal(canDispatchHardwareWrite(noMeta, fakeSession, kind, value), true);
      assert.equal(canDispatchHardwareWrite({ ...noMeta, featureMeta: { [kind]: { schemaVersion: 500 } } }, fakeSession, kind, value), true, 'unsupported display metadata does not affect existing capability validators');
    }
  });
});

test('actual Rival 5 controls explain save/readback and unknown power-cycle persistence while retaining write capabilities', async () => {
  const device = new Rival5Device();
  await readFixture(createSteelSeriesRival5Session, device, state => {
    const sent = device.sent.length, before = structuredClone(state), document = render(state), content = textAndTitles(document);
    assert.match(document.querySelector('[data-feature-explanation="dpi"]').textContent, /回读、发送保存命令并再次回读.*尚未验证断电后保留.*尚未实机验证/);
    const rate = [...document.querySelectorAll('h4')].find(node => node.textContent === '回报率'); assert.ok(rate);
    assert.match(document.querySelector('[data-feature-explanation="pollingRate"]').textContent, /发送保存命令并再次回读.*尚未验证断电后保留/);
    assert.doesNotMatch(content, /已验证断电后保留|实机验证通过|永久保存/);
    const rateButtons = [...document.querySelectorAll('[aria-label="回报率"] button')]; assert.ok(rateButtons.length > 1); assert.ok(rateButtons.every(button => !button.disabled));
    assert.equal(device.sent.length, sent); assert.equal(device.writes().length, 0); assert.deepEqual(state, before);
    const without = { ...state }; delete without.featureMeta;
    assert.equal(render(without).querySelector('[data-feature-explanation]'), null);
    assert.equal(canApplyHardwareValue(without, 'pollingRate', 500), true, 'metadata absence preserves the real device capability');
  });
});

test('actual Sony high-rate controls retain the original fallback issue and omit a fabricated rate or editable controls', async () => {
  const device = new InzoneInfoDevice(); device.settings[0] = 4;
  await readFixture(createInzoneInfoSession, device, state => {
    const sent = device.sends.length, before = structuredClone(state), document = render(state), issue = state.featureIssues.find(item => item.feature === 'polling-rate');
    assert.match(document.querySelector('[data-feature-explanation="dpi"]').textContent, /当前配置的 DPI.*未测量传感器实际输出.*不开放修改.*尚未实机验证/);
    assert.ok([...document.querySelectorAll('[data-feature-issue="polling-rate"]')].some(node => node.textContent === issue.label.zh));
    assert.match(issue.label.zh, /8000 Hz.*有线会回落到 1000 Hz/);
    assert.equal(state.telemetry.pollingRateHz, undefined); assert.equal(state.pollingRate, undefined);
    assert.equal(document.querySelector('[aria-label="回报率"]'), null, 'no configured or fallback rate is promoted to a choice');
    assert.ok([...document.querySelectorAll('input,select')].every(input => input.disabled), 'read-only telemetry creates no enabled editor');
    assert.equal(featureExplanation(state, 'pollingRate'), null); assert.equal(device.sends.length, sent); assert.deepEqual(state, before);
  });
});

test('actual be quiet controls distinguish known cached battery from an unknown level without inventing a percentage', async () => {
  for (const level of [78, 255]) {
    const device = new BequietInfoDevice(); device.level = level;
    await readFixture(createBequietInfoSession, device, state => {
      const sent = device.sends.length, before = structuredClone(state), document = render(state, { initialTab: 'power' }), content = textAndTitles(document);
      if (level === 78) {
        const label = [...document.querySelectorAll('h4')].find(node => node.textContent === '缓存电量'); assert.ok(label);
        assert.match(document.querySelector('[data-feature-explanation="battery"]').textContent, /缓存电量.*不是此刻的新采样.*尚未实机验证/); assert.match(document.body.textContent, /78%/);
        assert.doesNotMatch(document.body.textContent, /当前电量|充电中/);
      } else {
        assert.equal(state.telemetry.batteryPercent, undefined); assert.equal(featureExplanation(state, 'battery'), null);
        assert.match(content, /电量编码未知，已保留原始值/); assert.doesNotMatch(content, /\d+%|缓存电量|当前电量|充电中/);
      }
      assert.equal(document.querySelector('input,select'), null); assert.equal(device.sends.length, sent); assert.deepEqual(state, before);
    });
  }
});
