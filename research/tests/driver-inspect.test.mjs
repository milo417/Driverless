import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAX_BYTES, HARD_MAX_BYTES, identifyFileType, inspectBuffer, inspectFile } from '../../scripts/research/driver-inspect.mjs';

const script = fileURLToPath(new URL('../../scripts/research/driver-inspect.mjs', import.meta.url));
async function temporary(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'driver-inspect-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
function pe() {
  const bytes = Buffer.alloc(512);
  bytes.write('MZ'); bytes.writeUInt32LE(128, 0x3c); bytes.write('PE\0\0', 128);
  bytes.write('HidD_SetFeature', 200); return bytes;
}

test('PE detection validates DOS offset and PE signature with byte offsets', () => {
  const source = pe(), output = inspectBuffer(source, { filename: 'installer.zip' });
  assert.equal(output.fileType.kind, 'pe');
  assert.deepEqual(output.fileType.signatures, [{ offset: 0, hex: '4d5a' }, { offset: 128, hex: '50450000' }]);
  assert.equal(output.byteLength, 512);
  assert.equal(output.sha256, createHash('sha256').update(source).digest('hex'));
  assert.equal(output.findings[0].offset, 200);
  assert.equal(output.findings[0].literal, 'HidD_SetFeature');
  assert.equal(output.findings[0].evidence, 'literal');
  assert.equal(output.hypotheses[0].evidence, 'inference');
  assert.equal(output.hardwareVerified, false);
  assert.equal(output.writeEnabled, false);
});

test('truncated, invalid and large-offset MZ headers never become confirmed PE', () => {
  for (const value of [Buffer.from('MZ'), Buffer.alloc(63, 0)]) {
    value.write('MZ'); const result = identifyFileType(value);
    assert.equal(result.kind, 'mz'); assert.match(result.warning, /truncated/);
  }
  for (const offset of [0, 60, 0xffffffff, 510]) {
    const bytes = pe(); bytes.writeUInt32LE(offset, 0x3c);
    const result = identifyFileType(bytes);
    assert.equal(result.kind, 'mz'); assert.match(result.warning, /outside the file/);
  }
  const absent = pe(); absent.write('NOPE', 128);
  assert.match(identifyFileType(absent).warning, /signature is absent/);
  const distant = pe(); distant.writeUInt32LE(70000, 0x3c);
  assert.match(identifyFileType(distant, { size: 80000 }).warning, /outside the 64 KiB/);
});

test('archive and executable magic overrides misleading extensions', () => {
  for (const [kind, hex] of [['elf', '7f454c46'], ['zip', '504b0304'], ['zip', '504b0506'], ['rar4', '526172211a0700'], ['rar5', '526172211a070100'], ['7z', '377abcaf271c'], ['cab', '4d534346'], ['msi-or-ole', 'd0cf11e0a1b11ae1']]) {
    const result = inspectBuffer(Buffer.from(hex, 'hex'), { filename: 'misleading.zip' });
    assert.equal(result.fileType.kind, kind);
    assert.equal(result.fileType.basis, 'signature');
    assert.equal(result.scan.archiveContentsInspected, false);
  }
});

test('HTML and JavaScript classifications expose their heuristic basis', () => {
  assert.equal(inspectBuffer(Buffer.from('<!doctype html><html>')).fileType.kind, 'html');
  const js = inspectBuffer(Buffer.from('const device = navigator.hid;'));
  assert.equal(js.fileType.kind, 'javascript');
  assert.match(js.fileType.basis, /heuristic/);
  assert.equal(js.findings[0].literal, 'navigator.hid');
  const extension = inspectBuffer(Buffer.from('// bundled code'), { filename: 'driver.mjs' });
  assert.equal(extension.fileType.basis, 'text-and-filename-extension-heuristic');
  assert.equal(inspectBuffer(Buffer.from('plain text')).fileType.kind, 'text');
  assert.equal(inspectBuffer(Buffer.alloc(0)).fileType.kind, 'empty');
});

test('ASCII USB pair literals preserve exact bounded text and byte offset', () => {
  const source = Buffer.from('abc\0HID\\VID_046d&PID_c084&MI_02\\private-serial\0');
  const [finding] = inspectBuffer(source).findings;
  assert.equal(finding.offset, 8);
  assert.equal(finding.byteLength, 17);
  assert.equal(finding.encoding, 'ascii');
  assert.equal(finding.literal, 'VID_046d&PID_c084');
  assert.equal(finding.vendorId, 0x046d); assert.equal(finding.productId, 0xc084);
  assert.equal(JSON.stringify(finding).includes('private-serial'), false);
});

test('UTF16LE USB identifiers work at both even and odd byte alignments', () => {
  for (const prefixLength of [2, 3]) {
    const prefix = Buffer.alloc(prefixLength, 0xff);
    const source = Buffer.concat([prefix, Buffer.from('HID\\VID_373E&PID_006B\0', 'utf16le')]);
    const findings = inspectBuffer(source).findings;
    assert.equal(findings.length, 1);
    assert.equal(findings[0].offset, prefixLength + 8);
    assert.equal(findings[0].byteLength, 34);
    assert.equal(findings[0].encoding, 'utf16le');
    assert.equal(findings[0].vendorId, 0x373e); assert.equal(findings[0].productId, 0x006b);
    assert.equal(source.subarray(findings[0].offset, findings[0].offset + findings[0].byteLength).toString('utf16le'), findings[0].literal);
  }
});

test('standalone literal identifiers are not combined and invalid values are omitted', () => {
  const source = Buffer.from('{"vendorId": 0x373e, "productId": 107, vendorId = 65535, productId: 65536, vendorId: 0x12345, productId: 1e5, vendorId: -1}');
  const output = inspectBuffer(source);
  assert.deepEqual(output.findings.map(finding => [finding.kind, finding.value]), [['vendor-id-literal', 0x373e], ['product-id-literal', 107], ['vendor-id-literal', 65535]]);
  assert.equal(output.findings.some(finding => finding.kind === 'usb-id-pair'), false);
  assert.equal(output.findings[0].offset, source.indexOf('vendorId'));
  assert.equal(output.hypotheses.length, 0);
});

test('arbitrary secrets and lookalike non-evidence strings are never exported', () => {
  const source = Buffer.from('password=unrelated-private-value serial=123456789 VID_046D&PID_C084F invalidvendorId:1234 prefixHidD_SetFeature hid_open_suffix CompXify API_TOKEN=secret');
  const output = inspectBuffer(source);
  assert.deepEqual(output.findings, []);
  const json = JSON.stringify(output);
  for (const secret of ['unrelated-private-value', '123456789', 'API_TOKEN=secret']) assert.equal(json.includes(secret), false);
});

test('fixed installer names are literal hints, never an executable format claim', () => {
  const output = inspectBuffer(Buffer.from('NullsoftInst\0Inno Setup Setup Data\0Nullsoft.NSIS'));
  assert.deepEqual(output.findings.map(finding => finding.kind), ['installer-name-reference', 'installer-name-reference', 'installer-name-reference']);
  assert.equal(output.hypotheses[0].evidence, 'inference');
  assert.notEqual(output.fileType.kind, 'pe');
});

test('chunk boundaries preserve complete ASCII and UTF16 literals without duplicates', () => {
  for (const encoding of ['utf8', 'utf16le']) {
    const prefix = Buffer.alloc(65531, 0);
    const source = Buffer.concat([prefix, Buffer.from('VID_046D&PID_C084', encoding), Buffer.alloc(65540)]);
    const output = inspectBuffer(source);
    assert.equal(output.findings.length, 1);
    assert.equal(output.findings[0].offset, prefix.length);
    assert.equal(output.findings[0].productId, 0xc084);
  }
});

test('a partial identifier at a chunk edge does not produce a false match', () => {
  const literal = Buffer.from('VID_046D&PID_C084F');
  const source = Buffer.concat([Buffer.alloc(65536 - literal.length + 1), literal, Buffer.alloc(600)]);
  assert.deepEqual(inspectBuffer(source).findings, []);
});

test('overlap retains the preceding character when checking token boundaries', () => {
  for (const encoding of ['utf8', 'utf16le']) {
    const prefixWord = Buffer.from('prefixHidD_SetFeature', encoding);
    const prefixBytes = Buffer.from('prefix', encoding).length;
    const source = Buffer.concat([Buffer.alloc(65536 - 512 - prefixBytes), prefixWord, Buffer.alloc(700)]);
    assert.deepEqual(inspectBuffer(source).findings, []);
  }
});

test('findings are bounded while the complete file is still hashed', () => {
  const source = Buffer.from('HidD_SetFeature\0'.repeat(1000));
  const output = inspectBuffer(source, { maxFindings: 3 });
  assert.equal(output.findings.length, 3);
  assert.equal(output.findingLimitReached, true);
  assert.equal(output.scan.literalScanningTruncated, true);
  assert.equal(output.scan.completeFileHashed, true);
  assert.equal(output.sha256, createHash('sha256').update(source).digest('hex'));
  assert.ok(JSON.stringify(output).length < 5000);
});

test('size limits and invalid settings fail before scanning', () => {
  assert.equal(DEFAULT_MAX_BYTES, 64 * 1024 * 1024);
  assert.throws(() => inspectBuffer(Buffer.alloc(9), { maxBytes: 8 }), { code: 'FILE_TOO_LARGE' });
  for (const maxBytes of [0, -1, 1.5, NaN, Infinity, HARD_MAX_BYTES + 1]) assert.throws(() => inspectBuffer(Buffer.alloc(0), { maxBytes }), { code: 'INVALID_LIMIT' });
  for (const maxFindings of [0, 2049, -1, 2.5]) assert.throws(() => inspectBuffer(Buffer.alloc(0), { maxFindings }), { code: 'INVALID_LIMIT' });
  assert.throws(() => inspectBuffer('not a buffer'), { code: 'INVALID_INPUT' });
});

test('local file scan agrees with buffer scan and rejects directories and symlinks', async t => {
  const directory = await temporary(t), file = path.join(directory, 'driver.exe');
  await writeFile(file, pe());
  assert.deepEqual(await inspectFile(file), inspectBuffer(pe(), { filename: file }));
  await assert.rejects(inspectFile(directory), { code: 'NOT_REGULAR_FILE' });
  await assert.rejects(inspectFile(file, { maxBytes: 5 }), { code: 'FILE_TOO_LARGE' });
  await symlink(file, path.join(directory, 'link'));
  await assert.rejects(inspectFile(path.join(directory, 'link')), { code: 'NOT_REGULAR_FILE' });
});

test('CLI never executes a JavaScript input or writes files without an output option', async t => {
  const directory = await temporary(t), file = path.join(directory, 'payload.mjs'), marker = path.join(directory, 'executed');
  const source = `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'bad'); // navigator.hid`;
  await writeFile(file, source);
  const run = spawnSync(process.execPath, [script, file], { encoding: 'utf8', timeout: 10000 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).scan.executed, false);
  await assert.rejects(stat(marker), { code: 'ENOENT' });
  assert.equal(await readFile(file, 'utf8'), source);
});

test('CLI output is private, refuses overwrite and reports bounded JSON errors', async t => {
  const directory = await temporary(t), file = path.join(directory, 'driver.exe'), output = path.join(directory, 'report.json');
  await writeFile(file, pe());
  const run = spawnSync(process.execPath, [script, file, '--out', output], { encoding: 'utf8', timeout: 10000 });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).written, true);
  assert.equal(JSON.parse(await readFile(output, 'utf8')).fileType.kind, 'pe');
  if (process.platform !== 'win32') assert.equal((await stat(output)).mode & 0o777, 0o600);
  const overwrite = spawnSync(process.execPath, [script, file, '--out', file], { encoding: 'utf8', timeout: 10000 });
  assert.equal(overwrite.status, 1);
  assert.equal(JSON.parse(overwrite.stderr).error.code, 'EEXIST');
  assert.deepEqual(await readFile(file), pe());
  for (const args of [[file, '--max-bytes', '4'], [directory], [file, '--max-findings', '-1'], [file, '--unknown', 'secret-value']]) {
    const failure = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 10000 });
    assert.equal(failure.status, 1);
    assert.ok(JSON.parse(failure.stderr).error.code);
    assert.equal(failure.stderr.includes('secret-value'), false);
    assert.equal(failure.stdout, '');
  }
});

test('archive names and payloads are inspected without extracting paths', async t => {
  const directory = await temporary(t), archive = path.join(directory, 'driver.zip');
  await mkdir(path.join(directory, 'unused'));
  const content = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.from('../../outside-marker\0HidD_GetFeature')]);
  await writeFile(archive, content);
  const output = await inspectFile(archive);
  assert.equal(output.fileType.kind, 'zip');
  assert.equal(output.scan.archiveContentsInspected, false);
  assert.equal(output.findings[0].literal, 'HidD_GetFeature');
  assert.equal(JSON.stringify(output).includes('outside-marker'), false);
  await assert.rejects(stat(path.join(directory, 'outside-marker')), { code: 'ENOENT' });
});
