// The vite transform used by tests/helpers/io-trace.mjs. Kept apart from the
// preload so it can be tested without installing the preload's global hooks.

import { familyOfModule } from '../../scripts/io-trace-diff.mjs';

const CREATE_SESSION = /export function create\w*Session\s*\(\s*device\b/g;

/**
 * The family a protocol file belongs to, named as the trace names it:
 * incott-session.ts is 'incott', hidpp-session.ts is 'hidpp'.
 */
export function familyOfFile(file) {
  return familyOfModule(file.slice(file.lastIndexOf('/') + 1, -'.ts'.length));
}

// The index just past the parameter list that opens at `open`.
function closingParen(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return i + 1;
  }
  throw new Error('io-trace: unbalanced parameter list');
}

/**
 * Inserts `globalThis.__ioTrace?.(device, family)` as the first statement of
 * every `export function create*Session(device ...)`, on the same line so line
 * numbers do not move. Returns null when the file has no such function.
 */
export function injectTraceCalls(code, file) {
  const family = familyOfFile(file);
  let output = '';
  let copied = 0;
  for (const match of code.matchAll(CREATE_SESSION)) {
    const paramsEnd = closingParen(code, code.indexOf('(', match.index));
    const bodyStart = code.indexOf('{', paramsEnd);
    const returnType = code.slice(paramsEnd, bodyStart);
    if (!/^\s*(:\s*[\w.<>, |]+)?\s*$/.test(returnType)) {
      throw new Error(`io-trace: cannot find the body of ${match[0]} in ${file}`);
    }
    output += code.slice(copied, bodyStart + 1) + `globalThis.__ioTrace?.(device,${JSON.stringify(family)});`;
    copied = bodyStart + 1;
  }
  return copied ? output + code.slice(copied) : null;
}

/** Runs before TypeScript is stripped, on every lib/protocols/ file except the registry. */
export function ioTracePlugin() {
  return {
    name: 'io-trace',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0];
      if (!/\/lib\/protocols\/.+\.ts$/.test(file) || file.endsWith('/registry.ts')) return null;
      const traced = injectTraceCalls(code, file);
      return traced === null ? null : { code: traced, map: null };
    }
  };
}
