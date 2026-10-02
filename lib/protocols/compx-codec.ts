import {
  COMPX_CLASSIC_BUTTON_ACTIONS,
  validCompxClassicKeyboard,
  validCompxClassicParameters,
  compxClassicParameterRow
} from './compx-classic-buttons';
import type { DeviceKeyboardBinding, DeviceMacroEvent, DeviceMacroBinding } from './settings-types';
export type CompxRead =
  | 'firmware'
  | 'battery'
  | 'profile'
  | 'dpi-stages'
  | 'dpi-stage'
  | 'polling-rate'
  | 'mouse-identity'
  | 'button-mapping'
  | CompxAdvancedRead;
export type CompxAdvancedRead =
  | 'hyper-mode'
  | 'tracking-mode'
  | 'lod'
  | 'debounce'
  | 'motion-sync'
  | 'angle-snapping'
  | 'ripple-control'
  | 'dpi-xy'
  | 'angle-tuning'
  | 'sleep-timeout'
  | 'sensor-model'
  | 'switch-mode'
  | 'competitive-mode'
  | 'lift-off-debounce'
  | 'wheel-settings'
  | 'dpi-colors'
  | 'dpi-lighting'
  | 'light-brightness';
export type CompxDialect = 'lamzu' | 'wlmouse' | 'koone-r11' | 'gwolves';
export interface CompxQuery {
  target: 0 | 1 | 2;
  operation: CompxRead;
  profile?: number;
  button?: number;
  lightingSelector?: 0 | 1;
  dialect?: CompxDialect;
}
export interface CompxReply {
  status: 'ready' | 'pending';
  payload: Uint8Array;
}
export interface CompxDpiStage {
  x: number;
  y: number;
}

const READS: Record<CompxRead, readonly [number, number, number]> = {
  'mouse-identity': [0, 0x8b, 6],
  firmware: [0, 0x81, 16],
  battery: [0, 0x83, 2],
  profile: [0, 0x85, 1],
  'hyper-mode': [1, 0x8b, 2],
  'tracking-mode': [1, 0x93, 2],
  lod: [1, 0x88, 2],
  debounce: [0, 0x88, 2],
  'motion-sync': [1, 0x89, 2],
  'angle-snapping': [1, 0x84, 2],
  'ripple-control': [1, 0x8a, 2],
  'dpi-xy': [1, 0x8d, 2],
  'angle-tuning': [1, 0x94, 2],
  'sleep-timeout': [0, 0x87, 3],
  'sensor-model': [1, 0x8f, 1],
  'dpi-lighting': [2, 0x80, 26],
  'light-brightness': [2, 0x82, 3],
  'button-mapping': [3, 0x80, 15],
  'lift-off-debounce': [0, 0x9b, 2],
  'wheel-settings': [0, 0x9c, 3],
  'dpi-colors': [2, 0x81, 22],
  'switch-mode': [3, 0x83, 3],
  'competitive-mode': [1, 0x93, 2],
  'dpi-stages': [1, 0x81, 10],
  'dpi-stage': [1, 0x82, 2],
  'polling-rate': [1, 0x80, 2]
};

function specification(query: CompxQuery): readonly [number, number, number] {
  if (!query || !Object.hasOwn(READS, query.operation)) throw new Error('Unknown CompX read command.');
  if (
    query.operation === 'mouse-identity'
      ? query.target !== 1 || query.dialect === 'koone-r11'
      : query.target !== 0 && query.target !== 2
  )
    throw new Error('Unknown CompX read target.');
  if (query.dialect !== undefined && !['lamzu', 'wlmouse', 'koone-r11', 'gwolves'].includes(query.dialect))
    throw new Error('Unknown CompX dialect.');
  const advanced = [
    'hyper-mode',
    'tracking-mode',
    'lod',
    'debounce',
    'motion-sync',
    'angle-snapping',
    'ripple-control',
    'dpi-xy',
    'angle-tuning',
    'sleep-timeout',
    'sensor-model',
    'switch-mode',
    'competitive-mode',
    'lift-off-debounce',
    'wheel-settings',
    'dpi-colors',
    'button-mapping',
    'dpi-lighting',
    'light-brightness'
  ].includes(query.operation);
  if (
    advanced &&
    (query.target !== 2 ||
      (!['lamzu', 'wlmouse', 'gwolves'].includes(query.dialect ?? '') &&
        !(query.dialect === 'koone-r11' && query.operation === 'sensor-model')))
  )
    throw new Error('Unsupported CompX advanced read dialect.');
  if (
    [
      'switch-mode',
      'competitive-mode',
      'lift-off-debounce',
      'wheel-settings',
      'dpi-lighting',
      'light-brightness'
    ].includes(query.operation) &&
    query.dialect !== 'gwolves'
  )
    throw new Error('Unsupported G-Wolves-only read.');
  // GW_056 (5608/5617) selects cm with isNewProtocol=true. Its UI only calls
  // getSensorModel under !isNewProtocol; that getter sends the OLD [0,7,129,1]
  // Feature0 layout, not page1/0x8f. Keep the latter outside this adapter's scope;
  // this is source evidence, not proof that hardware rejects every such query.
  // UI SHA256 bc0525c09f6fd756175cfb28693f807ea79fc00aba855c418969502b0190b7e4:
  // search if(!e.cardData.hidHelper.isNewProtocol){e.tmpModel=yield
  // SDK SHA256 1af622fa1fb4d7efdbeb445c9f4dc247565fd8f4842c7b139679bf53065aa7f3:
  // search "getSensorModel" and r[1]=7,r[2]=129,r[3]=1.
  if (query.dialect === 'gwolves' && ['sensor-model', 'profile'].includes(query.operation))
    throw new Error('G-Wolves uses fixed settings index 1 and no sensor-model query.');
  if (
    query.dialect === 'gwolves' &&
    ['ripple-control', 'dpi-xy', 'hyper-mode', 'tracking-mode'].includes(query.operation)
  )
    throw new Error('G-Wolves ripple control is not established.');
  if (
    query.operation === 'button-mapping'
      ? !Number.isInteger(query.button) || query.button! < 1 || query.button! > 5
      : query.button !== undefined
  )
    throw new Error('Invalid CompX button query.');
  if (
    query.operation === 'light-brightness'
      ? ![0, 1].includes(query.lightingSelector!)
      : query.lightingSelector !== undefined
  )
    throw new Error('Invalid CompX brightness selector.');
  const spec =
    query.operation === 'lod' && query.dialect === 'wlmouse'
      ? ([1, 0x88, 3] as const)
      : query.operation === 'debounce' && query.dialect === 'gwolves'
        ? ([0, 0x88, 5] as const)
        : query.operation === 'dpi-colors' && query.dialect !== 'gwolves'
          ? ([2, 0x81, 19] as const)
          : READS[query.operation];
  const profiled = query.operation !== 'sensor-model' && (spec[0] === 1 || advanced);
  if (
    profiled &&
    (!Number.isInteger(query.profile) || query.profile! < 1 || query.profile! > (advanced ? 3 : 255))
  )
    throw new Error('Invalid CompX profile.');
  if (profiled && query.dialect === 'gwolves' && query.profile !== 1)
    throw new Error('G-Wolves requires its source-declared settings index 1.');
  if (!profiled && query.profile !== undefined) throw new Error('Unexpected CompX profile.');
  return spec;
}

export function encodeCompxRead(query: CompxQuery): Uint8Array<ArrayBuffer> {
  const [page, command, length] = specification(query);
  const frame = new Uint8Array(64);
  frame.set([0, 0, query.target, length, page, command]);
  if (query.profile !== undefined) frame[6] = query.profile;
  if (query.operation === 'mouse-identity') frame[6] = 2;
  if (query.operation === 'light-brightness') frame[7] = query.lightingSelector!;
  if (query.operation === 'button-mapping') frame.set([query.profile!, query.button!, 0, 0xff, 10], 6);
  if (query.operation === 'dpi-stages')
    frame[7] = query.dialect === 'koone-r11' ? 0 : query.dialect === 'gwolves' ? 7 : 6;
  return frame;
}

export function decodeCompxReply(view: DataView, query: CompxQuery): CompxReply {
  const [page, command] = specification(query);
  if (!(view instanceof DataView) || view.byteLength !== 64)
    throw new Error('CompX feature reply must be exactly 64 bytes.');
  const data = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (data[1] !== 0 || data[2] !== query.target || data[4] !== page || data[5] !== command)
    throw new Error('CompX reply target or command mismatch.');
  if (data[3] > 58) throw new Error('CompX reply length exceeds the report.');
  if (data[0] === 0xa2 && query.dialect === 'koone-r11')
    throw new Error('KO-ONE did not return verified data for this read.');
  if (data[0] === 0xa3 && query.dialect === 'koone-r11') throw new Error('KO-ONE did not service this read.');
  if (data[0] === 0xa2 || data[0] === 0xa3)
    throw new Error(`Unverified CompX response 0x${data[0].toString(16)}.`);
  const status = data[0] === 0xa1 ? 'ready' : data[0] === 0xa0 ? 'pending' : null;
  if (!status) throw new Error('Unknown CompX response status.');
  return { status, payload: data.slice(6, 6 + data[3]) };
}

/**
 * Every tolerant reader below follows one rule, established per sub-condition in the
 * 05-other-required compx-value-audit stage: framing and identity stay fatal, and only
 * a value that controls nothing else may degrade. Two sub-conditions that look like
 * plain values are NOT degradable and are deliberately left strict:
 * C80-count-lower and C80-count-upper, because payload[1] also derives the reply span
 * (2 + N*4) and bounds the loop. Degrading them would reinterpret the byte boundary.
 */
export interface CompxProfileReading {
  profile: number | null;
  raw: number;
  issue?: string;
}
/** C75-length stays fatal (framing). C75-profile-zero degrades: zero is also the vendor
 *  getter's failure default, so it is reported unknown rather than guessed as 1. */
export function readCompxProfile(payload: Uint8Array, dialect: CompxDialect = 'lamzu'): CompxProfileReading {
  if (payload.length !== 1) throw new Error('Unexpected CompX active-profile reply length.');
  if (dialect !== 'koone-r11' && payload[0] === 0)
    return {
      profile: null,
      raw: payload[0],
      issue:
        "active profile reported 0, which is also the vendor getter's failure default; it is not assumed to mean profile 1"
    };
  return { profile: payload[0], raw: payload[0] };
}
export function decodeCompxProfile(payload: Uint8Array, dialect: CompxDialect = 'lamzu'): number {
  const reading = readCompxProfile(payload, dialect);
  if (reading.profile === null) throw new Error('Invalid active CompX profile.');
  return reading.profile;
}

export interface CompxDpiStagesReading {
  stages: (CompxDpiStage | null)[];
  /** The reply verbatim. A nulled stage hides its own bytes, so read-stability has to
   *  compare this rather than the decoded stages (Pro review PR20-04). */
  raw: number[];
  issues: string[];
}
/**
 * The whole C80 group stays fatal: minimum length and the declared-span consistency are
 * framing, the profile echo is identity, and the count bounds control the byte span.
 * Only C85, a zero axis inside an otherwise complete record, degrades. A zero stage
 * keeps its position: it is never dropped, never rewritten to 1, never treated as a
 * disabled stage, and a zero Y never mirrors X.
 */
export function readCompxDpiStages(
  payload: Uint8Array,
  profile: number,
  dialect: CompxDialect = 'lamzu'
): CompxDpiStagesReading {
  if (
    payload.length < 6 ||
    payload[0] !== profile ||
    payload[1] < 1 ||
    payload[1] > (dialect === 'gwolves' ? 7 : 6) ||
    payload.length !== 2 + payload[1] * 4
  )
    throw new Error('Malformed CompX DPI stage reply: length, profile echo or declared stage count.');
  const values = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const issues: string[] = [];
  const stages = Array.from({ length: payload[1] }, (_, index): CompxDpiStage | null => {
    const x = values.getUint16(2 + index * 4);
    const y = values.getUint16(4 + index * 4);
    if (!x || !y) {
      issues.push(
        `DPI stage ${index + 1} of ${payload[1]} reported ${!x ? 'X' : ''}${!x && !y ? ' and ' : ''}${!y ? 'Y' : ''} as zero; the raw value is preserved and the stage is not assumed disabled`
      );
      return null;
    }
    return { x, y };
  });
  return { stages, raw: [...payload], issues };
}
export function decodeCompxDpiStages(
  payload: Uint8Array,
  profile: number,
  dialect: CompxDialect = 'lamzu'
): CompxDpiStage[] {
  const reading = readCompxDpiStages(payload, profile, dialect);
  if (reading.issues.length) throw new Error('CompX returned a zero DPI value.');
  return reading.stages as CompxDpiStage[];
}

export interface CompxActiveStageReading {
  stage: number | null;
  raw: number;
  issue?: string;
}
/**
 * C92-length is framing and C92-profile-echo is identity: both stay fatal, because a
 * reply belonging to another profile is not made safe by having stable offsets. Only
 * the stage number degrades. Callers must never use a null stage as an index: the audit
 * is explicit that `active-1` array access and write-target selection stop here.
 */
export function readCompxActiveStage(
  payload: Uint8Array,
  profile: number,
  count: number,
  dialect: CompxDialect = 'lamzu'
): CompxActiveStageReading {
  if (payload.length !== 2 || payload[0] !== profile)
    throw new Error('Malformed CompX active-stage reply: length or profile echo.');
  const stage = payload[1] + (dialect === 'koone-r11' ? 1 : 0);
  if (stage < 1 || stage > count)
    return {
      stage: null,
      raw: payload[1],
      issue: `active stage ${stage} is outside the ${count} stages this profile reported; the raw byte is preserved and is not used as an index`
    };
  return { stage, raw: payload[1] };
}
export function decodeCompxActiveStage(
  payload: Uint8Array,
  profile: number,
  count: number,
  dialect: CompxDialect = 'lamzu'
): number {
  const reading = readCompxActiveStage(payload, profile, count, dialect);
  if (reading.stage === null) throw new Error('Invalid active CompX DPI stage.');
  return reading.stage;
}

export interface CompxPollingReading {
  rate: number | undefined;
  raw: number;
  issue?: string;
}
/**
 * Length and the profile echo stay fatal. The rate code degrades: the layout switch that
 * moves this field lives in the parsed model/protocol configuration, not in this byte,
 * so an unrecognised code cannot relocate anything. The raw code is kept, and it is
 * never defaulted to the first option nor offered as a writable value.
 */
export function readCompxPolling(payload: Uint8Array, profile: number): CompxPollingReading {
  if (payload.length !== 2 || payload[0] !== profile) throw new Error('CompX polling profile mismatch.');
  const rates: Record<number, number> = {
    8: 125,
    4: 250,
    2: 500,
    1: 1000,
    16: 1000,
    32: 2000,
    64: 4000,
    128: 8000
  };
  const rate = rates[payload[1]];
  return rate
    ? { rate, raw: payload[1] }
    : {
        rate: undefined,
        raw: payload[1],
        issue: `polling code ${payload[1]} is not in the reviewed table; the raw code is preserved and no rate is assumed`
      };
}
export function decodeCompxPolling(payload: Uint8Array, profile: number): number;
export function decodeCompxPolling(
  payload: Uint8Array,
  profile: number,
  dialect: 'gwolves'
): number | undefined;
export function decodeCompxPolling(
  payload: Uint8Array,
  profile: number,
  dialect?: 'gwolves'
): number | undefined {
  const reading = readCompxPolling(payload, profile);
  // The gwolves overload returns undefined rather than throwing: that dialect reports
  // codes outside the reviewed table in normal operation, and the session withholds the
  // rate control instead of losing the device. See the PR20-03 note in compx-session.ts.
  if (reading.rate === undefined && dialect !== 'gwolves') throw new Error('Unknown CompX polling rate.');
  return reading.rate;
}

export interface CompxBatteryReading {
  percent: number | null;
  charging: boolean | null;
  percentRaw: number;
  chargeRaw: number;
  issues: string[];
}
/**
 * Length stays fatal: a shape mismatch must not be papered over with a [0,0] default
 * presented as a real battery reading. Both field values degrade independently, and an
 * unreadable percentage never removes the DPI or polling data read alongside it.
 * A charge byte above 1 leaves the boolean unestablished rather than asserting "not
 * charging", because only 1 has an established meaning.
 */
export function readCompxBattery(payload: Uint8Array): CompxBatteryReading {
  if (payload.length !== 2) throw new Error('Unexpected CompX battery reply length.');
  const issues: string[] = [];
  const charging = payload[0] > 1 ? null : payload[0] === 1;
  if (charging === null)
    issues.push(
      `charging flag ${payload[0]} is outside the established 0/1 meaning; the raw byte is preserved and no charge state is asserted`
    );
  const percent = payload[1] > 100 ? null : payload[1];
  if (percent === null)
    issues.push(
      `battery percentage ${payload[1]} is above 100; the raw byte is preserved and no percentage is shown`
    );
  return { percent, charging, percentRaw: payload[1], chargeRaw: payload[0], issues };
}
export function decodeCompxBattery(payload: Uint8Array): { percent: number; charging: boolean } {
  const reading = readCompxBattery(payload);
  if (reading.issues.length) throw new Error('Invalid CompX battery response.');
  return { percent: reading.percent!, charging: reading.charging! };
}

export function decodeCompxFirmware(payload: Uint8Array, dialect: CompxDialect = 'lamzu'): string {
  if (!['lamzu', 'wlmouse', 'koone-r11', 'gwolves'].includes(dialect))
    throw new Error('Unknown CompX dialect.');
  if (payload.length < 4 || payload.length > 16 || !payload.some(byte => byte !== 0))
    throw new Error('Invalid CompX firmware response.');
  if (!payload.slice(0, 4).some(byte => byte !== 0)) throw new Error('Invalid CompX firmware version.');
  return [...payload.slice(0, 4)].join('.');
}

// Official new-protocol page setters. No legacy EEPROM, profile switching,
// receiver pairing, reset or firmware command is represented by this type.
export type CompxWrite = { target: 2; profile: number; dialect: 'lamzu' | 'wlmouse' | 'gwolves' } & (
  | { operation: 'dpi-stages'; stages: readonly CompxDpiStage[] }
  | { operation: 'polling-rate'; value: number }
  | { operation: 'active-stage'; stage: number }
  | { operation: 'lod'; value: number; mode?: number }
  | { operation: 'debounce' | 'angle-tuning' | 'sleep-timeout'; value: number }
  | {
      operation:
        | 'hyper-mode'
        | 'tracking-mode'
        | 'motion-sync'
        | 'angle-snapping'
        | 'ripple-control'
        | 'dpi-xy'
        | 'competitive-mode';
      value: boolean;
    }
  | { operation: 'click-debounce'; values: readonly number[] }
  | { operation: 'switch-mode'; left: number; right: number }
  | { operation: 'lift-off-debounce'; value: number }
  | { operation: 'wheel-settings'; scanLevel: number; debounce: number }
  | { operation: 'dpi-colors'; colors: readonly CompxRgb[] }
  | { operation: 'button-mapping'; button: number; action: number }
  | { operation: 'button-action'; button: number; actionId: string }
  | { operation: 'keyboard-binding'; button: number; binding: DeviceKeyboardBinding }
  | {
      operation: 'button-parameters';
      button: number;
      actionId: string;
      values: Record<string, number>;
      dpiMax: number;
    }
  | { operation: 'dpi-lighting'; effect: number; speed: number; color: CompxRgb }
  | { operation: 'light-brightness'; value: number; selector: 0 | 1 }
);
const RATE_CODES: Readonly<Record<number, number>> = {
  125: 8,
  250: 4,
  500: 2,
  1000: 1,
  2000: 32,
  4000: 64,
  8000: 128
};
export function validCompxDpi(value: number, max = 30000): boolean {
  return Number.isInteger(value) && value >= 50 && value <= max && value % 50 === 0;
}

export function encodeCompxWrite(write: CompxWrite): Uint8Array<ArrayBuffer> {
  if (!write || write.target !== 2 || !['lamzu', 'wlmouse', 'gwolves'].includes(write.dialect))
    throw new Error('Unknown CompX write target or dialect.');
  if (!Number.isInteger(write.profile) || write.profile < 1 || write.profile > 3)
    throw new Error('CompX writes require a source-declared profile 1..3.');
  if (
    write.dialect === 'gwolves' &&
    (write.profile !== 1 ||
      write.operation === 'debounce' ||
      ['ripple-control', 'dpi-xy', 'hyper-mode', 'tracking-mode'].includes(write.operation))
  )
    throw new Error('Unsupported G-Wolves setting or settings index.');
  if (
    [
      'click-debounce',
      'switch-mode',
      'competitive-mode',
      'lift-off-debounce',
      'wheel-settings',
      'dpi-lighting',
      'light-brightness'
    ].includes(write.operation) &&
    write.dialect !== 'gwolves'
  )
    throw new Error('Unsupported G-Wolves-only write.');
  const frame = new Uint8Array(64);
  if (write.operation === 'dpi-stages') {
    if (
      !Array.isArray(write.stages) ||
      write.stages.length < 1 ||
      write.stages.length > (write.dialect === 'gwolves' ? 7 : 6) ||
      Array.from(write.stages).some(stage => !stage || !validCompxDpi(stage.x) || !validCompxDpi(stage.y))
    )
      throw new Error('Invalid CompX DPI write table.');
    // Vendor setters declare capacity: 26 for six slots, 30 for GW_056's seven.
    // Unused slots remain zero; the returned count and every other stage survive.
    frame.set([0, 0, 2, write.dialect === 'gwolves' ? 30 : 26, 1, 1, write.profile, write.stages.length]);
    const view = new DataView(frame.buffer);
    write.stages.forEach((stage, index) => {
      view.setUint16(8 + index * 4, stage.x);
      view.setUint16(10 + index * 4, stage.y);
    });
  } else if (write.operation === 'active-stage') {
    if (
      !Number.isInteger(write.stage) ||
      write.stage < 1 ||
      write.stage > (write.dialect === 'gwolves' ? 7 : 6)
    )
      throw new Error('Invalid CompX active DPI stage.');
    frame.set([0, 0, 2, 2, 1, 2, write.profile, write.stage]);
  } else if (write.operation === 'polling-rate') {
    if (!Number.isInteger(write.value) || !Object.hasOwn(RATE_CODES, write.value))
      throw new Error('Invalid CompX polling write value.');
    frame.set([0, 0, 2, 2, 1, 0, write.profile, RATE_CODES[write.value]]);
  } else if (write.operation === 'lod') {
    const code = encodeCompxLod(write.value);
    if (write.dialect === 'wlmouse') {
      // Classic WLMOUSE explicitly sends mode 0; preserve the mode by only
      // enabling this setter when the device already reports mode 0.
      if (write.mode !== 0) throw new Error('Unsupported WLMOUSE LOD mode.');
      frame.set([0, 0, 2, 3, 1, 8, write.profile, code, 0]);
    } else {
      if (write.mode !== undefined) throw new Error('Unexpected LAMZU LOD mode.');
      frame.set([0, 0, 2, 2, 1, 8, write.profile, code]);
    }
  } else if (write.operation === 'debounce') {
    if (!Number.isInteger(write.value) || write.value < 0 || write.value > 15)
      throw new Error('Invalid CompX debounce.');
    frame.set([0, 0, 2, 2, 0, 8, write.profile, write.value]);
  } else if (write.operation === 'dpi-lighting') {
    if (
      ![0, 4, 5].includes(write.effect) ||
      !Number.isInteger(write.speed) ||
      write.speed < 0 ||
      write.speed > 255 ||
      !validCompxRgb(write.color)
    )
      throw new Error('Invalid G-Wolves DPI lighting.');
    frame.set([
      0,
      0,
      2,
      8,
      2,
      0,
      write.profile,
      0,
      write.effect,
      0,
      write.speed,
      write.color.r,
      write.color.g,
      write.color.b
    ]);
  } else if (write.operation === 'light-brightness') {
    if (
      ![0, 1].includes(write.selector) ||
      !Number.isInteger(write.value) ||
      write.value < 0 ||
      write.value > 255
    )
      throw new Error('Invalid G-Wolves light brightness.');
    frame.set([0, 0, 2, 3, 2, 2, write.profile, write.selector, write.value]);
  } else if (write.operation === 'dpi-colors') {
    const count = write.dialect === 'gwolves' ? 7 : 6;
    if (
      !Array.isArray(write.colors) ||
      write.colors.length !== count ||
      Array.from(write.colors).some(color => !validCompxRgb(color))
    )
      throw new Error('Invalid CompX DPI color table.');
    frame.set([
      0,
      0,
      2,
      1 + count * 3,
      2,
      1,
      write.profile,
      ...write.colors.flatMap(color => [color.r, color.g, color.b])
    ]);
  } else if (write.operation === 'keyboard-binding') {
    if (
      !(write.dialect === 'gwolves'
        ? validGwolvesKeyboardBinding(write.binding)
        : validCompxClassicKeyboard(write.binding, write.dialect)) ||
      !Number.isInteger(write.button) ||
      write.button < 1 ||
      write.button > 5
    )
      throw new Error('Invalid CompX keyboard binding.');
    frame.set([
      0,
      0,
      2,
      7,
      3,
      0,
      write.profile,
      write.button,
      0,
      4,
      2,
      write.binding.modifiers,
      write.binding.usage
    ]);
  } else if (write.operation === 'button-action') {
    const action = (write.dialect === 'gwolves' ? GWOLVES_BUTTON_ACTIONS : COMPX_CLASSIC_BUTTON_ACTIONS).find(
      action => action.id === write.actionId
    );
    if (!action || !Number.isInteger(write.button) || write.button < 1 || write.button > 5)
      throw new Error('Invalid G-Wolves button action.');
    frame.set([
      0,
      0,
      2,
      5 + action.data.length,
      3,
      0,
      write.profile,
      write.button,
      0,
      action.type,
      action.data.length,
      ...action.data
    ]);
  } else if (write.operation === 'button-parameters') {
    if (
      !Number.isInteger(write.dpiMax) ||
      write.dpiMax < 50 ||
      write.dpiMax > 30000 ||
      !validCompxClassicParameters(write.dialect, write.actionId, write.values, write.dpiMax) ||
      !Number.isInteger(write.button) ||
      write.button < 1 ||
      write.button > 5
    )
      throw new Error('Invalid CompX classic button parameters.');
    const row = compxClassicParameterRow(write.button, write.actionId, write.values);
    frame.set([
      0,
      0,
      2,
      5 + row.data.length,
      3,
      0,
      write.profile,
      write.button,
      0,
      row.type,
      row.data.length,
      ...row.data
    ]);
  } else if (write.operation === 'button-mapping') {
    if (
      !Number.isInteger(write.button) ||
      write.button < 1 ||
      write.button > 5 ||
      !Number.isInteger(write.action) ||
      write.action < 1 ||
      write.action > 5
    )
      throw new Error('Invalid G-Wolves basic button mapping.');
    frame.set([0, 0, 2, 6, 3, 0, write.profile, write.button, 0, 1, 1, write.action]);
  } else if (write.operation === 'lift-off-debounce') {
    if (!Number.isInteger(write.value) || write.value < 0 || write.value > 20)
      throw new Error('Invalid G-Wolves lift-off debounce.');
    frame.set([0, 0, 2, 2, 0, 27, write.profile, write.value]);
  } else if (write.operation === 'wheel-settings') {
    if (
      !Number.isInteger(write.scanLevel) ||
      write.scanLevel < 0 ||
      write.scanLevel > 3 ||
      !Number.isInteger(write.debounce) ||
      write.debounce < 0 ||
      write.debounce > 240
    )
      throw new Error('Invalid G-Wolves wheel settings.');
    frame.set([0, 0, 2, 3, 0, 28, write.profile, write.scanLevel, write.debounce]);
  } else if (write.operation === 'click-debounce') {
    if (
      !Array.isArray(write.values) ||
      write.values.length !== 4 ||
      Array.from(write.values).some(v => !Number.isInteger(v) || v < 0 || v > 50)
    )
      throw new Error('Invalid G-Wolves click debounce group.');
    frame.set([0, 0, 2, 5, 0, 8, write.profile, ...write.values]);
  } else if (write.operation === 'switch-mode') {
    if (![0, 1].includes(write.left) || ![0, 1].includes(write.right))
      throw new Error('Invalid G-Wolves switch modes.');
    frame.set([0, 0, 2, 3, 3, 3, write.profile, write.left, write.right]);
  } else if (write.operation === 'competitive-mode') {
    if (typeof write.value !== 'boolean') throw new Error('Invalid G-Wolves competitive mode.');
    frame.set([0, 0, 2, 2, 1, 19, write.profile, Number(write.value)]);
  } else if (write.operation === 'hyper-mode' || write.operation === 'tracking-mode') {
    if (typeof write.value !== 'boolean') throw new Error('Invalid CompX performance flag.');
    frame.set([
      0,
      0,
      2,
      2,
      1,
      write.operation === 'hyper-mode' ? 11 : 19,
      write.profile,
      Number(write.value)
    ]);
  } else if (
    write.operation === 'motion-sync' ||
    write.operation === 'angle-snapping' ||
    write.operation === 'ripple-control' ||
    write.operation === 'dpi-xy'
  ) {
    if (typeof write.value !== 'boolean') throw new Error('Invalid CompX boolean setting.');
    frame.set([
      0,
      0,
      2,
      2,
      1,
      write.operation === 'motion-sync'
        ? 9
        : write.operation === 'ripple-control'
          ? 10
          : write.operation === 'dpi-xy'
            ? 13
            : 4,
      write.profile,
      Number(write.value)
    ]);
  } else if (write.operation === 'angle-tuning') {
    if (!Number.isInteger(write.value) || write.value < -30 || write.value > 30)
      throw new Error('Invalid CompX angle.');
    frame.set([0, 0, 2, 2, 1, 20, write.profile, write.value & 255]);
  } else if (write.operation === 'sleep-timeout') {
    // API value is seconds. Disabled sentinels are read-only observations.
    if (
      !Number.isInteger(write.value) ||
      (write.dialect === 'lamzu'
        ? ![10, 30, 60, 300, 600, 1800].includes(write.value)
        : write.dialect === 'gwolves'
          ? write.value < 30 || write.value > 600 || write.value % 5 !== 0
          : write.value !== 65535 && (write.value < 60 || write.value > 1800 || write.value % 60 !== 0))
    )
      throw new Error('Invalid CompX sleep timeout.');
    frame.set([0, 0, 2, 3, 0, 7, write.profile, write.value >> 8, write.value & 255]);
  } else throw new Error('Unknown CompX write command.');
  return frame;
}

export function decodeCompxWriteReply(view: DataView, write: CompxWrite): CompxReply {
  // Validate the requested semantic write, but do not correlate fields in the
  // response: the official SDK treats setter replies as status-only ACKs.
  encodeCompxWrite(write);
  if (!(view instanceof DataView) || view.byteLength !== 64)
    throw new Error('CompX write reply must be exactly 64 bytes.');
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (bytes[0] === 0xa0) return { status: 'pending', payload: new Uint8Array() };
  if (bytes[0] !== 0xa1) throw new Error(`Unverified CompX write status 0x${bytes[0].toString(16)}.`);
  // Header and payload bytes are opaque. Success is established only by the
  // session's independent full GET snapshot and receiver identity checks.
  return { status: 'ready', payload: new Uint8Array() };
}

export function decodeCompxMouseIdentity(payload: Uint8Array): { vendorId: number; productId: number } {
  if (payload.length !== 6) throw new Error('Invalid CompX receiver mouse-identity length.');
  return { vendorId: (payload[2] << 8) | payload[3], productId: (payload[4] << 8) | payload[5] };
}

export interface CompxAdvancedSettings {
  lodCode: number;
  lodMode?: number;
  sensorModel?: number;
  rippleControl?: number;
  dpiXy?: number;
  hyperMode?: number;
  trackingMode?: number;
  lighting?: CompxLighting;
  switchMode?: number[];
  competitiveMode?: number;
  liftOffDebounce?: number;
  wheelSettings?: number[];
  dpiColors?: CompxRgb[];
  buttonAssignments?: CompxButtonAssignment[];
  debounce: number;
  debounceTrailing?: number[];
  motionSync: boolean | number;
  angleSnapping: boolean | number;
  angleTuning: number;
  sleepSeconds: number;
}

export function decodeCompxSetting(
  payload: Uint8Array,
  profile: number,
  operation: CompxAdvancedRead,
  dialect: 'lamzu' | 'wlmouse' | 'gwolves'
): number | boolean | number[] | CompxRgb[] | CompxLightingEffect | { code: number; mode?: number } {
  if (
    dialect === 'gwolves' &&
    ['ripple-control', 'dpi-xy', 'hyper-mode', 'tracking-mode'].includes(operation)
  )
    throw new Error('G-Wolves ripple control is not established.');
  if (operation === 'sensor-model') {
    if (payload.length !== 1) throw new Error('Invalid CompX sensor response.');
    return payload[0];
  }
  if (
    [
      'switch-mode',
      'competitive-mode',
      'lift-off-debounce',
      'wheel-settings',
      'dpi-lighting',
      'light-brightness'
    ].includes(operation) &&
    dialect !== 'gwolves'
  )
    throw new Error('Unsupported G-Wolves-only setting.');
  const length =
    operation === 'dpi-lighting'
      ? 26
      : operation === 'light-brightness'
        ? 3
        : operation === 'dpi-colors'
          ? dialect === 'gwolves'
            ? 22
            : 19
          : operation === 'switch-mode' || operation === 'wheel-settings'
            ? 3
            : operation === 'debounce' && dialect === 'gwolves'
              ? 5
              : operation === 'sleep-timeout' || (operation === 'lod' && dialect === 'wlmouse')
                ? 3
                : 2;
  if (payload.length !== length || payload[0] !== profile)
    throw new Error('Invalid CompX setting length or profile.');
  if (operation === 'dpi-lighting')
    return {
      selector: payload[1],
      effect: payload[2],
      mode: payload[3],
      speed: payload[4],
      colors: Array.from({ length: 7 }, (_, index) => ({
        r: payload[5 + index * 3],
        g: payload[6 + index * 3],
        b: payload[7 + index * 3]
      }))
    };
  if (operation === 'light-brightness') return [...payload.slice(1)];
  if (operation === 'switch-mode' || operation === 'wheel-settings') return [...payload.slice(1)];
  if (operation === 'dpi-colors')
    return Array.from({ length: dialect === 'gwolves' ? 7 : 6 }, (_, index) => ({
      r: payload[1 + index * 3],
      g: payload[2 + index * 3],
      b: payload[3 + index * 3]
    }));
  if (operation === 'lod')
    return { code: payload[1], ...(dialect === 'wlmouse' ? { mode: payload[2] } : {}) };
  if (operation === 'debounce' && dialect === 'gwolves') return [...payload.slice(1)];
  if (operation === 'motion-sync' || operation === 'angle-snapping') {
    if (dialect === 'gwolves' && payload[1] > 1) return payload[1];
    if (payload[1] > 1) throw new Error('Invalid CompX boolean response.');
    return payload[1] === 1;
  }
  if (operation === 'sleep-timeout') return (payload[1] << 8) | payload[2];
  if (operation === 'angle-tuning') return payload[1] < 128 ? payload[1] : payload[1] - 256;
  return payload[1];
}

export function encodeCompxLod(value: number): number {
  if (value === 0.7) return 0x87;
  if (value === 1 || value === 2) return value;
  throw new Error('Invalid classic CompX LOD.');
}

export function compxLodValue(code: number): number | undefined {
  return code === 0x87 ? 0.7 : code === 1 || code === 2 ? code : undefined;
}

export interface CompxRgb {
  r: number;
  g: number;
  b: number;
}
export interface CompxButtonAssignment {
  id: number;
  type: number;
  data: number[];
}
export function validCompxRgb(color: CompxRgb): boolean {
  return (
    !!color &&
    [color.r, color.g, color.b].every(value => Number.isInteger(value) && value >= 0 && value <= 255)
  );
}
export function decodeCompxButton(
  payload: Uint8Array,
  profile: number,
  button: number
): CompxButtonAssignment {
  // Each reviewed classic/GW SDK requests ten parameter bytes. Keep unknown types and
  // complete declared parameters; transport padding is outside that value.
  if (
    payload.length !== 15 ||
    payload[0] !== profile ||
    payload[1] !== button ||
    payload[2] !== 0 ||
    payload[4] > 10
  )
    throw new Error('Invalid CompX button response.');
  return { id: button, type: payload[3], data: [...payload.slice(5, 5 + payload[4])] };
}

export interface CompxLightingEffect {
  selector: number;
  effect: number;
  mode: number;
  speed: number;
  colors: CompxRgb[];
}
export interface CompxLighting extends CompxLightingEffect {
  brightnessSelector: number;
  brightness: number;
}

// Fixed actions rendered by GW_056's $e dispatcher and the corresponding
// exported enums. Parameterized keyboard bindings use their own typed setter;
// profile switching and macro references are outside this fixed vocabulary.
export const GWOLVES_BUTTON_ACTIONS: readonly {
  id: string;
  label: { zh: string; en: string };
  category: 'mouse' | 'dpi' | 'sensor' | 'media';
  type: number;
  data: readonly number[];
}[] = [
  { id: 'mouse.left', label: { zh: '左键', en: 'Left click' }, category: 'mouse', type: 1, data: [1] },
  { id: 'mouse.right', label: { zh: '右键', en: 'Right click' }, category: 'mouse', type: 1, data: [2] },
  { id: 'mouse.middle', label: { zh: '中键', en: 'Middle click' }, category: 'mouse', type: 1, data: [3] },
  { id: 'mouse.back', label: { zh: '后退', en: 'Back' }, category: 'mouse', type: 1, data: [4] },
  { id: 'mouse.forward', label: { zh: '前进', en: 'Forward' }, category: 'mouse', type: 1, data: [5] },
  { id: 'mouse.disabled', label: { zh: '禁用', en: 'Disabled' }, category: 'mouse', type: 0, data: [] },
  {
    id: 'mouse.scroll-up',
    label: { zh: '向上滚动', en: 'Scroll up' },
    category: 'mouse',
    type: 1,
    data: [16]
  },
  {
    id: 'mouse.scroll-down',
    label: { zh: '向下滚动', en: 'Scroll down' },
    category: 'mouse',
    type: 1,
    data: [17]
  },
  {
    id: 'mouse.double-click',
    label: { zh: '左键双击', en: 'Left double-click' },
    category: 'mouse',
    type: 2,
    data: [1, 1, 2, 0, 100]
  },
  {
    id: 'dpi.cycle',
    label: { zh: '循环 DPI 档', en: 'Cycle DPI stage' },
    category: 'dpi',
    type: 7,
    data: [6]
  },
  { id: 'dpi.up', label: { zh: '提高 DPI 档', en: 'Next DPI stage' }, category: 'dpi', type: 7, data: [1] },
  {
    id: 'dpi.down',
    label: { zh: '降低 DPI 档', en: 'Previous DPI stage' },
    category: 'dpi',
    type: 7,
    data: [2]
  },
  {
    id: 'polling.cycle',
    label: { zh: '循环轮询率', en: 'Cycle polling rate' },
    category: 'sensor',
    type: 13,
    data: [3]
  },
  {
    id: 'polling.up',
    label: { zh: '提高轮询率', en: 'Increase polling rate' },
    category: 'sensor',
    type: 13,
    data: [1]
  },
  {
    id: 'polling.down',
    label: { zh: '降低轮询率', en: 'Decrease polling rate' },
    category: 'sensor',
    type: 13,
    data: [2]
  },
  { id: 'lod.cycle', label: { zh: '循环 LOD', en: 'Cycle LOD' }, category: 'sensor', type: 14, data: [3] },
  {
    id: 'media.player',
    label: { zh: '媒体播放器', en: 'Media player' },
    category: 'media',
    type: 5,
    data: [1, 131]
  },
  {
    id: 'media.play-pause',
    label: { zh: '播放 / 暂停', en: 'Play / pause' },
    category: 'media',
    type: 5,
    data: [0, 205]
  },
  { id: 'media.next', label: { zh: '下一首', en: 'Next track' }, category: 'media', type: 5, data: [0, 181] },
  {
    id: 'media.previous',
    label: { zh: '上一首', en: 'Previous track' },
    category: 'media',
    type: 5,
    data: [0, 182]
  },
  {
    id: 'media.volume-up',
    label: { zh: '提高音量', en: 'Volume up' },
    category: 'media',
    type: 5,
    data: [0, 233]
  },
  {
    id: 'media.volume-down',
    label: { zh: '降低音量', en: 'Volume down' },
    category: 'media',
    type: 5,
    data: [0, 234]
  },
  { id: 'media.mute', label: { zh: '静音', en: 'Mute' }, category: 'media', type: 5, data: [0, 226] },
  {
    id: 'media.stop',
    label: { zh: '停止播放', en: 'Stop playback' },
    category: 'media',
    type: 5,
    data: [0, 183]
  },
  {
    id: 'media.calculator',
    label: { zh: '计算器', en: 'Calculator' },
    category: 'media',
    type: 5,
    data: [1, 146]
  },
  {
    id: 'media.computer',
    label: { zh: '我的电脑', en: 'My computer' },
    category: 'media',
    type: 5,
    data: [1, 148]
  },
  {
    id: 'media.home',
    label: { zh: '浏览器主页', en: 'Browser home' },
    category: 'media',
    type: 5,
    data: [2, 35]
  },
  {
    id: 'media.refresh',
    label: { zh: '浏览器刷新', en: 'Browser refresh' },
    category: 'media',
    type: 5,
    data: [2, 39]
  },
  { id: 'media.mail', label: { zh: '邮件', en: 'Mail' }, category: 'media', type: 5, data: [1, 138] },
  {
    id: 'media.explorer',
    label: { zh: '文件浏览器', en: 'File explorer' },
    category: 'media',
    type: 5,
    data: [1, 150]
  },
  {
    id: 'media.brightness-up',
    label: { zh: '提高屏幕亮度', en: 'Display brightness up' },
    category: 'media',
    type: 5,
    data: [0, 111]
  },
  {
    id: 'media.brightness-down',
    label: { zh: '降低屏幕亮度', en: 'Display brightness down' },
    category: 'media',
    type: 5,
    data: [0, 112]
  }
];
export function compxButtonActionId(row: CompxButtonAssignment): string | undefined {
  if (compxKeyboardBinding(row)) return 'keyboard.combo';
  return GWOLVES_BUTTON_ACTIONS.find(
    action =>
      action.type === row.type &&
      action.data.length === row.data.length &&
      action.data.every((value, index) => value === row.data[index])
  )?.id;
}

// GW_056 Ufe keyboard map, used by the actual type-4 button dispatcher.
export const GWOLVES_KEYBOARD_USAGES: readonly { usage: number; label: { zh: string; en: string } }[] = [
  { usage: 99, label: { zh: 'Pad .', en: 'Pad .' } },
  { usage: 41, label: { zh: 'Esc', en: 'Esc' } },
  { usage: 58, label: { zh: 'F1', en: 'F1' } },
  { usage: 59, label: { zh: 'F2', en: 'F2' } },
  { usage: 60, label: { zh: 'F3', en: 'F3' } },
  { usage: 61, label: { zh: 'F4', en: 'F4' } },
  { usage: 62, label: { zh: 'F5', en: 'F5' } },
  { usage: 63, label: { zh: 'F6', en: 'F6' } },
  { usage: 64, label: { zh: 'F7', en: 'F7' } },
  { usage: 65, label: { zh: 'F8', en: 'F8' } },
  { usage: 66, label: { zh: 'F9', en: 'F9' } },
  { usage: 67, label: { zh: 'F10', en: 'F10' } },
  { usage: 68, label: { zh: 'F11', en: 'F11' } },
  { usage: 69, label: { zh: 'F12', en: 'F12' } },
  { usage: 70, label: { zh: 'Print', en: 'Print' } },
  { usage: 71, label: { zh: 'Scroll', en: 'Scroll' } },
  { usage: 72, label: { zh: 'Pause', en: 'Pause' } },
  { usage: 53, label: { zh: '`', en: '`' } },
  { usage: 30, label: { zh: '1', en: '1' } },
  { usage: 31, label: { zh: '2', en: '2' } },
  { usage: 32, label: { zh: '3', en: '3' } },
  { usage: 33, label: { zh: '4', en: '4' } },
  { usage: 34, label: { zh: '5', en: '5' } },
  { usage: 35, label: { zh: '6', en: '6' } },
  { usage: 36, label: { zh: '7', en: '7' } },
  { usage: 37, label: { zh: '8', en: '8' } },
  { usage: 38, label: { zh: '9', en: '9' } },
  { usage: 39, label: { zh: '0', en: '0' } },
  { usage: 45, label: { zh: '-', en: '-' } },
  { usage: 46, label: { zh: '=', en: '=' } },
  { usage: 42, label: { zh: 'BackSpace', en: 'BackSpace' } },
  { usage: 73, label: { zh: 'Insert', en: 'Insert' } },
  { usage: 74, label: { zh: 'Home', en: 'Home' } },
  { usage: 75, label: { zh: 'Page Up', en: 'Page Up' } },
  { usage: 83, label: { zh: 'Num Lock', en: 'Num Lock' } },
  { usage: 84, label: { zh: 'Pad /', en: 'Pad /' } },
  { usage: 85, label: { zh: 'Pad *', en: 'Pad *' } },
  { usage: 86, label: { zh: 'Pad -', en: 'Pad -' } },
  { usage: 43, label: { zh: 'Tab', en: 'Tab' } },
  { usage: 20, label: { zh: 'Q', en: 'Q' } },
  { usage: 26, label: { zh: 'W', en: 'W' } },
  { usage: 8, label: { zh: 'E', en: 'E' } },
  { usage: 21, label: { zh: 'R', en: 'R' } },
  { usage: 23, label: { zh: 'T', en: 'T' } },
  { usage: 28, label: { zh: 'Y', en: 'Y' } },
  { usage: 24, label: { zh: 'U', en: 'U' } },
  { usage: 12, label: { zh: 'I', en: 'I' } },
  { usage: 18, label: { zh: 'O', en: 'O' } },
  { usage: 19, label: { zh: 'P', en: 'P' } },
  { usage: 47, label: { zh: '[', en: '[' } },
  { usage: 48, label: { zh: ']', en: ']' } },
  { usage: 49, label: { zh: '\\', en: '\\' } },
  { usage: 76, label: { zh: 'Delete', en: 'Delete' } },
  { usage: 77, label: { zh: 'End', en: 'End' } },
  { usage: 78, label: { zh: 'Page Down', en: 'Page Down' } },
  { usage: 95, label: { zh: 'Pad 7', en: 'Pad 7' } },
  { usage: 96, label: { zh: 'Pad 8', en: 'Pad 8' } },
  { usage: 97, label: { zh: 'Pad 9', en: 'Pad 9' } },
  { usage: 87, label: { zh: 'Pad +', en: 'Pad +' } },
  { usage: 57, label: { zh: 'Caps', en: 'Caps' } },
  { usage: 4, label: { zh: 'A', en: 'A' } },
  { usage: 22, label: { zh: 'S', en: 'S' } },
  { usage: 7, label: { zh: 'D', en: 'D' } },
  { usage: 9, label: { zh: 'F', en: 'F' } },
  { usage: 10, label: { zh: 'G', en: 'G' } },
  { usage: 11, label: { zh: 'H', en: 'H' } },
  { usage: 13, label: { zh: 'J', en: 'J' } },
  { usage: 14, label: { zh: 'K', en: 'K' } },
  { usage: 15, label: { zh: 'L', en: 'L' } },
  { usage: 51, label: { zh: ';', en: ';' } },
  { usage: 52, label: { zh: "'", en: "'" } },
  { usage: 40, label: { zh: 'Enter', en: 'Enter' } },
  { usage: 92, label: { zh: 'Pad 4', en: 'Pad 4' } },
  { usage: 93, label: { zh: 'Pad 5', en: 'Pad 5' } },
  { usage: 94, label: { zh: 'Pad 6', en: 'Pad 6' } },
  { usage: 225, label: { zh: 'LShift', en: 'LShift' } },
  { usage: 29, label: { zh: 'Z', en: 'Z' } },
  { usage: 27, label: { zh: 'X', en: 'X' } },
  { usage: 6, label: { zh: 'C', en: 'C' } },
  { usage: 25, label: { zh: 'V', en: 'V' } },
  { usage: 5, label: { zh: 'B', en: 'B' } },
  { usage: 17, label: { zh: 'N', en: 'N' } },
  { usage: 16, label: { zh: 'M', en: 'M' } },
  { usage: 54, label: { zh: ',', en: ',' } },
  { usage: 55, label: { zh: '.', en: '.' } },
  { usage: 56, label: { zh: '/', en: '/' } },
  { usage: 229, label: { zh: 'RShift', en: 'RShift' } },
  { usage: 82, label: { zh: 'Up', en: 'Up' } },
  { usage: 89, label: { zh: 'Pad 1', en: 'Pad 1' } },
  { usage: 90, label: { zh: 'Pad 2', en: 'Pad 2' } },
  { usage: 91, label: { zh: 'Pad 3', en: 'Pad 3' } },
  { usage: 88, label: { zh: 'Pad Enter', en: 'Pad Enter' } },
  { usage: 224, label: { zh: 'LCtrl', en: 'LCtrl' } },
  { usage: 226, label: { zh: 'LAlt', en: 'LAlt' } },
  { usage: 44, label: { zh: 'Space', en: 'Space' } },
  { usage: 230, label: { zh: 'RAlt', en: 'RAlt' } },
  { usage: 228, label: { zh: 'RCtrl', en: 'RCtrl' } },
  { usage: 80, label: { zh: 'Left', en: 'Left' } },
  { usage: 81, label: { zh: 'Down', en: 'Down' } },
  { usage: 79, label: { zh: 'Right', en: 'Right' } },
  { usage: 98, label: { zh: 'Pad 0', en: 'Pad 0' } }
];
const GWOLVES_KEYBOARD_USAGE_SET = new Set(GWOLVES_KEYBOARD_USAGES.map(key => key.usage));
export function validGwolvesKeyboardBinding(binding: DeviceKeyboardBinding): boolean {
  return (
    !!binding &&
    typeof binding === 'object' &&
    !Array.isArray(binding) &&
    Object.keys(binding).length === 2 &&
    Object.hasOwn(binding, 'usage') &&
    Object.hasOwn(binding, 'modifiers') &&
    Number.isInteger(binding.usage) &&
    GWOLVES_KEYBOARD_USAGE_SET.has(binding.usage) &&
    Number.isInteger(binding.modifiers) &&
    binding.modifiers >= 0 &&
    binding.modifiers <= 15
  );
}
export function compxKeyboardBinding(row: CompxButtonAssignment): DeviceKeyboardBinding | undefined {
  if (row.type !== 4 || row.data.length !== 2) return undefined;
  const binding = { modifiers: row.data[0], usage: row.data[1] };
  return validGwolvesKeyboardBinding(binding) ? binding : undefined;
}

// Exact GW_056 mouse firmware 0.0.9.4. Native allocation/delete only safely
// manage one 4096-byte block; the stored ID/length header occupies six bytes.
// See research/protocol-extraction/gwolves/gw056-macro-firmware-0904.json.
export const GWOLVES_MACRO_MAX_BYTES = 4090;
export const GWOLVES_MACRO_MAX_EVENTS = 2045;
export const GWOLVES_MACRO_BUTTON_IDS = [16, 17, 1, 2, 3, 4, 5] as const;
export const GWOLVES_MACRO_MODIFIERS = [1, 2, 4, 8, 16, 32, 64, 128] as const;
export type GwolvesMacroEvent = DeviceMacroEvent;
export type GwolvesMacroBinding = DeviceMacroBinding;
export interface GwolvesStoredBinding {
  id: number;
  mode: 0 | 1;
  type: number;
  data: number[];
}
export type GwolvesMacroOperation =
  | { operation: 'capacity' | 'count' }
  | { operation: 'list'; skip: number }
  | { operation: 'size' | 'delete'; slot: number }
  | { operation: 'allocate'; slot: number; size: number }
  | { operation: 'chunk-read'; slot: number; offset: number; count: number }
  | { operation: 'chunk-write'; slot: number; offset: number; data: readonly number[] }
  | { operation: 'binding-read'; button: number; mode: 0 | 1 }
  | { operation: 'binding-write'; binding: GwolvesStoredBinding };
const macroInteger = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;
const macroUsage = (usage: number) => GWOLVES_KEYBOARD_USAGES.some(row => row.usage === usage && usage < 224);

export function encodeGwolvesMacroEvents(events: readonly GwolvesMacroEvent[]): number[] {
  if (!Array.isArray(events) || events.length < 1 || events.length > GWOLVES_MACRO_MAX_EVENTS)
    throw new Error('A macro needs 1–2045 events.');
  const bytes: number[] = [];
  for (const event of Array.from(events)) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error('Invalid macro event.');
    const exact = (fields: string[]) =>
      Object.keys(event).length === fields.length && fields.every(key => Object.hasOwn(event, key));
    if (event.type === 'key' || event.type === 'modifier') {
      const key = event.type === 'key' ? event.usage : event.mask;
      if (
        !exact(['type', event.type === 'key' ? 'usage' : 'mask', 'pressed']) ||
        typeof event.pressed !== 'boolean' ||
        (event.type === 'key' ? !macroUsage(key) : !GWOLVES_MACRO_MODIFIERS.includes(key as 1))
      )
        throw new Error('Invalid macro key event.');
      bytes.push(event.type === 'key' ? (event.pressed ? 2 : 3) : event.pressed ? 9 : 10, key);
    } else if (event.type === 'mouse') {
      if (!exact(['type', 'buttons']) || ![0, 1, 2, 4, 8, 16].includes(event.buttons))
        throw new Error('Invalid macro mouse event.');
      bytes.push(1, event.buttons);
    } else if (event.type === 'wheel') {
      if (!exact(['type', 'delta']) || ![1, -1].includes(event.delta))
        throw new Error('Invalid macro wheel direction.');
      bytes.push(16, event.delta === 1 ? 1 : 255);
    } else if (event.type === 'delay') {
      if (!exact(['type', 'milliseconds']) || !macroInteger(event.milliseconds, 0, 0xffffffff))
        throw new Error('Invalid macro delay.');
      const count =
        event.milliseconds <= 255
          ? 1
          : event.milliseconds <= 65535
            ? 2
            : event.milliseconds <= 0xffffff
              ? 3
              : 4;
      bytes.push(
        31 + count,
        ...Array.from(
          { length: count },
          (_, index) => Math.floor(event.milliseconds / 256 ** (count - index - 1)) % 256
        )
      );
    } else throw new Error('Unknown macro event.');
    if (bytes.length > GWOLVES_MACRO_MAX_BYTES)
      throw new Error('Macro exceeds the reviewed 4090-byte limit.');
  }
  return bytes;
}
export function decodeGwolvesMacroEvents(bytes: readonly number[]): GwolvesMacroEvent[] | undefined {
  try {
    if (!Array.isArray(bytes) || bytes.some(byte => !macroInteger(byte, 0, 255))) return undefined;
    const events: GwolvesMacroEvent[] = [];
    for (let i = 0; i < bytes.length;) {
      const tag = bytes[i++],
        value = bytes[i++];
      if (value === undefined) return undefined;
      if (tag === 2 || tag === 3) events.push({ type: 'key', usage: value, pressed: tag === 2 });
      else if (tag === 9 || tag === 10) events.push({ type: 'modifier', mask: value, pressed: tag === 9 });
      else if (tag === 1) events.push({ type: 'mouse', buttons: value });
      else if (tag === 16) {
        if (![1, 255].includes(value)) return undefined;
        events.push({ type: 'wheel', delta: value === 1 ? 1 : -1 });
      } else if (tag >= 32 && tag <= 35) {
        let milliseconds = value;
        for (let n = 0; n < tag - 32; n++) {
          if (bytes[i] === undefined) return undefined;
          milliseconds = milliseconds * 256 + bytes[i++];
        }
        events.push({ type: 'delay', milliseconds });
      } else return undefined;
    }
    // Nonminimal but valid delay encodings may be read and edited. Validation
    // checks the semantic event sequence, not a forced byte normalization.
    encodeGwolvesMacroEvents(events);
    return events;
  } catch {
    return undefined;
  }
}
export function validGwolvesMacroBinding(binding: GwolvesMacroBinding): boolean {
  return (
    !!binding &&
    typeof binding === 'object' &&
    !Array.isArray(binding) &&
    Object.keys(binding).length === 3 &&
    ['slot', 'mode', 'repeat'].every(key => Object.hasOwn(binding, key)) &&
    macroInteger(binding.slot, 1, 3) &&
    ['repeat', 'hold', 'toggle'].includes(binding.mode) &&
    macroInteger(binding.repeat, 1, 255) &&
    (binding.mode === 'repeat' || binding.repeat === 1)
  );
}
export function gwolvesMacroBinding(row: { type: number; data: number[] }): GwolvesMacroBinding | undefined {
  if (![16, 17, 18].includes(row.type) || row.data.length !== (row.type === 16 ? 3 : 2)) return undefined;
  const binding: GwolvesMacroBinding = {
    slot: row.data[0] * 256 + row.data[1],
    mode: row.type === 16 ? 'repeat' : row.type === 17 ? 'hold' : 'toggle',
    repeat: row.type === 16 ? row.data[2] : 1
  };
  return validGwolvesMacroBinding(binding) ? binding : undefined;
}
export function gwolvesMacroBindingRow(
  button: number,
  mode: 0 | 1,
  binding: GwolvesMacroBinding
): GwolvesStoredBinding {
  if (!validGwolvesMacroBinding(binding)) throw new Error('Invalid macro binding.');
  return {
    id: button,
    mode,
    type: binding.mode === 'repeat' ? 16 : binding.mode === 'hold' ? 17 : 18,
    data: [0, binding.slot, ...(binding.mode === 'repeat' ? [binding.repeat] : [])]
  };
}
export function encodeGwolvesMacroOperation(operation: GwolvesMacroOperation): Uint8Array<ArrayBuffer> {
  const q = new Uint8Array(64),
    view = new DataView(q.buffer);
  q.set([0, 0, 2, 0, 4, 0]);
  const slot = 'slot' in operation ? operation.slot : undefined;
  if (
    ['size', 'delete', 'allocate', 'chunk-read', 'chunk-write'].includes(operation.operation) &&
    slot === undefined
  )
    throw new Error('Invalid G-Wolves macro slot.');
  if (
    slot !== undefined &&
    !macroInteger(slot, 1, operation.operation === 'size' || operation.operation === 'chunk-read' ? 65534 : 3)
  )
    throw new Error('Invalid G-Wolves macro slot.');
  if (slot !== undefined) view.setUint16(6, slot);
  if (operation.operation === 'capacity') q.set([14, 4, 128], 3);
  else if (operation.operation === 'count') q.set([2, 4, 132], 3);
  else if (operation.operation === 'list') {
    if (!macroInteger(operation.skip, 0, 30)) throw new Error('Invalid macro directory offset.');
    q.set([4, 4, 133], 3);
    q[9] = operation.skip;
  } else if (operation.operation === 'size') q.set([6, 4, 129], 3);
  else if (operation.operation === 'delete') q.set([2, 4, 2], 3);
  else if (operation.operation === 'allocate') {
    if (!macroInteger(operation.size, 1, GWOLVES_MACRO_MAX_BYTES))
      throw new Error('Invalid macro allocation size.');
    q.set([6, 4, 1], 3);
    view.setUint32(8, operation.size);
  } else if (operation.operation === 'chunk-read' || operation.operation === 'chunk-write') {
    const count = operation.operation === 'chunk-read' ? operation.count : operation.data.length;
    if (
      !macroInteger(operation.offset, 0, GWOLVES_MACRO_MAX_BYTES - 1) ||
      !macroInteger(count, 1, operation.operation === 'chunk-read' ? 50 : 51) ||
      operation.offset + count > GWOLVES_MACRO_MAX_BYTES ||
      (operation.operation === 'chunk-write' &&
        (!Array.isArray(operation.data) ||
          Array.from(operation.data).some(byte => !macroInteger(byte, 0, 255))))
    )
      throw new Error('Invalid macro chunk bounds.');
    q.set([7 + count, 4, operation.operation === 'chunk-read' ? 131 : 3], 3);
    view.setUint32(8, operation.offset);
    q[12] = count;
    if (operation.operation === 'chunk-write') q.set(operation.data, 13);
  } else if (operation.operation === 'binding-read' || operation.operation === 'binding-write') {
    const button = operation.operation === 'binding-read' ? operation.button : operation.binding.id,
      mode = operation.operation === 'binding-read' ? operation.mode : operation.binding.mode;
    if (!GWOLVES_MACRO_BUTTON_IDS.includes(button as 1) || ![0, 1].includes(mode))
      throw new Error('Invalid native macro-reference location.');
    q.set([15, 3, 128, 1, button, mode, 255, 10], 3);
    if (operation.operation === 'binding-write') {
      const row = operation.binding;
      // Only explicit macro bindings and factory repairs are writable. No raw
      // arbitrary binding transport is exported by the session API.
      const factory = row.type === 1 && row.data.length === 1 && row.data[0] === button;
      if (!factory && !gwolvesMacroBinding(row)) throw new Error('Invalid native macro-reference write.');
      q[3] = 5 + row.data.length;
      q[5] = 0;
      q[9] = row.type;
      q[10] = row.data.length;
      q.set(row.data, 11);
    }
  } else throw new Error('Unknown G-Wolves macro operation.');
  return q;
}
export function decodeGwolvesMacroReply(
  view: DataView,
  operation: GwolvesMacroOperation
): { pending: boolean; payload: number[] } {
  const q = encodeGwolvesMacroOperation(operation);
  if (!(view instanceof DataView) || view.byteLength !== 64)
    throw new Error('G-Wolves macro reply must be exactly 64 bytes.');
  const data = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (data[1] !== 0 || data[2] !== 2 || data[4] !== q[4] || data[5] !== q[5] || data[3] > 58)
    throw new Error('G-Wolves macro reply identity mismatch.');
  if (data[0] === 0xa0) return { pending: true, payload: [] };
  if (data[0] !== 0xa1) throw new Error('G-Wolves macro command failed; reconnect and inspect the device.');
  let length = q[3],
    echoEnd = 6;
  const echoStart = 6;
  if (operation.operation === 'capacity') {
    length = 14;
    if (data.slice(14, 20).some(Boolean)) throw new Error('Invalid macro capacity trailer.');
  } else if (operation.operation === 'count') length = 2;
  else if (operation.operation === 'list') {
    const count = data[6] * 256 + data[7];
    if (count > 26 || data[8] !== 0 || data[9] !== operation.skip)
      throw new Error('Invalid macro directory reply.');
    length = 4 + count * 2;
  } else if (operation.operation === 'size') echoEnd = 8;
  else if (operation.operation === 'chunk-read') echoEnd = 13;
  else if (operation.operation === 'binding-read') echoEnd = 9;
  else {
    echoEnd = 6 + length;
  }
  if (
    data[3] !== length ||
    data.slice(echoStart, echoEnd).some((byte, index) => byte !== q[echoStart + index])
  )
    throw new Error('G-Wolves macro reply length or request echo mismatch.');
  if (operation.operation === 'binding-read') {
    const count = data[10];
    if (count > 5) throw new Error('Unreviewed native button binding length.');
  }
  return { pending: false, payload: [...data.slice(6, 6 + length)] };
}
