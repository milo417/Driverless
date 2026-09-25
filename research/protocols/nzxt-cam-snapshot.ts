export type NzxtJson = null | boolean | number | string | readonly NzxtJson[] | NzxtJsonObject;
export type NzxtJsonObject = { readonly [key: string]: NzxtJson };

export function readNzxtSnapshot(text: string): NzxtJsonObject {
  if (typeof text !== "string" || text.length > 1_048_576) {
    throw new TypeError("Expected a bounded JSON snapshot");
  }
  const value: unknown = JSON.parse(text);
  let remaining = 16_384;
  const freeze = (item: unknown, depth: number): NzxtJson => {
    if (--remaining < 0 || depth > 32) throw new RangeError("Snapshot is too complex");
    if (item === null || typeof item === "string" || typeof item === "boolean") return item;
    if (typeof item === "number" && Number.isFinite(item)) return item;
    if (Array.isArray(item)) return Object.freeze(item.map((entry) => freeze(entry, depth + 1)));
    if (typeof item === "object" && item !== null) {
      const copy: Record<string, NzxtJson> = Object.create(null);
      for (const [key, entry] of Object.entries(item)) copy[key] = freeze(entry, depth + 1);
      return Object.freeze(copy);
    }
    throw new TypeError("Snapshot contains a non-finite or non-JSON value");
  };
  const frozen = freeze(value, 0);
  if (frozen === null || typeof frozen !== "object" || Array.isArray(frozen)) {
    throw new TypeError("Expected a JSON object");
  }
  return frozen as NzxtJsonObject;
}

export function nzxtInteger(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`Invalid ${name}`);
  }
  return value;
}

export function nzxtCpiValues(value: unknown, count: number, max: number, step: number): readonly number[] {
  if (!Array.isArray(value) || value.length !== count) throw new RangeError("Invalid CPI field length");
  return Object.freeze(value.map((item) => {
    const cpi = nzxtInteger(item, "CPI", 100, max);
    if (cpi % step !== 0) throw new RangeError("Invalid CPI step");
    return cpi;
  }));
}

function equalJson(a: NzxtJson | undefined, b: NzxtJson | undefined): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((item, index) => equalJson(item, b[index]));
  }
  const left = a as NzxtJsonObject;
  const right = b as NzxtJsonObject;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && equalJson(left[key], right[key]));
}

// This compares supplied data only.
export function compareNzxtSnapshots(a: NzxtJsonObject, b: NzxtJsonObject) {
  const changedFields = Object.freeze([...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => !Object.hasOwn(a, key) || !Object.hasOwn(b, key) || !equalJson(a[key], b[key])).sort());
  return Object.freeze({ sameData: changedFields.length === 0, changedFields });
}
