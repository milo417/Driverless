// node --test research/tests/eeprom16-extract.test.mjs
// The ATK identity table is generated from a vendor bundle that is re-minified
// on every build. These cases pin the extractor to what the bundle declares
// about itself rather than to any minified identifier, and make an empty
// extraction fail loudly instead of silently erasing the shipped table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractAtkDevices, readAppVersion, ADMITTED_SENSORS } from '../../scripts/research/eeprom16-extract.mjs';

// Shaped exactly like the vendor bundle, with deliberately unfamiliar minified
// names: the real ones were `q5t` in 3.2.24, `h_t` in the 3.2.25 web bundle and
// `b2t` in the 3.2.25 desktop payload, so the extractor must not depend on any.
const filter = (pid, name, sensor, cidMid, extra = '') =>
  `{vendorId:14139,productId:${pid},usagePage:65284,usage:2,${extra}custom:{name:"${name}",sensor:Zz9.${sensor},mouseCidMid:"${cidMid}"}}`;

const BUNDLE = `
const Qq1=[{controller:zz9,meta:{deviceType:Ww8.MOUSE,solutionProvider:Vv7.COMPX},filters:[
  ${filter(4671, 'VXE R2 PLUS', 'PAW3395', '2,101')},
  ${filter(4672, 'VXE R2 PRO MAX', 'PAW3950Ultra', '2,114')},
  ${filter(4229, 'Wireless mouse 1k dongle', 'PAW3395', '2,9', 'receiver:!0,')},
  ${filter(4300, 'VXE R1 NK', 'PAW3395', '2,55')},
  ${filter(4301, 'ATK Unknown Sensor', 'PAW3311', '2,56')},
  {vendorId:9999,productId:1,usagePage:65284,usage:2,custom:{name:"Other vendor",sensor:Zz9.PAW3395,mouseCidMid:"2,57"}},
  {vendorId:14139,productId:4302,usagePage:65280,usage:2,custom:{name:"Wrong usage page",sensor:Zz9.PAW3395,mouseCidMid:"2,58"}}
]},
{controller:yy8,meta:{deviceType:Ww8.MOUSE,solutionProvider:Vv7.BITMOUSE},filters:[
  ${filter(5000, 'BitMouse model', 'PAW3395', '3,1')}
]},
{controller:xx7,meta:{deviceType:Ww8.KEYBOARD,solutionProvider:Vv7.COMPX},filters:[
  ${filter(6000, 'A keyboard', 'PAW3395', '4,1')}
]}];
getAppVersion(){return"3.2.25"}
const qH="3.5.27";
`;

test('device groups are found by what the bundle declares, not by a minified name', () => {
  const result = extractAtkDevices(BUNDLE);
  assert.equal(result.groupCount, 1, 'exactly the COMPX mouse group');
  assert.deepEqual(result.identities.map(row => row.model), ['VXE R2 PLUS', 'VXE R2 PRO MAX']);
  assert.deepEqual(result.receivers.map(row => row.productId), [4229]);
});

test('other solution providers and other device types are left out', () => {
  const {identities, receivers} = extractAtkDevices(BUNDLE);
  const every = [...identities, ...receivers];
  // BITMOUSE, HOLTEK, HECHI, EVISION and WAIZOWL ship in the same bundle and are
  // different silicon platforms; a keyboard is not a mouse.
  assert.ok(!every.some(row => row.productId === 5000), 'BITMOUSE group admitted');
  assert.ok(!every.some(row => row.productId === 6000), 'keyboard group admitted');
});

test('the existing admission rules still hold', () => {
  const {identities} = extractAtkDevices(BUNDLE);
  const pids = identities.map(row => row.productId);
  assert.ok(!pids.includes(4300), 'VXE R1 is excluded, its persistent writes differ');
  assert.ok(!pids.includes(4301), 'a sensor format this project has not decoded');
  assert.ok(!pids.includes(1), 'vendor id outside the admitted pair');
  assert.ok(!pids.includes(4302), 'usage page other than the configuration channel');
  for (const row of identities) assert.ok(ADMITTED_SENSORS.includes(row.sensor), row.sensor);
});

test('an empty extraction throws instead of reporting an empty table', () => {
  // The defect this replaces: a rebuilt bundle matched nothing, the generator
  // printed zero rows, and writing that output would have erased 118 candidates.
  assert.throws(() => extractAtkDevices('const x=1;'), /vendor bundle shape changed/);
  const noAdmitted = BUNDLE.replace(/PAW3395|PAW3950Ultra/g, 'PAW3311');
  assert.throws(() => extractAtkDevices(noAdmitted), /no admitted identity/);
});

test('every admitted row carries a byte-span anchor keyed by identity, not by symbol', () => {
  const {identities, receivers, anchors} = extractAtkDevices(BUNDLE);
  assert.equal(anchors.length, identities.length + receivers.length);
  for (const anchor of anchors) {
    assert.match(anchor.id, /^atk-filter-[0-9a-f]+-[0-9a-f]+-(\d+,\d+|receiver)$/);
    assert.match(anchor.sha256, /^[0-9a-f]{64}$/);
    assert.ok(anchor.byteEnd > anchor.byteStart);
  }
});

test('the application version is read from the product, never from a framework constant', () => {
  assert.equal(readAppVersion(BUNDLE), '3.2.25');
  // Vue sits in the same file and does not move when the product version does.
  assert.ok(BUNDLE.includes('"3.5.27"'));
  assert.notEqual(readAppVersion(BUNDLE), '3.5.27');
  assert.equal(readAppVersion('const _i="3.5.34";'), undefined);
});
