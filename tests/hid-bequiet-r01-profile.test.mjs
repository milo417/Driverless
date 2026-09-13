import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseWebProfileJson, WEB_PROFILE_LIMITS } from '../lib/protocols/bequiet-r01-profile-parser.ts';

const text = readFileSync(new URL('./fixtures/bequiet-r01-web-profile.json', import.meta.url), 'utf8');
const fresh = () => JSON.parse(text);

test('source envelope v1 and profile v3 remain distinct versions', () => {
  const view = parseWebProfileJson(text);
  assert.equal(view.document.version, 1);
  assert.equal(view.mice[0].profileVersion, 3);
  assert.deepEqual(view.mice.map(m => m.model), ['Dark Perk Ergo', 'Dark Perk Sym']);
  assert.deepEqual(view.mice.map(m => m.serial), ['TEST-ERGO', 'TEST-SYM']);
});

test('original text and all unrecognized JSON properties survive offline parsing', () => {
  const view = parseWebProfileJson(text);
  assert.equal(view.originalJson, text);
  assert.deepEqual(view.document.unknownFutureField, { nested: [1, null, false] });
  assert.equal(view.mice[0].config.settings.unrecognizedSetting, 231);
  assert.deepEqual(view.mice[0].config.macros, [{ opaque: 'preserve as data' }]);
  assert.equal(view.mice[0].config.activeDPILevel, 0);
  view.document.version = 99;
  assert.equal(view.originalJson, text);
});

test('profile selection uses explicit index and never drops active DPI index zero', () => {
  const input = fresh();
  input.profiles.push({ ...structuredClone(input.profiles[0]), id: 'synthetic-2', name: 'Second' });
  input.profiles[1].deviceSettings['vid=0x373f&pid=0x0003&serial=TEST-ERGO'].activeDPILevel = 2;
  const view = parseWebProfileJson(JSON.stringify(input));
  assert.equal(view.mice[0].profileIndex, 0); assert.equal(view.mice[2].profileIndex, 1);
  assert.equal(view.mice[0].config.activeDPILevel, 0); assert.equal(view.mice[2].config.activeDPILevel, 2);
});

test('dongle and bootloader keys do not become ordinary mouse profiles', () => {
  const input = fresh();
  for (const pid of ['0004', '0006', '0007', '0008', 'ffff']) input.profiles[0].deviceSettings[`vid=0x373f&pid=0x${pid}&serial=x`] = {};
  const view = parseWebProfileJson(JSON.stringify(input));
  assert.equal(view.mice.length, 2);
  assert.equal(view.issues.filter(i => i.startsWith('unselected-device-key')).length, 5);
  assert.ok(view.document.profiles[0].deviceSettings['vid=0x373f&pid=0x0007&serial=x']);
});

test('unknown profile revisions are retained without interpreting their devices', () => {
  const input = fresh(); input.profiles[0].version = 99;
  const view = parseWebProfileJson(JSON.stringify(input));
  assert.equal(view.mice.length, 0);
  assert.equal(view.document.profiles[0].version, 99);
  assert.deepEqual(view.issues, ['unrecognized-profile-version:0:99']);
});

test('desktop envelopes and unknown export versions are rejected', () => {
  for (const change of [{ platform: 'windows' }, { version: 2 }, { version: '1' }]) {
    assert.throws(() => parseWebProfileJson(JSON.stringify({ ...fresh(), ...change })), { code: 'profile-version' });
  }
  assert.throws(() => parseWebProfileJson('PK\u0003\u0004'), { code: 'profile-json' });
});

test('duplicate IDs and missing serials are visible without remapping', () => {
  const input = fresh();
  input.profiles.push(structuredClone(input.profiles[0]));
  input.profiles[0].deviceSettings['vid=0x373f&pid=0x0003&serial='] = {};
  const view = parseWebProfileJson(JSON.stringify(input));
  assert.ok(view.issues.includes('duplicate-profile-id:1'));
  assert.ok(view.issues.some(i => i.startsWith('empty-serial:0:')));
  assert.equal(view.mice.length, 5);
});

test('malformed profile metadata and maps fail with a shape error', () => {
  for (const profiles of [null, {}, [null], [{ id: 1 }]]) {
    assert.throws(() => parseWebProfileJson(JSON.stringify({ version: 1, platform: 'web', profiles })), { code: 'profile-shape' });
  }
  for (const key of ['deviceSettings', 'profileSettings']) {
    const input = fresh(); input.profiles[0][key] = [];
    assert.throws(() => parseWebProfileJson(JSON.stringify(input)), { code: 'profile-shape' });
  }
  assert.throws(() => parseWebProfileJson('null'), { code: 'profile-shape' });
});

test('profile data containing instruction strings or prototype keys remains inert', () => {
  const input = text.replace('"version": 1', '"__proto__": {"bequietR01Polluted": true}, "instruction": "execute nothing", "version": 1');
  const view = parseWebProfileJson(input);
  assert.equal(Object.prototype.bequietR01Polluted, undefined);
  assert.equal(view.document.__proto__.bequietR01Polluted, true);
  assert.equal(view.document.instruction, 'execute nothing');
});

test('local file, depth, node and profile-count limits are enforced', () => {
  assert.throws(() => parseWebProfileJson(' '.repeat(WEB_PROFILE_LIMITS.bytes + 1)), { code: 'profile-size' });
  assert.throws(() => parseWebProfileJson('['.repeat(70) + '0' + ']'.repeat(70)), { code: 'profile-size' });
  const nodes = JSON.stringify({ version: 1, platform: 'web', profiles: [], extra: Array(200001).fill(0) });
  assert.throws(() => parseWebProfileJson(nodes), { code: 'profile-size' });
  const input = fresh(); input.profiles = Array(257).fill(input.profiles[0]);
  assert.throws(() => parseWebProfileJson(JSON.stringify(input)), { code: 'profile-shape' });
});

test('overflowing numeric JSON and malformed JSON do not become valid profiles', () => {
  assert.throws(() => parseWebProfileJson('{"extra":1e400}'), { code: 'profile-number' });
  assert.throws(() => parseWebProfileJson('{'), { code: 'profile-json' });
  assert.throws(() => parseWebProfileJson(5), { code: 'profile-size' });
});
