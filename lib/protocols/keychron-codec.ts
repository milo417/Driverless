// Independently encoded wire facts from the M6 public protocol review.
export const KEYCHRON_M6_DPI = { min: 100, max: 26000, step: 50 } as const;
export const KEYCHRON_M6_RATES = [125, 500, 1000] as const;
export type KeychronM6Connection = 'wired' | 'receiver';
export type KeychronM6Operation =
  | 'dpi'
  | 'dpi-stage'
  | 'active-stage'
  | 'polling-rate'
  | 'sleep-timeout'
  | 'lift-off-distance'
  | 'motion-sync'
  | 'angle-snapping'
  | 'ripple-control';
export interface KeychronReceiverIdentity {
  raw: Uint8Array<ArrayBuffer>;
  activeSlot: number;
  slots: { slot: number; vendorId: number; productId: number; active: boolean }[];
}
export interface KeychronM6Status {
  raw: Uint8Array<ArrayBuffer>;
  connection: KeychronM6Connection;
  activeStage: number;
  stages: number[];
  pollingIndex: number;
  pollingCodes: number[];
  rate?: number;
  lod?: number;
  sleepMinutes?: number;
  batteryPercent?: number;
  charging: boolean;
  receiver?: KeychronReceiverIdentity;
}
export function validKeychronDpi(value: number): boolean {
  return Number.isInteger(value) && value >= 100 && value <= 26000 && value % 50 === 0;
}
export function encodeKeychronStatus(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(63);
  bytes[0] = 6;
  return bytes;
}
// Official Launcher FFC1 receiver command: B5/03, B6/03, three five-byte slots.
export function encodeKeychronReceiver(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(20);
  bytes[0] = 3;
  return bytes;
}
export function encodeKeychronSleepRead(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(20);
  bytes.set([0x0a, 0x02]);
  return bytes;
}
export function encodeKeychronSleepWrite(minutes: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240)
    throw new Error('Unsupported Keychron M6 sleep timeout.');
  const bytes = new Uint8Array(20);
  bytes.set([0x0a, 0x01, minutes]);
  return bytes;
}
export function decodeKeychronSleep(view: DataView): number {
  if (!(view instanceof DataView) || view.byteLength < 3 || view.byteLength > 63 || view.getUint8(0) !== 0x0a)
    throw new Error('Invalid Keychron M6 sleep reply.');
  return view.getUint8(2);
}
export function decodeKeychronReceiver(view: DataView): KeychronReceiverIdentity {
  if (!(view instanceof DataView) || view.byteLength < 17 || view.byteLength > 63 || view.getUint8(0) !== 3)
    throw new Error('Invalid Keychron receiver identity reply.');
  const raw = Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  const count = raw[1];
  if (count < 1 || count > 3) throw new Error('Unsupported Keychron receiver slot count.');
  const slots = [2, 7, 12].map((offset, slot) => {
    const status = raw[offset + 4];
    if (status > 1 || (slot >= count && status !== 0))
      throw new Error('Invalid Keychron receiver slot status.');
    return {
      slot,
      vendorId: raw[offset] | (raw[offset + 1] << 8),
      productId: raw[offset + 2] | (raw[offset + 3] << 8),
      active: status === 1
    };
  });
  const active = slots.filter(slot => slot.active);
  if (active.length !== 1 || active[0].vendorId !== 0x3434 || active[0].productId !== 0xd060)
    throw new Error('Receiver must identify exactly one active Keychron M6 (3434:D060).');
  return { raw, activeSlot: active[0].slot, slots };
}
export function decodeKeychronStatus(view: DataView, connection: KeychronM6Connection): KeychronM6Status {
  if (!(view instanceof DataView) || view.byteLength !== 63 || view.getUint8(0) !== 6)
    throw new Error('Invalid Keychron M6 status report.');
  const raw = Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  const activeStage = raw[connection === 'receiver' ? 3 : 2] & 15,
    pollingIndex = raw[2] >>> 4,
    count = raw[49],
    sleepMinutes = raw[18];
  const values = Array.from({ length: 5 }, (_, i) => view.getUint16(5 + i * 2, true));
  const stages = raw[16] === 5 && activeStage <= 4 && values.every(validKeychronDpi) ? values : [];
  const codes = count >= 1 && count <= 6 && pollingIndex < count ? [...raw.slice(43, 43 + count)] : [];
  const pollingCodes = codes.every(code => code <= 2) ? codes : [];
  const battery = raw[19] & 127;
  const lod = raw[15] & 3;
  return {
    raw,
    connection,
    activeStage,
    stages,
    pollingIndex,
    pollingCodes,
    rate: KEYCHRON_M6_RATES[pollingCodes[pollingIndex]],
    ...([1, 2].includes(lod) ? { lod } : {}),
    ...(sleepMinutes >= 1 && sleepMinutes <= 240 ? { sleepMinutes } : {}),
    ...(battery <= 100 ? { batteryPercent: battery } : {}),
    charging: !!(raw[19] & 128)
  };
}
// Compare every status byte except identified battery/charging telemetry.
// Unidentified fields stay conservative: a change requires another read.
export function keychronConfigurationKey(status: KeychronM6Status): string {
  return (
    Array.from(status.raw, (byte, index) => (index === 19 ? 0 : byte)).join(',') +
    '|' +
    (status.receiver ? Array.from(status.receiver.raw).join(',') : '')
  );
}
export function encodeKeychronWrite(
  status: KeychronM6Status,
  operation: KeychronM6Operation,
  value: number,
  stage?: number
): { packet: Uint8Array<ArrayBuffer>; expected: KeychronM6Status } {
  const baseline = decodeKeychronStatus(
    new DataView(status.raw.buffer, status.raw.byteOffset, status.raw.byteLength),
    status.connection
  );
  if (status.receiver)
    baseline.receiver = decodeKeychronReceiver(
      new DataView(status.receiver.raw.buffer, status.receiver.raw.byteOffset, status.receiver.raw.byteLength)
    );
  const performance = ['lift-off-distance', 'motion-sync', 'angle-snapping', 'ripple-control'].includes(
    operation
  );
  const packet = new Uint8Array(performance ? 63 : 20),
    expectedRaw = baseline.raw.slice();
  if (operation === 'dpi' || operation === 'dpi-stage' || operation === 'active-stage') {
    if (baseline.stages.length !== 5) throw new Error('Keychron M6 DPI readback is unavailable.');
    const active = operation === 'active-stage' ? value : baseline.activeStage;
    const target = operation === 'dpi-stage' ? stage : baseline.activeStage;
    if (!Number.isInteger(active) || active < 0 || active >= baseline.stages.length)
      throw new Error('Keychron M6 active DPI stage is unavailable.');
    if (
      operation !== 'active-stage' &&
      (!validKeychronDpi(value) ||
        !Number.isInteger(target) ||
        target! < 0 ||
        target! >= baseline.stages.length)
    )
      throw new Error('Keychron M6 DPI stage or value is unavailable.');
    packet[0] = 0x40;
    packet.fill(active, 1, 4);
    packet[14] = baseline.stages.length;
    const values = [...baseline.stages];
    if (operation !== 'active-stage') values[target!] = value;
    values.forEach((dpi, i) => new DataView(packet.buffer).setUint16(4 + 2 * i, dpi, true));
    for (let index = 1; index <= 3; index++)
      expectedRaw[index + 1] = (expectedRaw[index + 1] & 0xf0) | packet[index];
    expectedRaw.set(packet.slice(4, 14), 5);
    expectedRaw[16] = packet[14];
  } else if (operation === 'polling-rate') {
    if (!KEYCHRON_M6_RATES.some(rate => rate === value) || baseline.rate === undefined)
      throw new Error('Polling rate is not present in the Keychron M6 device table.');
    const index =
      baseline.rate === value
        ? baseline.pollingIndex
        : baseline.pollingCodes.findIndex(code => KEYCHRON_M6_RATES[code] === value);
    if (index < 0) throw new Error('Polling rate is not present in the Keychron M6 device table.');
    packet.set([0x41, index, index]);
    packet.set(baseline.pollingCodes, 3);
    packet[9] = baseline.pollingCodes.length;
    expectedRaw[2] = (index << 4) | (expectedRaw[2] & 15);
  } else if (operation === 'sleep-timeout') {
    if (status.sleepMinutes === undefined || baseline.sleepMinutes === undefined)
      throw new Error('Keychron M6 sleep timeout is unavailable in the displayed settings.');
    packet.set(encodeKeychronSleepWrite(value));
    expectedRaw[18] = value;
  } else if (performance) {
    if (baseline.lod === undefined)
      throw new Error('Keychron M6 sensor settings are unavailable in the displayed settings.');
    if (operation === 'lift-off-distance') {
      if (![1, 2].includes(value)) throw new Error('Unsupported Keychron M6 lift-off distance.');
      expectedRaw[15] = (expectedRaw[15] & 0xfc) | value;
    } else {
      if (![0, 1].includes(value)) throw new Error('Unsupported Keychron M6 processing value.');
      const mask = operation === 'motion-sync' ? 0x10 : operation === 'angle-snapping' ? 0x08 : 0x04;
      expectedRaw[15] = (expectedRaw[15] & ~mask) | (value ? mask : 0);
    }
    packet[0] = 0x42;
    packet[1] = expectedRaw[15] & 3;
    packet[2] = expectedRaw[15] & 0x04 ? 1 : 2;
    packet[3] = expectedRaw[15] & 0x08 ? 1 : 2;
    packet[4] = expectedRaw[15] & 0x10 ? 1 : 2;
    packet[6] = ((baseline.raw[15] >> 6) & 1) + 1;
    packet[8] = (baseline.raw[52] & 1) + 1;
  } else throw new Error('Unsupported Keychron M6 operation.');
  const expected = decodeKeychronStatus(new DataView(expectedRaw.buffer), baseline.connection);
  if (baseline.receiver) expected.receiver = baseline.receiver;
  return { packet, expected };
}
