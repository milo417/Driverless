#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
export const HARD_MAX_BYTES = 256 * 1024 * 1024;
export const DEFAULT_MAX_FINDINGS = 256;
const BLOCK_BYTES = 64 * 1024;
const OVERLAP_BYTES = 512;

export class InspectionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'InspectionError';
    this.code = code;
  }
}

function limits(options = {}) {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxFindings = options.maxFindings ?? DEFAULT_MAX_FINDINGS;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > HARD_MAX_BYTES)
    throw new InspectionError('INVALID_LIMIT', 'maxBytes must be an integer from 1 through 268435456.');
  if (!Number.isSafeInteger(maxFindings) || maxFindings < 1 || maxFindings > 2048)
    throw new InspectionError('INVALID_LIMIT', 'maxFindings must be an integer from 1 through 2048.');
  return { maxBytes, maxFindings };
}

export function identifyFileType(header, { size = header.length, filename = '' } = {}) {
  const signature = (kind, hex, offset = 0) => ({ kind, basis: 'signature', signatures: [{ offset, hex }] });
  if (header.length === 0) return { kind: 'empty', basis: 'byte-count' };
  if (header[0] === 0x4d && header[1] === 0x5a) {
    const result = signature('mz', '4d5a');
    if (header.length < 64)
      return { ...result, warning: 'DOS header is truncated; PE format is unconfirmed.' };
    const peOffset = header.readUInt32LE(0x3c);
    if (peOffset < 64 || peOffset + 4 > size)
      return { ...result, warning: 'PE header offset is outside the file.' };
    if (peOffset + 4 > header.length)
      return { ...result, warning: 'PE header is outside the 64 KiB signature window.' };
    if (!header.subarray(peOffset, peOffset + 4).equals(Buffer.from([0x50, 0x45, 0, 0])))
      return { ...result, warning: 'Expected PE signature is absent.' };
    return {
      kind: 'pe',
      basis: 'signature',
      signatures: [...result.signatures, { offset: peOffset, hex: '50450000' }]
    };
  }
  for (const [kind, hex] of [
    ['elf', '7f454c46'],
    ['zip', '504b0304'],
    ['zip', '504b0506'],
    ['zip', '504b0708'],
    ['gzip', '1f8b08'],
    ['7z', '377abcaf271c'],
    ['rar5', '526172211a070100'],
    ['rar4', '526172211a0700'],
    ['cab', '4d534346'],
    ['msi-or-ole', 'd0cf11e0a1b11ae1']
  ]) {
    const bytes = Buffer.from(hex, 'hex');
    if (header.subarray(0, bytes.length).equals(bytes)) return signature(kind, hex);
  }
  const sample = header.subarray(0, 4096);
  const printable = [...sample].filter(
    byte => byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte <= 126)
  ).length;
  if (printable / sample.length < 0.9) return { kind: 'binary', basis: 'heuristic' };
  const prefix = sample
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (/^(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i.test(prefix))
    return { kind: 'html', basis: 'text-prefix-heuristic' };
  if (/^(?:["']use strict["']\s*;|(?:import|export|function|const|let|var)\s|\(\s*\(\s*\)\s*=>)/.test(prefix))
    return { kind: 'javascript', basis: 'text-prefix-heuristic' };
  if (['.js', '.mjs', '.cjs'].includes(path.extname(filename).toLowerCase()))
    return { kind: 'javascript', basis: 'text-and-filename-extension-heuristic' };
  return { kind: 'text', basis: 'heuristic' };
}

const CLUES = [
  ['windows-hid-api', 'HidD_GetFeature'],
  ['windows-hid-api', 'HidD_SetFeature'],
  ['windows-hid-api', 'HidD_GetAttributes'],
  ['windows-hid-api', 'HidD_GetPreparsedData'],
  ['windows-hid-api', 'HidP_GetCaps'],
  ['windows-hid-api', 'hid.dll'],
  ['hidapi-reference', 'hidapi.dll'],
  ['hidapi-reference', 'hid_open'],
  ['hidapi-reference', 'hid_open_path'],
  ['hidapi-reference', 'hid_send_feature_report'],
  ['hidapi-reference', 'hid_get_feature_report'],
  ['hidapi-reference', 'hid_write'],
  ['usb-api-reference', 'libusb_control_transfer'],
  ['usb-api-reference', 'WinUsb_ControlTransfer'],
  ['webhid-api-reference', 'navigator.hid'],
  ['webhid-api-reference', 'sendFeatureReport'],
  ['webhid-api-reference', 'receiveFeatureReport'],
  ['webhid-api-reference', 'sendReport'],
  ['webhid-api-reference', 'inputreport'],
  ['protocol-name-reference', 'HID++'],
  ['protocol-name-reference', 'CompX'],
  ['chip-name-reference', 'nRF24LU1'],
  ['chip-name-reference', 'nRF52840'],
  ['sensor-name-reference', 'PAW3395'],
  ['sensor-name-reference', 'PAW3950'],
  ['installer-name-reference', 'NullsoftInst'],
  ['installer-name-reference', 'Nullsoft.NSIS'],
  ['installer-name-reference', 'Inno Setup Setup Data']
];
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clueMap = new Map(CLUES.map(([kind, token]) => [token.toLowerCase(), { kind, token }]));
const cluePattern = new RegExp(
  `(?<![a-z0-9_])(?:${CLUES.map(([, token]) => escapeRegex(token))
    .sort((a, b) => b.length - a.length)
    .join('|')})(?![a-z0-9_])`,
  'gi'
);
const usbPattern = /\bVID_([0-9a-f]{4})[&\\#;:, _-]{1,4}PID_([0-9a-f]{4})(?![0-9a-f])/gi;
const idPattern = /\b(vendorId|productId)["']?\s{0,8}[:=]\s{0,8}(0x[0-9a-f]{1,4}|\d{1,5})(?![a-z0-9_.])/gi;

function scanner(maxFindings) {
  const findings = [],
    seen = new Set();
  let previous = Buffer.alloc(0),
    previousOffset = 0,
    emitFrom = 0,
    emitBefore = Infinity,
    findingLimitReached = false;
  function add(finding) {
    if (finding.offset < emitFrom || finding.offset >= emitBefore) return;
    const key = `${finding.offset}:${finding.encoding}:${finding.kind}:${finding.literal}`;
    if (seen.has(key)) return;
    if (findings.length >= maxFindings) {
      findingLimitReached = true;
      return;
    }
    seen.add(key);
    findings.push({ evidence: 'literal', ...finding });
  }
  function scanText(text, base, stride, encoding) {
    for (const match of text.matchAll(usbPattern)) {
      add({
        kind: 'usb-id-pair',
        literal: match[0],
        vendorId: parseInt(match[1], 16),
        productId: parseInt(match[2], 16),
        offset: base + match.index * stride,
        byteLength: match[0].length * stride,
        encoding
      });
      if (findingLimitReached) return;
    }
    for (const match of text.matchAll(idPattern)) {
      const value = Number(match[2]);
      if (value > 65535) continue;
      const kind = match[1].toLowerCase() === 'vendorid' ? 'vendor-id-literal' : 'product-id-literal';
      add({
        kind,
        literal: match[0],
        value,
        offset: base + match.index * stride,
        byteLength: match[0].length * stride,
        encoding
      });
      if (findingLimitReached) return;
    }
    for (const match of text.matchAll(cluePattern)) {
      const clue = clueMap.get(match[0].toLowerCase());
      add({
        ...clue,
        literal: match[0],
        offset: base + match.index * stride,
        byteLength: match[0].length * stride,
        encoding
      });
      if (findingLimitReached) return;
    }
  }
  function scanBytes(bytes, base) {
    scanText(bytes.toString('latin1'), base, 1, 'ascii');
    for (const parity of [0, 1]) {
      const end = bytes.length - ((bytes.length - parity) % 2);
      if (end > parity)
        scanText(bytes.subarray(parity, end).toString('utf16le'), base + parity, 2, 'utf16le');
    }
  }
  return {
    write(chunk, offset) {
      if (findingLimitReached) return;
      const bytes = Buffer.concat([previous, chunk]);
      const base = offset - previous.length;
      emitBefore = base + Math.max(0, bytes.length - OVERLAP_BYTES);
      scanBytes(bytes, base);
      emitFrom = Math.max(emitFrom, emitBefore);
      previous = bytes.subarray(Math.max(0, bytes.length - OVERLAP_BYTES - 2));
      previousOffset = offset + chunk.length - previous.length;
    },
    finish() {
      if (!findingLimitReached) {
        emitBefore = Infinity;
        scanBytes(previous, previousOffset);
      }
      return {
        findings: findings.sort((a, b) => a.offset - b.offset || a.kind.localeCompare(b.kind)),
        findingLimitReached
      };
    }
  };
}

function result({ sha256, byteLength, header, filename, scan, config }) {
  const evidence = scan.finish();
  const categories = [...new Set(evidence.findings.map(finding => finding.kind))];
  return {
    schemaVersion: 1,
    method: 'local-static-literal-scan',
    sha256,
    byteLength,
    fileType: identifyFileType(header, { size: byteLength, filename }),
    scan: {
      completeFileHashed: true,
      literalScanningTruncated: evidence.findingLimitReached,
      maxBytes: config.maxBytes,
      maxFindings: config.maxFindings,
      offsetUnit: 'zero-based-byte',
      encodings: ['ascii', 'utf16le'],
      archiveContentsInspected: false,
      executed: false
    },
    ...evidence,
    hypotheses: categories
      .filter(kind => kind.endsWith('-reference') || kind === 'windows-hid-api')
      .map(kind => ({
        evidence: 'inference',
        kind,
        statement:
          'Matching literals identify a research lead only; implementation, reachability and device compatibility are unverified.'
      })),
    limitations: [
      'Literal references may be unused, embedded documentation or unrelated dependencies.',
      'Separate vendor and product literals are never combined into a device identity.',
      'Archives, packed executables, encrypted content and dynamic code are not unpacked or evaluated.',
      'No report layout, command semantics, pairing behavior or hardware support is established.',
      'Only allowlisted clues are emitted; arbitrary strings, device serials and file paths are omitted.'
    ],
    hardwareVerified: false,
    writeEnabled: false
  };
}

export function inspectBuffer(buffer, options = {}) {
  if (!Buffer.isBuffer(buffer)) throw new InspectionError('INVALID_INPUT', 'Input must be a Buffer.');
  const config = limits(options);
  if (buffer.length > config.maxBytes)
    throw new InspectionError('FILE_TOO_LARGE', `File exceeds the ${config.maxBytes} byte inspection limit.`);
  const scan = scanner(config.maxFindings);
  for (let offset = 0; offset < buffer.length; offset += BLOCK_BYTES)
    scan.write(buffer.subarray(offset, offset + BLOCK_BYTES), offset);
  return result({
    sha256: createHash('sha256').update(buffer).digest('hex'),
    byteLength: buffer.length,
    header: buffer.subarray(0, BLOCK_BYTES),
    filename: options.filename ?? '',
    scan,
    config
  });
}

export async function inspectFile(filename, options = {}) {
  const config = limits(options);
  const before = await lstat(filename);
  if (!before.isFile())
    throw new InspectionError(
      'NOT_REGULAR_FILE',
      'Input must be a regular file; directories, symlinks and devices are rejected.'
    );
  if (before.size > config.maxBytes)
    throw new InspectionError('FILE_TOO_LARGE', `File exceeds the ${config.maxBytes} byte inspection limit.`);
  const handle = await open(
    filename,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  );
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino)
      throw new InspectionError('FILE_CHANGED', 'Input changed while it was being opened.');
    if (opened.size > config.maxBytes)
      throw new InspectionError(
        'FILE_TOO_LARGE',
        `File exceeds the ${config.maxBytes} byte inspection limit.`
      );
    const hash = createHash('sha256'),
      scan = scanner(config.maxFindings);
    let byteLength = 0,
      header = Buffer.alloc(0);
    const chunk = Buffer.alloc(BLOCK_BYTES);
    while (true) {
      const { bytesRead } = await handle.read(
        chunk,
        0,
        Math.min(BLOCK_BYTES, config.maxBytes - byteLength + 1),
        null
      );
      if (!bytesRead) break;
      if (byteLength + bytesRead > config.maxBytes)
        throw new InspectionError(
          'FILE_TOO_LARGE',
          `File exceeds the ${config.maxBytes} byte inspection limit.`
        );
      const bytes = chunk.subarray(0, bytesRead);
      if (byteLength < BLOCK_BYTES)
        header = Buffer.concat([header, bytes.subarray(0, BLOCK_BYTES - byteLength)]);
      hash.update(bytes);
      scan.write(bytes, byteLength);
      byteLength += bytesRead;
    }
    const after = await handle.stat();
    if (
      after.size !== opened.size ||
      after.mtimeMs !== opened.mtimeMs ||
      after.ctimeMs !== opened.ctimeMs ||
      byteLength !== opened.size
    )
      throw new InspectionError('FILE_CHANGED', 'Input changed during inspection; retry with a stable copy.');
    return result({ sha256: hash.digest('hex'), byteLength, header, filename, scan, config });
  } finally {
    await handle.close();
  }
}

const USAGE =
  'Usage: node scripts/driver-inspect.mjs FILE [--out NEW_FILE.json] [--max-bytes INTEGER] [--max-findings INTEGER]';
export async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (!args.length || args[0].startsWith('--')) throw new InspectionError('INVALID_ARGUMENT', USAGE);
  const filename = path.resolve(args[0]),
    options = {},
    seen = new Set();
  let output;
  for (let index = 1; index < args.length; index += 2) {
    const flag = args[index],
      value = args[index + 1];
    if (!['--out', '--max-bytes', '--max-findings'].includes(flag) || value === undefined || seen.has(flag))
      throw new InspectionError('INVALID_ARGUMENT', USAGE);
    seen.add(flag);
    if (flag === '--out') output = path.resolve(value);
    else {
      if (!/^[1-9]\d*$/.test(value))
        throw new InspectionError('INVALID_ARGUMENT', 'Limits must be positive decimal integers.');
      options[flag === '--max-bytes' ? 'maxBytes' : 'maxFindings'] = Number(value);
    }
  }
  const inspection = await inspectFile(filename, options);
  const json = `${JSON.stringify(inspection, null, 2)}\n`;
  if (output) {
    await writeFile(output, json, { flag: 'wx', mode: 0o600 });
    process.stdout.write(
      `${JSON.stringify({ written: true, sha256: inspection.sha256, findings: inspection.findings.length })}\n`
    );
  } else process.stdout.write(json);
}

if (
  process.argv[1] &&
  [import.meta.url, new URL('../driver-inspect.mjs', import.meta.url).href].includes(
    pathToFileURL(path.resolve(process.argv[1])).href
  )
) {
  main(process.argv.slice(2)).catch(error => {
    const code = typeof error.code === 'string' ? error.code : 'INSPECTION_FAILED';
    const message =
      error instanceof InspectionError
        ? error.message
        : code === 'ENOENT'
          ? 'Input or output directory does not exist.'
          : code === 'EEXIST'
            ? 'Output already exists; choose a new file.'
            : 'File inspection failed; check file permissions and paths.';
    process.stderr.write(`${JSON.stringify({ error: { code, message } })}\n`);
    process.exitCode = 1;
  });
}
