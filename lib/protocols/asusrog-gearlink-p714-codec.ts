export const P714_SOURCE = Object.freeze({
  model: "p714",
  webVersion: "1.00.04",
  bundle: "6934-1781677222-8ec2ef",
  protocolSha256: "73b16e87d2faa0b8321b7d27f59bcb85b2b3ca94e9fb6dab47d33071a5a7d5c2",
  vendorId: 2821,
  productId: 6934,
  controlUsagePage: 65281,
  eventUsagePage: 65473,
  usage: 1,
  registered: false,
  hardwareVerified: false,
} as const);

export type P714ReadKind = "deviceInfo" | "performance" | "splitDpi" | "dpiColors";

const HEADERS: Record<P714ReadKind, readonly number[]> = {
  deviceInfo: [0x12, 0x00, 0x00, 0x00],
  performance: [0x12, 0x04, 0x00, 0x00],
  splitDpi: [0x12, 0x04, 0x02, 0x00],
  dpiColors: [0x12, 0x04, 0x03, 0x00],
};
const MINIMUM: Record<P714ReadKind, number> = {
  deviceInfo: 19, performance: 20, splitDpi: 20, dpiColors: 16,
};

function header(kind: P714ReadKind): readonly number[] {
  if (!Object.prototype.hasOwnProperty.call(HEADERS, kind)) {
    throw new TypeError("Unknown P714 read kind");
  }
  return HEADERS[kind];
}

function word(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function dword(bytes: Uint8Array, offset: number): number {
  return (word(bytes, offset) | (word(bytes, offset + 2) << 16)) >>> 0;
}

function firmware(value: number): string {
  if (value === 0) return "";
  return [(value >>> 16) & 255, (value >>> 8) & 255, value & 255]
    .map((part, index) => part.toString(16).padStart(index === 0 ? 1 : 2, "0"))
    .join(".");
}

function rate(code: number): number | null {
  return [125, 250, 500, 1000, 2000, 4000, 8000][code] ?? null;
}

// Offline bytes only. No report ID or device admission is implied.
export function buildP714UsbReadRequest(kind: P714ReadKind): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set(header(kind));
  return bytes;
}

export function inspectP714Identity(value: unknown) {
  const fields: Record<string, unknown> = value !== null && typeof value === "object"
    ? value as Record<string, unknown> : {};
  const expected = {
    model: "p714", connection: "usb", vendorId: 2821, productId: 6934,
    controlUsagePage: 65281, eventUsagePage: 65473, usage: 1,
  };
  const mismatches = Object.entries(expected)
    .filter(([key, wanted]) => !Object.prototype.hasOwnProperty.call(fields, key) || fields[key] !== wanted)
    .map(([key]) => key);
  return Object.freeze({
    sourceIdentityMatches: mismatches.length === 0,
    mismatches: Object.freeze(mismatches),
    registered: false,
    hardwareVerified: false,
    canReadDevice: false,
    canWriteDevice: false,
    missingAdmission: Object.freeze(["physical-report-descriptors", "firmware-range", "fresh-response-correlation"]),
  });
}

export function decodeP714LogicalReply(kind: P714ReadKind, input: Uint8Array) {
  const expected = header(kind);
  if (!(input instanceof Uint8Array)) throw new TypeError("Expected logical reply bytes");
  // The upper bound is an analysis limit, not a report descriptor.
  if (input.length < MINIMUM[kind] || input.length > 4096) {
    throw new RangeError("Invalid logical reply length");
  }
  const bytes = Uint8Array.from(input);
  if (expected.some((value, index) => bytes[index] !== value)) {
    throw new TypeError("Wrong command, field or index");
  }
  const raw = Object.freeze(Array.from(bytes));
  const base = {
    kind: "offline-layout-observation" as const,
    model: P714_SOURCE.model,
    webVersion: P714_SOURCE.webVersion,
    raw,
    deviceReadConfirmed: false as const,
    persistenceConfirmed: false as const,
    freshness: "unproven" as const,
  };
  switch (kind) {
    case "performance": {
      const pollingWord = word(bytes, 12);
      const usbRfCode = pollingWord & 15;
      const boosterCode = (pollingWord >>> 4) & 15;
      const bluetoothCode = (pollingWord >>> 12) & 15;
      const angleWord = word(bytes, 18);
      return Object.freeze({ ...base, field: kind,
        dpi: Object.freeze([4, 6, 8, 10].map(offset => (word(bytes, offset) + 1) * 50)),
        pollingWord,
        pollingUnknownBits: pollingWord & 0x0f00,
        usbRfCode, boosterCode, bluetoothCode,
        usbRfHz: rate(usbRfCode), boosterHz: rate(boosterCode), bluetoothHz: rate(bluetoothCode),
        buttonResponseRaw: word(bytes, 14),
        angleSnappingRaw: bytes[16]!,
        angleSnappingUnknownByte: bytes[17]!,
        angleTuning: angleWord >= 0x8000 ? angleWord - 0x10000 : angleWord,
      });
    }
    case "splitDpi":
      return Object.freeze({ ...base, field: kind,
        stages: Object.freeze([0, 1, 2, 3].map(index => Object.freeze({
          index: index + 1,
          x: (word(bytes, 4 + index * 4) + 1) * 50,
          y: (word(bytes, 6 + index * 4) + 1) * 50,
        }))),
      });
    case "dpiColors":
      return Object.freeze({ ...base, field: kind,
        colors: Object.freeze([0, 1, 2, 3].map(index =>
          Object.freeze(Array.from(bytes.slice(4 + index * 3, 7 + index * 3))))),
      });
    case "deviceInfo": {
      const versionRaw = dword(bytes, 4);
      return Object.freeze({ ...base, field: kind,
        versionRaw, version: firmware(versionRaw),
        profileCountRaw: bytes[8]!, effectCountRaw: bytes[9]!,
        currentProfileOneBased: bytes[10]! + 1,
        currentDpiIndexRaw: bytes[11]!, currentDpiValueRaw: word(bytes, 12),
        secondaryVersionRaw: dword(bytes, 14), dpiLevelsRaw: bytes[18]!,
      });
    }
  }
}
