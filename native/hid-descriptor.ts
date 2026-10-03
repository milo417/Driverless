import type { HidCollection, HidReport } from '../lib/hid';

const refuse = (): never => {
  throw new Error('Native HID descriptor is unsupported or malformed.');
};
type Globals = { page: number; size: number; count: number; id: number };
type Usage = { page: number; usage: number };

export interface NativeMainItem {
  owner: HidCollection;
  ancestors: HidCollection[];
  direction: 'inputReports' | 'outputReports' | 'featureReports';
  reportId: number;
  bits: number;
  flags: number;
  size: number;
  count: number;
}
export interface NativeParsedDescriptor {
  collections: HidCollection[];
  mainItems: NativeMainItem[];
}
export const protectedCollection = (c: HidCollection): boolean =>
  c.usagePage === 7 ||
  c.usagePage === 0xf1d0 ||
  (c.usagePage === 1 && (c.usage === 6 || c.usage === 7 || c.usage >= 0x80));

/** Complete bounded short-item walk shared by the two concrete native admission policies. */
export function parseNativeDescriptor(bytes: Uint8Array): NativeParsedDescriptor {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length >= 4096) refuse();
  const roots: HidCollection[] = [];
  const collections: HidCollection[] = [];
  const globals: Globals[] = [];
  let state: Globals = { page: 0, size: 0, count: 0, id: 0 };
  let usages: Usage[] = [];
  let minimum: Usage | undefined;
  let maximum: Usage | undefined;
  let collectionCount = 0;
  let items = 0;
  let numbered = false;
  let unnumbered = false;
  const mainItems: NativeMainItem[] = [];
  const totals = new Map<string, number>();
  const localReset = () => {
    usages = [];
    minimum = undefined;
    maximum = undefined;
  };
  for (let offset = 0; offset < bytes.length;) {
    if (++items > 2048) refuse();
    const prefix = bytes[offset++];
    if (prefix === 0xfe) refuse(); // Long items have no supported admission semantics.
    const size = [0, 1, 2, 4][prefix & 3];
    if (offset + size > bytes.length) refuse();
    let value = 0;
    for (let i = 0; i < size; i++) value += bytes[offset++] * 2 ** (i * 8);
    const type = (prefix >> 2) & 3;
    const tag = prefix >> 4;
    if (type === 1) {
      if (tag === 10 || tag === 11) {
        if (size !== 0) refuse();
        if (tag === 10) {
          if (globals.length >= 8) refuse();
          globals.push({ ...state });
        } else {
          state = globals.pop() ?? refuse();
        }
      } else {
        if (!size || tag > 9) refuse();
        switch (tag) {
          case 0:
            if (value > 0xffff) refuse();
            state.page = value;
            break;
          case 7:
            if (value < 1 || value > 65535) refuse();
            state.size = value;
            break;
          case 8:
            if (size !== 1 || value < 1 || value > 255) refuse();
            numbered = true;
            state.id = value;
            break;
          case 9:
            if (value < 1 || value > 65535) refuse();
            state.count = value;
            break;
          // Logical/physical min/max, unit and exponent do not change report ownership/length.
          case 1:
          case 2:
          case 3:
          case 4:
          case 5:
          case 6:
            break;
          default:
            refuse();
        }
      }
      continue;
    }
    if (type === 2) {
      if (!size || tag > 2) refuse(); // Includes unsupported delimiter sets.
      const usage =
        size === 4
          ? { page: Math.floor(value / 65536), usage: value % 65536 }
          : { page: state.page, usage: value };
      if (tag === 0) {
        if (usages.length >= 256) refuse();
        usages.push(usage);
      } else if (tag === 1) {
        if (minimum) refuse();
        minimum = usage;
      } else {
        if (maximum) refuse();
        maximum = usage;
      }
      continue;
    }
    if (type !== 0) refuse();
    if (
      !!minimum !== !!maximum ||
      (minimum && maximum && (minimum.page !== maximum.page || minimum.usage > maximum.usage))
    )
      refuse();
    if (tag === 10) {
      if (
        size !== 1 ||
        value > 6 ||
        (!collections.length && value !== 1) ||
        ++collectionCount > 64 ||
        collections.length >= 8
      )
        refuse();
      // Collection usage must identify exactly one owner; do not select the first
      // convenient usage from ambiguous local declarations.
      if (
        usages.length > 1 ||
        (usages.length && minimum) ||
        (minimum && maximum && minimum.usage !== maximum.usage)
      )
        refuse();
      const usage = usages[0] ?? minimum ?? refuse();
      const collection: HidCollection = {
        usagePage: usage.page,
        usage: usage.usage,
        children: [],
        inputReports: [],
        outputReports: [],
        featureReports: []
      };
      (collections.at(-1)?.children ?? roots).push(collection);
      collections.push(collection);
    } else if (tag === 12) {
      if (size !== 0 || !collections.pop()) refuse();
    } else if (tag === 8 || tag === 9 || tag === 11) {
      // Defined Main flags occupy bits 0..8; Input bit 7 is reserved.
      if (
        !size ||
        value > 0x1ff ||
        (tag === 8 && value & 0x80) ||
        !collections.length ||
        !state.size ||
        !state.count
      )
        refuse();
      const bits = state.size * state.count;
      const key = `${tag}:${state.id}`;
      const total = (totals.get(key) ?? 0) + bits;
      if (!Number.isSafeInteger(total) || total > 65535) refuse();
      totals.set(key, total);
      if (state.id === 0) unnumbered = true;
      const owner = collections.at(-1)!;
      const direction = tag === 8 ? 'inputReports' : tag === 9 ? 'outputReports' : 'featureReports';
      mainItems.push({
        owner,
        ancestors: [...collections],
        direction,
        reportId: state.id,
        bits,
        flags: value,
        size: state.size,
        count: state.count
      });
      const reports = tag === 8 ? owner.inputReports : tag === 9 ? owner.outputReports : owner.featureReports;
      let report: HidReport | undefined = reports.find(r => r.reportId === state.id);
      if (!report) {
        report = { reportId: state.id, items: [] };
        reports.push(report);
      }
      report.items.push({ reportSize: state.size, reportCount: state.count });
    } else refuse();
    localReset();
  }
  if (
    collections.length ||
    globals.length ||
    usages.length ||
    minimum ||
    maximum ||
    !roots.length ||
    (numbered && unnumbered)
  )
    refuse();
  return { collections: roots, mainItems };
}
