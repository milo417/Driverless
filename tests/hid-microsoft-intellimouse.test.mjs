import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  describeMicrosoftEndpoint, microsoftDecodeReply, microsoftReadRequest,
  microsoftSettings, planMicrosoftChanges,
} from "../lib/protocols/microsoft-intellimouse-codec.ts";
import { MicrosoftIntelliMouseSession } from "../lib/protocols/microsoft-intellimouse-session.ts";
import { MicrosoftMemoryTransport, microsoftEndpoint } from "./helpers/microsoft-intellimouse-memory.mjs";

function harness(t, model = "pro-intellimouse", timeout = 40) {
  const memory = new MicrosoftMemoryTransport(microsoftEndpoint(model));
  const session = new MicrosoftIntelliMouseSession(memory, timeout);
  t.after(() => session.close());
  return { memory, session };
}
const vectors = JSON.parse(readFileSync(new URL("./fixtures/microsoft-intellimouse-vectors.json", import.meta.url)));
function native(request) { return Uint8Array.of(request.featureReportId, ...request.featureData); }

test("Microsoft identity requires model PID and ipoint ID, never reused layout ID", () => {
  for (const model of ["classic-intellimouse", "pro-intellimouse"]) {
    assert.equal(describeMicrosoftEndpoint(microsoftEndpoint(model)).productId, microsoftEndpoint(model).productId);
  }
  for (const extra of [{ modelId: 5043 }, { productId: 0x0823 }, { vendorId: 0x1915 },
    { model: "intellimouse" }, { connection: "receiver" }, { source: "intellipoint-2.3.2-mac" },
    { source: "mkc-14.41-arm64" }, { generation: -1 }, { configurationKey: "" }]) {
    assert.throws(() => describeMicrosoftEndpoint({ ...microsoftEndpoint(), ...extra }));
  }
});

test("Microsoft manual vectors separate feature output from input report", () => {
  for (const vector of vectors.reads) {
    const query = microsoftReadRequest(microsoftEndpoint(vector.model), vector.field);
    const bytes = native(query), prefix = Buffer.from(vector.prefix, "hex");
    assert.deepEqual(Buffer.from(bytes.slice(0, prefix.length)), prefix);
    assert.ok(bytes.slice(prefix.length).every(value => value === 0));
    assert.equal(bytes.length, vector.outputBytes);
    assert.equal(query.inputDataBytes + 1, vector.inputBytes);
    assert.equal(query.inputReportId, 0x27);
  }
  assert.throws(() => microsoftReadRequest(microsoftEndpoint("classic-intellimouse"), "tailLight"));
  assert.throws(() => microsoftReadRequest(microsoftEndpoint(), "reset"));
});

test("Microsoft complete reads preserve raw unknown enums and publish no hardware claim", async t => {
  const { memory, session } = harness(t);
  const snapshot = await session.refresh();
  assert.equal(snapshot.settings.reportRateCode, 250);
  assert.equal(snapshot.settings.lodCode, 7);
  assert.equal(snapshot.settings.stageTag, 0xa5);
  assert.equal(snapshot.settings.angleThresholdRaw, 0xe7);
  assert.equal(snapshot.hardwareVerified, false);
  assert.equal(snapshot.registered, false);
  assert.equal(snapshot.scope, "complete-confirmed-query-set");
  assert.equal(memory.sent.length, 14);
  assert.equal(memory.inputReads, 14);
  assert.equal(memory.writes.length, 0);
});

test("Microsoft Pro multi-field transaction preserves coupled and opaque values", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  const result = await session.apply(before.revision, {
    stages: [{ index: 1, dpi: 1200 }], activeDpi: 1350, shiftDpi: 1000,
    tailLight: { green: 33 }, angleSnapping: false,
  });
  assert.deepEqual(result.settings.stages, [400, 1200, 1600, 2400, 3200]);
  assert.equal(result.settings.activeDpi, 1350);
  assert.equal(result.settings.shiftDpi, 1000);
  assert.deepEqual(result.settings.tailLight, [17, 33, 51]);
  assert.equal(result.settings.stageTag, 0xa5);
  assert.equal(result.settings.angleSnapping, false);
  assert.equal(result.settings.angleThresholdRaw, 0xe7);
  for (const field of ["activeDpi", "dpiStages", "shiftDpi", "tailLight", "angleSnapping"]) {
    assert.deepEqual(result.raw[field].slice(16), before.raw[field].slice(16));
    assert.equal(result.raw[field][3], before.raw[field][3]);
  }
  assert.deepEqual(result.raw.reportRate, before.raw.reportRate);
  assert.deepEqual(result.raw.lod, before.raw.lod);
  assert.equal(memory.writes.length, 5);
  assert.equal(session.status.writeOutcome, "verified");
  assert.equal(session.status.ioActive, false);
});

test("Microsoft Classic preserves selector and five-slot metadata", async t => {
  const { memory, session } = harness(t, "classic-intellimouse");
  const before = await session.refresh();
  const result = await session.apply(before.revision, { stages: [{ index: 1, dpi: 1200 }], activeDpi: 1200 });
  assert.equal(result.settings.activeDpi, 1200);
  assert.equal(result.settings.stageTag, 0xa5);
  assert.equal(result.settings.tailLight, null);
  assert.equal(result.settings.reportRateCode, null);
  assert.deepEqual(result.raw.dpiStages.slice(16), before.raw.dpiStages.slice(16));
  assert.equal(Buffer.from(memory.writes[0].slice(0, 15)).toString("hex"), "24860c00a59001b00440066009800c");
  assert.equal(Buffer.from(memory.writes[1].slice(0, 6)).toString("hex"), "24960300b004");
  assert.ok(memory.writes.every(bytes => bytes.length === 32));
});

test("Microsoft Pro setter vectors include retained snap threshold and RGB channels", async t => {
  const { session } = harness(t);
  const before = await session.refresh();
  const steps = planMicrosoftChanges(before.endpoint, before.raw, { activeDpi: 1350, shiftDpi: 1000,
    tailLight: { green: 33 }, angleSnapping: false });
  const prefixes = ["2496024605", "249802e803", "24b203112133", "24b00200e7"];
  steps.forEach((step, index) => {
    const bytes = native(step.request), expected = Buffer.from(prefixes[index], "hex");
    assert.deepEqual(Buffer.from(bytes.slice(0, expected.length)), expected);
    assert.ok(bytes.slice(expected.length).every(value => value === 0));
  });
});

test("Microsoft unmodified unknown DPI slot stays byte-exact", async t => {
  const { memory, session } = harness(t);
  memory.raw.get(0x87).set([255, 255], 13);
  const before = await session.refresh();
  const result = await session.apply(before.revision, { stages: [{ index: 1, dpi: 1100 }] });
  assert.equal(result.settings.stages[4], 65535);
  assert.deepEqual(Array.from(memory.writes[0].slice(12, 14)), [255, 255]);
});

test("Microsoft invalid and unsupported changes fail before I/O", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  const sent = memory.sent.length;
  for (const change of [
    { activeDpi: 199 }, { activeDpi: 16001 }, { activeDpi: NaN }, { shiftDpi: 2.5 },
    { stages: [{ index: 5, dpi: 400 }] }, { stages: [{ index: 1, dpi: 900 }, { index: 1, dpi: 1000 }] },
    { tailLight: { red: 256 } }, { tailLight: { alpha: 100 } }, { angleSnapping: 1 },
    { reportRate: 1000 }, { lod: 1 }, { stageTag: 5 }, { reset: true }, { firmware: "new" },
  ]) await assert.rejects(session.apply(before.revision, change));
  assert.equal(memory.sent.length, sent);
  assert.equal(memory.writes.length, 0);
});

test("Microsoft Classic enforces its DPI limits and rejects Pro features", async t => {
  const { memory, session } = harness(t, "classic-intellimouse");
  const before = await session.refresh();
  for (const change of [{ activeDpi: 399 }, { activeDpi: 3201 }, { shiftDpi: 900 },
    { angleSnapping: true }, { tailLight: { red: 10 } }]) await assert.rejects(session.apply(before.revision, change));
  assert.equal(memory.writes.length, 0);
});

test("Microsoft no-op performs zero writes and no invented save command", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  const result = await session.apply(before.revision, { activeDpi: 1600, tailLight: { red: 17 } });
  assert.equal(memory.writes.length, 0);
  assert.equal(result.revision, before.revision + 1);
});

test("Microsoft stale full snapshot blocks writes and requires explicit refresh", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  memory.raw.get(0x84)[20] ^= 1;
  await assert.rejects(session.apply(before.revision, { activeDpi: 1700 }), /stale snapshot/);
  assert.equal(memory.writes.length, 0);
  assert.equal(session.status.state, "refresh-required");
  await assert.rejects(session.apply(before.revision, {}), /Fresh Microsoft/);
  assert.equal((await session.refresh()).raw.reportRate[20], memory.raw.get(0x84)[20]);
});

test("Microsoft refresh rejects a changing multi-query view", async t => {
  const { memory, session } = harness(t);
  memory.hook = (phase, packet) => {
    if (phase === "input" && packet[1] === 0xb6) memory.raw.get(0x87)[18] ^= 1;
    return {};
  };
  await assert.rejects(session.refresh(), /state changed during complete reads/);
  assert.equal(session.status.state, "refresh-required");
  assert.equal(memory.writes.length, 0);
});

test("Microsoft caller cannot mutate private baseline or command plan", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  before.raw.dpiStages[4] = 0;
  before.raw.angleSnapping[5] = 0;
  before.endpoint.configurationKey = "tampered";
  const change = { activeDpi: 1300 };
  const pending = session.apply(before.revision, change);
  change.activeDpi = 1500;
  const result = await pending;
  assert.equal(result.settings.activeDpi, 1300);
  assert.equal(result.settings.stageTag, 0xa5);
  assert.equal(result.settings.angleThresholdRaw, 0xe7);
});

test("Microsoft ACK-only success is rejected by independent query readback", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  memory.hook = (phase, packet) => phase === "send" && packet[1] === 0x96 ? { ignoreWrite: true } : {};
  await assert.rejects(session.apply(before.revision, { activeDpi: 1700 }), /independent readback mismatch/);
  assert.equal(session.status.writeOutcome, "uncertain");
  assert.equal(memory.writes.length, 1);
  memory.hook = null;
  assert.equal((await session.refresh()).settings.activeDpi, 1600);
});

test("Microsoft opaque corruption stops subsequent dependent writes", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  memory.hook = (phase, packet) => phase === "send" && packet[1] === 0x86 ? {
    afterEffect: device => { device.raw.get(0x87)[20] ^= 1; },
  } : {};
  await assert.rejects(session.apply(before.revision, { stages: [{ index: 0, dpi: 600 }], activeDpi: 2000 }), /readback mismatch/);
  assert.equal(memory.writes.length, 1);
  assert.equal(session.status.writeOutcome, "uncertain");
});

for (const kind of ["status", "opcode", "report-id", "length", "echo"]) {
  test(`Microsoft rejects invalid ${kind} response without publishing defaults`, async t => {
    const { memory, session } = harness(t);
    memory.hook = (phase, packet) => {
      if (phase !== "input") return {};
      if (kind === "status") return { transform: bytes => { bytes[2] = 5; return bytes; } };
      if (kind === "opcode") return { transform: bytes => { bytes[1] ^= 1; return bytes; } };
      if (kind === "report-id") return { reportId: 0x24 };
      if (kind === "length") return { transform: bytes => bytes.slice(0, 32) };
      return { transform: () => packet.slice(0, 41) };
    };
    await assert.rejects(session.refresh());
    assert.equal(session.status.state, "refresh-required");
    assert.equal(memory.writes.length, 0);
  });
}

test("Microsoft partial full-read failure keeps no ready snapshot", async t => {
  const { memory, session } = harness(t);
  memory.hook = (phase, packet) => phase === "input" && packet[1] === 0xb3 ? { failBefore: "tail light read failed" } : {};
  await assert.rejects(session.refresh(), /tail light read failed/);
  assert.equal(session.status.state, "refresh-required");
  assert.equal(session.status.ioActive, false);
});

test("Microsoft unknown snap encoding remains readable and cannot be rewritten", async t => {
  const { memory, session } = harness(t);
  memory.raw.get(0xb1)[4] = 7;
  const before = await session.refresh();
  assert.equal(before.settings.angleSnapping, null);
  await assert.rejects(session.apply(before.revision, { angleSnapping: true }), /Unknown Microsoft angle-snapping/);
  const result = await session.apply(before.revision, { activeDpi: 1400 });
  assert.equal(result.settings.angleSnappingRaw, 7);
});

for (const property of ["generation", "firmwareTag", "configurationKey"]) {
  test(`Microsoft ${property} change invalidates cached configuration`, async t => {
    const { memory, session } = harness(t);
    const before = await session.refresh();
    const count = memory.sent.length;
    memory.endpoint[property] = property === "generation" ? 2 : "changed";
    await assert.rejects(session.apply(before.revision, { activeDpi: 1800 }), /identity changed/);
    assert.equal(memory.sent.length, count);
    assert.equal(session.status.state, "refresh-required");
  });
}

test("Microsoft timeout after write remains uncertain, never retries, and refreshes actual state", async t => {
  const { memory, session } = harness(t, "pro-intellimouse", 12);
  const before = await session.refresh();
  memory.hook = (phase, packet) => phase === "input" && packet[1] === 0x96 ? { drop: true } : {};
  await assert.rejects(session.apply(before.revision, { activeDpi: 1800 }), /timeout/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(memory.writes.length, 1);
  assert.equal(session.status.ioActive, false);
  assert.equal(session.status.writeOutcome, "uncertain");
  memory.hook = null;
  assert.equal((await session.refresh()).settings.activeDpi, 1800);
});

test("Microsoft timed-out uncooperative send cannot be reused while draining", async t => {
  const { memory, session } = harness(t, "pro-intellimouse", 12);
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  memory.hook = phase => phase === "send" ? { wait } : {};
  await assert.rejects(session.refresh(), /timeout/);
  assert.equal(session.status.ioActive, true);
  await assert.rejects(session.refresh(), /draining/);
  session.close();
  assert.throws(() => new MicrosoftIntelliMouseSession(memory), /owned or draining/);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(memory.inputReads, 0);
  assert.equal(session.status.ioActive, false);
  memory.hook = null;
  const recovered = new MicrosoftIntelliMouseSession(memory);
  recovered.close();
});

test("Microsoft concurrent operation and close leave no pending input work", async t => {
  const { memory, session } = harness(t);
  memory.hook = phase => phase === "input" ? { drop: true } : {};
  const read = session.refresh();
  await assert.rejects(session.refresh(), /busy or draining/);
  session.close();
  await assert.rejects(read, /closed/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(session.status.state, "closed");
  assert.equal(session.status.ioActive, false);
});

test("Microsoft send failure after side effect never becomes successful configuration", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  memory.hook = (phase, packet) => phase === "send" && packet[1] === 0x96 ? { failAfter: "send completion failed" } : {};
  await assert.rejects(session.apply(before.revision, { activeDpi: 1900 }), /send completion failed/);
  assert.equal(session.status.writeOutcome, "uncertain");
  assert.equal(memory.writes.length, 1);
  memory.hook = null;
  assert.equal((await session.refresh()).settings.activeDpi, 1900);
});

test("Microsoft explicit complete-state and synthetic-only admission guards", async t => {
  const { memory, session } = harness(t);
  const before = await session.refresh();
  assert.throws(() => microsoftSettings(before.endpoint, { activeDpi: before.raw.activeDpi }), /Missing Microsoft/);
  const query = microsoftReadRequest(before.endpoint, "activeDpi");
  assert.throws(() => microsoftDecodeReply(query, 0x27, new Uint8Array(31)), /length mismatch/);
  assert.throws(() => new MicrosoftIntelliMouseSession(memory), /owned/);
  session.close();
  memory.mode = "hardware";
  assert.throws(() => new MicrosoftIntelliMouseSession(memory), /synthetic transports only/);
});
