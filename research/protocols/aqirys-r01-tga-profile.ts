export type AqirysTgaProfileFamily = "tga-original-wireless" | "tga-alpha";

const profileSources = {
  "tga-original-wireless": "9f8b97c260be47ef759e15e60548b7dd5489aac4c9ff81214d5867b207891ed4",
  "tga-alpha": "4992e7f4444abb632bff798801ed8a7e9a64d6022f1e92d0679e9e1af4342ed6",
} as const;

export const AQIRYS_TGA_PROFILE_BYTES = 830;

export class AqirysTgaProfileError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "AqirysTgaProfileError";
  }
}

function source(family: AqirysTgaProfileFamily): string {
  if (!Object.hasOwn(profileSources, family))
    throw new AqirysTgaProfileError("family", "No container evidence for this source family");
  return profileSources[family];
}

function image(input: Uint8Array): Uint8Array {
  if (!(input instanceof Uint8Array) || input.length !== AQIRYS_TGA_PROFILE_BYTES)
    throw new AqirysTgaProfileError("length", "Expected exactly 830 profile bytes");
  return Uint8Array.from(input);
}

function checkMagic(decoded: Uint8Array): void {
  if (decoded[0] !== 0xa0 || decoded[1] !== 0x99 || decoded[2] !== 0xcb || decoded[3] !== 0xfa)
    throw new AqirysTgaProfileError("magic", "Invalid decoded T.G.A. profile marker");
}

export interface AqirysTgaProfileContainer {
  qualification: "offline-container";
  family: AqirysTgaProfileFamily;
  sourceExecutableSha256: string;
  modelIdentityVerified: false;
  encodedImage: Uint8Array;
  decodedImage: Uint8Array;
}

// The common marker cannot identify the model that created a file.
export function decodeAqirysTgaProfileContainer(
  family: AqirysTgaProfileFamily, input: Uint8Array,
): AqirysTgaProfileContainer {
  const sourceExecutableSha256 = source(family);
  const encodedImage = image(input);
  const decodedImage = encodedImage.map((byte) => ((byte << 2) | (byte >>> 6)) & 255);
  checkMagic(decodedImage);
  return { qualification: "offline-container", family, sourceExecutableSha256,
    modelIdentityVerified: false, encodedImage, decodedImage };
}

// Lossless inverse of the native import rotation.
export function encodeAqirysTgaProfileContainer(
  family: AqirysTgaProfileFamily, decoded: Uint8Array,
): Uint8Array {
  source(family);
  const bytes = image(decoded);
  checkMagic(bytes);
  return bytes.map((byte) => ((byte >>> 2) | (byte << 6)) & 255);
}

// Native export masks bits 30 and 31 of the dword at decoded offset 8.
export function buildAqirysTgaNativeProfileExport(
  family: AqirysTgaProfileFamily, decoded: Uint8Array,
): Uint8Array {
  source(family);
  const bytes = image(decoded);
  checkMagic(bytes);
  bytes[11] &= 0x3f;
  return encodeAqirysTgaProfileContainer(family, bytes);
}
