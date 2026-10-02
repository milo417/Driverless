import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { CAPTURE_MAX_BODY } from '../../shared/http-body-limits.mjs';
import { captureSchema } from '../../shared/protocol-capture-schema.mjs';

// Offline verifier for the already observed wired KO-ONE FW/profile contract.
// No HID, browser or network access. Output proves byte consistency, not UI events.
const READS = {
  '0:129': { name: 'firmware', length: 16, index: null },
  '0:133': { name: 'profile', length: 1, index: null },
  '1:129': { name: 'dpiStages', length: 10, index: 1 },
  '1:130': { name: 'activeStage', length: 2, index: 1 },
  '1:128': { name: 'pollingRateHz', length: 2, index: 1 },
  '0:131': { name: 'battery', length: 2, index: null },
  '0:136': { name: 'debounce', length: 2, index: 1 },
  '1:136': { name: 'liftOffDistance', length: 2, index: 1 },
  '1:137': { name: 'motionSync', length: 2, index: 1 },
  '1:132': { name: 'angleSnapping', length: 2, index: 1 },
  '1:148': { name: 'angleTuning', length: 2, index: 1 },
  '0:135': { name: 'sleepTimeoutSeconds', length: 3, index: 1 },
  '3:128': { name: 'button', length: 15, index: 1 }
};
const WRITES = {
  '1:1': 'dpiStages',
  '1:2': 'activeStage',
  '1:0': 'pollingRateHz',
  '0:8': 'debounce',
  '1:8': 'liftOffDistance',
  '1:9': 'motionSync',
  '1:4': 'angleSnapping',
  '1:20': 'angleTuning',
  '0:7': 'sleepTimeoutSeconds',
  '3:0': 'button4'
};
const RATES = { 8: 125, 4: 250, 2: 500, 1: 1000, 32: 2000, 64: 4000, 128: 8000 };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (condition, message) => {
  if (!condition) throw new Error(message);
};
const zero = (bytes, start) => bytes.subarray(start).every(value => value === 0);
function decode(name, payload) {
  const p = [...payload];
  if (name === 'firmware') {
    check(same(p, [1, 7, 1, 14, 0, 106]), 'Unsupported firmware');
    return p;
  }
  if (name === 'profile') {
    check(same(p, [1]), 'Unsupported profile');
    return 1;
  }
  check(p[0] === 1, `${name}: wrong profile/index`);
  if (/^button[1-5]$/.test(name)) {
    check(
      (p.length === 15 || p.length === 6) &&
        p[1] === Number(name.slice(6)) &&
        p[2] === 0 &&
        p[3] === 1 &&
        p[4] === 1 &&
        p[5] >= 1 &&
        p[5] <= 5 &&
        p.slice(6).every(v => v === 0),
      'Invalid basic button assignment'
    );
    return p[5];
  }
  if (name === 'dpiStages') {
    check(p[1] >= 1 && p[1] <= 6 && p.length === 2 + 4 * p[1], 'Invalid DPI table length');
    return Array.from({ length: p[1] }, (_, i) => {
      const x = (p[2 + i * 4] << 8) | p[3 + i * 4],
        y = (p[4 + i * 4] << 8) | p[5 + i * 4];
      check(
        [x, y].every(v => v >= 50 && v <= 30000 && v % 50 === 0),
        'Invalid DPI table value'
      );
      return { x, y };
    });
  }
  check(p.length === (name === 'sleepTimeoutSeconds' ? 3 : 2), `${name}: invalid length`);
  const value = p[1];
  if (name === 'activeStage') {
    check(value >= 1 && value <= 6, 'Invalid active stage');
    return value;
  }
  if (name === 'pollingRateHz') {
    check(Object.hasOwn(RATES, value), 'Invalid polling rate');
    return RATES[value];
  }
  if (name === 'battery') {
    check((value & 127) <= 100, 'Invalid battery');
    return { percent: value & 127, charging: (value & 128) !== 0 };
  }
  if (name === 'debounce') {
    check(value <= 8, 'Invalid debounce');
    return value;
  }
  if (name === 'liftOffDistance') {
    check([0x87, 1, 2].includes(value), 'Invalid LOD');
    return value === 0x87 ? 0.7 : value;
  }
  if (name === 'motionSync' || name === 'angleSnapping') {
    check(value === 0 || value === 1, 'Invalid boolean');
    return value === 1;
  }
  if (name === 'angleTuning') {
    const angle = value < 128 ? value : value - 256;
    check(angle >= -30 && angle <= 30, 'Invalid angle');
    return angle;
  }
  if (name === 'sleepTimeoutSeconds') {
    const seconds = (value << 8) | p[2];
    check(
      [0, 0xff00, 0xffff].includes(seconds) || (seconds >= 60 && seconds <= 1800 && seconds % 60 === 0),
      'Invalid sleep'
    );
    // Keep sentinel raw so restoration checks cannot conflate distinct encodings.
    return seconds;
  }
  throw new Error(`Unknown field ${name}`);
}
export function reviewKooneBrowserCapture(raw) {
  const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  check(bytes.length <= CAPTURE_MAX_BODY, 'Capture exceeds body limit');
  const capture = captureSchema.parse(JSON.parse(bytes.toString('utf8')));
  check(capture.stopReason !== 'active', 'Capture must be stopped');
  check(
    capture.device.vendorId === 0x373e && capture.device.productId === 0x006a,
    'Expected wired KO-ONE 373e:006a'
  );
  const expected = [
    {
      path: '0',
      usagePage: 65535,
      usage: 0,
      input: [],
      output: [],
      feature: [{ id: 0, items: [{ size: 8, count: 64 }] }]
    }
  ];
  check(
    same(capture.device.collections, expected),
    'Expected unique observed vendor Feature0/64B descriptor'
  );
  check(!capture.vendorFeatureUsages?.length, 'No feature-usage exception belongs to this descriptor');
  check(capture.frames.length > 0 && capture.frames.length % 2 === 0, 'Expected complete send/receive pairs');
  const baseline = {},
    current = {},
    rawBaseline = {},
    rawCurrent = {},
    writes = [],
    commands = new Map();
  let pendingWrite = null,
    lastElapsed = -1,
    buttonWrites = 0;
  for (let i = 0; i < capture.frames.length; i += 2) {
    const [send, receive] = capture.frames.slice(i, i + 2);
    check(
      send.operation === 'sendFeatureReport' && receive.operation === 'receiveFeatureReport',
      `Pair ${i / 2}: expected send then receive`
    );
    for (const frame of [send, receive]) {
      check(
        frame.reportId === 0 && frame.status === 'ok' && frame.hex.length === 128,
        `Frame ${frame.sequence}: expected successful 64B Feature0`
      );
      check(frame.elapsedMs >= lastElapsed, 'Frame time moved backwards');
      lastElapsed = frame.elapsedMs;
    }
    const q = Buffer.from(send.hex, 'hex'),
      r = Buffer.from(receive.hex, 'hex'),
      key = `${q[4]}:${q[5]}`;
    check(q[0] === 0 && q[1] === 0 && q[2] === 2, 'Unexpected request header/target');
    check(
      r[0] === 0xa1 && r[1] === 0 && r[2] === 2 && r[4] === q[4] && r[5] === q[5],
      'Response A1/target/page/command mismatch'
    );
    const spec = READS[key],
      writeName = WRITES[key];
    check(spec || writeName, `Command outside closed whitelist: ${key}`);
    const readName = spec?.name === 'button' ? `button${q[7]}` : spec?.name;
    const commandKey = spec?.name === 'button' ? `${key}:${q[7]}` : key;
    const command = commands.get(commandKey) ?? {
      page: q[4],
      command: q[5],
      kind: spec ? 'read' : 'write',
      field: readName ?? writeName,
      count: 0
    };
    command.count++;
    commands.set(commandKey, command);
    if (spec) {
      if (spec.name === 'button')
        check(
          q[3] === 15 &&
            q[6] === 1 &&
            q[7] >= 1 &&
            q[7] <= 5 &&
            q[8] === 0 &&
            q[9] === 0xff &&
            q[10] === 10 &&
            zero(q, 11),
          'Button read outside observed five-button layout'
        );
      else
        check(
          q[3] === spec.length && q[6] === (spec.index ?? 0) && zero(q, 7),
          'Read request does not match observed layout'
        );
      check(r[3] > 0 && r[3] <= 58 && zero(r, 6 + r[3]), 'Read payload size/padding mismatch');
      if (spec.name === 'button') check(r[3] === 15, 'Button reply length mismatch');
      const payload = r.subarray(6, 6 + r[3]),
        value = decode(readName, payload);
      if (readName === 'activeStage')
        check(current.dpiStages && value <= current.dpiStages.length, 'Active stage outside table');
      if (buttonWrites && /^button[1235]$/.test(readName))
        check(value === baseline[readName], 'Untargeted button changed');
      if (!(readName in baseline)) {
        baseline[readName] = structuredClone(value);
        rawBaseline[readName] = [...payload];
      }
      current[readName] = structuredClone(value);
      rawCurrent[readName] = [...payload];
      if (pendingWrite && readName === pendingWrite.field) {
        check(same(value, pendingWrite.after), `Write at ${pendingWrite.sequence} was not confirmed`);
        pendingWrite.confirmedBySequence = receive.sequence;
        pendingWrite = null;
      }
    } else {
      check(!pendingWrite, 'Next write occurred before independent target readback');
      check(
        current.profile === 1 && same(current.firmware, [1, 7, 1, 14, 0, 106]),
        'Write lacks supported firmware/profile baseline'
      );
      check(writeName in current, 'Write lacks prior target read');
      check(r.subarray(1).equals(q.subarray(1)), 'Write ACK does not echo full request');
      const length =
        writeName === 'button4'
          ? 6
          : writeName === 'dpiStages'
            ? 26
            : writeName === 'sleepTimeoutSeconds'
              ? 3
              : 2;
      check(q[3] === length, 'Write payload length mismatch');
      const semanticLength = writeName === 'dpiStages' ? 2 + 4 * q[7] : length;
      check(zero(q, 6 + semanticLength), 'Write carries unexpected trailing bytes');
      const after = decode(writeName, q.subarray(6, 6 + semanticLength));
      if (writeName === 'button4') {
        check(
          [1, 2, 3, 4, 5].every(id => baseline[`button${id}`] === id),
          'Button write lacks the observed five-button baseline'
        );
        check(
          Object.values(READS)
            .filter(read => read.name !== 'button' && read.name !== 'battery')
            .every(read => read.name in current),
          'Button write lacks the complete observed configuration baseline'
        );
        check(
          buttonWrites < 2 &&
            current.button4 === (buttonWrites === 0 ? 4 : 5) &&
            after === (buttonWrites === 0 ? 5 : 4),
          'Only observed button4 4→5→4 writes are in scope'
        );
        buttonWrites++;
      }
      if (writeName === 'activeStage') check(after <= current.dpiStages.length, 'Write stage outside table');
      if (writeName === 'dpiStages')
        check(after.length === current.dpiStages.length, 'Write changes stage count');
      if (writeName === 'sleepTimeoutSeconds')
        check(after >= 60 && after <= 1800, 'Disabled sleep setter is outside scope');
      pendingWrite = {
        sequence: send.sequence,
        ackSequence: receive.sequence,
        field: writeName,
        before: structuredClone(current[writeName]),
        after,
        requestHeader: [...q.subarray(0, 8)],
        fullAckMatched: true
      };
      writes.push(pendingWrite);
    }
  }
  check(!pendingWrite, 'Final write lacks independent target readback');
  check(
    buttonWrites === 0 || buttonWrites === 2,
    'Button verification requires the captured write and restoration'
  );
  const fields = Object.keys(baseline).filter(name => name !== 'battery');
  const restored = fields.every(name => same(rawBaseline[name], rawCurrent[name]));
  check(restored, 'Final observed configuration was not restored');
  return {
    verifier: 'scripts/research/koone-browser-review.mjs',
    verificationScope:
      'Offline byte/schema validation only; physical acquisition and UI behavior require separately attributed observation',
    captureId: capture.captureId,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
    sourceOrigin: capture.sourceOrigin,
    startedAt: capture.startedAt,
    stopReason: capture.stopReason,
    usb: '373e:006a',
    frames: capture.frames.length,
    pairs: capture.frames.length / 2,
    writeFrames: writes.length,
    commands: [...commands.values()],
    writes,
    baseline,
    final: current,
    configurationFieldsChecked: fields,
    allObservedConfigurationRestored: restored,
    checks: {
      schema: true,
      uniqueKnownVendorFeature: true,
      allFrames64Bytes: true,
      allPairsClosed: true,
      target2: true,
      a1AndCommandMatched: true,
      readWhitelist: true,
      writeWhitelist: true,
      fullWriteAcks: true,
      allWritesReadBack: true
    },
    uiBehaviorInferred: false
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3)
    throw new Error('Usage: node scripts/research/koone-browser-review.mjs <capture.json>');
  console.log(JSON.stringify(reviewKooneBrowserCapture(await fs.readFile(process.argv[2])), null, 2));
}
