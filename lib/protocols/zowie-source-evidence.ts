// Offline evidence only. No HID or network access.
type RecordValue = Record<string, unknown>;

export interface ZowieSourceInput {
  body: string;
  sourceUrl: string;
  acquiredAt: string;
  sha256: string;
  httpStatus: number;
}

function record(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Expected a ZOWIE metadata object');
  }
  return value as RecordValue;
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Expected a metadata string');
  return value;
}

function role(entry: RecordValue) {
  const path = new URL(text(entry.Download)).pathname.toLowerCase();
  if (entry.type === 'Firmware') {
    if (path.endsWith('.pdf')) return 'firmware-document';
    if (/\.(zip|exe)$/.test(path) && text(entry.Description).startsWith('FW update tool')) {
      return 'firmware-update-tool';
    }
    return 'unclassified-firmware';
  }
  if (entry.type === 'User Manual' && entry.ManualType === 'User Manual' && path.endsWith('.pdf')) {
    return 'user-manual';
  }
  return path.endsWith('.pdf') ? 'other-document' : 'unclassified';
}

export function readZowieSupportSnapshot(input: ZowieSourceInput) {
  if (input.httpStatus !== 200) throw new Error(`ZOWIE HTTP ${input.httpStatus}`);
  const url = new URL(input.sourceUrl);
  const segments = url.pathname.split('/');
  if (url.origin !== 'https://zowie.benq.com' || segments.length !== 7 ||
      segments.slice(1, 4).join('/') !== 'api/esupport-tm/getFiles') {
    throw new TypeError('Unexpected ZOWIE metadata source');
  }
  if (!Number.isFinite(Date.parse(input.acquiredAt)) || !/^[a-f0-9]{64}$/.test(input.sha256)) {
    throw new TypeError('Missing retained-source identity');
  }
  const model = decodeURIComponent(segments[5]);
  if (!model || model.includes('/')) throw new TypeError('Invalid model identity');
  const raw = record(JSON.parse(input.body));
  if (raw.status !== 200) throw new Error('Unsuccessful ZOWIE API body');
  const detail = record(record(raw.response).list).detail;
  if (!Array.isArray(detail)) throw new TypeError('Missing detail array');
  const entries = detail.map((value: unknown) => {
    const entry = record(value);
    if (entry.Model !== model) throw new TypeError('ZOWIE model mismatch');
    return { model, role: role(entry), url: text(entry.Download),
      version: text(entry.Version), platform: text(entry.OS), raw: entry };
  });
  return {
    model, encodedModel: segments[5], entries, raw,
    source: { sourceUrl: input.sourceUrl, acquiredAt: input.acquiredAt, sha256: input.sha256 },
    evidenceKind: 'retained-public-metadata' as const,
    hostConfiguration: 'unproven' as const,
    registered: false as const,
    hardwareValidated: false as const,
  };
}

export type ZowieSupportSnapshot = ReturnType<typeof readZowieSupportSnapshot>;

export function acceptZowieMetadataRefresh(previous: ZowieSupportSnapshot, input: ZowieSourceInput) {
  try {
    if (input.sourceUrl !== previous.source.sourceUrl) throw new Error('Source identity changed');
    const next = readZowieSupportSnapshot(input);
    if (Date.parse(next.source.acquiredAt) < Date.parse(previous.source.acquiredAt)) {
      throw new Error('Older acquisition cannot replace the retained snapshot');
    }
    return { snapshot: next, outcome: 'accepted-metadata' as const, error: null };
  } catch (error) {
    return { snapshot: previous, outcome: 'rejected-metadata' as const,
      error: error instanceof Error ? error.message : String(error) };
  }
}

const dwManualModels = [
  'FK1-DW-D', 'FK2-DW-D', 'ZA12-DW-D', 'ZA13-DW-D', 'S2-DW-D',
  'U2-DW-D', 'EC1-DW-D', 'EC2-DW-D', 'EC3-DW-D',
];

export function zowieDwManualReference(model: string, connection: string) {
  if (!dwManualModels.includes(model) ||
      !['usb-wired', 'usb-receiver', 'enhanced-4k-receiver'].includes(connection)) return null;
  return {
    model, connection,
    manualVersion: '2.2',
    manualSha256: 'd392f95b0f4b91966276c908eb3ae5fe3543ea69f8f0b655d0461355b41cf80e',
    pages: [6, 17, 23, 24, 26, 28, 30, 32, 37],
    dpiChoices: [400, 800, 1000, 1200, 1600, 3200],
    pollingChoicesHz: connection === 'enhanced-4k-receiver' ? [125, 500, 1000, 2000, 4000] : [125, 500, 1000],
    lodChoices: ['lower', 'medium', 'higher'],
    clickResponseChoices: ['fast', 'normal'],
    performanceMode: 'firmware-dependent',
    motionSync: 'physical-button-combination',
    evidenceKind: 'manual-reference-only' as const,
    currentDeviceState: null,
    hostConfiguration: 'unproven' as const,
    registered: false as const,
  };
}
