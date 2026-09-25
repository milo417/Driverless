import {
  HamaIniError, HAMA_OFFLINE_STATUS, hamaTokens, hamaUnsigned,
  parseHamaIni, requiredHamaField,
} from "./hamaurage-r01-ini";

export const REAPER430_DEFAULTS_SOURCE = Object.freeze({
  model: "uRage Reaper 430 00217841",
  packageVersion: "1.0",
  platform: "Windows",
  file: "reaper430-installer/app/Data.ini",
  bytes: 1210,
  sha256: "f682a69da6c3491158e99c657c9e82d029ff8646a76ff11a65583dfad32fa60f",
});

// Attribute rows are file data. No HID framing is inferred.
export function parseReaper430Defaults(input: Uint8Array) {
  const document = parseHamaIni(input);
  const field = (key: string) => requiredHamaField(document, "Default", key);
  const vendorId = hamaUnsigned(field("VID"), "bare-hex", 0xffff);
  const productId = hamaUnsigned(field("PID"), "bare-hex", 0xffff);
  if (vendorId !== 0x04d9 || productId !== 0xa23a) {
    throw new HamaIniError("identity", "Unrecognized Reaper430 source identity");
  }
  const attributeRows = Array.from({ length: 8 }, (_, index) =>
    Object.freeze(hamaTokens(requiredHamaField(document, "ATTRIBUTE", String(index)), 16)
      .map(token => {
        if (!/^[0-9a-fA-F]{2}$/.test(token)) {
          throw new HamaIniError("number", "Attribute values must be two hex digits");
        }
        return hamaUnsigned(token, "bare-hex", 255);
      })));
  const buttonRecords = Array.from({ length: 32 }, (_, offset) => {
    const tokens = hamaTokens(requiredHamaField(document, "BUTTON", String(offset + 1)), 5);
    const firstFour = tokens.slice(0, 4).map(token => hamaUnsigned(token, "bare-hex", 255));
    return Object.freeze({
      index: offset + 1, firstFour: Object.freeze(firstFour), tailToken: tokens[4],
      semantics: "unknown" as const,
    });
  });
  return Object.freeze({
    format: "reaper430-application-defaults" as const,
    inputProvenance: "caller-supplied-unverified" as const,
    status: HAMA_OFFLINE_STATUS,
    identityCandidate: Object.freeze({ vendorId, productId, basis: "Data.ini only" as const }),
    declarations: Object.freeze({
      sensorToken: field("Sensor"), dpiToken: field("DPI"),
      distanceToken: field("Distance"), distanceMinToken: field("Distance_Min"),
      distanceMaxToken: field("Distance_Max"), distanceValuesToken: field("Distance_Value"),
      dpiXToken: field("DPI_X"), dpiYToken: field("DPI_Y"),
      versionHighToken: field("Ver_H"), versionLowToken: field("Ver_L"),
    }),
    attributeRows: Object.freeze(attributeRows),
    buttonRecords: Object.freeze(buttonRecords),
    document,
  });
}

export type Reaper430Defaults = ReturnType<typeof parseReaper430Defaults>;

export function reaper430AttributeRow(source: Reaper430Defaults, index: number): Uint8Array {
  if (!Number.isInteger(index) || index < 0 || index > 7) {
    throw new HamaIniError("number", "Attribute row index must be 0..7");
  }
  return Uint8Array.from(source.attributeRows[index]);
}
