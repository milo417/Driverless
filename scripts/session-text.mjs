#!/usr/bin/env node
// Print the SessionConfig.text a family session needs so that its messages
// stay byte for byte when it moves onto the shared core (lib/protocols/core).
//
//   node scripts/session-text.mjs <session file> [--rev <commit>]
//
// Run it on the family file before the move, or pass --rev with a commit from
// before the move. It collects every string literal passed to `new Error(...)`,
// sorts the infrastructure messages into SessionText slots by their wording,
// and prints only the slots whose text differs from the defaults the core
// builds from the label. Every other message is family text and stays in the
// family file.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

/**
 * SessionText slots and the wording that identifies each one. The first rule
 * that matches wins, so the narrow rules come before the broad ones
 * ('open timed out' before 'timed out', 'session disconnected' before
 * 'cancelled').
 */
export const SLOT_RULES = [
  ['consentRead', /confirmation is required for .*reads\.$/i],
  ['consentWrite', /confirmation is required for .*writes\.$|write requires explicit confirmation/i],
  ['identityChanged', /identity or descriptor changed/i],
  ['ownershipChanged', /ownership changed/i],
  ['busy', /already open/i],
  ['notConnected', /^Connect the .* first\.$/],
  ['openTimeout', /\bopen timed out/i],
  ['timeout', /timed out/i],
  ['concurrent', /^Concurrent .* blocked\.$/],
  ['unexpectedInput', /^Unexpected .* input report\.$/],
  ['closed', /session disconnected\.$/],
  ['disconnected', /device disconnected\.$/],
  ['cancelled', /cancelled/i],
];

/**
 * The slots other slots default to. They are decided first, so a derived slot
 * (openTimeout, replyTimeout, busyOpening, closed) is only overridden when it
 * differs from what its base slot already gives it.
 */
const BASE_SLOTS = ['timeout', 'cancelled', 'busy'];

export function slotOf(message) {
  const rule = SLOT_RULES.find(([, pattern]) => pattern.test(message));
  return rule ? rule[0] : undefined;
}

/** The createHidCloser label, which is also the core's text prefix. */
export function labelOf(source) {
  const match = /createHidCloser\(\{[\s\S]*?label\s*:\s*'([^']+)'/.exec(source);
  return match?.[1];
}

function lineAt(source, index) {
  return source.slice(0, index).split('\n').length;
}

/**
 * Every `new Error(...)` whose first argument is a string literal. A template
 * literal with ${...} is dynamic. A message after `??` is a fallback, such as
 * `this.failure ?? new Error('... cancelled.')`, which only shows when the
 * session has no failure yet.
 */
export function errorMessages(source) {
  const found = [];
  const pattern = /new\s+Error\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)/g;
  for (const match of source.matchAll(pattern)) {
    const literal = match[1];
    const dynamic = literal.startsWith('`') && literal.includes('${');
    const message = literal.slice(1, -1).replace(/\\(.)/g, '$1');
    const before = source.slice(Math.max(0, match.index - 8), match.index);
    found.push({ line: lineAt(source, match.index), message, dynamic, fallback: /\?\?\s*$/.test(before) });
  }
  return found;
}

/**
 * Sorts the messages into slots. A slot with more than one distinct message
 * (after dropping fallbacks that repeat or lose to a primary message) is a
 * conflict for a person to settle.
 */
export function classify(messages) {
  const slots = {};
  const conflicts = {};
  const family = [];
  const candidates = new Map();
  for (const entry of messages) {
    const slot = entry.dynamic ? undefined : slotOf(entry.message);
    if (!slot) {
      family.push(entry);
      continue;
    }
    if (!candidates.has(slot)) candidates.set(slot, []);
    candidates.get(slot).push(entry);
  }
  for (const [slot, entries] of candidates) {
    const primary = entries.filter(entry => !entry.fallback);
    const distinct = [...new Set((primary.length ? primary : entries).map(entry => entry.message))];
    if (distinct.length === 1) slots[slot] = distinct[0];
    else conflicts[slot] = distinct;
  }
  return { slots, conflicts, family };
}

/** The smallest text override that reproduces every slot the family has. */
export function textOverrides(label, slots, sessionText) {
  const overrides = {};
  const order = [...BASE_SLOTS, ...Object.keys(slots).filter(slot => !BASE_SLOTS.includes(slot))];
  for (const slot of order) {
    if (!(slot in slots)) continue;
    if (sessionText(label, overrides)[slot] !== slots[slot]) overrides[slot] = slots[slot];
  }
  return overrides;
}

function quote(text) {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function readSource(file, rev) {
  if (!rev) return readFileSync(file, 'utf8');
  return execFileSync('git', ['show', `${rev}:${file}`], { cwd: repoRoot, encoding: 'utf8' });
}

async function loadSessionText() {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root: repoRoot, configFile: false, appType: 'custom', logLevel: 'silent',
    optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false },
  });
  try {
    return (await vite.ssrLoadModule('/lib/protocols/core/session.ts')).sessionText;
  } finally {
    await vite.close();
  }
}

function parseArgs(argv) {
  const options = { files: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--rev') options.rev = argv[++i];
    else options.files.push(argv[i]);
  }
  if (options.files.length !== 1) {
    console.error('usage: node scripts/session-text.mjs <session file> [--rev <commit>]');
    process.exit(2);
  }
  return options;
}

async function main() {
  const { files: [file], rev } = parseArgs(process.argv.slice(2));
  const source = readSource(file, rev);
  const label = labelOf(source);
  if (!label) throw new Error(`${file} has no createHidCloser label; pass the family's own text by hand`);
  const { slots, conflicts, family } = classify(errorMessages(source));
  const overrides = textOverrides(label, slots, await loadSessionText());

  console.log(`${file}${rev ? ` at ${rev}` : ''}: label ${quote(label)}`);
  console.log('text: {');
  for (const [slot, text] of Object.entries(overrides)) console.log(`  ${slot}: ${quote(text)},`);
  console.log('},');
  const defaults = Object.keys(slots).filter(slot => !(slot in overrides));
  if (defaults.length) console.log(`same as the default: ${defaults.join(', ')}`);
  for (const [slot, texts] of Object.entries(conflicts)) {
    console.log(`CONFLICT ${slot}: ${texts.map(quote).join(' | ')}`);
  }
  console.log(`family text, stays in the family file (${family.length}):`);
  for (const entry of family) console.log(`  L${entry.line}${entry.dynamic ? ' (dynamic)' : ''} ${entry.message}`);
  if (Object.keys(conflicts).length) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
