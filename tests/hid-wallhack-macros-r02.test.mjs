import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { writeFileSync } from 'node:fs';
import { WallhackMacroMemory } from './helpers/wallhack-macro-memory.mjs';
import { WallhackResearchSession } from '../lib/protocols/wallhack-m001-session.ts';
import { wallhackFrame, wallhackResponse, patchWallhackButton } from '../lib/protocols/wallhack-m001-codec.ts';
import { WALLHACK_MACRO_LAYOUT, encodeWallhackMacro, decodeWallhackMacro, createWallhackMacroImage,
  wallhackMacroSlot, planWallhackMacroPatch, sameWallhackMacroImage } from '../lib/protocols/wallhack-m001-macros.ts';

const down = usage => ({ delayMs: 5, event: { type: 'keyDown', usage } });
const up = usage => ({ delayMs: 10, event: { type: 'keyUp', usage } });
const edit = () => [down(5), up(5)];
const imageOf = model => createWallhackMacroImage(model.imageInput());
const ptr = (model, slot, address) => { model.macroStorage[16 + slot * 2] = address & 255; model.macroStorage[17 + slot * 2] = address >>> 8; };

test('macro: literal AC frame, restricted address spaces, AD stays disabled', () => {
  const request = wallhackFrame(0xac, 16, 8);
  assert.deepEqual(Array.from(request.slice(0, 7)), [0, 0, 172, 8, 16, 0, 0]);
  assert.equal(request.length, 63);
  assert.deepEqual(WALLHACK_MACRO_LAYOUT, { indexAddress: 16, indexBytes: 8, slots: 4, arenaAddress: 32, arenaEnd: 544,
    maxActions: 30, headerBytes: 4, actionBytes: 4, chunkBytes: 24 });
  for (const [address, length] of [[0, 8], [16, 9], [24, 1], [31, 1], [32, 0], [32, 25], [540, 5], [544, 1], [65535, 1], [32.5, 1]]) {
    assert.throws(() => wallhackFrame(0xac, address, length));
  }
  assert.throws(() => wallhackFrame(0xac, 16, 8, new Uint8Array(8)), /confirmed range/);
  assert.throws(() => wallhackFrame(0xad, 32, 1, Uint8Array.of(1)), /excluded/);
});

test('macro: exact response address, length, status and command are mandatory', () => {
  const request = wallhackFrame(0xac, 32, 12);
  const data = new Uint8Array(63); data.set([0, 0, 172, 12, 32, 0, 0]);
  data.set([2, 0, 0, 0, 5, 0, 138, 4, 10, 0, 10, 4], 7);
  assert.equal(wallhackResponse(4, data, request)[0], 2);
  for (const mutate of [b => b.slice(0, 18), b => { b[3]--; return b; }, b => { b[4]++; return b; },
    b => { b[5]++; return b; }, b => { b[6] = 1; return b; }, b => { b[2] = 0xad; return b; },
    b => { b[2] = 0xa5; return b; }, b => { b[0] = 1; return b; }]) {
    assert.throws(() => wallhackResponse(4, mutate(data.slice()), request));
  }
  assert.throws(() => wallhackResponse(3, data, request));
});

test('macro: independent literal action vectors include both signs, edges and modifiers', () => {
  const steps = [down(4), up(4), down(224), up(231),
    { delayMs: 65535, event: { type: 'buttonDown', button: 'forward' } },
    { delayMs: 0, event: { type: 'buttonUp', button: 'back' } },
    { delayMs: 1, event: { type: 'wheel', direction: 'down' } },
    { delayMs: 2, event: { type: 'wheelReset', direction: 'up' } },
    { delayMs: 3, event: { type: 'move', axis: 'x', delta: -255 } },
    { delayMs: 4, event: { type: 'move', axis: 'y', delta: 255 } }];
  const literal = [10, 0, 0, 0, 5, 0, 138, 4, 10, 0, 10, 4, 5, 0, 137, 1, 10, 0, 9, 128,
    255, 255, 129, 16, 0, 0, 1, 8, 1, 0, 131, 255, 2, 0, 3, 1, 3, 0, 132, 255, 4, 0, 5, 255];
  assert.deepEqual(Array.from(encodeWallhackMacro(steps)), literal);
  assert.deepEqual(decodeWallhackMacro(literal), steps);
  assert.equal(Object.isFrozen(decodeWallhackMacro(literal)[0].event), true);
  const slab = new Uint8Array(literal.length + 6); slab.set(literal, 3);
  assert.deepEqual(decodeWallhackMacro(slab.subarray(3, 3 + literal.length)), steps);
});

for (const step of [
  { delayMs: -1, event: down(4).event }, { delayMs: 65536, event: down(4).event },
  { delayMs: 1.5, event: down(4).event }, { delayMs: NaN, event: down(4).event },
  down(0), down(256), down(Infinity), { delayMs: 0, event: { type: 'callMacro', slot: 0 } },
  { delayMs: 0, event: { type: 'move', axis: 'z', delta: 1 } },
  { delayMs: 0, event: { type: 'move', axis: 'x', delta: 0 } },
  { delayMs: 0, event: { type: 'move', axis: 'y', delta: -256 } },
  { delayMs: 0, event: { type: 'wheel', direction: 'sideways' } },
  { delayMs: 0, event: { type: 'buttonDown', button: 'unknown' } },
]) test(`macro: rejects unsupported action ${JSON.stringify(step)}`, () => assert.throws(() => encodeWallhackMacro([step])));

test('macro: complete length and action count are never clamped or padded', () => {
  const bytes = encodeWallhackMacro(edit());
  for (let length = 0; length < bytes.length; length++) assert.throws(() => decodeWallhackMacro(bytes.slice(0, length)));
  assert.throws(() => decodeWallhackMacro([...bytes, 0]));
  assert.throws(() => decodeWallhackMacro([31, 0, 0, 0, ...new Array(124).fill(0)]));
  assert.equal(encodeWallhackMacro(Array.from({ length: 30 }, () => down(4))).length, 124);
  assert.throws(() => encodeWallhackMacro(Array.from({ length: 31 }, () => down(4))));
});

for (const [type, code] of [[0, 0], [11, 0], [112, 0], [9, 0], [9, 3], [10, 0], [10, 224], [1, 3], [3, 2], [4, 0], [127, 255]]) {
  test(`macro: unknown encoding ${type}/${code} remains opaque, never empty`, () => {
    const bytes = [1, 0, 0, 0, 0, 0, type, code];
    assert.throws(() => decodeWallhackMacro(bytes));
    const model = new WallhackMacroMemory(); model.macroStorage.set(bytes, 32);
    const image = imageOf(model);
    assert.equal(image.slots[0].kind, 'opaque'); assert.equal(image.slots[0].length, 8);
    assert.equal(image.semanticStatus, 'opaque'); assert.throws(() => wallhackMacroSlot(image, 0));
    assert.throws(() => planWallhackMacroPatch(image, 1, [down(4)]), /opaque-macro-block/);
    assert.deepEqual(image.raw.arena.slice(0, 8), bytes); assert.equal(image.capacity.provenFreeBytes, 0);
  });
}

test('macro: unknown header and zero count are reserved allocations', () => {
  for (const bytes of [[1, 0, 7, 0, 0, 0, 138, 4], [0, 0, 0, 0]]) {
    const model = new WallhackMacroMemory(); model.macroStorage.set(bytes, 32);
    const image = imageOf(model); assert.equal(image.slots[0].kind, 'opaque');
    assert.notEqual(image.slots[0].length, 0); assert.throws(() => wallhackMacroSlot(image, 0));
    assert.throws(() => planWallhackMacroPatch(image, 0, []), /opaque/);
  }
});

test('macro: nonempty count above 30 remains opaque without clipping its reservation', () => {
  const model = new WallhackMacroMemory(); model.macroStorage[32] = 31; model.macroStorage[33] = 0;
  const image = imageOf(model); assert.equal(image.slots[0].length, 128); assert.equal(image.slots[0].kind, 'opaque');
  assert.equal(image.capacity.allocatedBytes, 136);
});

test('macro: complete raw arrays are mandatory and detached', () => {
  const model = new WallhackMacroMemory(), input = model.imageInput(), image = createWallhackMacroImage(input);
  for (const key of Object.keys(input)) {
    assert.throws(() => createWallhackMacroImage({ ...input, [key]: input[key].slice(1) }), /incomplete/);
    assert.throws(() => createWallhackMacroImage({ ...input, [key]: [...input[key], 0] }), /incomplete/);
  }
  input.arena.fill(0); input.keys.fill(0); input.index.fill(0);
  assert.equal(image.raw.arena[0], 2); assert.equal(image.raw.index[0], 32);
  for (const object of [image, image.raw, image.raw.arena, image.slots, image.slots[0], image.slots[0].aliases, image.capacity, image.identity]) {
    assert.equal(Object.isFrozen(object), true);
  }
  assert.throws(() => { image.raw.index[0] = 0; }, TypeError);
  assert.throws(() => planWallhackMacroPatch(structuredClone(image), 0, edit()), /validated immutable/);
});

test('macro: only actual index sentinels are empty and padding never establishes free space', () => {
  for (const fill of [0, 255, 93]) {
    const model = new WallhackMacroMemory(); model.macroStorage.fill(fill, 32); model.macroStorage.set([0, 0, 255, 255, 0, 0, 255, 255], 16);
    const image = imageOf(model); assert.equal(image.slots.every(slot => slot.kind === 'empty'), true);
    assert.equal(image.capacity.allocatedBytes, 0); assert.equal(image.capacity.unclassifiedBytes, 512); assert.equal(image.capacity.provenFreeBytes, 0);
    assert.throws(() => planWallhackMacroPatch(image, 0, [down(4)]), /no proven free/);
    const plan = planWallhackMacroPatch(image, 1, []);
    assert.equal(plan.kind, 'unchanged'); assert.equal(plan.patches.length, 0); assert.equal(plan.after.raw.index[2], 255);
  }
});

for (const address of [1, 16, 18, 23, 24, 31, 541, 544, 1024, 65534]) {
  test(`macro: out-of-arena or index-referential pointer ${address} is rejected without traversal`, () => {
    const model = new WallhackMacroMemory(); ptr(model, 0, address);
    assert.throws(() => imageOf(model), /pointer outside/);
  });
}

test('macro: allocation end, distinct overlaps and capacity fail closed', () => {
  const model = new WallhackMacroMemory(); ptr(model, 0, 540); model.macroStorage.set([1, 0, 0, 0], 540);
  assert.throws(() => imageOf(model), /allocation exceeds/);
  const overlap = new WallhackMacroMemory(); ptr(overlap, 1, 36); overlap.macroStorage.set([1, 0, 0, 0, 0, 0, 138, 4], 36);
  assert.throws(() => imageOf(overlap), /overlapping/);
  const small = new WallhackMacroMemory(); small.basic[6] = 4;
  assert.throws(() => imageOf(small), /capacity/);
});

test('macro: exact aliases are represented once and never overwritten or compacted', () => {
  const model = new WallhackMacroMemory(); ptr(model, 1, 32);
  const image = imageOf(model); assert.deepEqual(image.slots[0].aliases, [0, 1]); assert.equal(image.capacity.allocatedBytes, 12);
  assert.throws(() => planWallhackMacroPatch(image, 0, edit()), /shared allocation/);
  assert.throws(() => planWallhackMacroPatch(image, 1, []), /shared allocation/);
  const noOp = planWallhackMacroPatch(image, 0, [down(4), up(4)]); assert.equal(noOp.kind, 'unchanged');
});

test('macro: multiple known key references preserve their identities in an in-place preview', () => {
  const model = new WallhackMacroMemory(); model.keys.set([112, 0, 0, 11, 0, 2], 15);
  const image = imageOf(model); assert.deepEqual(image.references, [{ keySlot: 5, macroSlot: 0 }, { keySlot: 6, macroSlot: 0 }]);
  const plan = planWallhackMacroPatch(image, 0, edit());
  assert.deepEqual(plan.after.raw.keys, image.raw.keys); assert.deepEqual(plan.after.references, image.references);
  assert.throws(() => planWallhackMacroPatch(image, 0, []), /referenced macro/);
});

for (const binding of [[222, 173, 190], [0, 129, 77], [112, 4, 0], [112, 0, 4], [11, 0, 3], [112, 2, 0]]) {
  test(`macro: unknown or dangling key slot ${binding.join('/')} blocks mutation planning`, () => {
    const model = new WallhackMacroMemory(); model.keys.set(binding, 21);
    const image = imageOf(model); assert.equal(image.semanticStatus, 'opaque');
    assert.deepEqual(image.raw.keys.slice(21), binding);
    assert.throws(() => planWallhackMacroPatch(image, 0, edit()), /key-reference/);
  });
}

test('macro: planner produces immutable before/after image and minimal content diffs only', () => {
  const model = new WallhackMacroMemory(), input = model.imageInput(), image = createWallhackMacroImage(input);
  const plan = planWallhackMacroPatch(image, 0, edit());
  assert.equal(plan.kind, 'in-place'); assert.equal(plan.verification, 'pure-memory-preview'); assert.equal(plan.macroWritesEnabled, false);
  assert.deepEqual(plan.patches.map(p => [p.address, p.before, p.after]), [[39, [4], [5]], [43, [4], [5]]]);
  assert.deepEqual(plan.after.raw.index, image.raw.index); assert.deepEqual(plan.after.raw.arena.slice(12), image.raw.arena.slice(12));
  assert.deepEqual(model.imageInput(), input); assert.equal(model.events.length, 0);
  assert.equal(Object.isFrozen(plan.patches[0].after), true); assert.equal(Object.isFrozen(plan), true);
  assert.equal(sameWallhackMacroImage(image, imageOf(model)), true);
  assert.equal(sameWallhackMacroImage(image, plan.after), false);
});

test('macro: shrinking retains old tail, deletion retains body, neither creates free capacity', () => {
  const image = imageOf(new WallhackMacroMemory());
  const smaller = planWallhackMacroPatch(image, 0, [down(5)]);
  assert.deepEqual(smaller.after.raw.arena.slice(8), image.raw.arena.slice(8));
  assert.equal(smaller.after.slots[0].length, 8); assert.equal(smaller.releasedBytes, 0); assert.equal(smaller.after.capacity.provenFreeBytes, 0);
  assert.throws(() => planWallhackMacroPatch(smaller.after, 0, edit()), /growth requires/);
  const removed = planWallhackMacroPatch(image, 0, []);
  assert.equal(removed.kind, 'delete-index'); assert.equal(removed.after.slots[0].kind, 'empty');
  assert.deepEqual(removed.after.raw.arena, image.raw.arena); assert.deepEqual(removed.after.raw.index.slice(2), image.raw.index.slice(2));
  assert.throws(() => planWallhackMacroPatch(removed.after, 0, edit()), /no proven free/);
});

test('macro: growth, implicit free map and future layout cannot bypass restrictions', () => {
  const image = imageOf(new WallhackMacroMemory());
  assert.throws(() => planWallhackMacroPatch(image, 0, [...edit(), down(6)]), /growth requires/);
  assert.throws(() => { image.capacity.provenFreeBytes = 512; }, TypeError);
  for (const mutate of [m => { m.version[1] = 58; }, m => { m.basic[23] = 7; m.basic[24] = 8; }, m => { m.basic[5] = 5; }]) {
    const model = new WallhackMacroMemory(); mutate(model); assert.throws(() => imageOf(model), /unconfirmed/);
  }
});

test('macro: two complete independent AC sweeps, including last partial chunk, contain no mutation', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), snapshot = await session.readMacroImage();
  assert.equal(snapshot.macroWritesEnabled, false); assert.equal(snapshot.image.semanticStatus, 'decoded');
  const reads = model.events.filter(e => e.command === 0xac);
  const expected = [[16, 8], ...Array.from({ length: 22 }, (_, i) => [32 + i * 24, Math.min(24, 512 - i * 24)])];
  assert.deepEqual(reads.map(e => [e.address, e.length]), [...expected, ...expected]);
  assert.equal(reads.every(e => e.length <= 24), true); assert.equal(reads.at(-1).address, 536); assert.equal(reads.at(-1).length, 8);
  assert.equal(model.writes.length, 0); assert.equal(model.events.some(e => e.command === 0xad), false);
});

test('macro: source slot encoding near a 128 boundary and last arena byte are fully captured', async () => {
  const model = new WallhackMacroMemory(); ptr(model, 0, 124); ptr(model, 1, 536);
  model.macroStorage.set([2, 0, 0, 0, 5, 0, 138, 4, 10, 0, 10, 4], 124);
  model.macroStorage.set([1, 0, 0, 0, 0, 0, 131, 255], 536);
  const { image } = await new WallhackResearchSession(model).readMacroImage();
  assert.equal(wallhackMacroSlot(image, 0).length, 2); assert.equal(wallhackMacroSlot(image, 1)[0].event.direction, 'down');
  assert.equal(image.raw.arena.at(-1), 255);
});

for (const phase of ['index', 'body', 'tail']) {
  test(`macro: truncated ${phase} response rejects the whole read with no default block`, async () => {
    const model = new WallhackMacroMemory();
    model.mapMacro = (response, request) => {
      if ((phase === 'index' && request[4] === 16) || (phase === 'body' && request[4] === 32) || (phase === 'tail' && request[4] === 24 && request[5] === 2)) {
        response.data = response.data.slice(0, 7 + request[3] - 1);
      }
      return response;
    };
    const session = new WallhackResearchSession(model); await assert.rejects(session.readMacroImage(), /length/);
    await assert.rejects(session.previewMacro('fake', 0, edit()), /fresh instance/); assert.equal(model.writes.length, 0);
  });
}

test('macro: valid-byte read fault recovery explicitly recaptures all inputs', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model);
  model.mapMacro = response => { response.data[6] = 1; return response; };
  await assert.rejects(session.readMacroImage(), /device status/);
  model.mapMacro = undefined;
  assert.equal((await session.readMacroImage()).image.slots[0].kind, 'known'); assert.equal(model.writes.length, 0);
});

for (const mutate of [m => { m.macroStorage[39] ^= 1; }, m => { m.macroStorage[100] ^= 1; }, m => ptr(m, 0, 160),
  m => { m.keys[23] ^= 1; }, m => { m.area[0] ^= 1; }, m => { m.basic[2] ^= 1; }, m => { m.version[1] ^= 1; },
  m => { m.area[109] ^= 1; }]) {
  test(`macro: independent sweeps detect change ${mutate.toString()}`, async () => {
    const model = new WallhackMacroMemory(); let count = 0;
    model.beforeMacro = request => { if (request[4] === 16 && request[5] === 0 && ++count === 2) mutate(model); };
    await assert.rejects(new WallhackResearchSession(model).readMacroImage(), /changed/);
    assert.equal(model.writes.length, 0);
  });
}

test('macro: preview independently revalidates full image yet makes no write or commit', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), snapshot = await session.readMacroImage();
  const before = model.events.length, plan = await session.previewMacro(snapshot.revision, 0, edit());
  assert.equal(plan.independentlyRevalidated, true); assert.equal(plan.basedOnRevision, snapshot.revision);
  assert.equal(plan.verification, 'pure-memory-preview'); assert.equal(plan.macroWritesEnabled, false);
  assert.equal(model.events.slice(before).filter(e => e.command === 0xac).length, 46);
  assert.equal(model.writes.length, 0); assert.equal(model.macroStorage[39], 4);
  assert.equal(typeof session.writeMacro, 'undefined');
});

for (const mutate of [m => { m.macroStorage[39]++; }, m => { m.macroStorage[100]++; }, m => ptr(m, 1, 32),
  m => { m.keys[9] = 0; }, m => { m.basic[2]++; }, m => { m.area[0]++; }]) {
  test(`macro: stale full image refuses preview ${mutate.toString()}`, async () => {
    const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), snapshot = await session.readMacroImage();
    mutate(model); await assert.rejects(session.previewMacro(snapshot.revision, 0, edit()), /stale image/);
    assert.equal(model.writes.length, 0);
  });
}

test('macro: preview copies caller actions before awaiting reads', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), snapshot = await session.readMacroImage();
  const steps = edit(), pending = session.previewMacro(snapshot.revision, 0, steps); steps[0].event.usage = 7; steps.push(down(9));
  const plan = await pending; assert.equal(wallhackMacroSlot(plan.after, 0)[0].event.usage, 5); assert.equal(wallhackMacroSlot(plan.after, 0).length, 2);
});

test('macro: foreign and ordinary revision tokens never authorize a preview', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), other = new WallhackResearchSession(new WallhackMacroMemory());
  const foreign = await other.readMacroImage(); await session.readMacroImage(); const before = model.events.length;
  await assert.rejects(session.previewMacro(foreign.revision, 0, edit()), /fresh instance/); assert.equal(model.events.length, before);
  const ordinary = await session.read(); await session.readMacroImage();
  await assert.rejects(session.previewMacro(ordinary.revision, 0, edit()), /fresh instance/);
});

test('macro: ordinary settings and macro snapshots invalidate each other', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), ordinary = await session.read();
  const macro = await session.readMacroImage(); await assert.rejects(session.writeSettings(ordinary.revision, { dpi: 3200 }), /fresh snapshot/);
  await session.read(); await assert.rejects(session.previewMacro(macro.revision, 0, edit()), /fresh instance/);
  const fresh = await session.read(); assert.equal((await session.writeSettings(fresh.revision, { dpi: 3200 })).status, 'readback-confirmed');
});

test('macro: shared session lock rejects parallel macro, ordinary and preview operations', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), reading = session.readMacroImage();
  await assert.rejects(session.read(), /already in progress/); await assert.rejects(session.readMacroImage(), /already in progress/);
  const snapshot = await reading, preview = session.previewMacro(snapshot.revision, 0, edit());
  await assert.rejects(session.previewMacro(snapshot.revision, 0, edit()), /already in progress/); await preview;
  assert.equal(model.writes.length, 0);
});

test('macro: expired token fails before any new transport call', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model, { maxAgeMs: 1 });
  const snapshot = await session.readMacroImage(); await delay(4); const calls = model.events.length;
  await assert.rejects(session.previewMacro(snapshot.revision, 0, edit()), /fresh instance/); assert.equal(model.events.length, calls);
});

test('macro: read timeout closes instance and late reply cannot publish or continue', async () => {
  const model = new WallhackMacroMemory(); let release;
  model.beforeMacro = () => new Promise(resolve => { release = resolve; });
  const session = new WallhackResearchSession(model, { timeoutMs: 15 });
  await assert.rejects(session.readMacroImage(), /timeout/); const calls = model.events.length;
  release(); await delay(3); await assert.rejects(session.readMacroImage(), /session closed/);
  assert.equal(session.status.busy, false); assert.equal(model.events.length, calls); assert.equal(model.writes.length, 0);
});

test('macro: close during final response prevents publication', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model); let profiles = 0;
  model.mapResponse = (response, request) => {
    if (request[2] === 0xa4 && request[4] === 0 && ++profiles === 4) queueMicrotask(() => session.close());
    return response;
  };
  await assert.rejects(session.readMacroImage(), /session closed/); assert.equal(model.writes.length, 0);
});

test('macro: ordinary failed readback cannot be cleared by a macro read', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), snapshot = await session.read(); model.ackOnly = true;
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /readback mismatch/);
  await assert.rejects(session.readMacroImage(), /ordinary state recovery/); assert.equal(session.status.uncertain, true);
  model.ackOnly = false; await session.read(); assert.equal((await session.readMacroImage()).macroWritesEnabled, false);
});

test('macro: inherited opaque key slots survive ordinary writes after macro diagnostics', async () => {
  const model = new WallhackMacroMemory(); model.keys.set([222, 173, 190, 0, 129, 77, 99, 42, 27], 15);
  const before = model.keys.slice(), session = new WallhackResearchSession(model), macro = await session.readMacroImage();
  assert.equal(macro.image.semanticStatus, 'opaque'); await assert.rejects(session.previewMacro(macro.revision, 0, edit()), /unresolved-key/);
  const ordinary = await session.read(); await session.writeSettings(ordinary.revision, { dpi: 3200 }); assert.deepEqual(model.keys, before);
});

test('macro: unsupported firmware stops AC while inherited ordinary reads continue', async () => {
  const model = new WallhackMacroMemory(); model.version[1] = 52;
  const session = new WallhackResearchSession(model); await assert.rejects(session.readMacroImage(), /unconfirmed firmware/);
  assert.equal(model.events.some(e => e.command === 0xac), false); assert.equal((await session.read()).settings.dpi, 1600);
});

test('macro: sparse action arrays never become zero-filled action records', () => {
  const sparse = new Array(2); sparse[1] = up(4);
  assert.throws(() => encodeWallhackMacro(sparse));
  assert.throws(() => planWallhackMacroPatch(imageOf(new WallhackMacroMemory()), 0, sparse));
});

test('macro: prototype member names cannot become mouse-button bytes', () => {
  for (const button of ['toString', 'constructor', '__proto__']) {
    assert.throws(() => encodeWallhackMacro([{ delayMs: 0, event: { type: 'buttonDown', button } }]));
  }
});

test('macro: all four maximum-size allocations and 24-byte preview chunks preserve other slots', async () => {
  const model = new WallhackMacroMemory();
  const block = [30, 0, 0, 0, ...Array.from({ length: 30 }, () => [255, 255, 138, 4]).flat()];
  for (let slot = 0; slot < 4; slot++) { ptr(model, slot, 32 + slot * 128); model.macroStorage.set(block, 32 + slot * 128); }
  const snapshot = await new WallhackResearchSession(model).readMacroImage(), image = snapshot.image;
  assert.equal(image.slots.every(slot => slot.length === 124 && slot.steps.length === 30), true);
  assert.equal(image.capacity.allocatedBytes, 496); assert.equal(image.capacity.unclassifiedBytes, 16);
  const steps = Array.from({ length: 30 }, () => ({ delayMs: 257, event: { type: 'move', axis: 'y', delta: -7 } }));
  const plan = planWallhackMacroPatch(image, 0, steps);
  assert.deepEqual(plan.patches.map(p => [p.address, p.after.length]), [[36, 24], [60, 24], [84, 24], [108, 24], [132, 24]]);
  assert.deepEqual(plan.after.raw.arena.slice(124), image.raw.arena.slice(124));
  assert.deepEqual(plan.after.raw.index, image.raw.index); assert.equal(plan.after.capacity.provenFreeBytes, 0);
});

test('macro: late response from a closed instance cannot replace another instance image', async () => {
  const oldModel = new WallhackMacroMemory(); let release;
  oldModel.beforeMacro = () => new Promise(resolve => { release = resolve; });
  const old = new WallhackResearchSession(oldModel, { timeoutMs: 15 });
  await assert.rejects(old.readMacroImage(), /timeout/);
  const model = new WallhackMacroMemory(); model.macroStorage[39] = 6;
  const current = new WallhackResearchSession(model), snapshot = await current.readMacroImage();
  release(); await delay(3);
  const plan = await current.previewMacro(snapshot.revision, 0, edit());
  assert.equal(plan.before.raw.arena[7], 6); assert.equal(old.status.closed, true); assert.equal(current.status.closed, false);
});

test('macro: rejected transport promise clears stale image and never becomes an empty block', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), snapshot = await session.readMacroImage();
  model.beforeMacro = () => Promise.reject();
  await assert.rejects(session.previewMacro(snapshot.revision, 0, edit()), /rejected without reason/);
  model.beforeMacro = undefined;
  await assert.rejects(session.previewMacro(snapshot.revision, 0, edit()), /fresh instance/);
  assert.equal((await session.readMacroImage()).image.slots[0].length, 12);
});

test('macro: macro ACK and write ACK cannot fulfill a read in the session', async () => {
  for (const command of [0xa1, 0xa2, 0xa5, 0xad]) {
    const model = new WallhackMacroMemory(); model.mapMacro = response => { response.data[2] = command; return response; };
    await assert.rejects(new WallhackResearchSession(model).readMacroImage(), /unrelated/);
    assert.equal(model.writes.length, 0);
  }
});

test('macro: system wall-clock changes cannot revive an expired token', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model, { maxAgeMs: 1 });
  const snapshot = await session.readMacroImage(), originalNow = Date.now;
  try {
    Date.now = () => 0; await delay(4);
    await assert.rejects(session.previewMacro(snapshot.revision, 0, edit()), /fresh instance/);
  } finally { Date.now = originalNow; }
});

test('wallhack: normal button path rejects prototype member names before A1', async () => {
  for (const button of ['toString', 'constructor', '__proto__']) {
    const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
    assert.throws(() => patchWallhackButton(model.keys, 3, { kind: 'mouse', button }), /mouse button/);
    await assert.rejects(session.writeButton(snapshot.revision, 3, { kind: 'mouse', button }), /mouse button/);
    assert.equal(model.writes.length, 0);
  }
});

test('macro: recorded synthetic preview examples replay to exact after-images', async () => {
  const model = new WallhackMacroMemory(), session = new WallhackResearchSession(model), snapshot = await session.readMacroImage();
  const plans = [await session.previewMacro(snapshot.revision, 0, edit()),
    planWallhackMacroPatch(snapshot.image, 0, [down(5)]), planWallhackMacroPatch(snapshot.image, 0, [])];
  for (const plan of plans) {
    const input = Object.fromEntries(Object.entries(plan.before.raw).map(([key, bytes]) => [key, Uint8Array.from(bytes)]));
    for (const patch of plan.patches) {
      const target = patch.kind === 'index' ? input.index : input.arena;
      const offset = patch.address - (patch.kind === 'index' ? 16 : 32);
      assert.deepEqual(Array.from(target.slice(offset, offset + patch.before.length)), patch.before);
      target.set(patch.after, offset);
    }
    assert.equal(sameWallhackMacroImage(createWallhackMacroImage(input), plan.after), true);
  }
  const run = process.env.WALLHACK_R02_RUN;
  if (run) {
    assert.match(run, /^RUN\d{2}$/);
    const out = 'output/reviews/brand-parallel-20260912/pro/wallhack/';
    writeFileSync(out + `PLANNER_EXAMPLES_${run}.json`, JSON.stringify({ hardwareVerified: false,
      verification: 'synthetic pure memory previews; no macro transport writes', plans }, null, 2) + '\n', { flag: 'wx' });
    writeFileSync(out + `READ_TRACE_${run}.json`, JSON.stringify({ hardwareVerified: false,
      verification: 'synthetic request trace', commands: model.events.map(({ kind, command, address, length }) => ({ kind, command, address, length })),
      mutationCount: model.writes.length }, null, 2) + '\n', { flag: 'wx' });
  }
});
