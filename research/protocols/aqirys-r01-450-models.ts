export type Aqirys450Variant = "m32-402a" | "m32-402d" | "m60-402a" | "m60-402d";

export const AQIRYS_450_RENDERER_SHA256 = "82b101c6b2c5f16a110b9114785d6c0314e363db60a4f250ef7b56c8af4410cd";

export interface Aqirys450Definition {
  variant: Aqirys450Variant;
  model: "M32" | "M60";
  internalId: number;
  vendorId: number;
  productId: number;
  usagePage: number;
  usage: number;
  name: string;
  sourceClass: "Bua" | "Mea";
  maxDpi: number;
  declaredSlots: number;
  reportRates: readonly number[];
  featureReportByteLength: 65;
}

const entries: readonly Aqirys450Definition[] = [
  { variant: "m32-402a", model: "M32", internalId: 1776, vendorId: 12625, productId: 16426, usagePage: 65535, usage: 2, name: "mouse_pan1080_g63_zc01m32_3311", sourceClass: "Bua", maxDpi: 24000, declaredSlots: 7, reportRates: [125, 250, 500, 1000], featureReportByteLength: 65 },
  { variant: "m32-402d", model: "M32", internalId: -2147485424, vendorId: 12625, productId: 16429, usagePage: 65535, usage: 2, name: "mouse_pan1080_g63_zc01m32_3311", sourceClass: "Bua", maxDpi: 24000, declaredSlots: 7, reportRates: [125, 250, 500, 1000], featureReportByteLength: 65 },
  { variant: "m60-402a", model: "M60", internalId: 1775, vendorId: 12625, productId: 16426, usagePage: 65535, usage: 2, name: "mouse_pan1080_g63_zc14m60_3395_1k_4k", sourceClass: "Mea", maxDpi: 26000, declaredSlots: 8, reportRates: [125, 250, 500, 1000], featureReportByteLength: 65 },
  { variant: "m60-402d", model: "M60", internalId: -2147485423, vendorId: 12625, productId: 16429, usagePage: 65535, usage: 2, name: "mouse_pan1080_g63_zc14m60_3395_1k_4k", sourceClass: "Mea", maxDpi: 26000, declaredSlots: 8, reportRates: [125, 250, 500, 1000, 2000, 4000], featureReportByteLength: 65 },
];

export function aqirys450Definition(variant: Aqirys450Variant): Aqirys450Definition {
  const found = entries.find((entry) => entry.variant === variant);
  if (!found) throw new RangeError("Unknown AQIRYS 450.1.93 source variant");
  return { ...found, reportRates: [...found.reportRates] };
}

// A USB match is only a candidate. Both models share these tuples.
export function aqirys450Candidates(descriptor: {
  vendorId: number; productId: number; usagePage: number; usage: number;
}): Aqirys450Definition[] {
  return entries.filter((entry) => entry.vendorId === descriptor.vendorId &&
    entry.productId === descriptor.productId && entry.usagePage === descriptor.usagePage &&
    entry.usage === descriptor.usage).map((entry) => aqirys450Definition(entry.variant));
}

export function aqirys450DefaultMatrix(variant: Aqirys450Variant): Uint8Array {
  const model = aqirys450Definition(variant).model;
  const values = [1,0,240,0, 1,0,241,0, 1,0,242,0,
    1,0,model === "M32" ? 243 : 244,0, 1,0,model === "M32" ? 244 : 243,0,
    20,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0,
    1,0,249,1, 1,0,249,255, 1,0,245,1, 1,0,245,255];
  return Uint8Array.from(values);
}
