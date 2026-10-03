import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createProtocolTestServer } from './helpers/vite.mjs';
import { AulaMemoryDevice, aulaFrame } from './helpers/aula-memory-device.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const { createAulaSession } = await vite.ssrLoadModule('/lib/protocols/aula-session.ts');
const { decodeAulaActiveStage } = await vite.ssrLoadModule('/lib/protocols/aula-codec.ts');
const { encodeEepromActiveStageWrite, encodeEepromConfigWrite } = await vite.ssrLoadModule(
  '/lib/protocols/eeprom16-codec.ts'
);
const { canApplyHardwareCommand, performHardwareCommand } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/aula-native-active-stage.json', import.meta.url), 'utf8')
);
const id = 'aula-active-dpi-stage',
  yes = { confirm: true };
const command = stage => ({ kind: 'settingGroup', groupId: id, values: { stage } });
const group = state => state.settingGroups?.find(g => g.id === id);
const select = (s, stage) => s.setSettingGroup(id, { stage }, yes);
function device(count = 6, index = 0) {
  const d = new AulaMemoryDevice();
  d.scalar(2, count);
  d.scalar(4, index);
  return d;
}
const session = (d, options = {}) => createAulaSession(d, { timeoutMs: 100, ...options });

for (const vector of oracle.vectors)
  test(`AULA original active-stage vector ${vector.wireIndex}`, () => {
    assert.equal(vector.frames[0].reportId, 8);
    assert.equal(
      Buffer.from(encodeEepromActiveStageWrite(vector.wireIndex)).toString('hex'),
      vector.frames[0].hex
    );
  });
test('AULA stage encoder is bounded without widening general EEPROM writes', () => {
  for (const index of [-1, 8, NaN, Infinity, 1.5, true, '1'])
    assert.throws(() => encodeEepromActiveStageWrite(index));
  assert.throws(() => encodeEepromConfigWrite(4, Uint8Array.of(0, 85)), /range/);
});
for (const [count, index] of [
  [1, 0],
  [3, 2],
  [8, 7]
])
  test(`AULA publishes only the observed ${count} stages with one-based current ${index + 1}`, async () => {
    const d = device(count, index),
      s = session(d);
    try {
      const state = await s.connect();
      assert.deepEqual(decodeAulaActiveStage(d.flash), { count, index });
      assert.equal(group(state).section, 'performance');
      assert.equal(group(state).fields[0].current, index + 1);
      assert.deepEqual(
        group(state).fields[0].options,
        Array.from({ length: count }, (_, i) => i + 1)
      );
      for (const key of ['dpi', 'dpiTable', 'dpiStageControls', 'activeDpiStage'])
        assert.equal(state[key], undefined);
      assert.equal(state.telemetry.dpiStages, undefined);
      const n = d.sends.length;
      await select(s, index + 1);
      assert.equal(d.writes().length, 0);
      assert.equal(d.sends.slice(n).filter(q => q[0] === 8).length, 52);
    } finally {
      await s.disconnect();
    }
  });
for (const [name, mutate] of [
  ['zero count', d => d.scalar(2, 0)],
  ['count above storage', d => d.scalar(2, 9)],
  ['index equals count', d => d.scalar(4, 6)],
  ['index above count', d => d.scalar(4, 255)],
  ['count checksum', d => d.flash[3]++],
  ['index checksum', d => d.flash[5]++],
  ['missing page', d => d.failedPages.add(0)]
])
  test(`AULA stage unavailable for ${name}, restored only by refresh`, async () => {
    const d = device(),
      s = session(d);
    mutate(d);
    try {
      const state = await s.connect();
      assert.equal(group(state), undefined);
      assert.ok(state.featureIssues.some(i => i.feature === 'dpi'));
      assert.ok(state.motionSync);
      const n = d.sends.length;
      await assert.rejects(select(s, 2));
      assert.equal(d.sends.length, n);
      d.scalar(2, 3);
      d.scalar(4, 0);
      d.failedPages.clear();
      assert.deepEqual(group(await s.read()).fields[0].options, [1, 2, 3]);
    } finally {
      await s.disconnect();
    }
  });
test('AULA active-stage command is reachable without numeric DPI and writes exactly two bytes', async () => {
  const d = device(8),
    s = session(d);
  try {
    const state = await s.connect(),
      before = d.flash.slice();
    assert.equal(canApplyHardwareCommand(state, command(8)), true);
    assert.equal(canApplyHardwareCommand(state, command(9)), false);
    assert.equal(canApplyHardwareCommand(state, command(1)), true);
    const phases = [];
    s.addEventListener('writephasechange', e => phases.push(e.detail));
    d.sends = [];
    const after = await performHardwareCommand(s, command(8));
    assert.equal(group(after.state).fields[0].current, 8);
    assert.deepEqual(phases, ['checking', 'sending', 'verifying']);
    const expected = before.slice();
    expected[4] = 7;
    expected[5] = 78;
    assert.deepEqual(d.flash, expected);
    assert.equal(d.writes().length, 1);
    assert.equal(Buffer.from(d.writes()[0]).toString('hex'), oracle.vectors.at(-1).frames[0].hex);
    const write = d.sends.findIndex(q => q[0] === 7);
    assert.equal(d.sends.slice(0, write).filter(q => q[0] === 8).length, 52);
    assert.equal(d.sends.slice(write + 1).filter(q => q[0] === 8).length, 52);
    assert.equal(d.sends.slice(write + 1).filter(q => q[0] === 8 && q[3] === 0).length, 2);
  } finally {
    await s.disconnect();
  }
});
test('AULA stage input shape, consent, and returned-state mutation cannot bypass snapshot bounds', async () => {
  const d = device(3),
    s = session(d);
  try {
    const state = await s.connect();
    group(state).fields[0].options.push(8);
    group(state).fields[0].current = 2;
    const n = d.sends.length;
    for (const stage of [0, 4, 8, true, '2', 1.5, NaN, Infinity]) await assert.rejects(select(s, stage));
    for (const values of [null, [], {}, { stage: 2, count: 8 }, { index: 2 }])
      await assert.rejects(s.setSettingGroup(id, values, yes));
    await assert.rejects(s.setSettingGroup('aula-stage-count', { stage: 2 }, yes));
    await assert.rejects(s.setSettingGroup(id, { stage: 2 }));
    assert.equal(d.sends.length, n);
    assert.equal(group((await select(s, 2)).state).fields[0].current, 2);
  } finally {
    await s.disconnect();
  }
});
test('AULA missing profile keeps stage visible but read-only at command and session boundaries', async () => {
  const d = device(),
    s = session(d);
  d.failedProfile = true;
  try {
    const state = await s.connect();
    assert.ok(group(state));
    assert.equal(state.writeMode, 'read-only');
    assert.equal(canApplyHardwareCommand(state, command(2)), false);
    const n = d.sends.length;
    await assert.rejects(select(s, 2), e => e.code === 'read-only');
    assert.equal(d.sends.length, n);
  } finally {
    await s.disconnect();
  }
});
for (const [name, mutate] of [
  ['count', d => d.scalar(2, 5)],
  ['index', d => d.scalar(4, 2)],
  ['profile', d => d.profile++],
  ['identity', d => (d.mid = 8)],
  ['raw value', d => d.flash[12]++],
  ['raw color', d => d.flash[44]++],
  ['known mask', d => d.failedPages.add(250)],
  ['required page', d => d.failedPages.add(0)],
  ['profile loss', d => (d.failedProfile = true)]
])
  test(`AULA stage preflight rejects ${name} drift without SET and requires refresh`, async () => {
    const d = device(),
      s = session(d);
    try {
      await s.connect();
      mutate(d);
      await assert.rejects(select(s, 2), e => e.refresh === true);
      assert.equal(d.writes().length, 0);
      const n = d.sends.length;
      await assert.rejects(select(s, 2));
      assert.equal(d.sends.length, n);
    } finally {
      await s.disconnect();
    }
  });
test('AULA queued stage edit binds the invocation snapshot before another write publishes', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    const first = s.setMotionSync(false, yes),
      second = select(s, 2);
    await first;
    const n = d.sends.length;
    await assert.rejects(second, e => e.code === 'stale');
    assert.equal(d.sends.length, n);
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
for (const [name, mutate] of [
  ['ignored SET', d => (d.ignoreWrite = true)],
  ['count', d => (d.afterWrite = () => d.scalar(2, 5))],
  ['profile', d => (d.afterWrite = () => d.profile++)],
  ['identity', d => (d.afterWrite = () => (d.mid = 8))],
  ['stored value', d => (d.afterWrite = () => d.flash[12]++)],
  ['color', d => (d.afterWrite = () => d.flash[44]++)],
  ['neighbor', d => (d.afterWrite = () => d.flash[259]++)],
  ['known page loss', d => (d.afterWrite = () => d.failedPages.add(250))],
  ['stage page loss', d => (d.afterWrite = () => d.failedPages.add(0))],
  ['bad stage pair', d => (d.afterWrite = () => d.flash[5]++)]
])
  test(`AULA stage readback rejects ${name} with one SET and no confirmed publication`, async () => {
    const d = device(),
      s = session(d);
    try {
      await s.connect();
      let publishes = 0;
      s.addEventListener('statechange', () => publishes++);
      mutate(d);
      await assert.rejects(select(s, 2), e => e.mayHaveChanged === true && e.refresh === true);
      assert.equal(d.writes().length, 1);
      assert.equal(publishes, 0);
      const n = d.sends.length;
      await assert.rejects(select(s, 2));
      assert.equal(d.sends.length, n);
    } finally {
      await s.disconnect();
    }
  });
test('AULA stage edit preserves its known subset without claiming unread pages', async () => {
  const d = device(),
    s = session(d);
  d.failedPages.add(250);
  try {
    await s.connect();
    assert.equal(group((await select(s, 2)).state).fields[0].current, 2);
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
test('AULA stage replies retain GET address selection and source SET acknowledgement semantics', async () => {
  const d = device(),
    s = session(d);
  try {
    await s.connect();
    d.onSend = q => {
      d.emit(aulaFrame(q[0] === 7 ? 8 : 7, [], 230));
      if (q[0] === 8) d.emit(aulaFrame(8, Array(10).fill(255), ((q[2] << 8) | q[3]) === 0 ? 10 : 0));
    };
    d.transform = (frame, q) => (q[0] === 7 ? aulaFrame(7, [], 123) : frame);
    assert.equal(group((await select(s, 2)).state).fields[0].current, 2);
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['bad length', 'checksum', 'status', 'timeout', 'send failure'])
  test(`AULA stage SET ${fault} never retries or publishes success`, async () => {
    const d = device(),
      s = session(d);
    try {
      await s.connect();
      let publishes = 0;
      s.addEventListener('statechange', () => publishes++);
      if (fault === 'send failure')
        d.onSend = q => {
          if (q[0] === 7) throw Error('Synthetic SET failure');
        };
      else
        d.transform = (frame, q) => {
          if (q[0] !== 7) return frame;
          if (fault === 'timeout') return null;
          if (fault === 'bad length') return frame.slice(0, 15);
          if (fault === 'status') return aulaFrame(7, [], 4, 1);
          frame[15] ^= 1;
          return frame;
        };
      await assert.rejects(select(s, 2), e => e.mayHaveChanged === true);
      assert.equal(d.writes().length, 1);
      assert.equal(publishes, 0);
    } finally {
      await s.disconnect();
    }
    assert.equal(d.closes, 1);
  });
for (const phase of ['preflight', 'SET', 'readback'])
  test(`AULA stage disconnect during ${phase} blocks late replies and queued work`, async () => {
    const d = device(),
      s = session(d);
    await s.connect();
    let reached;
    const ready = new Promise(resolve => (reached = resolve));
    d.onSend = q => {
      const stop =
        phase === 'SET' ? q[0] === 7 : q[0] === 8 && (phase === 'preflight' || d.writes().length > 0);
      if (stop) {
        reached();
        return false;
      }
    };
    let publishes = 0;
    s.addEventListener('statechange', () => publishes++);
    const pending = select(s, 2);
    const rejected = assert.rejects(pending);
    const queued = select(s, 3);
    const queueRejected = assert.rejects(queued);
    await ready;
    await s.disconnect();
    const n = d.sends.length;
    d.emit(aulaFrame(7, [1, 84], 4));
    await rejected;
    await queueRejected;
    assert.equal(d.sends.length, n);
    assert.equal(publishes, 0);
    assert.equal(d.closes, 1);
    assert.equal(d.writes().length, phase === 'preflight' ? 0 : 1);
  });
