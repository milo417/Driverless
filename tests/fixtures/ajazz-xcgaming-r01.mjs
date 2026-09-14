// Fabricated bytes. Never a hardware capture.
export const fixtureKind = 'synthetic';
export const xcCommands = Object.freeze({ identity: 16, keys: 17, rate: 18, dpi: 19, colors: 20, light: 21, sensor: 22, sleep: 23 });
export function xcBinding(deviceId = 'P630', connection = 'usb') {
  return { deviceId, connection, vendorId: connection === 'usb' ? 0x248a : 0x249a,
    productId: connection === 'usb' ? 0x5e2e : 0x5c2f, usagePage: 0xff01, usage: 0x10 };
}
export function xcBlocks(deviceId = 'P630') {
  const blocks = Object.fromEntries(Object.keys(xcCommands).map((key, index) => [key,
    Uint8Array.from({ length: 32 }, (_, i) => (29 * i + 17 * index + 3) & 255)]));
  blocks.identity.set([...deviceId].map(c => c.charCodeAt(0)), 4);
  blocks.identity.set([0x21, 0x03, 17, 8, 0, 91, 1], 8);
  blocks.rate[4] = 2;
  blocks.dpi[4] = 0x16;
  blocks.sleep.set([10, 1, 0, 8], 4);
  blocks.sensor.set([1, 0, 1, 1], 4);
  return blocks;
}
export function yjxBytes() {
  const raw = Uint8Array.from({ length: 64 }, (_, i) => (13 * i + 7) & 255);
  raw[11] = 6; raw[12] = 2;
  for (let i = 0; i < 6; i++) { const dpi = 400 * (i + 1); raw[13 + 2 * i] = dpi & 255; raw[14 + 2 * i] = dpi >> 8; }
  raw[55] = 0xab;
  return raw;
}
