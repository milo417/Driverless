import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPTURE_MAX_BODY } from '../../shared/http-body-limits.mjs';
import { captureSchema } from '../../shared/protocol-capture-schema.mjs';

/** Pure comparison: no device access, network requests, or send/reply pairing. */
export function captureDiff(raw, sequences) {
  if (!(typeof raw === 'string' || raw instanceof Uint8Array))
    throw new Error('Capture must be UTF-8 JSON bytes or text.');
  const bytes = typeof raw === 'string' ? Buffer.from(raw, 'utf8') : Buffer.from(raw);
  if (bytes.length > CAPTURE_MAX_BODY) throw new Error('Capture exceeds the maximum artifact size.');
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error('Capture must contain valid UTF-8 JSON.');
  }
  const result = captureSchema.safeParse(parsed);
  if (!result.success) throw new Error('Capture does not match the vendor-report capture schema.');
  const capture = result.data;
  if (capture.stopReason === 'active') throw new Error('Stop the capture before comparing frames.');
  if (
    !Array.isArray(sequences) ||
    sequences.length < 2 ||
    sequences.length > 256 ||
    sequences.some(n => !Number.isInteger(n) || n < 0 || n > 255) ||
    new Set(sequences).size !== sequences.length
  )
    throw new Error('Select at least two distinct frame sequences from 0 to 255.');
  const frames = sequences.map(sequence => {
    const frame = capture.frames[sequence];
    if (!frame) throw new Error(`Selected sequence ${sequence} does not exist.`);
    if (frame.status !== 'ok' || frame.errorName !== undefined)
      throw new Error(`Selected sequence ${sequence} is not a successful frame.`);
    return frame;
  });
  const first = frames[0];
  if (
    frames.some(
      frame =>
        frame.operation !== first.operation ||
        frame.reportId !== first.reportId ||
        frame.hex.length !== first.hex.length
    )
  ) {
    throw new Error('Selected frames must have the same operation, report ID, and byte length.');
  }
  if (!first.hex.length) throw new Error('Selected frames must contain at least one byte.');
  const payloads = frames.map(frame => Buffer.from(frame.hex, 'hex'));
  const byteDifferences = Array.from({ length: payloads[0].length }, (_, offset) => {
    const values = payloads.map((payload, index) => ({ sequence: sequences[index], value: payload[offset] }));
    return { offset, changed: new Set(values.map(entry => entry.value)).size > 1, values };
  });
  const changedRegions = [];
  for (let offset = 0; offset < byteDifferences.length;) {
    if (!byteDifferences[offset].changed) {
      offset++;
      continue;
    }
    const startOffset = offset;
    while (offset < byteDifferences.length && byteDifferences[offset].changed) offset++;
    changedRegions.push({
      startOffset,
      endOffsetExclusive: offset,
      values: payloads.map((payload, index) => ({
        sequence: sequences[index],
        hex: payload.subarray(startOffset, offset).toString('hex')
      }))
    });
  }
  return {
    format: 'driverless-capture-diff',
    version: 1,
    evidenceKind: 'observed-byte-differences-only',
    limitations:
      'Manual frame selection only. No command meaning, parameter, unit, checksum, writable capability, or send/reply association is inferred. Labels are copied from the capture and are not verified interpretations.',
    artifactSha256: createHash('sha256').update(bytes).digest('hex'),
    captureId: capture.captureId,
    selectedSequences: [...sequences],
    selectedFrames: frames.map(frame => ({ sequence: frame.sequence, label: frame.label })),
    operation: first.operation,
    reportId: first.reportId,
    byteLength: payloads[0].length,
    offsetConvention: 'zero-based payload bytes, excluding the separately recorded reportId',
    byteDifferences,
    changedRegions
  };
}

export async function main(args = process.argv.slice(2)) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i],
      value = args[i + 1];
    if (
      !['--capture', '--sequences', '--output'].includes(name) ||
      Object.hasOwn(options, name) ||
      !value ||
      value.startsWith('--')
    )
      throw new Error('Usage: capture-diff.mjs --capture PATH --sequences 30,92 --output PATH');
    options[name] = value;
  }
  if (
    Object.keys(options).length !== 3 ||
    !/^(?:0|[1-9]\d{0,2})(?:,(?:0|[1-9]\d{0,2})){1,255}$/.test(options['--sequences'])
  ) {
    throw new Error('Provide capture/output paths and at least two comma-separated integer sequences.');
  }
  const input = resolve(options['--capture']),
    output = resolve(options['--output']);
  if (input === output) throw new Error('Output must not replace the source capture.');
  const source = await stat(input);
  if (!source.isFile() || source.size > CAPTURE_MAX_BODY)
    throw new Error('Capture must be a file within the maximum artifact size.');
  const diff = captureDiff(await readFile(input), options['--sequences'].split(',').map(Number));
  await mkdir(dirname(output), { recursive: true });
  // Exclusive creation also prevents source overwrites through symlinks/hardlinks.
  await writeFile(output, `${JSON.stringify(diff, null, 2)}\n`, { flag: 'wx' });
  return diff;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
    .then(() => console.log('Saved offline byte comparison. No protocol meaning inferred.'))
    .catch(error => {
      console.error(`Capture comparison failed: ${error.message}`);
      process.exitCode = 1;
    });
}
