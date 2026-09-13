import {
  HatorFormatError, csvNumbers, iniValue, integer, parseIni, uniqueSection, unsignedText,
} from './hator-r01-common.ts';
import type { IniDocument, IniSection } from './hator-r01-common.ts';

export type HatorHubPackage = 'quasar-ultima' | 'quasar-standard' | 'pulsar3-wireless';

export const HATOR_HUB_SOURCES = Object.freeze({
  'quasar-ultima': Object.freeze({
    version: '1.0.1.2',
    applicationSha256: 'aa4c043b70cb0d099047816036cc60a34c3b6f7aab5953cba013b97a21bf8d80',
    configSha256: '57cc627937900cb239e9a0179144db45a65f452124477dbd3c22b963ddc1fc73',
  }),
  'quasar-standard': Object.freeze({
    version: '1.0.1.2',
    applicationSha256: '5f9113164862b91df1d05c81298d2b4545e56bdc1e4c8159a80d7b4ae5047e15',
    configSha256: 'e88d0ea241efc48c83e3228e20720cd779a04f508d12a752b8e125ebb3b5e620',
  }),
  'pulsar3-wireless': Object.freeze({
    version: '1.0.1.0 / 2026.03.25',
    applicationSha256: '3378b9e34228392d2ed43500e26794754bd4bf7ddb1c1ec52b2e089f612d863e',
    configSha256: '524366da5b4de9f9394461200b9d086f18af0827c793023c4ab8833ecd584dfd',
  }),
});

export interface HubDriveResource {
  readonly section: IniSection;
  readonly midText: string;
  readonly sensorText: string;
  readonly maxActiveStages: number;
  readonly configuredKeyCount: number;
  readonly dpiValues: readonly number[];
  readonly dpiColors: readonly number[];
  readonly dpiSegments: readonly { readonly min: number; readonly max: number; readonly step: number }[];
  readonly dpiModeByte: number;
  readonly defaultKeyEntries: readonly { readonly key: string; readonly bytes: readonly number[]; readonly suffix: readonly string[] }[];
}

export interface HubCatalog {
  readonly package: HatorHubPackage;
  readonly document: IniDocument;
  readonly identityStatus: 'configured-candidates-only';
  readonly declaredDeviceCount: number;
  readonly vendorCandidates: readonly number[];
  readonly productCandidates: Readonly<Record<string, readonly number[]>>;
  readonly interfaceId: number;
  readonly deviceId: number;
  readonly cidText: string;
  readonly drives: readonly HubDriveResource[];
  readonly warnings: readonly string[];
}

function decodeBase64(value: string, label: string): string {
  const compact = value.trim();
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(compact)) {
    throw new HatorFormatError('BASE64', `Invalid base64 ${label}`);
  }
  try {
    const decoded = atob(compact);
    if (btoa(decoded) !== compact) throw new Error('noncanonical');
    return decoded.trim();
  } catch {
    throw new HatorFormatError('BASE64', `Invalid base64 ${label}`);
  }
}

function identifiers(value: string, label: string): number[] {
  if (!value.trim()) return [];
  return value.split(',').map((part) => {
    const decoded = decodeBase64(part, label);
    if (!/^[0-9a-f]{1,4}$/i.test(decoded)) throw new HatorFormatError('IDENTITY', `Invalid configured ${label}`);
    return parseInt(decoded, 16);
  });
}

export function parseHubCatalog(text: string, family: HatorHubPackage): HubCatalog {
  if (typeof family !== 'string' || !Object.hasOwn(HATOR_HUB_SOURCES, family)) throw new HatorFormatError('FAMILY', 'Unknown HATOR package');
  const document = parseIni(text);
  const option = uniqueSection(document, 'Option');
  const products: Record<string, readonly number[]> = {};
  for (const key of ['USB_PID', 'Wireless_PID', 'Wireless2_PID', 'Wireless4_PID', 'Wireless8_PID']) {
    products[key] = identifiers(iniValue(option, key)!, key);
  }
  const declaredDeviceCount = unsignedText(iniValue(option, 'DeviceTotal')!, 255, 'DeviceTotal');
  const drives = document.sections.filter((section) => /^Drive[0-9]+$/.test(section.name)).map((section) => {
    const dpiValues = csvNumbers(iniValue(section, 'DPIGrade')!, 65535, 'DPIGrade');
    const dpiColors = csvNumbers(iniValue(section, 'DPIColor')!, 255, 'DPIColor');
    if (dpiValues.length !== 8 || dpiColors.length !== 24) {
      throw new HatorFormatError('LENGTH', `${section.name} has an unknown DPI resource layout`);
    }
    const range = csvNumbers(iniValue(section, 'DPIRange')!, 65535, 'DPIRange');
    if (range.length < 4 || range.length % 3 !== 1) throw new HatorFormatError('LENGTH', 'Invalid DPIRange triplets');
    const mode = integer(range[range.length - 1], 0, 255, 'DPI mode');
    const segments: { min: number; max: number; step: number }[] = [];
    for (let i = 0; i < range.length - 1; i += 3) {
      const min = integer(range[i], 1, 65535, 'DPI minimum');
      const max = integer(range[i + 1], min, 65535, 'DPI maximum');
      const step = integer(range[i + 2], 1, 65535, 'DPI step');
      segments.push({ min, max, step });
    }
    const defaultKeyEntries = section.entries.filter((entry) => /^KeyParam[0-9]+$/.test(entry.key)).map((entry) => {
      iniValue(section, entry.key);
      const tokens = entry.value.split(',').map((token) => token.trim());
      if (tokens.length < 3) throw new HatorFormatError('LENGTH', `${entry.key} lacks its raw triple`);
      return { key: entry.key, bytes: tokens.slice(0, 3).map((token) => unsignedText(token, 255, entry.key)), suffix: tokens.slice(3) };
    });
    return {
      section, midText: iniValue(section, 'MID')!, sensorText: decodeBase64(iniValue(section, 'Sensor')!, 'Sensor'),
      maxActiveStages: integer(unsignedText(iniValue(section, 'DPIMaxGrade')!, 8, 'DPIMaxGrade'), 1, 8, 'DPIMaxGrade'),
      configuredKeyCount: unsignedText(iniValue(section, 'KeyNumber')!, 16, 'KeyNumber'),
      dpiValues, dpiColors, dpiSegments: segments, dpiModeByte: mode, defaultKeyEntries,
    };
  });
  const warnings = document.duplicateSections.map((name) => `Duplicate section [${name}] remains unresolved`);
  if (drives.length !== declaredDeviceCount) warnings.push('Declared device count differs from resource section count');
  for (let i = 1; i <= declaredDeviceCount; i++) {
    if (!drives.some((drive) => drive.section.name === `Drive${i}`)) warnings.push(`Missing [Drive${i}]`);
  }
  return {
    package: family, document, identityStatus: 'configured-candidates-only', declaredDeviceCount,
    vendorCandidates: identifiers(iniValue(option, 'VID')!, 'VID'), productCandidates: products,
    interfaceId: unsignedText(iniValue(option, 'InterfaceId')!, 255, 'InterfaceId'),
    deviceId: unsignedText(iniValue(option, 'DeviceId')!, 255, 'DeviceId'),
    cidText: decodeBase64(iniValue(option, 'CID')!, 'CID'), drives, warnings,
  };
}
