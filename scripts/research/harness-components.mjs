import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const executeFile = promisify(execFile);
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function readProjectFile(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative))
    throw new Error('Expected a project-relative file');
  const base = await realpath(root),
    resolved = await realpath(path.resolve(base, relative));
  if (!resolved.startsWith(`${base}${path.sep}`)) throw new Error(`File leaves project: ${relative}`);
  return readFile(resolved);
}

export async function verifySources(root, sources) {
  if (!sources.length) throw new Error('No evidence sources declared');
  const result = [];
  for (const source of sources) {
    if (
      !/^[a-f0-9]{64}$/.test(source.sha256 ?? '') ||
      !Number.isSafeInteger(source.bytes) ||
      source.bytes < 1
    )
      throw new Error(`Invalid source fingerprint: ${source.path}`);
    const bytes = await readProjectFile(root, source.path);
    if (bytes.length !== source.bytes || digest(bytes) !== source.sha256)
      throw new Error(`Evidence source changed: ${source.path}`);
    result.push({ path: source.path, bytes: bytes.length, sha256: source.sha256 });
  }
  return result;
}

export async function verifySpans(root, sources, spans) {
  if (!Array.isArray(spans) || !spans.length) throw new Error('No reviewed evidence spans declared');
  const files = new Map(),
    checked = [];
  for (const span of spans) {
    const source = sources.find(candidate => candidate.path === span.path);
    if (!source) throw new Error(`Span has no verified source: ${span.id}`);
    if (!files.has(span.path)) {
      const bytes = await readProjectFile(root, span.path);
      if (digest(bytes) !== source.sha256) throw new Error(`Source changed during run: ${span.path}`);
      files.set(span.path, bytes);
    }
    const bytes = files.get(span.path);
    if (
      !Number.isSafeInteger(span.start) ||
      !Number.isSafeInteger(span.end) ||
      span.start < 0 ||
      span.end <= span.start ||
      span.end > bytes.length
    )
      throw new Error(`Invalid evidence span: ${span.id}`);
    if (digest(bytes.subarray(span.start, span.end)) !== span.sha256)
      throw new Error(`Evidence span changed: ${span.id}`);
    checked.push({ ...span });
  }
  return {
    checked,
    count: checked.length,
    meaning: 'Pinned byte locations verified; this does not prove protocol semantics or hardware behavior.'
  };
}

export async function runCodecChecks(root, { files, tests, timeoutMs = 120000 }) {
  if (!tests.length)
    return { status: 'not-implemented', reason: 'This case has no executable codec checks yet.' };
  if (!files.length) throw new Error('Codec checks require declared implementation files');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000)
    throw new Error('Invalid codec check timeout');
  const lineage = [];
  for (const relative of [...files, ...tests]) {
    const bytes = await readProjectFile(root, relative);
    lineage.push({ path: relative, sha256: digest(bytes) });
  }
  if (tests.some(test => !/^(?:research\/)?tests\/hid-[a-z0-9-]+\.test\.mjs$/.test(test)))
    throw new Error('Expected reviewed local protocol test files');
  let stdout, stderr;
  try {
    ({ stdout, stderr } = await executeFile(process.execPath, ['--test', ...tests], {
      cwd: root,
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024
    }));
  } catch (error) {
    if (error.killed && error.signal === 'SIGTERM')
      throw new Error(`Codec check process terminated at its ${timeoutMs} ms limit: ${tests.join(', ')}`, {
        cause: error
      });
    // Node's test runner can handle SIGTERM and exit with code 1. Retain the
    // failure/cancellation output so a timed-out suite is distinguishable from
    // a failed assertion in the saved component report.
    const details = [error.stderr, error.stdout]
      .filter(value => typeof value === 'string' && value.trim())
      .join('\n')
      .slice(-6000);
    throw new Error(
      `Codec checks failed (exit ${error.code ?? 'unknown'}, signal ${error.signal ?? 'none'}, limit ${timeoutMs} ms): ${tests.join(', ')}${details ? `\n${details}` : ''}`,
      { cause: error }
    );
  }
  for (const item of lineage) {
    if (digest(await readProjectFile(root, item.path)) !== item.sha256)
      throw new Error(`Codec source changed during checks: ${item.path}`);
  }
  const counts = Object.fromEntries(
    [...stdout.matchAll(/^# (tests|pass|fail|skipped) (\d+)$/gm)].map(match => [match[1], Number(match[2])])
  );
  if (!counts.tests || counts.pass !== counts.tests || counts.fail !== 0 || counts.skipped !== 0)
    throw new Error('Codec checks did not all pass without skips');
  return {
    status: 'passed',
    kind: 'offline protocol fixtures and mocked sessions',
    counts,
    timeoutMs,
    lineage,
    stdout,
    stderr
  };
}

export function createResearchComponents(root, researchCase) {
  return [
    { id: 'sources', run: () => verifySources(root, researchCase.sources) },
    {
      id: 'spans',
      requires: ['sources'],
      run: ({ sources }) => verifySpans(root, sources, researchCase.spans)
    },
    {
      id: 'codec',
      requires: ['spans'],
      unavailable: researchCase.codec.tests.length
        ? undefined
        : 'This case has no executable codec checks yet.',
      run: () => runCodecChecks(root, researchCase.codec)
    }
  ];
}
