// Packet facts: libratbag b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21, src/hidpp20.c (MIT).
export interface DpiLimits {
  min: number;
  max: number;
  step: number;
  values?: number[];
}

export function encodeHidpp(
  feature: number,
  command: number,
  softwareId: number,
  parameters: readonly number[] = []
): Uint8Array<ArrayBuffer> {
  if (
    ![feature, command, softwareId, ...parameters].every(Number.isInteger) ||
    feature < 0 ||
    feature > 0xfd ||
    command < 0 ||
    command > 0xf0 ||
    command % 16 ||
    softwareId < 1 ||
    softwareId > 15 ||
    parameters.length > 16 ||
    parameters.some(value => value < 0 || value > 255)
  ) {
    throw new Error('Invalid HID++ command.');
  }
  const packet = new Uint8Array(19);
  packet.set([0xff, feature, command | softwareId, ...parameters]);
  return packet;
}

export function decodeDpiLimits(parameters: Uint8Array): DpiLimits {
  if (parameters.length < 7 || parameters[0] !== 0) throw new Error('Invalid DPI sensor response.');
  const tokens: number[] = [];
  let terminated = false;
  for (let i = 1; i + 1 < parameters.length; i += 2) {
    const value = (parameters[i] << 8) | parameters[i + 1];
    if (value === 0) {
      terminated = true;
      break;
    }
    tokens.push(value);
  }
  // This implementation supports a complete single response only. Solaar
  // produce_dpi_list() can paginate; do not mistake an unterminated page for
  // the device's complete options or send guessed continuation requests.
  if (!terminated) throw new Error('Unsupported unterminated DPI list.');
  const ranges = tokens.filter(value => value > 0xe000);
  if (ranges.length) {
    if (tokens.length !== 3 || ranges.length !== 1 || tokens[1] !== ranges[0])
      throw new Error('Unsupported DPI range encoding.');
    const [min, encodedStep, max] = tokens;
    const step = encodedStep - 0xe000;
    if (min < 50 || max > 32000 || max < min || step < 1 || step > 1000 || (max - min) % step)
      throw new Error('Invalid DPI range.');
    return { min, max, step };
  }
  if (
    !tokens.length ||
    tokens.some((value, i) => value < 50 || value > 32000 || (i > 0 && value <= tokens[i - 1]))
  )
    throw new Error('Invalid discrete DPI list.');
  return { min: tokens[0], max: tokens[tokens.length - 1], step: 1, values: tokens };
}

export function validDpi(value: number, limits: DpiLimits): boolean {
  return (
    Number.isInteger(value) &&
    value >= limits.min &&
    value <= limits.max &&
    (limits.values ? limits.values.includes(value) : (value - limits.min) % limits.step === 0)
  );
}

export function decodeDpi(
  parameters: Uint8Array,
  limits: DpiLimits
): DpiLimits & { current: number; default: number } {
  if (parameters.length < 5 || parameters[0] !== 0) throw new Error('Invalid DPI readback.');
  const reportedCurrent = (parameters[1] << 8) | parameters[2];
  const defaultDpi = (parameters[3] << 8) | parameters[4];
  // HID++ 0x2201 uses current=0 to mean the device's reported default.
  // Solaar e7304c4c451cc9bb4f206a914844525e67856a28,
  // lib/logitech_receiver/settings_templates.py, AdjustableDpi.validator_class.validate_read().
  const current = reportedCurrent === 0 ? defaultDpi : reportedCurrent;
  if (!validDpi(current, limits) || !validDpi(defaultDpi, limits))
    throw new Error('DPI readback is outside the reported limits.');
  return { ...limits, current, default: defaultDpi };
}

export function decodePollingOptions(bitmask: number): number[] {
  // This adapter exposes only exact integer Hz intervals: 1, 2, 4 and 8 ms.
  const options = [1, 2, 4, 8].filter(ms => bitmask & (1 << (ms - 1))).map(ms => 1000 / ms);
  if (!options.length) throw new Error('No supported polling intervals were reported.');
  return options;
}

export function decodePollingRate(milliseconds: number, options: readonly number[]): number {
  const rate = 1000 / milliseconds;
  if (!options.includes(rate)) throw new Error('Polling readback is outside the reported options.');
  return rate;
}

// Logitech x0003_device_information_v4, Fn0/Fn1 (payload-relative offsets).
// Sixteen is our workload cap, not a vendor limit or an observed C092 count.
export function decodeFirmwareCount(parameters: Uint8Array): number | undefined {
  const count = parameters[0];
  return count >= 1 && count <= 16 ? count : undefined;
}

export function decodeFirmwareVersion(entities: readonly Uint8Array[]): string | undefined {
  if (!entities.length || entities.length > 16) return undefined;
  // All entities participate in uniqueness. Reserved active flags and unknown
  // types cannot establish a complete supported observation. Inactive hardware
  // and Softdevice payloads need not contain main-application ASCII/BCD.
  if (entities.some(entity => entity.length !== 16 || entity[0] > 9 || entity[8] > 1)) return undefined;
  const active = entities.filter(entity => entity[8] === 1);
  if (active.length !== 1) return undefined;
  const main = active[0];
  if (main[0] !== 0 || main[9] !== 0xc0 || main[10] !== 0x92) return undefined;
  const prefix = String.fromCharCode(...main.slice(1, 4));
  if (!/^[A-Za-z]{3}$/.test(prefix)) return undefined;
  const digits = [...main.slice(4, 8)].flatMap(byte => [byte >> 4, byte & 15]);
  if (digits.some(digit => digit > 9)) return undefined;
  return `${prefix} ${digits.slice(0, 2).join('')}.${digits.slice(2, 4).join('')}.B${digits.slice(4).join('')}`;
}
