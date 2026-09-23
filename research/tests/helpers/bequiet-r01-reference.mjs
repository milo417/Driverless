import assert from 'node:assert/strict';

function reflect(value, count) {
  let result = 0;
  for (let i = 0; i < count; i++) { result = (result << 1) | (value & 1); value >>>= 1; }
  return result;
}

// Independent MSB-first form of the source polynomial.
export function referenceCrc(input) {
  let state = 0xffff;
  for (const byte of input) {
    state ^= reflect(byte, 8) << 8;
    for (let i = 0; i < 8; i++) state = ((state << 1) ^ ((state & 0x8000) ? 0x8005 : 0)) & 0xffff;
  }
  return reflect(state, 16);
}

export const fromHex = text => Uint8Array.from(Buffer.from(text.replaceAll(' ', ''), 'hex'));
export const hex = bytes => Buffer.from(bytes).toString('hex');

export function referenceFrame({ feature, command, requestId = 2, sessionId = 7, payload = '', status = 0 }) {
  const data = typeof payload === 'string' ? fromHex(payload) : payload;
  assert.ok(data.length <= 55);
  const frame = new Uint8Array(64);
  frame.set([data.length + 6, 0, sessionId, status, requestId, feature, command]);
  frame.set(data, 7);
  return repairCrc(frame);
}

export function repairCrc(input) {
  const frame = Uint8Array.from(input);
  const crc = referenceCrc(frame.subarray(0, 62));
  frame[62] = crc & 255;
  frame[63] = crc >>> 8;
  return frame;
}

export function scriptedExchange(steps) {
  const calls = [];
  return {
    calls,
    async exchange(reportId, request, signal) {
      const step = steps[calls.length];
      calls.push({ reportId, request: Uint8Array.from(request), signal });
      assert.ok(step, 'Unexpected exchange');
      assert.equal(reportId, 0);
      assert.deepEqual(request, typeof step.request === 'string' ? fromHex(step.request) : step.request);
      if (step.run) return step.run({ reportId, request, signal });
      if (step.error) throw step.error;
      return typeof step.reply === 'string' ? fromHex(step.reply) : Uint8Array.from(step.reply);
    },
    complete() { assert.equal(calls.length, steps.length); },
  };
}
