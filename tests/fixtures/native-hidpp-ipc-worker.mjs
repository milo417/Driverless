import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
const fixture = JSON.parse(readFileSync(process.env.HIDPP_IPC_FIXTURE, 'utf8'));
const mode = process.env.HIDPP_IPC_MODE;
writeFileSync(process.env.HIDPP_IPC_PID, String(process.pid));
const candidate = {
  id: 'a'.repeat(32),
  vendorId: 0x046d,
  productId: 0xc092,
  usagePage: 0xff00,
  usage: 2,
  interfaceNumber: 1,
  releaseNumber: 0x5200,
  busType: 1
};
const reply = { ok: true, source: 'mock' };
const event = reportHex => ({ type: 'input', source: 'mock', reportId: 17, reportHex });
const text = values => values.map(value => JSON.stringify(value) + '\n').join('');
const emit = values => process.stdout.write(text(values));
let index = 0,
  armed = false,
  ticker;
createInterface({ input: process.stdin }).on('line', line => {
  if (line === 'quit') process.exit(0);
  if (line === 'close') {
    clearInterval(ticker);
    armed = false;
    emit([reply]);
    return;
  }
  if (line === 'list') {
    emit([{ ...reply, candidates: [candidate] }]);
    return;
  }
  if (line.startsWith('inspect ') || line.startsWith('open ')) {
    const observation = {
      ...reply,
      candidate,
      descriptorHex: fixture.descriptorHex,
      byteLength: fixture.descriptorHex.length / 2,
      possiblyTruncated: false
    };
    emit(
      line.startsWith('open ') && mode === 'prearm' ? [observation, event('00'.repeat(19))] : [observation]
    );
    return;
  }
  if (line === 'arm 2 2') {
    armed = true;
    emit([reply]);
    return;
  }
  assert.ok(armed && line.startsWith('output 11 '));
  const pair = fixture.connectPairs[index++];
  assert.ok(pair);
  assert.equal('11' + line.slice(10), pair.outputHex);
  const input = event(pair.inputHex.slice(2));
  if (index === 1 && ['burst', 'burst-split', 'scheduled-fault'].includes(mode)) {
    const unrelated = event('00'.repeat(19));
    const tail =
      mode === 'scheduled-fault'
        ? [{ type: 'fault', source: 'mock', error: 'input_length' }, input, reply]
        : [input, reply];
    const bytes = text([...Array(mode === 'scheduled-fault' ? 65 : 1025).fill(unrelated), ...tail]);
    assert.ok(Buffer.byteLength(bytes) < 128 * 1024);
    if (mode === 'burst-split') {
      let offset = 0;
      const write = () => {
        process.stdout.write(bytes.slice(offset, offset + 16000));
        offset += 16000;
        if (offset < bytes.length) setImmediate(write);
      };
      write();
    } else process.stdout.write(bytes);
    return;
  }
  if (mode === 'badlength') {
    emit([{ ...input, reportHex: '00'.repeat(18) }, reply]);
    return;
  }
  if (mode === 'fault-then-ack') {
    emit([{ type: 'fault', source: 'mock', error: 'input_length' }, reply, input]);
    return;
  }
  if (mode === 'capacity') {
    process.stdout.write(text(Array(2000).fill(input)));
    return;
  }
  if (mode === 'ackblocked') {
    emit([input]);
    ticker = setInterval(() => emit([event('00'.repeat(19))]), 5);
    return;
  }
  if (mode === 'late-header' && index > 1) emit([event(fixture.connectPairs[index - 2].inputHex.slice(2))]);
  if (mode === 'unrelated') emit([event('00'.repeat(19))]);
  const frames = mode === 'after' ? [reply, input] : [input, reply];
  if (mode === 'fragmented') {
    const bytes = text(frames);
    process.stdout.write(bytes.slice(0, 7));
    setImmediate(() => {
      process.stdout.write(bytes.slice(7, 29));
      setImmediate(() => process.stdout.write(bytes.slice(29)));
    });
  } else emit(frames);
  if (index === fixture.connectPairs.length && mode === 'idle-input')
    ticker = setInterval(() => emit([event('00'.repeat(19))]), 5);
});
