export function workshop8Image() {
  const bytes = Uint8Array.from({ length: 256 }, (_, index) => (index * 17 + 101) & 255);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0xa4a4, true);
  view.setUint16(2, 0xb6b6, true);
  view.setUint16(8, 4, true);
  view.setUint16(10, 3, true);
  for (let slot = 0; slot < 5; slot++) {
    view.setUint16(12 + slot * 6, 0x8123 + slot, true);
    view.setUint16(14 + slot * 6, 0x4567 + slot, true);
    view.setUint16(16 + slot * 6, 0xcd89 + slot, true);
  }
  view.setUint16(60, 4, true);
  return workshop8Checksums(bytes);
}

export function workshop8Checksums(input) {
  const bytes = new Uint8Array(input);
  const view = new DataView(bytes.buffer);
  const values = Array.from({ length: 124 }, (_, index) => view.getUint16(8 + index * 2, true));
  view.setUint16(4, values.reduce((sum, value) => sum + value, 0) % 65536, true);
  view.setUint16(6, values.reduce((sum, value, index) => sum + value * (index + 4), 0) % 65536, true);
  return bytes;
}
