export function syntheticSensitivityImage() {
  const bytes = Uint8Array.from({ length: 256 }, (_, index) => (index * 71 + 29) & 255);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0xa4a4, true);
  view.setUint16(2, 0xffff, true);
  view.setUint16(8, 4, true);
  view.setUint16(10, 2, true);
  for (let slot = 0; slot < 5; slot++) {
    view.setUint16(12 + slot * 6, 0x1234 + slot, true);
    view.setUint16(14 + slot * 6, 0x5678 + slot, true);
    view.setUint16(16 + slot * 6, 0x9abc + slot, true);
  }
  view.setUint16(60, 0x11, true);
  return withSyntheticChecksums(bytes);
}

export function withSyntheticChecksums(input) {
  const bytes = new Uint8Array(input);
  const view = new DataView(bytes.buffer);
  const words = Array.from({ length: 124 }, (_, index) => view.getUint16(8 + index * 2, true));
  const sum = words.reduce((total, word) => total + word, 0) % 65536;
  const weighted = words.reduce((total, word, index) => total + word * (index + 4), 0) % 65536;
  view.setUint16(4, sum, true);
  view.setUint16(6, weighted, true);
  return bytes;
}
