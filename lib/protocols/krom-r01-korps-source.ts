export const KORPS_SOURCE_LIMITS = Object.freeze({
  kind: 'source-ui-inspection',
  sourceFile: 'Setup.ini',
  sourceSha256: 'f79033beb4a152e90806eb34a3c6dd5bd892c759b8b928a7505dd0e43c4ae35b',
  sourceHashVerifiedByParser: false,
  frozenApplicationProductId: 0x00611210,
  usbVendorId: null,
  usbProductId: null,
  wireEncoding: 'unknown',
  independentStateReadback: 'unproven',
  freshness: 'unproven',
  cacheExclusion: 'unproven',
  persistence: 'unproven',
  hardware: 'unverified',
  writeBaselineEligible: false,
  productionRegistered: false,
} as const);

export interface KorpsSourceRecord {
  readonly line: number;
  readonly section: string | null;
  readonly key: string | null;
  readonly value: string | null;
  readonly raw: string;
}

export interface KorpsSourceRectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly sourceLine: number;
}

export interface KorpsSourceInspection {
  readonly kind: 'korps-source-ui-inspection';
  readonly raw: string;
  readonly records: readonly KorpsSourceRecord[];
  readonly applicationProductId: number;
  readonly matchesFrozenApplicationProductId: boolean;
  readonly sensitivity: {
    readonly declaredVisible: boolean;
    readonly xSlider: KorpsSourceRectangle;
    readonly ySlider: KorpsSourceRectangle;
    readonly xySync: KorpsSourceRectangle;
  };
  readonly lighting: {
    readonly declaredVisible: boolean;
    readonly on: KorpsSourceRectangle;
    readonly off: KorpsSourceRectangle;
  };
  readonly qualification: typeof KORPS_SOURCE_LIMITS;
}

export class KorpsSourceError extends Error {
  constructor(
    readonly code: 'input' | 'missing' | 'duplicate' | 'format' | 'range',
    message: string,
    readonly sourceLine?: number,
  ) {
    super(message);
    this.name = 'KorpsSourceError';
  }
}

// Input is losslessly decoded source text, not a device report.
export function inspectKorpsSourceIni(text: string): KorpsSourceInspection {
  if (typeof text !== 'string' || text.length === 0 || text.length > 65536 || text.includes('\0')) {
    throw new KorpsSourceError('input', 'Expected 1 to 65536 source characters without NUL.');
  }
  const records: KorpsSourceRecord[] = [];
  let section: string | null = null;
  const lines = text.split(/\r\n|\n|\r/);
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index];
    const content = raw.trim();
    const header = /^\[([^\[\]]+)\]\s*(?:;.*)?$/.exec(content);
    let key: string | null = null;
    let value: string | null = null;
    if (header) {
      section = header[1].trim();
    } else if (!content.startsWith(';')) {
      const field = /^([^=]+)=(.*)$/.exec(content);
      if (field) {
        key = field[1].trim();
        value = field[2].trim();
      }
    }
    records.push(Object.freeze({ line: index + 1, section, key, value, raw }));
  }

  function required(name: string, key: string): KorpsSourceRecord {
    const found = records.filter((record) => record.section === name && record.key === key);
    if (found.length === 0) {
      throw new KorpsSourceError('missing', `Missing [${name}] ${key}.`);
    }
    if (found.length !== 1) {
      throw new KorpsSourceError('duplicate', `Ambiguous [${name}] ${key}.`, found[1].line);
    }
    return found[0];
  }

  function valueOf(record: KorpsSourceRecord): string {
    return (record.value ?? '').split(';', 1)[0].trim();
  }

  function visible(name: string): boolean {
    const record = required(name, 'Visable');
    const value = valueOf(record);
    if (value !== '0' && value !== '1') {
      throw new KorpsSourceError('format', 'Visable must be 0 or 1.', record.line);
    }
    return value === '1';
  }

  function rectangle(name: string, key: string): KorpsSourceRectangle {
    const record = required(name, key);
    const value = valueOf(record);
    if (!/^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(value)) {
      throw new KorpsSourceError('format', `${key} requires four nonnegative integers.`, record.line);
    }
    const values = value.split(',').map((part) => Number(part.trim()));
    if (values.some((part) => !Number.isSafeInteger(part) || part > 32767)) {
      throw new KorpsSourceError('range', `${key} exceeds the offline parser coordinate limit.`, record.line);
    }
    return Object.freeze({ x: values[0], y: values[1], width: values[2], height: values[3], sourceLine: record.line });
  }

  const product = required('ProductID', 'ProductID');
  const productText = valueOf(product);
  if (!/^0x[0-9a-fA-F]{1,8}$/.test(productText)) {
    throw new KorpsSourceError('format', 'ProductID requires a 32-bit hexadecimal literal.', product.line);
  }
  const applicationProductId = Number.parseInt(productText.slice(2), 16);
  const sensitivity = Object.freeze({
    declaredVisible: visible('SensitivitySettingPage'),
    xSlider: rectangle('SensitivitySettingPage', 'Sliderbar_CPI_X_Rect'),
    ySlider: rectangle('SensitivitySettingPage', 'Sliderbar_CPI_Y_Rect'),
    xySync: rectangle('SensitivitySettingPage', 'Key_X_Y_SYN_Rect'),
  });
  const lighting = Object.freeze({
    declaredVisible: visible('LightSettingPage'),
    on: rectangle('LightSettingPage', 'KeyLightSwitchONRect'),
    off: rectangle('LightSettingPage', 'KeyLightSwitchOFFRect'),
  });
  return Object.freeze({
    kind: 'korps-source-ui-inspection',
    raw: text,
    records: Object.freeze(records),
    applicationProductId,
    matchesFrozenApplicationProductId: applicationProductId === KORPS_SOURCE_LIMITS.frozenApplicationProductId,
    sensitivity,
    lighting,
    qualification: KORPS_SOURCE_LIMITS,
  });
}
