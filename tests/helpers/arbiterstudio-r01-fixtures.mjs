export const SMALL = Object.freeze({ model: 'TD006', connection: 'wireless', protocol: 'new', profile: 1, observedPollingHz: 1000 });
export const MEDIUM = Object.freeze({ model: 'Akitsu_M_3950', connection: 'wireless', protocol: 'new', profile: 1 });
export const LAYOUT = Object.freeze({ hidIndex: 0, byteLength: 64 });

// Independent source-offset fixtures, never hardware captures.
export function reply(entries = [], layout = LAYOUT) {
  const bytes = new Uint8Array(layout.byteLength);
  bytes[1 - layout.hidIndex] = 161;
  for (const [sourceOffset, value] of entries) bytes[sourceOffset - layout.hidIndex] = value;
  return bytes;
}

export function dpiReply(count = 5, layout = LAYOUT) {
  const bytes = reply([[6, 129], [8, count]], layout);
  const slots = [400, 800, 1600, 3200, 6400, 12300];
  for (let i = 0; i < 6; i++) {
    const start = 9 - layout.hidIndex + i * 4;
    bytes.set([Math.floor(slots[i] / 256), slots[i] % 256, Math.floor(slots[i] / 256), slots[i] % 256], start);
  }
  bytes[bytes.length - 1] = 173;
  return bytes;
}

export function buttonReply(type = 1, payload = [1], layout = LAYOUT) {
  const bytes = reply([[10, type], [11, payload.length]], layout);
  bytes.set(payload, 12 - layout.hidIndex);
  return bytes;
}

export function buttonBaseline(model = 'TD006', layout = LAYOUT) {
  const ids = model === 'TD006' ? [1, 2, 3, 4, 5, 35, 28] : [1, 2, 3, 4, 5];
  return ids.map(button => ({ button, frame: buttonReply(1, [button <= 5 ? button : 2], layout), layout }));
}

export function expectedPacket(prefix) {
  const bytes = new Uint8Array(64);
  bytes.set(prefix);
  return bytes;
}
