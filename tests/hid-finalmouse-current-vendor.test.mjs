import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {FinalmouseSnapshotDevice} from './helpers/finalmouse-snapshot-device.mjs';

const vite = await createServer({root:fileURLToPath(new URL('..', import.meta.url)), configFile:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false, ws:false}});
after(() => vite.close());
const {createFinalmouseSession} = await vite.ssrLoadModule('/lib/protocols/finalmouse-session.ts');
const create = device => createFinalmouseSession(device, {confirmRead:true, timeoutMs:30});
const consent = {confirm:true};

// Vendor facts pinned to idjvmUDg.js SHA-256 8a78acbf01f69f855eb0ca089db04709c30812ac876c67fd803522c8edcd11c2:
// CLICK_MODE [right mode,left mode,right release,left release]; SLX mapper ignores
// legacy LOD 0x15. Literal fixture bytes are independent of production codecs.
for (const pid of [0x0300,0x0301,0x0310,0x0311]) {
  test(`current SLX ${pid.toString(16)} legacy LOD echo grants no write permission`, async () => {
    const device = new FinalmouseSnapshotDevice(pid), session = create(device);
    try {
      const state = await session.connect();
      assert.equal(state.liftOffDistance, undefined);
      const count = device.io.length;
      await assert.rejects(session.setLiftOffDistance(2, consent), /unavailable/);
      assert.equal(device.io.length, count);
      await session.setDpi(1200, consent);
      assert.equal(device.lod,1);
      assert.deepEqual(device.writes().map(q => [...q.slice(0,5)]), [[4,0x90,2,0xb0,4]]);
    } finally {await session.disconnect();}
  });

  for (const payload of [[1,0,0,2], [2,3]]) test(`current SLX ${pid.toString(16)} unreviewed click payload ${payload.length}/${payload[0]} hides dependent writes`, async () => {
    const device = new FinalmouseSnapshotDevice(pid), session = create(device);
    device.click = [...payload];
    try {
      const state = await session.connect();
      assert.equal(state.settingGroups.some(group => group.id.startsWith('tmr')),false);
      const count = device.io.length;
      for (const [id, values] of [['tmrClickMode',{left:0,right:1}],['tmrLeftActuation',{actuationMm:0.2}],['tmrRightActuation',{actuationMm:0.2}]]) {
        await assert.rejects(session.setSettingGroup(id, values, consent), /unavailable/);
      }
      assert.equal(device.io.length,count);
      await session.setDpi(1200,consent);
      assert.deepEqual(device.click,payload);
      assert.equal(device.writes().some(q => [31,53].includes(q[1]&127)),false);
    } finally {await session.disconnect();}
  });
}

test('established legacy click capability changing to release layout rejects before SET', async () => {
  const device = new FinalmouseSnapshotDevice(), session = create(device);
  try {
    assert.ok((await session.connect()).settingGroups.some(group => group.id==='tmrClickMode'));
    device.click = [1,1,0,2];
    await assert.rejects(session.setSettingGroup('tmrClickMode',{left:0,right:1},consent), /length/);
    assert.equal(device.writes().length,0);
    assert.deepEqual(device.click,[1,1,0,2]);
  } finally {await session.disconnect();}
});
