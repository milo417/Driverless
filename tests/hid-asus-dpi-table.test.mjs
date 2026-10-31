import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const { createAsusSession } = await vite.ssrLoadModule('/lib/protocols/asus-session.ts');
const { asusDpiTablePackets } = await vite.ssrLoadModule('/lib/protocols/asus-codec.ts');
const { canDispatchHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const consent = { confirm: true };
const pairs = (...values) => values.map(x => ({ x, y: x }));
const raw = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
// Independent pinned-source protocol fixture; no production codec or candidate
// imports, no vendor execution, no hardware capture. Two complete raw layouts.
const models = [
  { pid: 0x195c, count: 4, max: 16000, name: 'Keris', body: [0x12, 4, 0, 0xa5, 3, 0, 7, 0, 15, 0, 31, 0, 3, 0, 2, 0, 1, 0] },
  { pid: 0x1877, count: 2, max: 12000, name: 'Gladius II Origin', body: [0x12, 4, 0, 0xa5, 3, 0, 7, 0, 3, 0, 2, 0, 1, 0] },
  { pid: 0x18cd, count: 2, max: 12000, name: 'Gladius II Origin PNK LTD', body: [0x12, 4, 0, 0xa5, 3, 0, 7, 0, 3, 0, 2, 0, 1, 0] },
];
class TableDevice extends EventTarget {
  vendorId = 0x0b05; opened = false; sent = []; writes = []; profile = 1; active = 2; saves = 0; closes = 0;
  collections = [{ usagePage: 0xff01, usage: 1, children: [], featureReports: [], inputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }], outputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }] }];
  constructor(model = models[0]) {
    super(); this.model = model; this.productId = model.pid; this.settings = raw(...model.body);
    for (let index = model.body.length; index < 64; index++) this.settings[index] = (index * 29 + 17) & 255;
  }
  async open() { this.opened = true; }
  async close() { this.closes++; this.opened = false; }
  emit(bytes) { const storage = new Uint8Array(72); storage.set(bytes, 5); this.dispatchEvent(Object.assign(new Event('inputreport'), { device: this, reportId: 0, data: new DataView(storage.buffer, 5, 64) })); }
  async sendReport(id, data) {
    assert.equal(id, 0); assert.equal(this.opened, true); assert.equal(data.length, 64);
    const q = Uint8Array.from(data); this.sent.push(q); let reply;
    if (q[0] === 0x12) {
      assert.ok(q[1] === 0 || q[1] === 4); assert.ok(q.slice(2).every(byte => byte === 0));
      reply = q[1] === 4 ? this.settings.slice() : raw(0x12, 0, 0, 0, 7, 0, 1, 0, 0, 0, this.profile, this.active, 0, 9, 4, 2);
    } else {
      this.writes.push(q); reply = q.slice();
      if (q[0] === 0x51) {
        assert.equal(q[1], 0x31); assert.equal(q[3], 0); assert.ok(q[2] < this.model.count); assert.ok(q.slice(6).every(byte => byte === 0));
        if (q[2] !== this.ignoreStage) {
          this.draft ??= this.settings.slice(); this.draft.set(q.slice(4, 6), 4 + q[2] * 2);
          if (this.immediate) this.settings.set(q.slice(4, 6), 4 + q[2] * 2);
        }
      } else {
        assert.deepEqual(q, raw(0x50, 3)); this.saves++;
        if (!this.ignoreSave && this.draft) this.settings = this.draft.slice();
        this.draft = undefined;
      }
    }
    if (await this.onSend?.(q, this) === false) return;
    this.emit(reply);
  }
}
async function withSession(model, run) {
  const d = new TableDevice(model), s = createAsusSession(d, { confirmRead: true, timeoutMs: 40, settleAfterSaveMs: 0 });
  try { const state = await s.connect(); await run(d, s, state); } finally { await s.disconnect(); }
}
function expectedBody(before, values) {
  const result = before.slice(); values.forEach((value, index) => { const code = value / 100 - 1; result[4 + index * 2] = code & 255; result[5 + index * 2] = code >>> 8; }); return result;
}

for (const model of models) test(`ASUS ${model.name}: exact fixed-count linked table and complete preserved readback`, async () => withSession(model, async (d, s, state) => {
  assert.deepEqual(state.dpiTable, { min: 100, max: model.max, step: 100, minStages: model.count, maxStages: model.count, axes: 'linked' });
  const values = model.count === 4 ? [100, 1200, 8000, 16000] : [100, 12000], before = d.settings.slice(), start = d.sent.length;
  assert.equal(canDispatchHardwareCommand(state, s, { kind: 'dpiTable', stages: pairs(...values) }), true);
  const next = await s.setDpiTable(pairs(...values), consent);
  assert.deepEqual(d.settings, expectedBody(before, values)); assert.equal(d.active, 2); assert.equal(d.profile, 1); assert.equal(next.dpi.current, values[1]);
  assert.deepEqual(d.writes, values.map((value, index) => raw(0x51, 0x31, index, 0, value / 100 - 1, 0)).concat([raw(0x50, 3)]));
  assert.equal(d.saves, 1);
  const sequence = d.sent.slice(start);
  assert.deepEqual(sequence.slice(0, 6).map(q => q.slice(0, 2)), [raw(0x12, 0).slice(0, 2), raw(0x12, 4).slice(0, 2), raw(0x12, 0).slice(0, 2), raw(0x12, 0).slice(0, 2), raw(0x12, 4).slice(0, 2), raw(0x12, 0).slice(0, 2)]);
  const save = sequence.findIndex(q => q[0] === 0x50);
  assert.deepEqual(sequence.slice(save + 1).map(q => [...q.slice(0, 2)]), [[0x12, 0], [0x12, 4], [0x12, 0], [0x12, 0], [0x12, 4], [0x12, 0]]);
  for (let index = 6; index < save; index += 2) { assert.equal(sequence[index][0], 0x51); assert.deepEqual([...sequence[index + 1].slice(0, 2)], [0x12, 0]); }
}));

test('ASUS table codec rejects sparse/invalid/nonlinked values and variable counts', () => {
  const candidate = { dpiCount: 4, dpiMax: 16000 };
  assert.deepEqual(asusDpiTablePackets(pairs(100, 800, 1600, 16000), candidate), [raw(81, 49, 0, 0, 0, 0), raw(81, 49, 1, 0, 7, 0), raw(81, 49, 2, 0, 15, 0), raw(81, 49, 3, 0, 159, 0)]);
  for (const stages of [[], pairs(400, 800), pairs(400, 800, 1600, 3200, 6400), Array(4), pairs(0, 800, 1600, 3200), pairs(150, 800, 1600, 3200), pairs(100, 800, 1600, 16100), pairs(NaN, 800, 1600, 3200), [{ x: 400, y: 800 }, ...pairs(800, 1600, 3200)]]) assert.throws(() => asusDpiTablePackets(stages, candidate));
});

test('ASUS invalid table and missing consent do no I/O; unchanged table and unchanged slots never SET', async () => withSession(models[0], async (d, s) => {
  const start = d.sent.length;
  await assert.rejects(s.setDpiTable(pairs(100, 800, 1600, 3200))); await assert.rejects(s.setDpiTable(pairs(400, 800), consent));
  await assert.rejects(s.setDpiTable(Array(4), consent)); assert.equal(d.sent.length, start);
  await s.setDpiTable(pairs(400, 800, 1600, 3200), consent); assert.equal(d.writes.length, 0);
  await s.setDpiTable(pairs(400, 800, 2000, 3200), consent);
  assert.deepEqual(d.writes, [raw(81, 49, 2, 0, 19, 0), raw(80, 3)]);
}));

test('ASUS table is independent of unavailable active DPI and does not invent stage selection', async () => {
  const d = new TableDevice(); d.active = 0; const s = createAsusSession(d, { confirmRead: true, timeoutMs: 40, settleAfterSaveMs: 0 });
  try { const state = await s.connect(); assert.equal(state.dpi, undefined); assert.equal(state.dpiTable.maxStages, 4);
    const next = await s.setDpiTable(pairs(100, 200, 300, 400), consent); assert.equal(next.dpi, undefined); assert.equal(next.activeDpiStage, undefined); assert.equal(d.active, 0);
  } finally { await s.disconnect(); }
});

test('ASUS table captures caller values before queuing and blocks stale queued actions', async () => withSession(models[0], async (d, s) => {
  const stages = pairs(100, 200, 300, 400), first = s.setDpiTable(stages, consent), second = s.setDpiTable(pairs(500, 600, 700, 800), consent);
  stages[0].x = 16000; stages[0].y = 16000; stages.splice(1);
  const results = await Promise.allSettled([first, second]); assert.deepEqual(results.map(row => row.status), ['fulfilled', 'rejected']);
  assert.equal(d.settings[4], 0); assert.equal(d.settings[6], 1); assert.equal(d.saves, 1);
}));

for (const change of [d => d.settings[63] ^= 1, d => d.profile = 2, d => d.active = 1]) test('ASUS stale complete display snapshot prevents table SET', async () => withSession(models[0], async (d, s) => {
  change(d); await assert.rejects(s.setDpiTable(pairs(100, 200, 300, 400), consent), /changed/); assert.equal(d.writes.length, 0);
}));

for (const change of [d => d.profile = 2, d => d.active = 1]) test('ASUS profile/active transition after a table SET stops before the next SET/SAVE', async () => withSession(models[0], async (d, s) => {
  d.onSend = q => { if (q[0] === 0x51) change(d); };
  await assert.rejects(s.setDpiTable(pairs(100, 200, 300, 400), consent), /changed/); assert.equal(d.writes.length, 1); assert.equal(d.saves, 0);
}));

for (const fault of ['ignored-stage', 'ignored-save', 'neighbor', 'profile']) test(`ASUS ${fault} cannot publish an optimistic complete table`, async () => withSession(models[0], async (d, s) => {
  if (fault === 'ignored-stage') d.ignoreStage = 1;
  if (fault === 'ignored-save') d.ignoreSave = true;
  d.onSend = q => { if (q[0] === 0x50) { if (fault === 'neighbor') d.settings[63] ^= 1; if (fault === 'profile') d.profile = 2; } };
  let published = 0; s.addEventListener('statechange', () => published++);
  await assert.rejects(s.setDpiTable(pairs(100, 200, 300, 400), consent), /readback|verified/);
  assert.equal(published, 0); assert.equal(d.saves, 1); assert.equal(d.writes.length, 5); const start = d.sent.length;
  await assert.rejects(s.setDpiTable(pairs(500, 600, 700, 800), consent)); assert.equal(d.sent.length, start);
}));

for (const mode of ['lost-ack', 'cancel', 'send-reject']) test(`ASUS mid-table ${mode} leaves partial state uncertain and never saves/retries`, async () => withSession(models[0], async (d, s) => {
  d.immediate = true;
  d.onSend = q => { if (q[0] === 0x51 && q[2] === 1) { if (mode === 'cancel') s.cancel(); if (mode === 'send-reject') throw new Error('synthetic send rejection'); return false; } };
  await assert.rejects(s.setDpiTable(pairs(100, 200, 300, 400), consent)); assert.equal(d.settings[4], 0); assert.equal(d.writes.length, 2); assert.equal(d.saves, 0); assert.equal(d.opened, false);
  const start = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, start);
}));

test('capture-once: ASUS linked table validates the exact axis value it encodes',()=>{
 let reads=0;const row={get x(){return ++reads===1?400:800;},y:400};
 const packets=asusDpiTablePackets([row,{x:800,y:800}],{dpiCount:2,dpiMax:12000});
 assert.equal(reads,1);assert.deepEqual(packets[0],raw(0x51,0x31,0,0,3,0));
});
for(const model of models)test(`capture-once: ASUS ${model.name} does not turn a requested no-op into another DPI`,async()=>withSession(model,async(d,s,state)=>{
 const before=d.settings.slice(),rows=structuredClone(state.telemetry.dpiStages);let reads=0;
 rows[0]={get x(){return ++reads===1?400:800;},y:400};
 await s.setDpiTable(rows,consent);assert.equal(reads,1);assert.equal(d.writes.length,0);assert.deepEqual(d.settings,before);
}));
test('capture-once: ASUS accessor exceptions reject the promise before I/O',async()=>withSession(models[0],async(d,s,state)=>{
 const rows=structuredClone(state.telemetry.dpiStages),failure=new Error('caller axis failed'),sent=d.sent.length;
 rows[0]={get x(){throw failure;},y:400};let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(rows,consent);});await assert.rejects(pending,error=>error===failure);assert.equal(d.sent.length,sent);
}));

for(const mode of ['invalid-tail','valid-tail','sparse-tail','no-op-growth'])test(`DPI table outer capture asus: ${mode} cannot change the captured row list`,async()=>{
  const d=new TableDevice(models[0]),s=createAsusSession(d,{confirmRead:true,timeoutMs:40,settleAfterSaveMs:0});
  try{
    const before=await s.connect(),rows=structuredClone(before.telemetry.dpiStages),last=rows.length-1;
    if(mode==='invalid-tail')rows[last]={x:NaN,y:NaN};
    if(mode==='valid-tail')rows[last]={x:1200,y:1200};
    if(mode==='sparse-tail')delete rows[last];
    const expected=mode==='valid-tail'?rows.map(row=>({...row})):undefined;if(expected)expected[0]={x:800,y:800};
    let xReads=0,yReads=0;
    rows[0]={get x(){xReads++;if(mode==='no-op-growth')rows.push({x:1600,y:1600});else{rows[last]={x:NaN,y:NaN};rows.length=1;}return mode==='no-op-growth'?400:800;},get y(){yReads++;return mode==='no-op-growth'?400:800;}};
    const sent=d.sent.length;
    if(mode==='invalid-tail'||mode==='sparse-tail'){
      let pending;assert.doesNotThrow(()=>{pending=s.setDpiTable(rows,consent);});await assert.rejects(pending);assert.equal(d.sent.length,sent);assert.equal(d.opened,true);
    }else{
      const after=await s.setDpiTable(rows,consent);assert.equal(xReads,1);assert.equal(yReads,1);assert.deepEqual(after.telemetry.dpiStages,expected??before.telemetry.dpiStages);assert.equal(after.telemetry.activeStage,before.telemetry.activeStage);
      if(mode==='no-op-growth'){assert.equal(d.writes.length,0);assert.equal(d.saves,0);}else{assert.equal(d.saves,1);assert.equal(d.settings[10],11);}
    }
  }finally{await s.disconnect();}
});
