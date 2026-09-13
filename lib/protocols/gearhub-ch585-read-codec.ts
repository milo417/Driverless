import { decodeGearhubIdentity, decodeGearhubRate, integer, payload64 } from "./gearhub-pan1080-codec.ts";

// Pure decoder only. No retail model binding or write/session admission.
export function decodeGearhubCh585State(
  identityReply: Uint8Array, optionsReply: Uint8Array, dpiReply: Uint8Array,
  sourceVersion: "desktop-3.1.12" | "qmk-5.0.10" = "desktop-3.1.12",
) {
  if (sourceVersion !== "desktop-3.1.12" && sourceVersion !== "qmk-5.0.10")
    throw new Error("Unreviewed source version");
  const identity = decodeGearhubIdentity(identityReply);
  const raw = payload64(optionsReply, 0x9f);
  const dpi = payload64(dpiReply, 0x90);
  integer(raw[8], 0, 7, "profile");
  if (dpi[1] !== raw[8]) throw new Error("DPI profile echo mismatch");
  integer(dpi[2], 0, 7, "DPI index");
  const u16 = (offset: number) => raw[offset] | raw[offset + 1] << 8;
  return {
    family: "ch585-decoder-only" as const,
    sourceVersion,
    retailModel: undefined,
    deviceId: identity.deviceId,
    firmware: identity.raw[5] | identity.raw[6] << 8,
    profile: raw[8], debounce: raw[9], scrollUpTime: raw[10],
    sleepWireless: u16(11), sleepBt: u16(13), rateCode: raw[15], rateHz: decodeGearhubRate(raw[15]),
    liftOffCode: raw[16], angleSnapCode: raw[17], rippleCode: raw[18], motionSyncCode: raw[19],
    profileRateCodes: raw.slice(20, 28), profileRates: [...raw.slice(20, 28)].map(decodeGearhubRate),
    qmkExtensions: sourceVersion === "qmk-5.0.10" ? {
      fpsCode: raw[28], lightCode: raw[31], light: raw.slice(32, 39),
      sensorAngleCode: raw[39], lowLatencyCode: raw[40],
    } : undefined,
    dpiIndex: dpi[2], dpiCountByteUninterpreted: dpi[3],
    dpiSlots: Array.from({ length: 8 }, (_, i) => ({
      x: dpi[8 + i * 2] | dpi[9 + i * 2] << 8,
      y: dpi[24 + i * 2] | dpi[25 + i * 2] << 8,
      rgb: dpi[40 + i * 3] << 16 | dpi[41 + i * 3] << 8 | dpi[42 + i * 3],
    })),
    raw: { identity: identity.raw, options: raw, dpi },
  };
}
