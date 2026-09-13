import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  describeOrbitalEndpoint, orbitalActionValue, orbitalReadRequest, orbitalReplyMatches,
  orbitalSeal, orbitalSettings, planOrbitalChanges,
} from "../lib/protocols/orbital-dms-codec.ts";
import { OrbitalDmsSession } from "../lib/protocols/orbital-dms-session.ts";
import { OrbitalMemoryTransport, orbitalEndpoint } from "./helpers/orbital-dms-memory.mjs";

function harness(t, endpoint = orbitalEndpoint(), timeout = 40) {
  const memory = new OrbitalMemoryTransport(endpoint);
  const session = new OrbitalDmsSession(memory, timeout);
  t.after(() => session.close());
  return { memory, session };
}
const vectors = JSON.parse(readFileSync(new URL("./fixtures/orbital-dms-vectors.json", import.meta.url)));

test("Orbital source scopes and endpoint families stay distinct", () => {
  for (const source of ["win-0.5.0", "linux-0.6.2", "mac-0.3.0"]) {
    for (const pid of [0x0746, 0x0747, 0x080b, 0x080c]) {
      const definition = describeOrbitalEndpoint(orbitalEndpoint(pid, source));
      assert.equal(definition.family, pid < 0x0800 ? "dms" : "dms-v2");
      assert.equal(definition.receiver, [0x0746, 0x080b].includes(pid));
    }
  }
  for (const extra of [{ productId: 0x080d }, { vendorId: 0x045e }, { source: "linux-0.6.1" },
    { usagePage: 1 }, { usage: 2 }, { reportId: 1 }, { reportBytes: 63 }, { generation: -1 }]) {
    assert.throws(() => describeOrbitalEndpoint({ ...orbitalEndpoint(), ...extra }));
  }
});

test("Orbital manually derived request vectors and checksum", () => {
  for (const vector of vectors.vectors) {
    const query = orbitalReadRequest(orbitalEndpoint(vector.pid), vector.target, vector.index);
    const prefix = Buffer.from(vector.prefix, "hex");
    assert.deepEqual(Buffer.from(query.data.slice(0, prefix.length)), prefix);
    assert.ok(query.data.slice(prefix.length, 63).every(value => value === 0));
    assert.equal(query.data[63], vector.checksum);
    assert.equal(query.reportId, 0);
  }
  assert.throws(() => orbitalSeal(new Uint8Array(63)));
  assert.throws(() => orbitalReadRequest(orbitalEndpoint(), "factory-reset"));
});

test("Orbital reads never repair unknown or unsafe button values", async t => {
  const { memory, session } = harness(t);
  memory.state.buttons[5].set([7, 0, 4, 0], 5);
  memory.state.buttons[4].set([9, 2, 3, 0], 5);
  const snapshot = await session.refresh();
  assert.equal(snapshot.buttons[5], 0x07000400);
  assert.equal(snapshot.buttons[4], 0x09020300);
  assert.equal(snapshot.raw.mouseLight.length, 2);
  assert.equal(snapshot.hardwareVerified, false);
  assert.equal(snapshot.registered, false);
  assert.equal(memory.writes.length, 0);
  assert.equal(memory.saves, 0);
});

test("Orbital V2 full transaction independently reads back every stage", async t => {
  const { memory, session } = harness(t, orbitalEndpoint(0x080b));
  const before = await session.refresh();
  const result = await session.apply(before.revision, {
    settings: { dpi: [{ stage: 1, x: 1350 }], currentDpi: 1, pollingHz: 4000,
      lod: 2, angle: -15, sleep: 90, debounce: 8, quickResponse: true,
      wheelReverse: true, angleSnapping: true, overclockMode: true },
    buttons: [{ index: 2, action: "forward" }], receiverBrightness: 33,
  });
  assert.deepEqual(result.settings.dpi[1], [1350, 850]);
  assert.equal(result.settings.pollingHz, 4000);
  assert.equal(result.settings.sleep, 90);
  assert.equal(result.settings.bleSleep, 777);
  assert.equal(result.settings.debounce, 8);
  assert.equal(result.settings.quickResponse, 1);
  assert.equal(result.settings.angle, -15);
  assert.equal(result.buttons[2], 0x0100f400);
  assert.equal(result.raw.receiverLight[5], 33);
  assert.deepEqual(result.raw.base.slice(35, 43), before.raw.base.slice(35, 43));
  assert.deepEqual(result.raw.base.slice(43, 63), before.raw.base.slice(43, 63));
  assert.deepEqual(result.raw.base.slice(9, 11), before.raw.base.slice(9, 11));
  assert.deepEqual(result.raw.system.slice(15, 63), before.raw.system.slice(15, 63));
  assert.deepEqual(result.raw.mouseLight, before.raw.mouseLight);
  assert.equal(memory.writes.length, 4);
  assert.equal(memory.saves, 3);
  assert.equal(session.status.writeOutcome, "verified");
  assert.equal(session.status.pending, false);
  assert.ok(memory.writes.filter(bytes => (bytes[0] & 63) !== 0).every(bytes => bytes[0] & 64));
  assert.equal(memory.writes.at(-1)[0], 0);
});

test("Orbital V1 DPI, rate, flags and timers preserve untouched bytes", async t => {
  const { memory, session } = harness(t, orbitalEndpoint(0x0747));
  const before = await session.refresh();
  const result = await session.apply(before.revision, { settings: {
    dpi: [{ stage: 0, y: 700 }], enabledStages: 3, currentDpi: 2,
    pollingHz: 500, angleSnapping: false, lod: 2, angle: 20, debounce: 7, sleep: 80,
  } });
  assert.equal(memory.writes.length, 4);
  assert.equal(memory.saves, 4);
  assert.deepEqual(result.settings.dpi[0], [400, 700]);
  assert.equal(result.raw.base[6], 0xa7);
  assert.equal(result.raw.base[4] & 12, before.raw.base[4] & 12);
  assert.deepEqual(result.raw.base.slice(28, 43), before.raw.base.slice(28, 43));
  assert.deepEqual(result.raw.base.slice(50, 52), before.raw.base.slice(50, 52));
  assert.equal(result.settings.sleep, 80);
  assert.equal(result.settings.debounce, 7);
  assert.equal(result.settings.quickResponse, null);
  assert.equal(result.settings.dpiColors, null);
});

test("Orbital V1 receiver admits read-only experimental inspection", async t => {
  const { memory, session } = harness(t, orbitalEndpoint(0x0746));
  const snapshot = await session.refresh();
  const count = memory.sent.length;
  await assert.rejects(session.apply(snapshot.revision, { settings: { debounce: 5 } }), /target identity is unproven/);
  assert.equal(memory.sent.length, count);
  assert.equal(memory.writes.length, 0);
});

test("Orbital Mac source excludes variable stage counts and mouse-light reads", async t => {
  const endpoint = orbitalEndpoint(0x080c, "mac-0.3.0");
  const { session } = harness(t, endpoint);
  const before = await session.refresh();
  assert.equal(before.raw.mouseLight.length, 0);
  assert.throws(() => orbitalReadRequest(endpoint, "mouse-light"));
  await assert.rejects(session.apply(before.revision, { settings: { enabledStages: 4 } }), /Mac 0.3.0/);
  const result = await session.apply(before.revision, { settings: { dpi: [{ stage: 1, x: 950 }] } });
  assert.equal(result.settings.enabledStages, 5);
  assert.equal(result.settings.dpi[1][0], 950);
});

test("Orbital invalid changes are rejected before I/O", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  const cases = [
    { settings: { pollingHz: 250 } }, { settings: { angle: NaN } },
    { settings: { debounce: 1.5 } }, { settings: { quickResponse: 1 } },
    { settings: { reset: true } }, { settings: { enabledStages: 0 } },
    { settings: { dpi: [{ stage: 1, x: 0 }] } },
    { settings: { dpi: [{ stage: 1, x: 900 }, { stage: 1, y: 900 }] } },
    { settings: { currentDpi: 4, enabledStages: 2 } },
    { buttons: [{ index: 0, action: "disabled" }] },
    { buttons: [{ index: 6, action: "left" }] },
    { buttons: [{ index: 2, action: "reset" }] },
    { settings: { dpi: [{ stage: 1 }] } }, { receiverBrightness: 50 }, { firmware: "x" },
  ];
  const sent = memory.sent.length;
  for (const change of cases) await assert.rejects(session.apply(before.revision, change));
  assert.equal(memory.sent.length, sent);
  assert.equal(memory.writes.length, 0);
});

test("Orbital V1 wire and field scope guards", async t => {
  const { memory, session } = harness(t, orbitalEndpoint(0x0747));
  const before = await session.refresh();
  for (const settings of [{ pollingHz: 2000 }, { quickResponse: true }]) {
    await assert.rejects(session.apply(before.revision, { settings }));
  }
  assert.equal(memory.writes.length, 0);
});

test("Orbital no-op changes perform no configuration writes or saves", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  const result = await session.apply(before.revision, { settings: { debounce: before.settings.debounce } });
  assert.equal(memory.writes.length, 0);
  assert.equal(memory.saves, 0);
  assert.equal(result.revision, before.revision + 1);
});

test("Orbital stale snapshot rejects before writes and allows explicit refresh", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  memory.state.base[36] ^= 1;
  await assert.rejects(session.apply(before.revision, { settings: { debounce: 5 } }), /stale snapshot/);
  assert.equal(memory.writes.length, 0);
  assert.equal(session.status.state, "refresh-required");
  await assert.rejects(session.apply(before.revision, {}), /Fresh Orbital/);
  const recovered = await session.refresh();
  assert.equal(recovered.raw.base[36], memory.state.base[36]);
});

test("Orbital returned snapshots cannot mutate the private baseline", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  const original = memory.state.base[36];
  before.raw.base[36] ^= 255;
  before.raw.system[6] = 0;
  before.endpoint.generation++;
  const result = await session.apply(before.revision, { settings: { debounce: 5 } });
  assert.equal(result.raw.base[36], original);
  assert.equal(result.settings.bleSleep, 777);
});

test("Orbital primary-click replacement is written before removing the old click", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  await session.apply(before.revision, { buttons: [{ index: 0, action: "right" }, { index: 2, action: "left" }] });
  assert.equal(memory.writes[0][4], 2);
  assert.equal(memory.writes[1][4], 0);
});

test("Orbital button writer matches an independent fixed vector", async t => {
  const { session } = harness(t);
  const before = await session.refresh();
  const steps = planOrbitalChanges(before.endpoint, before.raw, { buttons: [{ index: 2, action: "forward" }] });
  assert.equal(Buffer.from(steps[0].request.data.slice(0, 9)).toString("hex"), "03008504020100f400");
  assert.equal(steps[0].request.data[63], 30);
  assert.equal(orbitalActionValue("disabled"), 0);
});

test("Orbital ACK without applied state fails independent readback", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  memory.hook = bytes => (bytes[0] & 63) === 4 && bytes[3] === 4 ? { ignoreWrite: true } : {};
  await assert.rejects(session.apply(before.revision, { settings: { debounce: 8 } }), /readback mismatch/);
  assert.equal(session.status.state, "refresh-required");
  assert.equal(session.status.writeOutcome, "uncertain");
  assert.equal(memory.writes.length, 1);
  memory.hook = null;
  assert.equal((await session.refresh()).settings.debounce, 4);
});

test("Orbital unknown-byte corruption after a write blocks later steps", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  memory.hook = bytes => (bytes[0] & 63) === 4 && bytes[3] === 2
    ? { afterEffect: device => { device.state.base[36] ^= 1; } } : {};
  await assert.rejects(session.apply(before.revision, { settings: { dpi: [{ stage: 1, x: 975 }], debounce: 8 } }), /readback mismatch/);
  assert.equal(memory.writes.length, 1);
  assert.equal(session.status.writeOutcome, "uncertain");
});

test("Orbital failed save retains unknown outcome and never retries the write", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  memory.hook = bytes => (bytes[0] & 63) === 10 ? { failBefore: "save transport failed" } : {};
  await assert.rejects(session.apply(before.revision, { settings: { debounce: 6 } }), /save transport failed/);
  assert.equal(memory.writes.length, 1);
  assert.equal(session.status.pending, false);
  assert.equal(session.status.writeOutcome, "uncertain");
  memory.hook = null;
  memory.powerCycle();
  assert.equal((await session.refresh()).settings.debounce, 4);
});

test("Orbital response followed by send failure does not become success", async t => {
  const { memory, session } = harness(t);
  memory.hook = () => ({ failAfter: "send failed after response" });
  await assert.rejects(session.refresh(), /send failed after response/);
  assert.equal(session.status.pending, false);
  assert.equal(session.status.state, "refresh-required");
});

for (const kind of ["short", "report-id", "route", "echo", "segment", "button-index"]) {
  test(`Orbital invalid ${kind} reply cannot satisfy a read`, async t => {
    const { memory, session } = harness(t, orbitalEndpoint(0x080b), 12);
    memory.hook = bytes => {
      const group = bytes[0] & 63;
      if (kind === "button-index" && group === 3 && bytes[3] === 3) return {
        transform: response => { response[4] = (response[4] + 1) % 6; return response; },
      };
      if (kind === "segment" && group === 5) return {
        transform: response => { response[1] ^= 1; return response; },
      };
      if (group !== 4 || bytes[3] !== 1) return {};
      if (kind === "short") return { transform: response => response.slice(0, 62) };
      if (kind === "report-id") return { reportId: 1 };
      if (kind === "route") return { transform: response => { response[0] ^= 64; return response; } };
      if (kind === "echo") return { transform: () => bytes.slice() };
      return {};
    };
    await assert.rejects(session.refresh(), /timeout/);
    assert.equal(session.status.pending, false);
    assert.equal(memory.writes.length, 0);
  });
}

test("Orbital interleaved unrelated reports are ignored without losing the valid reply", async t => {
  const { memory, session } = harness(t);
  memory.hook = bytes => ({ noise: [{ reportId: 7, bytes }, { reportId: 0, bytes: Uint8Array.of(1, 2) }] });
  assert.equal((await session.refresh()).settings.debounce, 4);
});

test("Orbital profile changes during a full read invalidate the snapshot", async t => {
  const { memory, session } = harness(t);
  let changed = false;
  memory.hook = bytes => {
    if (!changed && (bytes[0] & 63) === 3) { memory.profile = 1; changed = true; }
    return {};
  };
  await assert.rejects(session.refresh(), /Profile changed/);
  assert.equal(session.status.state, "refresh-required");
  assert.equal(memory.writes.length, 0);
});

test("Orbital receiver target mismatch fails before configuration reads", async t => {
  const { memory, session } = harness(t, orbitalEndpoint(0x080b));
  memory.pairedProductId = 0x0747;
  await assert.rejects(session.refresh(), /target identity mismatch/);
  assert.equal(memory.sent.length, 1);
  assert.equal(memory.writes.length, 0);
});

test("Orbital reconnect identity invalidates cached configuration", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  const count = memory.sent.length;
  memory.endpoint.generation++;
  await assert.rejects(session.apply(before.revision, { settings: { debounce: 8 } }), /identity changed/);
  assert.equal(memory.sent.length, count);
  assert.equal(session.status.state, "refresh-required");
});

test("Orbital unavailable battery stays unknown instead of becoming 100 percent", async t => {
  const { memory, session } = harness(t);
  memory.battery = 255;
  assert.equal((await session.refresh()).power.batteryPercent, null);
});

test("Orbital unknown receiver-light type rejects brightness mutation", async t => {
  const { memory, session } = harness(t, orbitalEndpoint(0x080b));
  memory.receiverLight[4] = 7;
  const before = await session.refresh();
  await assert.rejects(session.apply(before.revision, { receiverBrightness: 0 }), /Unknown receiver-light type/);
  assert.equal(memory.writes.length, 0);
});

test("Orbital concurrent operation and close clean up the pending waiter", async t => {
  const { memory, session } = harness(t);
  memory.hook = () => ({ drop: true });
  const first = session.refresh();
  await assert.rejects(session.refresh(), /already in progress/);
  session.close();
  await assert.rejects(first, /closed/);
  assert.equal(session.status.pending, false);
  assert.equal(session.status.state, "closed");
  assert.equal(memory.listeners.size, 0);
});

test("Orbital session does not admit hardware or duplicate transport ownership", t => {
  const { memory, session } = harness(t);
  assert.throws(() => new OrbitalDmsSession(memory), /already has a session/);
  session.close();
  const replacement = new OrbitalDmsSession(memory);
  replacement.close();
  memory.mode = "hardware";
  assert.throws(() => new OrbitalDmsSession(memory), /synthetic transports only/);
});

test("Orbital codecs reject wrong reply headers and incomplete multi-block state", async t => {
  const { session } = harness(t);
  const before = await session.refresh();
  assert.throws(() => orbitalSettings(before.endpoint, { ...before.raw, system: null }), /Missing V2/);
  const request = orbitalReadRequest(before.endpoint, "base");
  const ack = before.raw.base.slice(); ack[3] = 2;
  assert.equal(orbitalReplyMatches(request, 0, ack), false);
});

test("Orbital timed-out unfinished send retains transport ownership until settled", async t => {
  const { memory, session } = harness(t, orbitalEndpoint(), 12);
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const send = memory.send.bind(memory);
  memory.send = async (...args) => { await wait; return send(...args); };
  await assert.rejects(session.refresh(), /timeout/);
  assert.equal(session.status.ioActive, true);
  await assert.rejects(session.refresh(), /draining/);
  session.close();
  assert.throws(() => new OrbitalDmsSession(memory), /already has a session/);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(session.status.ioActive, false);
  assert.equal(memory.listeners.size, 0);
  memory.send = send;
  const replacement = new OrbitalDmsSession(memory);
  replacement.close();
});

test("Orbital dropped write ACK requires fresh state without automatic retry", async t => {
  const { memory, session } = harness(t, orbitalEndpoint(), 12);
  const before = await session.refresh();
  memory.hook = bytes => (bytes[0] & 63) === 4 && bytes[3] === 4 ? { drop: true } : {};
  await assert.rejects(session.apply(before.revision, { settings: { debounce: 9 } }), /timeout/);
  assert.equal(memory.writes.length, 1);
  assert.equal(memory.saves, 0);
  assert.equal(session.status.writeOutcome, "uncertain");
  assert.equal(session.status.ioActive, false);
  memory.hook = null;
  assert.equal((await session.refresh()).settings.debounce, 9);
});
