/** A complete device setting: adapters own the identifiers, field order and protocol encoding. */
export interface DeviceSettingGroup {
  id: string;
  label: { zh: string; en: string };
  /** A profile selector belongs to the device, not the selected profile. */
  draftScope?: 'device';
  /** Explain a source-defined dependency or how to make an unavailable choice available. */
  description?: { zh: string; en: string };
  section: 'performance' | 'buttons' | 'power' | 'lighting';
  /** This group renders the sleep control in its native units. */
  replaces?: 'sleepTimeout';
  /** Named vendor presets populate a complete draft; applying remains explicit. */
  presets?: { id: string; label: { zh: string; en: string }; values: Record<string, number> }[];
  /** These three byte-valued fields form one color; all fields still apply together. */
  color?: { r: string; g: string; b: string };
  fields: {
    key: string;
    label: { zh: string; en: string };
    kind: 'number' | 'boolean';
    /** Boolean fields use the protocol-independent values 0 and 1. */
    current: number;
    min?: number;
    max?: number;
    step?: number;
    unit?: 'ms' | 's' | 'mm' | 'DPI';
    /** May restrict numeric booleans to their currently permitted 0/1 values. */
    options?: number[];
    optionLabels?: Record<number, { zh: string; en: string }>;
  }[];
}

export interface DeviceDpiTable {
  min: number;
  max: number;
  step: number;
  /** Strictly ascending allowed DPI values; when present, replaces the uniform step grid. */
  values?: number[];
  minStages: number;
  maxStages: number;
  axes: 'independent' | 'linked';
  /** This setting group can remove/change the table editor; lock it while a table draft is unsaved. */
  modeGroupId?: string;
}

/** A single keyboard usage with the modifier bits explicitly advertised by an adapter. */
export interface DeviceKeyboardBinding {
  usage: number;
  modifiers: number;
}

/** Parameters for a named button action; current values belong to each button record. */
export interface DeviceButtonParameters {
  actionId: string;
  fields: Omit<DeviceSettingGroup['fields'][number], 'current'>[];
}

export type DeviceMacroEvent =
  | { type: 'key'; usage: number; pressed: boolean }
  | { type: 'modifier'; mask: number; pressed: boolean }
  | { type: 'mouse'; buttons: number }
  | { type: 'wheel'; delta: -1 | 1 }
  | { type: 'delay'; milliseconds: number };

export interface DeviceMacroBinding {
  slot: number;
  mode: 'repeat' | 'hold' | 'toggle';
  /** Non-repeat modes use 1; the count belongs to the binding, not the stored sequence. */
  repeat: number;
}

export interface DeviceMacroStore {
  slots: {
    id: number;
    /** An empty array means a confirmed empty slot; absent means undecoded contents. */
    events?: DeviceMacroEvent[];
    byteLength: number;
    editable: boolean;
    /** False when deletion would require an unverified binding change. Defaults to editable. */
    deletable?: boolean;
    /** Number of device binding records affected by deletion, including hidden layers. */
    references?: number;
  }[];
  /** Bounds of the currently supported edit path; not a claim about total device storage. */
  maxBytes: number;
  maxEvents: number;
  keyboardUsages: { usage: number; label: { zh: string; en: string } }[];
  modifierMasks: number[];
  mouseButtons: number[];
  delay: { min: number; max: number };
  repeat: { min: number; max: number };
  /** Variable-length encodings use byte costs; native layouts use their encoder. */
  storageCost?: { key: number; modifier: number; mouse: number; wheel: number; delay: { max: number; bytes: number }[] };
  /** Native events with embedded timing use explicit action/delay pairs in the editor. */
  storageLayout?: { kind:'eeprom16'; wheel:'none'|'paired'; minDelayMs:0|1 } | { kind:'ninjutso' } | { kind:'darmoshark' };
  /** Included only when independently read from the device. */
  capacity?: { totalBytes: number; freeBytes: number };
}
