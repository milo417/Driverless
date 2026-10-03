/** Public semantic wire only. Raw native commands and Input frames remain private to the companion. */
export const BRIDGE_PROTOCOL = 3;
export const NATIVE_CALL_TIMEOUT_MS = 1800;
export const SEMANTIC_OPERATION_TIMEOUT_MS = 300000;
export const CLIENT_OPERATION_TIMEOUT_MS = 305000;
export const MAX_STATE_BYTES = 122880;
export const MAX_STREAM_LINE_BYTES = 262144;
export const MAX_STREAM_BYTES = 524288;
export const MAX_STREAM_FRAMES = 32;
export const MAX_OPERATION_IDS = 256;
export const BRIDGE_ID_PATTERN = /^[a-f0-9]{32}$/;

export function exactKeys(value, required, optional = []) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    required.every(key => Object.hasOwn(value, key)) &&
    Object.keys(value).every(key => required.includes(key) || optional.includes(key))
  );
}
const integer = value => Number.isInteger(value) && value >= 0 && value <= 65535;
const text = (value, max = 512) => typeof value === 'string' && value.length > 0 && value.length <= max;
const id = value => typeof value === 'string' && BRIDGE_ID_PATTERN.test(value);
const sourceValue = value => value === 'native' || value === 'mock';
const iso = value =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value));
const list = (value, member, max = 64) => Array.isArray(value) && value.length <= max && value.every(member);
const label = value => exactKeys(value, ['zh', 'en']) && text(value.zh) && text(value.en);
const report = value =>
  exactKeys(value, ['id', 'items']) &&
  integer(value.id) &&
  value.id <= 255 &&
  list(
    value.items,
    item => exactKeys(item, ['size', 'count']) && integer(item.size) && integer(item.count),
    2048
  );
const snapshotCollection = value =>
  exactKeys(value, ['path', 'usagePage', 'usage', 'input', 'output', 'feature']) &&
  typeof value.path === 'string' &&
  /^\d+(?:\.\d+){0,7}$/.test(value.path) &&
  integer(value.usagePage) &&
  integer(value.usage) &&
  ['input', 'output', 'feature'].every(
    key =>
      list(value[key], report, 256) && new Set(value[key].map(item => item.id)).size === value[key].length
  );

function boundedJson(value, depth = 0) {
  if (depth > 12) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.length <= 2048;
  if (Array.isArray(value)) return value.length <= 64 && value.every(item => boundedJson(item, depth + 1));
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.keys(value).length <= 64 &&
    Object.entries(value).every(
      ([key, item]) =>
        key.length <= 120 &&
        !['__proto__', 'constructor', 'prototype'].includes(key) &&
        boundedJson(item, depth + 1)
    )
  );
}

const metadataKeys = [
  'vendorId',
  'productId',
  'usagePage',
  'usage',
  'interfaceNumber',
  'releaseNumber',
  'busType'
];
export function isMetadata(value) {
  return (
    exactKeys(value, metadataKeys) &&
    metadataKeys.filter(key => key !== 'interfaceNumber').every(key => integer(value[key])) &&
    Number.isInteger(value.interfaceNumber) &&
    value.interfaceNumber >= -1 &&
    value.interfaceNumber <= 255
  );
}
export function isCandidate(value) {
  return (
    exactKeys(value, [...metadataKeys, 'id']) &&
    id(value.id) &&
    isMetadata(Object.fromEntries(metadataKeys.map(key => [key, value[key]])))
  );
}
export function isInspection(value) {
  return (
    exactKeys(value, [
      'schemaVersion',
      'kind',
      'source',
      'capturedAt',
      'qualification',
      'candidate',
      'descriptor'
    ]) &&
    value.schemaVersion === 1 &&
    value.kind === 'driverless-native-descriptor' &&
    sourceValue(value.source) &&
    iso(value.capturedAt) &&
    value.qualification === 'unverified' &&
    isMetadata(value.candidate) &&
    exactKeys(value.descriptor, ['hex', 'byteLength', 'sha256', 'possiblyTruncated']) &&
    Number.isInteger(value.descriptor.byteLength) &&
    value.descriptor.byteLength >= 1 &&
    value.descriptor.byteLength <= 4096 &&
    typeof value.descriptor.hex === 'string' &&
    /^[a-f0-9]+$/.test(value.descriptor.hex) &&
    value.descriptor.hex.length === value.descriptor.byteLength * 2 &&
    /^[a-f0-9]{64}$/.test(value.descriptor.sha256) &&
    value.descriptor.possiblyTruncated === (value.descriptor.byteLength === 4096)
  );
}
export function isPairReply(value) {
  return (
    exactKeys(value, ['protocol', 'source', 'sessionId', 'expiresAt']) &&
    value.protocol === BRIDGE_PROTOCOL &&
    sourceValue(value.source) &&
    typeof value.sessionId === 'string' &&
    /^[a-f0-9]{64}$/.test(value.sessionId) &&
    iso(value.expiresAt)
  );
}
export function isCandidatesReply(value, source) {
  return (
    exactKeys(value, ['source', 'candidates', 'expiresAt']) &&
    value.source === source &&
    iso(value.expiresAt) &&
    Array.isArray(value.candidates) &&
    value.candidates.length <= 64 &&
    value.candidates.every(isCandidate) &&
    new Set(value.candidates.map(candidate => candidate.id)).size === value.candidates.length
  );
}
export function isNativeSelection(value) {
  return (
    exactKeys(value, ['selectionId', 'snapshot', 'adapter']) &&
    id(value.selectionId) &&
    exactKeys(value.snapshot, ['vendorId', 'productId', 'productName', 'collections']) &&
    ((value.snapshot.vendorId === 0x1532 && [0x0099, 0x00cb].includes(value.snapshot.productId)) ||
      (value.snapshot.vendorId === 0x046d && value.snapshot.productId === 0xc092)) &&
    text(value.snapshot.productName, 120) &&
    list(value.snapshot.collections, snapshotCollection) &&
    value.snapshot.collections.length > 0 &&
    new Set(value.snapshot.collections.map(collection => collection.path)).size ===
      value.snapshot.collections.length &&
    value.snapshot.collections.reduce(
      (total, collection) =>
        total +
        ['input', 'output', 'feature'].reduce(
          (sum, key) => sum + collection[key].reduce((count, report) => count + report.items.length, 0),
          0
        ),
      0
    ) <= 2048 &&
    exactKeys(value.adapter, [
      'adapterId',
      'model',
      'vendorId',
      'productId',
      'connection',
      'writeMode',
      'hardwareVerified',
      'evidence'
    ]) &&
    text(value.adapter.adapterId, 120) &&
    (value.snapshot.vendorId !== 0x046d || value.adapter.adapterId === 'logitech-hidpp20-wired') &&
    text(value.adapter.model, 120) &&
    value.adapter.vendorId === value.snapshot.vendorId &&
    value.adapter.productId === value.snapshot.productId &&
    value.adapter.connection === 'wired' &&
    value.adapter.writeMode ===
      (value.snapshot.vendorId === 0x046d ? 'experimental-volatile' : 'experimental-device') &&
    value.adapter.hardwareVerified === false &&
    list(value.adapter.evidence, item => text(item, 2048)) &&
    new TextEncoder().encode(JSON.stringify(value)).byteLength <= 131072
  );
}
export function isInspectionReply(value, candidate, source) {
  return (
    exactKeys(value, ['source', 'inspection', 'selection', 'expiresAt'], ['admissionError']) &&
    value.source === source &&
    iso(value.expiresAt) &&
    isInspection(value.inspection) &&
    value.inspection.source === source &&
    metadataKeys.every(key => value.inspection.candidate[key] === candidate[key]) &&
    (value.selection === null ||
      (isNativeSelection(value.selection) &&
        value.selection.snapshot.vendorId === candidate.vendorId &&
        value.selection.snapshot.productId === candidate.productId)) &&
    (value.admissionError === undefined ||
      (value.selection === null &&
        (candidate.vendorId === 0x1532 ||
          (candidate.vendorId === 0x046d && candidate.productId === 0xc092)) &&
        exactKeys(value.admissionError, ['code', 'message']) &&
        value.admissionError.code === 'native_admission_failed' &&
        text(value.admissionError.message)))
  );
}

function isTelemetry(value) {
  return (
    exactKeys(
      value,
      [],
      [
        'dpiX',
        'dpiY',
        'dpiStages',
        'activeStage',
        'pollingRateHz',
        'batteryPercent',
        'charging',
        'chargingStatus',
        'chargingStatusName',
        'firmware'
      ]
    ) &&
    ['dpiX', 'dpiY', 'activeStage', 'pollingRateHz', 'batteryPercent', 'chargingStatus'].every(
      key => value[key] === undefined || integer(value[key])
    ) &&
    (value.firmware === undefined ||
      (typeof value.firmware === 'string' &&
        value.firmware.length <= 7 &&
        value.firmware.split('.').length === 2 &&
        value.firmware.split('.').every(part => {
          const byte = Number(part);
          return integer(byte) && byte <= 255 && String(byte) === part;
        }))) &&
    (value.charging === undefined || typeof value.charging === 'boolean') &&
    (value.chargingStatusName === undefined || text(value.chargingStatusName)) &&
    (value.dpiStages === undefined ||
      list(
        value.dpiStages,
        stage => exactKeys(stage, ['x', 'y']) && integer(stage.x) && integer(stage.y),
        16
      ))
  );
}
function isRazerGroup(value) {
  if (
    !exactKeys(value, ['id', 'label', 'section', 'fields'], ['description']) ||
    !label(value.label) ||
    (value.description !== undefined && !label(value.description)) ||
    !Array.isArray(value.fields) ||
    value.fields.length !== 1
  )
    return false;
  const field = value.fields[0];
  if (value.id === 'overallBrightness')
    return (
      value.section === 'lighting' &&
      exactKeys(field, ['key', 'label', 'kind', 'current', 'min', 'max', 'step']) &&
      field.key === 'level' &&
      label(field.label) &&
      field.kind === 'number' &&
      ['current', 'min', 'max', 'step'].every(key => integer(field[key]))
    );
  return (
    value.id === 'scrollSmartReel' &&
    value.section === 'performance' &&
    exactKeys(field, ['key', 'label', 'kind', 'current', 'options']) &&
    field.key === 'enabled' &&
    label(field.label) &&
    field.kind === 'boolean' &&
    [0, 1].includes(field.current) &&
    Array.isArray(field.options) &&
    field.options.length === 2 &&
    field.options[0] === 0 &&
    field.options[1] === 1
  );
}
function isFeatureIssue(value) {
  return (
    exactKeys(value, ['feature', 'message'], ['kind', 'label']) &&
    ['buttons', 'macros', 'power', 'dpi', 'polling-rate', 'profile', 'sensor', 'lighting'].includes(
      value.feature
    ) &&
    text(value.message, 2048) &&
    ((value.kind === 'limitation' && label(value.label)) ||
      ((value.kind === undefined || value.kind === 'read') && value.label === undefined))
  );
}

/** Structural wire validation. Capability/range semantics still belong to RazerSession. */
function isRazerState(value) {
  if (
    !exactKeys(
      value,
      [
        'adapterId',
        'model',
        'protocolVersion',
        'connection',
        'hardwareVerified',
        'identityVerified',
        'writeMode',
        'evidenceLevel',
        'telemetry'
      ],
      ['dpi', 'activeDpiStage', 'dpiTable', 'pollingRate', 'settingGroups', 'featureIssues', 'settingsTarget']
    )
  )
    return false;
  if (
    !text(value.adapterId, 120) ||
    !text(value.model, 120) ||
    value.protocolVersion !== 'Razer 90-byte Feature' ||
    value.connection !== 'wired' ||
    value.hardwareVerified !== false ||
    value.identityVerified !== false ||
    !['experimental-device', 'read-only'].includes(value.writeMode) ||
    value.evidenceLevel !== 'source-reviewed-synthetic-tested' ||
    !boundedJson(value) ||
    !isTelemetry(value.telemetry) ||
    (value.settingsTarget !== undefined && !text(value.settingsTarget))
  )
    return false;
  if (
    value.dpi !== undefined &&
    (!exactKeys(value.dpi, ['axes', 'current', 'min', 'max', 'step'], ['editableStages']) ||
      value.dpi.axes !== 'xy' ||
      !['current', 'min', 'max', 'step'].every(key => integer(value.dpi[key])) ||
      (value.dpi.editableStages !== undefined &&
        (!Array.isArray(value.dpi.editableStages) || !value.dpi.editableStages.every(integer))))
  )
    return false;
  for (const field of ['activeDpiStage', 'pollingRate']) {
    if (
      value[field] !== undefined &&
      (!exactKeys(value[field], ['current', 'options']) ||
        !integer(value[field].current) ||
        !Array.isArray(value[field].options) ||
        !value[field].options.every(integer))
    )
      return false;
  }
  if (
    value.dpiTable !== undefined &&
    (!exactKeys(value.dpiTable, ['min', 'max', 'step', 'minStages', 'maxStages', 'axes']) ||
      !['min', 'max', 'step', 'minStages', 'maxStages'].every(key => integer(value.dpiTable[key])) ||
      !['independent', 'linked'].includes(value.dpiTable.axes))
  )
    return false;
  if (
    value.settingGroups !== undefined &&
    (!list(value.settingGroups, isRazerGroup, 2) ||
      new Set(value.settingGroups.map(group => group.id)).size !== value.settingGroups.length)
  )
    return false;
  if (value.featureIssues !== undefined && !list(value.featureIssues, isFeatureIssue)) return false;
  return true;
}

// ExtendedDpiRangeDecoder bounds discrete values at4096. These three explicit
// fields carry them; arbitrary JSON and every other array retain narrower limits.
const dpiValues = value => list(value, integer, 4096);
function isHidppDpi(value) {
  return (
    exactKeys(value, ['current', 'min', 'max', 'step', 'default'], ['values', 'axes']) &&
    ['current', 'min', 'max', 'step', 'default'].every(key => integer(value[key])) &&
    (value.axes === undefined || value.axes === 'x') &&
    (value.values === undefined || dpiValues(value.values))
  );
}
function isHidppGroup(value) {
  return (
    exactKeys(value, ['id', 'label', 'section', 'description', 'fields']) &&
    value.id === 'hidpp-2202-dpi' &&
    value.section === 'performance' &&
    label(value.label) &&
    label(value.description) &&
    list(
      value.fields,
      field =>
        exactKeys(field, ['key', 'label', 'kind', 'current', 'min', 'max', 'step'], ['options']) &&
        ['x', 'y'].includes(field.key) &&
        label(field.label) &&
        field.kind === 'number' &&
        ['current', 'min', 'max', 'step'].every(key => integer(field[key])) &&
        (field.options === undefined || dpiValues(field.options)),
      2
    ) &&
    value.fields.length === 2 &&
    value.fields[0].key === 'x' &&
    value.fields[1].key === 'y'
  );
}
function isHidppState(value) {
  return (
    exactKeys(
      value,
      ['adapterId', 'model', 'protocolVersion', 'connection', 'hardwareVerified', 'writeMode'],
      ['dpi', 'pollingRate', 'settingGroups', 'featureIssues', 'liftOffDistance', 'telemetry']
    ) &&
    value.adapterId === 'logitech-hidpp20-wired' &&
    text(value.model, 120) &&
    text(value.protocolVersion, 16) &&
    /^\d{1,3}\.\d{1,3}$/.test(value.protocolVersion) &&
    value.connection === 'wired' &&
    value.hardwareVerified === false &&
    value.writeMode === 'experimental-volatile' &&
    (value.dpi === undefined || isHidppDpi(value.dpi)) &&
    (value.pollingRate === undefined ||
      (exactKeys(value.pollingRate, ['current', 'options']) &&
        integer(value.pollingRate.current) &&
        list(value.pollingRate.options, integer, 16))) &&
    (value.telemetry === undefined ||
      (exactKeys(value.telemetry, [], ['dpiX', 'dpiY', 'firmware']) &&
        Object.entries(value.telemetry).every(([key, item]) =>
          key === 'firmware'
            ? typeof item === 'string' &&
              /^[A-Za-z]{3} [0-9]{2}\.[0-9]{2}\.B[0-9]{4}$/.test(item) &&
              item.length === 15
            : integer(item)
        ))) &&
    (value.settingGroups === undefined || list(value.settingGroups, isHidppGroup, 1)) &&
    (value.featureIssues === undefined ||
      (list(
        value.featureIssues,
        issue =>
          isFeatureIssue(issue) &&
          (issue.feature === 'polling-rate' || (issue.feature === 'sensor' && issue.kind === 'read')),
        2
      ) &&
        new Set(value.featureIssues.map(issue => issue.feature)).size === value.featureIssues.length)) &&
    (value.liftOffDistance === undefined ||
      (exactKeys(value.liftOffDistance, ['current', 'options', 'levels']) &&
        integer(value.liftOffDistance.current) &&
        list(value.liftOffDistance.options, integer, 3) &&
        exactKeys(value.liftOffDistance.levels, ['1', '2', '3']) &&
        value.liftOffDistance.levels[1] === 'low' &&
        value.liftOffDistance.levels[2] === 'medium' &&
        value.liftOffDistance.levels[3] === 'high'))
  );
}
export function isNativeState(value, context) {
  const validFamily =
    context === undefined
      ? isRazerState(value) || isHidppState(value)
      : context.snapshot.vendorId === 0x1532
        ? isRazerState(value)
        : context.snapshot.vendorId === 0x046d && isHidppState(value);
  return (
    validFamily &&
    (context === undefined || value.adapterId === context.adapter.adapterId) &&
    new TextEncoder().encode(JSON.stringify(value)).byteLength <= MAX_STATE_BYTES
  );
}

const categories = {
  request: [
    'consent-required',
    'not-connected',
    'invalid-value',
    'unavailable',
    'read-only',
    'stale',
    'rule-violation'
  ],
  link: [
    'busy-elsewhere',
    'access-denied',
    'identity-changed',
    'disconnected',
    'cancelled',
    'timeout',
    'transport',
    'close-failed'
  ],
  device: ['device-not-ready', 'device-rejected', 'protocol', 'unsupported', 'changed-during-read'],
  write: ['write-unconfirmed', 'readback-mismatch'],
  internal: ['internal', 'unclassified']
};
export function isDeviceError(value) {
  return (
    exactKeys(
      value,
      ['code', 'category', 'message', 'mayHaveChanged', 'terminal'],
      ['setting', 'params', 'expected', 'observed']
    ) &&
    categories[value.category]?.includes(value.code) === true &&
    typeof value.message === 'string' &&
    value.message.length <= 2048 &&
    typeof value.mayHaveChanged === 'boolean' &&
    typeof value.terminal === 'boolean' &&
    boundedJson(value) &&
    new TextEncoder().encode(JSON.stringify(value)).byteLength <= 16384 &&
    (value.setting === undefined ||
      [
        'dpi',
        'dpiStage',
        'dpiTable',
        'activeDpiStage',
        'pollingRate',
        'settingGroup',
        'liftOffDistance'
      ].includes(value.setting)) &&
    (value.params === undefined ||
      (value.params !== null &&
        typeof value.params === 'object' &&
        !Array.isArray(value.params) &&
        Object.entries(value.params).every(
          ([key, item]) =>
            text(key, 120) &&
            (item === null ||
              typeof item === 'boolean' ||
              (typeof item === 'number' && Number.isFinite(item)) ||
              (typeof item === 'string' && item.length <= 2048))
        ))) &&
    ['expected', 'observed'].every(
      key =>
        value[key] === undefined ||
        (typeof value[key] === 'number' && Number.isFinite(value[key])) ||
        (typeof value[key] === 'string' && value[key].length <= 2048)
    )
  );
}
function isIntent(value) {
  return (
    (exactKeys(value, ['kind', 'setting', 'value']) &&
      value.kind === 'scalar' &&
      value.setting === 'dpi' &&
      integer(value.value)) ||
    (exactKeys(value, ['kind', 'groupId', 'values']) &&
      value.kind === 'settingGroup' &&
      ((value.groupId === 'overallBrightness' &&
        exactKeys(value.values, ['level']) &&
        integer(value.values.level)) ||
        (value.groupId === 'scrollSmartReel' &&
          exactKeys(value.values, ['enabled']) &&
          [0, 1].includes(value.values.enabled)) ||
        (value.groupId === 'hidpp-2202-dpi' &&
          exactKeys(value.values, ['x', 'y']) &&
          integer(value.values.x) &&
          integer(value.values.y))))
  );
}
export function isWriteResult(value) {
  return (
    exactKeys(value, ['state'], ['transition']) &&
    isNativeState(value.state) &&
    (value.transition === undefined ||
      (exactKeys(value.transition, ['intent', 'before', 'fromTarget', 'toTarget']) &&
        isNativeState(value.transition.before) &&
        text(value.transition.fromTarget) &&
        text(value.transition.toTarget) &&
        isIntent(value.transition.intent))) &&
    new TextEncoder().encode(JSON.stringify(value)).byteLength <= MAX_STREAM_LINE_BYTES - 512
  );
}
function correlated(value, source, operationId, generation) {
  return (
    value.protocol === BRIDGE_PROTOCOL &&
    value.source === source &&
    value.operationId === operationId &&
    id(value.generation) &&
    (generation === undefined || value.generation === generation)
  );
}
export function isStateReply(value, source, operationId, generation) {
  return (
    exactKeys(value, [
      'protocol',
      'source',
      'generation',
      'operationId',
      'observedRevision',
      'state',
      'expiresAt'
    ]) &&
    correlated(value, source, operationId, generation) &&
    id(value.observedRevision) &&
    iso(value.expiresAt) &&
    isNativeState(value.state)
  );
}
export function isSessionFailure(value, source, operationId, generation) {
  return (
    exactKeys(value, [
      'error',
      'message',
      'protocol',
      'source',
      'operationId',
      'generation',
      'deviceError',
      'expiresAt'
    ]) &&
    value.error === 'session_failed' &&
    text(value.message, 2048) &&
    value.protocol === BRIDGE_PROTOCOL &&
    value.source === source &&
    value.operationId === operationId &&
    (value.generation === null ||
      (id(value.generation) && (generation === undefined || value.generation === generation))) &&
    isDeviceError(value.deviceError) &&
    (value.expiresAt === null || iso(value.expiresAt))
  );
}
export function isWriteFrame(value, source, generation, operationId) {
  if (!value || !correlated(value, source, operationId, generation)) return false;
  const envelope = ['protocol', 'source', 'generation', 'operationId', 'type'];
  if (value.type === 'phase')
    return (
      exactKeys(value, [...envelope, 'phase']) && ['checking', 'sending', 'verifying'].includes(value.phase)
    );
  if (value.type === 'result')
    return (
      exactKeys(value, [...envelope, 'result', 'observedRevision', 'expiresAt']) &&
      isWriteResult(value.result) &&
      id(value.observedRevision) &&
      iso(value.expiresAt)
    );
  if (value.type === 'error')
    return (
      exactKeys(value, [...envelope, 'error', 'observedRevision', 'expiresAt']) &&
      isDeviceError(value.error) &&
      (value.observedRevision === null || id(value.observedRevision)) &&
      (value.expiresAt === null || iso(value.expiresAt))
    );
  return false;
}
