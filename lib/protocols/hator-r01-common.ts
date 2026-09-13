export class HatorFormatError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'HatorFormatError';
    this.code = code;
  }
}

export function integer(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new HatorFormatError('RANGE', `${label} must be an integer in ${min}..${max}`);
  }
  return value;
}

export function bytes(value: unknown, min: number, max: number, label: string): Uint8Array {
  if (!(value instanceof Uint8Array)) throw new HatorFormatError('TYPE', `${label} must be Uint8Array`);
  if (value.byteLength < min || value.byteLength > max) {
    throw new HatorFormatError('LENGTH', `${label} requires ${min}..${max} bytes`);
  }
  return value;
}

export function tuple(value: unknown, size: number, label: string): number[] {
  if (!Array.isArray(value) && !(value instanceof Uint8Array)) {
    throw new HatorFormatError('TYPE', `${label} must be a byte array`);
  }
  if (value.length !== size) throw new HatorFormatError('LENGTH', `${label} requires ${size} bytes`);
  return Array.from(value, (v: unknown) => integer(v, 0, 255, label));
}

export function unsignedText(text: string, max: number, label: string): number {
  const value = text.trim();
  if (!/^(?:[0-9]+|0x[0-9a-f]+)$/i.test(value)) {
    throw new HatorFormatError('NUMBER', `${label} is not an unsigned integer`);
  }
  return integer(Number(value), 0, max, label);
}

export function csvNumbers(text: string, max: number, label: string): number[] {
  if (!text.trim()) throw new HatorFormatError('NUMBER', `${label} is empty`);
  return text.split(',').map((value) => unsignedText(value, max, label));
}

export interface IniEntry {
  readonly key: string;
  readonly value: string;
  readonly line: number;
  readonly prefix: string;
  readonly suffix: string;
}

export interface IniSection {
  readonly name: string;
  readonly line: number;
  readonly entries: readonly IniEntry[];
}

export interface IniDocument {
  readonly text: string;
  readonly lines: readonly { readonly raw: string; readonly eol: string }[];
  readonly sections: readonly IniSection[];
  readonly duplicateSections: readonly string[];
}

// Keep original lines and duplicate sections.
export function parseIni(text: string): IniDocument {
  if (typeof text !== 'string') throw new HatorFormatError('TYPE', 'INI must be text');
  if (text.length > 1_048_576) throw new HatorFormatError('LENGTH', 'INI exceeds the offline parser limit');
  if (text.includes('\0')) throw new HatorFormatError('SYNTAX', 'INI contains a NUL byte');
  const lines: { raw: string; eol: string }[] = [];
  const sections: { name: string; line: number; entries: IniEntry[] }[] = [];
  let current = { name: '', line: 0, entries: [] as IniEntry[] };
  sections.push(current);
  const duplicateSections = new Set<string>();
  const seen = new Set<string>();
  let offset = 0;
  while (offset < text.length) {
    const match = /([^\r\n]*)(\r\n|\n|\r|$)/y;
    match.lastIndex = offset;
    const part = match.exec(text)!;
    const raw = part[1]!;
    const eol = part[2]!;
    offset = match.lastIndex;
    const line = lines.length;
    lines.push({ raw, eol });
    const bom = line === 0 && raw.startsWith('\uFEFF') ? '\uFEFF' : '';
    const content = bom ? raw.slice(1) : raw;
    const trimmed = content.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) continue;
    const section = /^\[([^\]\r\n]+)\]$/.exec(trimmed);
    if (section) {
      const name = section[1]!.trim();
      if (seen.has(name)) duplicateSections.add(name);
      seen.add(name);
      current = { name, line, entries: [] };
      sections.push(current);
      continue;
    }
    const equal = content.indexOf('=');
    if (equal < 0) continue;
    const key = content.slice(0, equal).trim();
    if (!key) continue;
    const rest = content.slice(equal + 1);
    const leading = rest.match(/^[ \t]*/)?.[0] ?? '';
    const trailing = rest.match(/[ \t]*$/)?.[0] ?? '';
    const empty = leading.length === rest.length;
    current.entries.push({
      key, value: rest.trim(), line,
      prefix: bom + content.slice(0, equal + 1) + leading,
      suffix: empty ? '' : trailing,
    });
  }
  return { text, lines, sections, duplicateSections: [...duplicateSections] };
}

export function uniqueSection(document: IniDocument, name: string): IniSection {
  const matches = document.sections.filter((section) => section.name === name);
  if (matches.length !== 1) {
    throw new HatorFormatError(matches.length ? 'AMBIGUOUS' : 'MISSING', `Expected one INI section [${name}]`);
  }
  return matches[0]!;
}

export function iniValue(section: IniSection, key: string, optional = false): string | undefined {
  const matches = section.entries.filter((entry) => entry.key === key);
  if (matches.length > 1) throw new HatorFormatError('AMBIGUOUS', `Duplicate ${section.name}/${key}`);
  if (!matches.length && !optional) throw new HatorFormatError('MISSING', `Missing ${section.name}/${key}`);
  return matches[0]?.value;
}

export interface IniReplacement {
  readonly section: string;
  readonly key: string;
  readonly value: string;
}

export function replaceIniValues(document: IniDocument, changes: readonly IniReplacement[]): string {
  const replacements = new Map<number, string>();
  for (const change of changes) {
    if (typeof change.value !== 'string' || /[\r\n\0]/.test(change.value)) {
      throw new HatorFormatError('SYNTAX', 'INI replacements must be single-line values');
    }
    const section = uniqueSection(document, change.section);
    iniValue(section, change.key);
    const entry = section.entries.find((item) => item.key === change.key)!;
    if (replacements.has(entry.line)) throw new HatorFormatError('AMBIGUOUS', `Duplicate replacement for ${change.key}`);
    replacements.set(entry.line, entry.prefix + change.value + entry.suffix);
  }
  return document.lines.map((line, index) => (replacements.get(index) ?? line.raw) + line.eol).join('');
}

export function requireKnownKeys(value: object, allowed: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new HatorFormatError('FIELD', `Unsupported field ${key}`);
  }
}
