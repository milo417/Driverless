import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {ScyroxVirtualDevice, installScyroxVirtualHid} from '../scripts/research/virtual-hid/scyrox-buttons-device.mjs';

const seed = JSON.parse(await readFile(new URL('../research/artifacts/scyrox-virtual-seed-20260909.json', import.meta.url), 'utf8'));
const capture = JSON.parse(await readFile(new URL('../research/artifacts/vendor-virtual-hid-scyrox-20260909.json', import.meta.url), 'utf8'));
const vite = await createServer({root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, appType: 'custom', optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false, ws: false}});
after(() => vite.close());
const {createScyroxSession} = await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const allow = {confirm: true};
const expectedWrites = capture.actions.flatMap(action => action.writes);
const config = bytes => Buffer.from(bytes).toString('hex');

async function connected({receiver = false, dataViewOffset = 0} = {}) {
  const device = new ScyroxVirtualDevice({...seed, ...(receiver ? {productId: 0xf5f4, transport: 5} : {})}, {delayMs: 0, dataViewOffset});
  const hid = installScyroxVirtualHid(device, {});
  const session = createScyroxSession(device, {confirmRead: true, timeoutMs: 300, settleMs: 0, hidApi: hid});
  await session.connect();
  return {device, hid, session};
}
async function exchange(device, bytes) {
  const reply = new Promise(resolve => device.addEventListener('inputreport', resolve, {once: true}));
  await device.sendReport(8, Uint8Array.from(bytes));
  const event = await reply;
  return [...new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength)];
}

test('official UI and Driverless produce identical SET bytes and final state on the independent oracle', async () => {
  const official = new ScyroxVirtualDevice(seed, {delayMs: 0});
  await official.open();
  for (const bytes of expectedWrites) assert.deepEqual(await exchange(official, bytes), bytes);
  const {device, session} = await connected();
  try {
    await session.setDpi(1200, allow);
    await session.setPollingRate(500, allow);
    await session.setLiftOffDistance(2, allow);
    await session.setDebounce(6, allow);
    await session.setSleepTimeout(5, allow);
    const state = await session.setAngleSnapping(true, allow);
    assert.deepEqual(device.writes, expectedWrites);
    assert.deepEqual(device.snapshot(), official.snapshot());
    assert.equal(config(device.snapshot().config), capture.final.configHex);
    assert.equal(state.hardwareVerified, false);
    assert.equal(device.evidence.hardwareVerified, false);
  } finally { await session.disconnect(); await official.close(); }
});

test('the independent device reproduces the recorded official-client read exchange from the explicit modeled seed', async () => {
  const path = 'output/browser/native-batch-20260909/scyrox-official-final.json';
  assert.ok(capture.captureFiles.includes(path));
  const retained = capture.retainedBrowserEvidence?.artifacts.find(row => row.path === path);
  assert.ok(retained, 'The recorded official-client exchange must be retained');
  assert.equal(retained.encoding, 'utf8');
  assert.equal(typeof retained.content, 'string');
  const bytes = Buffer.from(retained.content, 'utf8');
  assert.equal(bytes.length, retained.bytes);
  assert.equal(retained.sha256, '7fd8612d25b2a63de8aefb30e2c6f9b5ce7b4a0f44b0834c26a40bdeff628878');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), retained.sha256);
  const raw = JSON.parse(bytes);
  const device = new ScyroxVirtualDevice(seed, {delayMs: 0}); await device.open();
  let replies = 0;
  try {
    for (let i = 0; i < raw.events.length; i++) {
      const event = raw.events[i]; if (event.kind !== 'send') continue;
      const recorded = raw.events[i + 1]; assert.equal(recorded.kind, 'receive');
      assert.deepEqual(await exchange(device, event.bytes), recorded.bytes, `request ${i}`); replies++;
    }
    assert.ok(replies > 60);
    assert.equal(config(device.snapshot().config), capture.final.configHex);
  } finally { await device.close(); }
});

test('realistic asynchronous delivery honors nonzero DataView offsets and host buffer ownership', async () => {
  const {device, session} = await connected({dataViewOffset: 9});
  try {
    const state = await session.setDpi(1600, allow);
    assert.equal(state.dpi.current, 1600);
    const before = device.memory(); before.fill(0);
    const snapshot = device.snapshot(); snapshot.config.fill(0);
    assert.notDeepEqual(device.snapshot().config, snapshot.config);
    const trace = device.trace; trace.length = 0; assert.ok(device.trace.length > 0);
  } finally { await session.disconnect(); }
});

for (const kind of ['echo-without-store', 'transport-error', 'unrelated-byte-after-write', 'disconnect-after-write', 'identity-after-write']) {
  test(`fault ${kind}: no false successful setting or repeated SET`, async () => {
    const {device, session} = await connected({receiver: true});
    device.inject({kind, opcode: 7});
    try {
      await assert.rejects(session.setDpi(1200, allow));
      const writes = device.writes.length;
      assert.equal(writes, 1);
      await assert.rejects(session.setDpi(1600, allow));
      assert.equal(device.writes.length, writes);
    } finally { await session.disconnect(); }
  });
}

for (const kind of ['drop-response', 'bad-checksum', 'truncate-response', 'wrong-report-id']) {
  test(`fault ${kind} on fresh readback: rejects instead of trusting a valid write ACK`, async () => {
    const {device, session} = await connected();
    device.inject({kind, opcode: 8, afterWrite: true});
    try {
      await assert.rejects(session.setDpi(1200, allow));
      assert.equal(device.writes.length, 1);
      await assert.rejects(session.setDpi(1600, allow));
      assert.equal(device.writes.length, 1);
    } finally { await session.disconnect(); }
  });
  test(`fault ${kind} on ACK only: fresh full readback proves persistence without repeating SET`, async () => {
    const {device, session} = await connected();
    device.inject({kind, opcode: 7});
    try {
      const result = await session.setDpi(1200, allow);
      assert.equal(result.dpi.current, 1200);
      assert.equal(device.writes.length, 1);
      assert.ok(device.trace.filter(row => row.kind === 'send' && row.bytes[0] === 8).length > 100);
    } finally { await session.disconnect(); }
  });
}

test('stale configuration and profile/pairing changes stop writes before mutation', async () => {
  for (const variant of ['config', 'profile', 'pairing']) {
    const {device, session} = await connected({receiver: true});
    if (variant === 'config') device.mutateByte(200, 1);
    else if (variant === 'profile') device.mutateIdentity({profile: 3});
    else device.mutateIdentity({rfid: [1, 2, 3]});
    try { await assert.rejects(session.setDpi(1200, allow)); assert.equal(device.writes.length, 0); }
    finally { await session.disconnect(); }
  }
});

test('read timeout cancels delayed input and does not leak a response after close', async () => {
  const {device, session} = await connected();
  device.inject({kind: 'delay-response', opcode: 8, delayMs: 500});
  await assert.rejects(session.read());
  await session.disconnect(); const count = device.trace.length;
  await new Promise(resolve => setTimeout(resolve, 520));
  assert.equal(device.trace.length, count); assert.equal(device.opened, false);
});

test('malformed and unmodeled traffic never receives a blanket success or mutates memory', async () => {
  const device = new ScyroxVirtualDevice(seed, {delayMs: 0}); await device.open();
  const start = device.snapshot();
  const invalid = expectedWrites[0].slice(); invalid[15] ^= 1;
  await assert.rejects(device.sendReport(8, Uint8Array.from(invalid)), /checksum/);
  await assert.rejects(device.sendReport(0, Uint8Array.from(expectedWrites[0])), /report/);
  // Source opcode 9 is reset; it is explicitly outside the oracle's modeled subset.
  const reset = new Uint8Array(16); reset[0] = 9; reset[15] = 68;
  await assert.rejects(device.sendReport(8, reset), /not modeled/);
  await assert.rejects(device.sendReport(8, Uint8Array.from(expectedWrites[0].slice(1))), /length/);
  assert.deepEqual(device.snapshot(), start); assert.equal(device.writes.length, 0);
  await device.close();
});

test('sensor-specific memory cannot silently accept the other sensor DPI format', async () => {
  const device = new ScyroxVirtualDevice(seed, {delayMs: 0}); await device.open();
  // Independently frozen 3955 GET address 0x1b00 / length 6 and SET for 800 DPI.
  const wideRead = Uint8Array.of(8, 0, 27, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 36);
  const wideWrite = Uint8Array.of(7, 0, 27, 0, 6, 31, 3, 31, 3, 0, 17, 0, 0, 0, 0, 208);
  await assert.rejects(device.sendReport(8, wideRead), /not modeled for this sensor/);
  await assert.rejects(device.sendReport(8, wideWrite), /not modeled/);
  assert.deepEqual(device.snapshot().extended, []); assert.equal(device.writes.length, 0);
  await device.close();
  assert.throws(() => new ScyroxVirtualDevice({...seed, sensor: '3955'}), /extended DPI/);
  assert.throws(() => new ScyroxVirtualDevice({...seed, extendedHex: '00'.repeat(48)}), /3950/);
  const wide = new ScyroxVirtualDevice({...seed, sensor: '3955', mid: 5, extendedHex: '00'.repeat(48)}, {delayMs: 0});
  await wide.open();
  await assert.rejects(wide.sendReport(8, Uint8Array.from(expectedWrites[0])), /not modeled/);
  assert.deepEqual((await exchange(wide, wideRead)).slice(5, 11), Array(6).fill(0));
  await exchange(wide, wideWrite);
  assert.deepEqual((await exchange(wide, wideRead)).slice(5, 11), [31, 3, 31, 3, 0, 17]);
  await wide.close();
});

test('virtual permission filters never select unrelated USB identities or call native HID', async () => {
  const device = new ScyroxVirtualDevice(seed), target = {hid: {requestDevice() {throw Error('Native HID must never run');}}};
  const hid = installScyroxVirtualHid(device, target);
  assert.equal(target.hid, hid); assert.deepEqual(await hid.getDevices(), []);
  assert.deepEqual(await hid.requestDevice({filters: [{vendorId: 1}]}), []);
  assert.deepEqual(await hid.requestDevice({filters: [{vendorId: seed.vendorId, productId: seed.productId, usagePage: 0xff02}]}), [device]);
  assert.deepEqual(await hid.getDevices(), [device]); device.disconnect();
  assert.deepEqual(await hid.getDevices(), []);
});

test('expanded independent oracle verifies media and keyboard data before binding the physical button',async()=>{
  const bytes=Buffer.from(seed.configHex,'hex');bytes.set([1,1,0,83, 1,2,0,82, 1,4,0,80, 1,8,0,76, 1,16,0,68, 6,5,64,10],96);
  const device=new ScyroxVirtualDevice({...seed,configHex:bytes.toString('hex'),shortcutsHex:'a5'.repeat(192)},{delayMs:0});
  const hid=installScyroxVirtualHid(device,{}),session=createScyroxSession(device,{confirmRead:true,timeoutMs:300,settleMs:0,hidApi:hid});
  const initial=await session.connect(),expected=device.memory();assert.equal(initial.buttonActions.buttons[4].current,'mouse.forward');
  const media=await session.setButtonAction(5,'media.play-pause',allow);expected.set([2,130,205,0,66,205,0,245],384);expected.set([5,0,0,80],112);
  assert.deepEqual(device.memory(),expected);assert.equal(media.buttonActions.buttons[4].current,'media.play-pause');
  assert.deepEqual(device.writes.map(frame=>[frame[2]*256+frame[3],...frame.slice(5,5+frame[4])]),[[384,2,130,205,0,66,205,0,245],[112,5,0,0,80]]);
  const keyboard=await session.setKeyboardBinding(5,{usage:6,modifiers:1},allow);expected.set([4,128,1,0,129,6,0,65,6,0,64,1,0,193],384);
  assert.deepEqual(device.memory(),expected);assert.deepEqual(keyboard.buttonActions.buttons[4].keyboard,{usage:6,modifiers:1});
  assert.deepEqual(device.writes.slice(2).map(frame=>[frame[2]*256+frame[3],...frame.slice(5,5+frame[4])]),[[384,4,128,1,0,129,6,0,65,6,0],[394,64,1,0,193]]);
  assert.deepEqual(device.snapshot().config.slice(116,120),[6,5,64,10]);await session.disconnect();
});

test('expanded oracle refuses writes crossing shortcut or macro slots and unmodeled storage',async()=>{
  const device=new ScyroxVirtualDevice(seed,{delayMs:0});await device.open();const memory=device.memory();
  for(const [address,length] of [[287,2],[447,2],[448,1],[1151,2],[3072,4],[120,4]]){
    const frame=new Uint8Array(16);frame.set([7,0,address>>>8,address&255,length]);frame[15]=(85-frame.slice(0,15).reduce((sum,byte)=>sum+byte,8))&255;
    await assert.rejects(device.sendReport(8,frame),/not modeled/);
  }
  assert.deepEqual(device.memory(),memory);assert.equal(device.writes.length,0);await device.close();
});


test('independent Scyrox oracle persists literal macro bytes, matching button slots, and delete clearing',async()=>{
  const configBytes=Buffer.from(seed.configHex,'hex');configBytes.set([1,1,0,83,1,2,0,82,1,4,0,80,1,8,0,76,1,16,0,68,2,1,0,82],96);
  const device=new ScyroxVirtualDevice({...seed,configHex:configBytes.toString('hex')},{delayMs:0});
  const hid=installScyroxVirtualHid(device,{}),session=createScyroxSession(device,{confirmRead:true,timeoutMs:300,settleMs:0,hidApi:hid});
  try{
    await session.connect();const before=device.memory(),events=[{type:'key',usage:4,pressed:true},{type:'delay',milliseconds:250},{type:'key',usage:4,pressed:false},{type:'delay',milliseconds:0}];
    let state=await session.setMacro(4,events,allow);assert.deepEqual(state.macros.slots[3].events,events);
    const expected=before.slice(),header=new Uint8Array(31);header.fill(255);header.set([7,77,97,99,114,111,32,52]);
    expected.set(header,1920);expected.set([2,129,4,0,0,250,65,4,0,0,0,143],1951);
    assert.deepEqual(device.memory(),expected);assert.deepEqual(device.writes.at(-1).slice(2,6),[7,159,1,2]);
    state=await session.setMacroBinding(4,{slot:4,mode:'repeat',repeat:250},allow);assert.deepEqual(device.memory().slice(108,112),Uint8Array.of(6,3,250,82));
    assert.equal(state.macros.slots[3].references,1);
    state=await session.deleteMacro(4,allow);assert.equal(state.buttonActions.buttons[3].current,'mouse.disabled');assert.deepEqual(state.macros.slots[3].events,[]);
    assert.ok(device.memory().slice(1920,2304).every(byte=>byte===0));assert.equal(device.evidence.hardwareVerified,false);
  }finally{await session.disconnect();}
});
