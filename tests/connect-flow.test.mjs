// The connect panel's step model, its notices, the production-only metadata
// origin, and that every string the connect flow shows exists in both languages.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', resolve: { alias: { '@': root } }, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const flow = await vite.ssrLoadModule('/lib/connect-flow.ts');
const { CatalogDeviceMismatchError } = await vite.ssrLoadModule('/lib/catalog-connection.ts');
const { metadataBaseFor } = await vite.ssrLoadModule('/lib/site-metadata.ts');
const { catalogListingsFor } = await vite.ssrLoadModule('/lib/catalog-lookup.ts');
const { english } = await vite.ssrLoadModule('/lib/messages.ts');

const han = /\p{Script=Han}/u;
const base = { choosing: false, chosen: true, retained: false, recognized: true, identificationOnly: false, disconnected: false, settings: 'working' };
const states = input => flow.connectSteps({ ...base, ...input }).map(step => `${step.id}:${step.state}`);

test('the steps say where a first-time user is', () => {
  // Nothing chosen yet, or the chooser is open.
  assert.deepEqual(states({ chosen: false }), ['choose:active', 'recognize:upcoming', 'settings:upcoming']);
  assert.deepEqual(states({ choosing: true }), ['choose:active', 'recognize:upcoming', 'settings:upcoming']);
  // A catalog choice is pending: the previous device's details do not count as chosen.
  assert.deepEqual(states({ retained: true }), ['choose:active', 'recognize:upcoming', 'settings:upcoming']);
  // A driver took the device: reading, ready, failed, unplugged.
  assert.deepEqual(states({}), ['choose:done', 'recognize:done', 'settings:active']);
  assert.deepEqual(states({ settings: 'ready' }), ['choose:done', 'recognize:done', 'settings:done']);
  assert.deepEqual(states({ settings: 'failed' }), ['choose:done', 'recognize:done', 'settings:problem']);
  assert.deepEqual(states({ settings: 'ready', disconnected: true }), ['choose:done', 'recognize:done', 'settings:problem']);
  // No driver: the flow ends in the result card, never in settings.
  assert.deepEqual(states({ recognized: false }), ['choose:done', 'recognize:attention', 'result:active']);
  assert.deepEqual(states({ recognized: false, disconnected: true }), ['choose:done', 'recognize:attention', 'result:problem']);
  // Identify-only catalog entries end in the result card too, even with a driver.
  assert.deepEqual(states({ identificationOnly: true }), ['choose:done', 'recognize:done', 'result:active']);
});

test('the live status sits on the furthest step reached', () => {
  const steps = [{ id: 'choose', state: 'done' }, { id: 'recognize', state: 'attention' }, { id: 'result', state: 'active' }];
  assert.equal(flow.liveStep(steps).id, 'result');
  assert.equal(flow.liveStep([{ id: 'choose', state: 'active' }, { id: 'recognize', state: 'upcoming' }, { id: 'settings', state: 'upcoming' }]).id, 'choose');
});

test('a closed or empty supported-devices chooser offers every HID device next', () => {
  const closed = Object.assign(new Error('No device selected.'), { name: 'NotFoundError' });
  for (const hasDevice of [false, true]) {
    assert.equal(flow.chooserErrorNotice(closed, 'supported', hasDevice).action, 'show-all');
    assert.equal(flow.emptyChoiceNotice('supported', hasDevice).action, 'show-all');
  }
  // With a device on screen, the notice says it is still there.
  assert.match(flow.emptyChoiceNotice('supported', true).en, /current device is unchanged/);
  assert.match(flow.emptyChoiceNotice('supported', false).en, /cannot configure it yet/);
  // The other choosers keep their own next step.
  assert.equal(flow.chooserErrorNotice(closed, 'all', false).action, 'guide');
  assert.equal(flow.chooserErrorNotice(closed, 'catalog', true).action, 'catalog');
  assert.equal(flow.chooserErrorNotice(new CatalogDeviceMismatchError(), 'catalog', true).action, 'catalog');
  assert.equal(flow.chooserErrorNotice(Object.assign(new Error('x'), { name: 'SecurityError' }), 'supported', false).action, 'guide');
  assert.equal(flow.emptyChoiceNotice('restore', false).action, 'guide');
  assert.equal(flow.emptyChoiceNotice('catalog', true).action, 'catalog');
});

test('every connect notice exists in Chinese and English', () => {
  const error = name => Object.assign(new Error(name), { name });
  const notices = [flow.NO_WEBHID_NOTICE, flow.CATALOG_MATCH_NOTICE,
    ...['supported', 'all', 'restore', 'catalog'].flatMap(mode => [false, true].flatMap(hasDevice => [
      flow.emptyChoiceNotice(mode, hasDevice),
      ...[error('NotFoundError'), error('NotAllowedError'), error('SecurityError'), new Error('other'), new CatalogDeviceMismatchError()].map(cause => flow.chooserErrorNotice(cause, mode, hasDevice)),
    ]))];
  for (const notice of notices) {
    assert.match(notice.zh, han, notice.en);
    assert.ok(notice.en && !han.test(notice.en), notice.en);
  }
});

test('metadata URLs use the public origin only in production', () => {
  assert.equal(metadataBaseFor({})?.href, undefined);
  assert.equal(metadataBaseFor({ PUBLIC_ORIGIN: 'https://driverless.click' }), undefined, 'not production');
  assert.equal(metadataBaseFor({ NODE_ENV: 'development', PUBLIC_ORIGIN: 'https://driverless.click' }), undefined);
  assert.equal(metadataBaseFor({ NODE_ENV: 'production' }), undefined, 'a local build of the release has no origin');
  assert.equal(metadataBaseFor({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'http://127.0.0.1:4173' }), undefined, 'npm run dev');
  assert.equal(metadataBaseFor({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://localhost:8443' }), undefined);
  assert.equal(metadataBaseFor({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://driverless.click/' }), undefined, 'not an exact origin');
  assert.equal(metadataBaseFor({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'not a url' }), undefined);
  assert.equal(metadataBaseFor({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://driverless.click' })?.href, 'https://driverless.click/');
});

test('the result card reads catalog listings for the USB ID, including local drivers', () => {
  const record = { id: 'r1', sourceId: 'fixture', brand: 'pid.codes', model: 'pid.codes Test mouse', protocol: 'x', identifiers: [{ vendorId: 0x1209, productId: 0x0001 }], identityKind: 'usb-product', sourceUrl: 'https://pid.codes/', upstreamStatus: 'not-stated', upstreamVerified: null, mouseLabStatus: 'catalog-only' };
  assert.deepEqual(catalogListingsFor([record], 0x1209, 0x0001), [{ name: 'pid.codes Test mouse', status: 'not-adapted' }]);
  assert.deepEqual(catalogListingsFor([record], 0x1209, 0x0002), []);
  // With no catalog at all, a USB ID a driver lists still shows up as supported.
  const scyrox = catalogListingsFor([], 0x3554, 0xf5f6);
  assert.ok(scyrox.length > 0);
  assert.ok(scyrox.every(listing => listing.status !== 'not-adapted'), JSON.stringify(scyrox));
});

test('every string the connect flow and guide show has both languages', async () => {
  const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  // t('中文') looks the English up in lib/messages.ts.
  for (const path of ['components/device-panel.tsx', 'components/guide.tsx', 'components/panel/device-research.tsx']) {
    const source = await read(path);
    const keys = [...source.matchAll(/\bt\(\s*(['"])((?:(?!\1).)+)\1\s*\)/g)].map(match => match[2]);
    assert.ok(keys.length > 0, path);
    for (const key of keys) assert.ok(english[key], `${path}: no English for ${key}`);
  }
  const guide = await read('components/guide.tsx');
  for (const key of [...guide.matchAll(/(?:title|copy):'([^']+)'/g)].map(match => match[1])) assert.ok(english[key], `guide step: ${key}`);
  // l('中文', 'English') pairs carry both languages inline.
  for (const path of ['components/device-panel.tsx', 'components/panel/device-result.tsx', 'components/panel/connect-steps.tsx', 'components/hardware-session.tsx']) {
    const source = await read(path);
    const pairs = [...source.matchAll(/\bl\(\s*\[?\s*(['`])((?:(?!\1).)*)\1\s*,\s*(['`])((?:(?!\3).)*)\3/g)].map(match => [match[2], match[4]]);
    const arrays = [...source.matchAll(/\[\s*'([^']*)'\s*,\s*'([^']*)'\s*\]/g)].map(match => [match[1], match[2]]);
    assert.ok(pairs.length + arrays.length >= 5, `${path}: found no language pairs to check`);
    for (const [zh, en] of [...pairs, ...arrays].filter(([zh]) => han.test(zh))) {
      assert.ok(en.trim() && !han.test(en), `${path}: English missing for ${zh}`);
    }
    for (const [zh, en] of pairs) assert.ok(han.test(zh) || zh === en || !/[a-z]{3}/i.test(zh), `${path}: Chinese missing for ${en}`);
  }
});

test('the guide says what applies on click and what needs Save', () => {
  const steps = Object.keys(english).filter(key => key.includes('点击即生效') && key.includes('保存'));
  assert.ok(steps.length >= 1);
  for (const key of steps) assert.match(english[key], /apply as soon as you click|apply on click/i);
  const answer = english['只有你操作设置时才会写入。开关和选项按钮点击即写入；数值和多字段表单点击「保存」或「应用」后才写入。每次写入后都会回读确认，结果不一致时会提示。如果写入时鼠标断开，修改可能已经生效，请重新连接并读取设置确认。'];
  assert.match(answer, /written as soon as you click/);
  assert.match(answer, /Save or Apply/);
  assert.match(answer, /reconnect and read the settings/);
  // The claims this guide replaced are gone for good.
  for (const stale of ['授权读取，写入另行确认', '上报会进入研究队列。少数精确匹配的设备可尝试实验性 DPI 与回报率控制，每次写入都需另行确认并回读。目录收录或审核通过不会自动开启控制；未知型号仍需协议适配与实机验证。', '连接后只读取设备结构。提交前可查看完整内容，不会修改鼠标设置。']) {
    assert.equal(english[stale], undefined, stale);
  }
});
