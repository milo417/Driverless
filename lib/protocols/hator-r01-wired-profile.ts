import {
  HatorFormatError, csvNumbers, iniValue, integer, parseIni, replaceIniValues, requireKnownKeys, uniqueSection, unsignedText,
} from './hator-r01-common.ts';
import type { IniDocument, IniReplacement, IniSection } from './hator-r01-common.ts';
import type { WiredRateHz } from './hator-r01-wired-codec.ts';

const rates = [125, 250, 500, 1000] as const;

export interface WiredProfile {
  readonly document: IniDocument;
  readonly rateIndex: number;
  readonly rateHz: WiredRateHz | undefined;
  readonly maxStages: number;
  readonly enabledStages: number;
  readonly dpiValues: readonly number[];
  readonly hostKeys: readonly (readonly number[])[];
  readonly firmwareKeys: readonly (readonly number[])[];
  readonly issues: readonly string[];
}

function keyMatrix(section: IniSection): number[][] {
  return Array.from({ length: 16 }, (_, slot) => {
    const value = csvNumbers(iniValue(section, String(slot))!, 255, 'key matrix');
    if (value.length !== 4) throw new HatorFormatError('LENGTH', 'Expected a four-byte key record');
    return value;
  });
}

export function parseWiredProfile(text: string): WiredProfile {
  const document = parseIni(text);
  const mouse = uniqueSection(document, 'mouse');
  const rateIndex = unsignedText(iniValue(mouse, 'reportRate')!, 255, 'reportRate');
  const maxStages = integer(unsignedText(iniValue(mouse, 'dpiCount')!, 8, 'dpiCount'), 1, 8, 'dpiCount');
  const enabledStages = unsignedText(iniValue(mouse, 'currentDpiCount')!, 255, 'currentDpiCount');
  const dpiValues = csvNumbers(iniValue(mouse, 'dpiValueArray')!, 65535, 'dpiValueArray');
  if (dpiValues.length !== 8) throw new HatorFormatError('LENGTH', 'Expected eight stored DPI values');
  const issues: string[] = [];
  const rateHz = rates[rateIndex];
  if (rateHz === undefined) issues.push('unknown-report-rate-index');
  if (enabledStages < 1 || enabledStages > maxStages) issues.push('invalid-enabled-stage-count');
  if (dpiValues.some((value) => value === 0)) issues.push('zero-dpi-value');
  return {
    document, rateIndex, rateHz, maxStages, enabledStages, dpiValues, issues,
    hostKeys: keyMatrix(uniqueSection(document, 'mouseKeyMatrix')),
    firmwareKeys: keyMatrix(uniqueSection(document, 'mouseFwKeyMatrix')),
  };
}

export interface WiredProfilePatch {
  readonly rateHz?: WiredRateHz;
  readonly enabledStages?: number;
  readonly dpiValues?: readonly number[];
}

// Update the local file only. Host-key translation remains unimplemented.
export function patchWiredProfile(text: string, patch: WiredProfilePatch): string {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new HatorFormatError('TYPE', 'Invalid profile patch');
  requireKnownKeys(patch, ['rateHz', 'enabledStages', 'dpiValues']);
  const profile = parseWiredProfile(text);
  if (Object.keys(patch).length && profile.issues.length) throw new HatorFormatError('STATE', 'Profile contains unresolved ordinary values');
  const changes: IniReplacement[] = [];
  if (patch.rateHz !== undefined) {
    const index = rates.indexOf(patch.rateHz);
    if (index < 0) throw new HatorFormatError('ENUM', 'Unknown wired report rate');
    changes.push({ section: 'mouse', key: 'reportRate', value: String(index) });
  }
  if (patch.enabledStages !== undefined) {
    changes.push({ section: 'mouse', key: 'currentDpiCount', value: String(integer(patch.enabledStages, 1, profile.maxStages, 'enabled stages')) });
  }
  if (patch.dpiValues !== undefined) {
    if (!Array.isArray(patch.dpiValues) || patch.dpiValues.length !== 8) throw new HatorFormatError('LENGTH', 'Expected eight stored DPI values');
    const values = Array.from(patch.dpiValues, (value) => integer(value, 1, 65535, 'DPI word'));
    changes.push({ section: 'mouse', key: 'dpiValueArray', value: values.join(', ') });
  }
  return replaceIniValues(profile.document, changes);
}

export interface WiredDeviceCandidate {
  readonly section: IniSection;
  readonly vendorId: number;
  readonly productId: number;
  readonly usagePage: number;
  readonly usage: number;
  readonly usagePage2: number;
  readonly usage2: number;
  readonly configuredReportLength: number;
  readonly encoded: boolean;
  readonly identityStatus: 'configured-candidate-only';
}

export function parseWiredDeviceCandidates(text: string): { document: IniDocument; candidates: readonly WiredDeviceCandidate[] } {
  const document = parseIni(text);
  const common = uniqueSection(document, 'common');
  const count = integer(unsignedText(iniValue(common, 'deviceCount')!, 64, 'deviceCount'), 1, 64, 'deviceCount');
  const candidates = Array.from({ length: count }, (_, index): WiredDeviceCandidate => {
    const section = uniqueSection(document, String(index));
    function hex(key: string): number {
      const value = iniValue(section, key)!;
      if (!/^[0-9a-f]{1,4}$/i.test(value)) throw new HatorFormatError('IDENTITY', `Invalid ${key}`);
      return parseInt(value, 16);
    }
    const encoded = iniValue(section, 'isEncode')!;
    if (encoded !== 'true' && encoded !== 'false') throw new HatorFormatError('ENUM', 'Unknown isEncode value');
    return {
      section, vendorId: hex('vid'), productId: hex('pid'), usagePage: hex('usagePage'), usage: hex('usage'),
      usagePage2: hex('usagePage2'), usage2: hex('usage2'),
      configuredReportLength: integer(unsignedText(iniValue(section, 'reportLength')!, 65535, 'reportLength'), 1, 65535, 'reportLength'),
      encoded: encoded === 'true', identityStatus: 'configured-candidate-only',
    };
  });
  return { document, candidates };
}
