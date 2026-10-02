import {
  CLASSIC_MACRO_MAX_BYTES,
  classicMacroSlots,
  classicMacroReferencesKnown,
  classicMacroBinding,
  validClassicMacroBinding,
  encodeClassicMacroBinding,
  encodeClassicMacroOperation,
  decodeClassicMacroReply,
  encodeClassicMacroEvents,
  classicMacroCapabilities,
  type ClassicMacroDialect,
  type ClassicMacroOperation,
  type ClassicMacroSnapshot
} from './compx-classic-macros';
import {
  COMPX_CLASSIC_BUTTON_ACTIONS,
  compxClassicKeyboardUsages,
  compxClassicActionId,
  compxClassicKeyboard,
  compxClassicParameters,
  validCompxClassicKeyboard,
  validCompxClassicParameters,
  compxClassicParameterRow
} from './compx-classic-buttons';
import type {
  DeviceDpiTable,
  DeviceSettingGroup,
  DeviceKeyboardBinding,
  DeviceMacroEvent,
  DeviceMacroBinding,
  DeviceMacroStore
} from './settings-types';
import {
  GWOLVES_MACRO_MAX_BYTES,
  GWOLVES_MACRO_MAX_EVENTS,
  GWOLVES_MACRO_BUTTON_IDS,
  GWOLVES_MACRO_MODIFIERS,
  encodeGwolvesMacroEvents,
  decodeGwolvesMacroEvents,
  validGwolvesMacroBinding,
  gwolvesMacroBinding,
  gwolvesMacroBindingRow,
  encodeGwolvesMacroOperation,
  decodeGwolvesMacroReply,
  type GwolvesMacroOperation,
  type GwolvesStoredBinding
} from './compx-codec';
import { DeviceError, type SettingKey } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { COMPX_DEVICES } from './adapter-metadata';
import { COMPX_CONFIG_CANDIDATES, type CompxConfigCandidate } from './compx-candidates';
import type { HidCollection, HidDevice, HidReport } from '../hid';
import {
  decodeCompxSetting,
  encodeCompxLod,
  compxLodValue,
  GWOLVES_BUTTON_ACTIONS,
  GWOLVES_KEYBOARD_USAGES,
  compxKeyboardBinding,
  validGwolvesKeyboardBinding,
  compxButtonActionId,
  validCompxRgb,
  decodeCompxButton,
  type CompxRgb,
  type CompxLightingEffect,
  type CompxAdvancedSettings,
  type CompxAdvancedRead,
  readCompxActiveStage,
  readCompxBattery,
  readCompxDpiStages,
  decodeCompxFirmware,
  readCompxPolling,
  decodeCompxProfile,
  decodeCompxReply,
  decodeCompxWriteReply,
  decodeCompxMouseIdentity,
  encodeCompxRead,
  encodeCompxWrite,
  validCompxDpi,
  type CompxWrite,
  type CompxDialect,
  type CompxDpiStage,
  type CompxQuery
} from './compx-codec';

export interface CompxAdapterMatch {
  adapterId: 'compx-page-readonly' | 'compx-page-config';
  model: string;
  vendorId: number;
  productId: number;
  connection: 'wired' | 'receiver';
  target: 0 | 2;
  dialect: CompxDialect;
  hardwareVerified: false;
  evidence: string[];
  writeMode: 'read-only' | 'experimental-device';
  configuration?: CompxConfigCandidate;
}
interface GwolvesMacroSnapshot {
  totalBytes: number;
  freeBytes: number;
  slots: { id: number; size: number; data?: number[] }[];
  bindings: GwolvesStoredBinding[];
}
/** Every write re-emits a whole record, so a write may only start from a snapshot in
 *  which each field it preserves was actually decoded. writeMode already becomes
 *  read-only when anything degraded; this makes that invariant checkable at the boundary
 *  instead of assumed. The code says when it failed: 'read-only' before a write,
 *  'write-unconfirmed' on the readback after one. */
type CompxDecodedTelemetry = CompxDeviceState['telemetry'] & {
  dpiX: number;
  dpiY: number;
  dpiStages: CompxDpiStage[];
  activeStage: number;
};
function requireDecodedSnapshot(
  state: CompxDeviceState,
  code: 'read-only' | 'write-unconfirmed'
): asserts state is CompxDeviceState & { telemetry: CompxDecodedTelemetry } {
  const t = state.telemetry;
  // Pro review PR20-01: this guard checked only the four telemetry DPI fields, so a
  // snapshot that had been published read-only for some other reason — an unknown
  // battery percentage, an unknown polling code — still satisfied it, and the macro
  // paths never looked at writeMode at all. read-only is now part of the same assert.
  if (
    state.writeMode !== 'experimental-device' ||
    t.dpiX === undefined ||
    t.dpiY === undefined ||
    !t.dpiStages ||
    t.activeStage === undefined
  ) {
    throw new DeviceError(
      code,
      'CompX writes need a fully decoded writable snapshot; a read-only state cannot confirm a write.'
    );
  }
}
export interface CompxDeviceState {
  adapterId: 'compx-page-readonly' | 'compx-page-config';
  model: string;
  protocolVersion: 'CompX page-command';
  connection: 'wired' | 'receiver';
  hardwareVerified: false;
  identityVerified: false;
  writeMode: 'read-only' | 'experimental-device';
  dpi?: { axes: 'xy'; current: number; min: number; max: number; step: number; editableStages: number[] };
  dpiTable?: DeviceDpiTable;
  settingGroups?: DeviceSettingGroup[];
  macros?: DeviceMacroStore;
  featureIssues?: { feature: 'buttons' | 'macros' | 'power' | 'dpi' | 'polling-rate'; message: string }[];
  buttonActions?: {
    actions: {
      id: string;
      label: { zh: string; en: string };
      category?: 'mouse' | 'dpi' | 'sensor' | 'media' | 'keyboard' | 'macro';
    }[];
    buttons: {
      id: number;
      current: string;
      options: string[];
      keyboard?: DeviceKeyboardBinding;
      macro?: DeviceMacroBinding;
      parameters?: Record<string, number>;
    }[];
    parameters?: { actionId: string; fields: Omit<DeviceSettingGroup['fields'][number], 'current'>[] }[];
    macro?: { actionId: string; modes: ('repeat' | 'hold' | 'toggle')[] };
    keyboard?: {
      actionId: string;
      usages: { usage: number; label: { zh: string; en: string } }[];
      modifierMask: number;
    };
  };
  dpiColors?: { colors: CompxRgb[] };
  buttonMappings?: { buttons: { id: number; current: number; options: number[] }[] };
  activeDpiStage?: { current: number; options: number[] };
  pollingRate?: { current: number; options: number[] };
  liftOffDistance?: { current: number; options: number[] };
  debounce?: { current: number; min: number; max: number; step: number };
  motionSync?: { current: boolean };
  angleSnapping?: { current: boolean };
  angleTuning?: { current: number; min: number; max: number; step: number };
  sleepTimeout?: { current: number; min: number; max: number; step: number; values: number[] };
  evidenceLevel: 'source-reviewed-synthetic-tested' | 'source-capture-replayed';
  telemetry: {
    classicMacroStore?: ClassicMacroSnapshot;
    gwolvesMacroStore?: GwolvesMacroSnapshot;
    firmware: string;
    activeProfile?: number;
    settingsIndex?: number;
    dpiX?: number;
    dpiY?: number;
    dpiStages?: CompxDpiStage[];
    activeStage?: number;
    pollingRateHz?: number;
    pollingRateCode?: number;
    batteryPercent?: number;
    charging?: boolean;
    compxSettings?: CompxAdvancedSettings;
    sleepTimeoutSeconds?: number | null;
  };
}
export interface CompxSessionOptions {
  hidApi?: HidHost;
  timeoutMs?: number;
}
export interface CompxReadSession extends EventTarget {
  connect(): Promise<CompxDeviceState>;
  read(): Promise<CompxDeviceState>;
  setDpi(value: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setPollingRate(value: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setDebounce(value: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setAngleTuning(value: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setSleepTimeout(minutes: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState>;
  setButtonAction(button: number, actionId: string, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setButtonParameters(
    button: number,
    actionId: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState>;
  setDpiColor(stage: number, color: CompxRgb, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setButtonMapping(button: number, action: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<CompxDeviceState>;
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState>;
  setMacro(slot: number, events: DeviceMacroEvent[], consent?: { confirm: true }): Promise<CompxDeviceState>;
  deleteMacro(slot: number, consent?: { confirm: true }): Promise<CompxDeviceState>;
  setMacroBinding(
    button: number,
    binding: DeviceMacroBinding,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState>;
  cancel(): void;
  disconnect(): Promise<void>;
}
const SOURCE =
  'https://github.com/OpenMouse-Project/mouse-protocol/blob/eb9de5d9574b626fbb40a445edeb4aeafbdfe2bf/';

function bytes(report: HidReport): number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let total = 0;
  for (const item of report.items) {
    if (
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      item.reportCount < 1 ||
      item.reportCount > 1024
    )
      return -1;
    total += item.reportSize * item.reportCount;
  }
  return total % 8 ? -1 : total / 8;
}

export function matchCompxAdapter(device: HidDevice): CompxAdapterMatch | null {
  if (
    !device ||
    !Number.isInteger(device.vendorId) ||
    !Number.isInteger(device.productId) ||
    !Array.isArray(device.collections)
  )
    return null;
  const configuration = COMPX_CONFIG_CANDIDATES.find(
    item => item.vendorId === device.vendorId && item.productId === device.productId
  );
  const candidate = configuration
    ? ([configuration.model, configuration.connection, configuration.target] as const)
    : COMPX_DEVICES[`${device.vendorId.toString(16)}:${device.productId.toString(16)}`];
  if (!candidate || device.collections.some(collection => !collection)) return null;
  const pending: { collection: HidCollection; depth: number; protectedParent: boolean }[] =
    device.collections.map(collection => ({
      collection,
      depth: 0,
      protectedParent: collection.usagePage < 0xff00
    }));
  let visited = 0;
  let valid = 0;
  let reports = 0;
  while (pending.length) {
    const { collection, depth, protectedParent } = pending.shift()!;
    if (++visited > 64 || depth > 8 || !collection || !Array.isArray(collection.featureReports)) return null;
    if (
      !Number.isInteger(collection.usagePage) ||
      collection.usagePage < 0 ||
      collection.usagePage > 65535 ||
      !Number.isInteger(collection.usage) ||
      collection.usage < 0 ||
      collection.usage > 65535
    )
      return null;
    for (const report of collection.featureReports) {
      if (!report) return null;
      if (report.reportId !== 0) continue;
      reports++;
      const vendor =
        Number.isInteger(collection.usagePage) &&
        collection.usagePage >= 0xff00 &&
        collection.usagePage <= 0xffff;
      const knownDescriptor =
        configuration?.dialect === 'gwolves' ||
        device.vendorId === 0x37b0 ||
        (device.vendorId === 0x373e && [0x006a, 0x006b].includes(device.productId));
      const preciseUsage = !knownDescriptor || (collection.usagePage === 0xffff && collection.usage === 0);
      if (!protectedParent && vendor && preciseUsage && bytes(report) === 64) valid++;
    }
    if (Array.isArray(collection.children))
      pending.push(
        ...collection.children.map(child => ({
          collection: child,
          depth: depth + 1,
          protectedParent: protectedParent || collection.usagePage < 0xff00
        }))
      );
  }
  if (valid !== 1 || reports !== 1) return null;
  const dialect: CompxDialect =
    configuration?.dialect ??
    (device.vendorId === 0x373e && [0x006a, 0x006b].includes(device.productId) ? 'koone-r11' : 'lamzu');
  return {
    adapterId: configuration ? 'compx-page-config' : 'compx-page-readonly',
    writeMode: configuration ? 'experimental-device' : 'read-only',
    ...(configuration ? { configuration } : {}),
    dialect,
    model: candidate[0],
    connection: candidate[1],
    target: candidate[2],
    vendorId: device.vendorId,
    productId: device.productId,
    hardwareVerified: false,
    evidence: configuration
      ? [
          configuration.dialect === 'gwolves'
            ? 'https://www.mouse.fit/Config/env-models.json'
            : configuration.dialect === 'wlmouse'
              ? 'https://gm.wlmouse.gg/Config/env-models.json'
              : 'https://www.lamzu.net/Config/env-models.json',
          '/docs/compatibility#docs-adapter-scope'
        ]
      : [
          ...(dialect === 'koone-r11'
            ? ['https://preludia.net/panel/', '/docs/compatibility#docs-ko-one']
            : []),
          `${SOURCE}src/lamzu/index.ts`,
          `${SOURCE}src/drivers/lamzu/hid.ts`,
          `${SOURCE}docs/lamzu-inca-testing.md`
        ]
  };
}

// Battery/charging may change naturally. Every captured configuration field,
// including inactive X/Y stages, must stay equal except the explicit setting.
function sameConfiguration(a: CompxDeviceState, b: CompxDeviceState): boolean {
  const settings = (state: CompxDeviceState) => {
    const t = state.telemetry;
    return [
      t.firmware,
      t.activeProfile,
      t.settingsIndex,
      t.dpiStages,
      t.activeStage,
      t.pollingRateHz,
      t.pollingRateCode,
      t.compxSettings,
      t.gwolvesMacroStore,
      t.classicMacroStore
    ];
  };
  return JSON.stringify(settings(a)) === JSON.stringify(settings(b));
}

type Change =
  | 'dpi'
  | 'rate'
  | 'stage'
  | 'liftOffDistance'
  | 'debounce'
  | 'motionSync'
  | 'angleSnapping'
  | 'angleTuning'
  | 'sleepTimeout';

/** The setting, and the stage it names, that a scalar change writes. */
function changeTarget(kind: Change, value: number, stage?: number): WriteTarget {
  if (kind === 'dpi') return stage === undefined ? { setting: 'dpi' } : { setting: 'dpiStage', item: stage };
  if (kind === 'rate') return { setting: 'pollingRate' };
  if (kind === 'stage') return { setting: 'activeDpiStage', item: value };
  return { setting: kind };
}

class Session extends HidSession<CompxDeviceState> implements CompxReadSession {
  private firmwareSignature?: string;

  constructor(
    device: HidTransport,
    private readonly match: CompxAdapterMatch,
    options: CompxSessionOptions
  ) {
    super(device, options, { label: 'CompX', timeoutMs: options.timeoutMs ?? 1800 });
  }

  protected identityHolds(): boolean {
    const now = matchCompxAdapter(this.device);
    return (
      !!now &&
      now.vendorId === this.match.vendorId &&
      now.productId === this.match.productId &&
      now.target === this.match.target &&
      now.adapterId === this.match.adapterId &&
      now.dialect === this.match.dialect
    );
  }

  // Vendor settle delays are separate from bounded HID I/O; cancellation
  // interrupts them immediately, even when timeoutMs is shorter than a delay.
  // The classic macro tests stub pause() on the session to skip the waits.
  private pause(ms: number): Promise<void> {
    return this.sleep(ms);
  }

  private async query(
    operation: CompxQuery['operation'],
    profile?: number,
    button?: number
  ): Promise<Uint8Array> {
    const query: CompxQuery = {
      target: operation === 'mouse-identity' ? 1 : this.match.target,
      dialect: this.match.dialect,
      operation,
      ...(profile === undefined ? {} : { profile }),
      ...(button === undefined ? {} : { button }),
      ...(operation === 'light-brightness'
        ? { lightingSelector: this.match.connection === 'wired' ? (1 as const) : (0 as const) }
        : {})
    };
    await this.io(() => this.device.sendFeatureReport!(0, encodeCompxRead(query)));
    const common = ['koone-r11', 'gwolves'].includes(this.match.dialect)
      ? 20
      : this.match.dialect === 'wlmouse'
        ? 30
        : 15;
    const settle =
      operation === 'firmware' && ['wlmouse', 'gwolves'].includes(this.match.dialect)
        ? 200
        : ['firmware', 'battery', 'dpi-stages'].includes(operation)
          ? 100
          : operation === 'dpi-colors'
            ? this.match.dialect === 'wlmouse'
              ? 100
              : this.match.dialect === 'gwolves'
                ? 50
                : 30
            : common;
    await this.pause(settle);
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = decodeCompxReply(await this.io(() => this.device.receiveFeatureReport!(0)), query);
      if (response.status === 'ready') {
        if (['dpi-stages', 'dpi-stage'].includes(operation)) await this.pause(common);
        return response.payload;
      }
      if (attempt < 7) await this.pause(common);
    }
    throw this.fail('device-not-ready', 'CompX device did not return a ready response.');
  }

  connect(): Promise<CompxDeviceState> {
    return this.enqueue(async () => {
      if (this.state) return this.readState();
      await this.open();
      return this.readState();
    });
  }

  private async readState(publish = true): Promise<CompxDeviceState> {
    this.requireOpen();
    const dialect = this.match.dialect;
    const gwolves = dialect === 'gwolves';
    const config = this.match.configuration;
    if (gwolves) await this.verifyReceiverMouse();
    const firmwareBytes = await this.query('firmware');
    const firmware = decodeCompxFirmware(firmwareBytes, dialect);
    const profile = gwolves ? undefined : decodeCompxProfile(await this.query('profile'), dialect);
    // R11 returns active profile 0 but uses device/settings index 1. Do not
    // generalize this into profile+1 or claim unrecorded profile contexts.
    if (dialect === 'koone-r11' && profile !== 0)
      throw this.fail('unsupported', 'KO-ONE profile is outside the recorded R11 scope.');
    const settingsIndex = config?.fixedSettingsIndex ?? (dialect === 'koone-r11' ? 1 : profile!);
    // Framing, the profile echo and the stage-count bounds stay fatal inside the codec.
    // Only the values the compx-value-audit cleared reach here as nulls.
    const stageReading = readCompxDpiStages(
      await this.query('dpi-stages', settingsIndex),
      settingsIndex,
      dialect
    );
    const stages = stageReading.stages;
    const activeReading = readCompxActiveStage(
      await this.query('dpi-stage', settingsIndex),
      settingsIndex,
      stages.length,
      dialect
    );
    const activeStage = activeReading.stage;
    const ratePayload = await this.query('polling-rate', settingsIndex);
    const rateReading = readCompxPolling(ratePayload, settingsIndex);
    const rate = rateReading.rate;
    const batteryReading = readCompxBattery(await this.query('battery'));
    const valueIssues: { feature: 'dpi' | 'polling-rate' | 'power'; message: string }[] = [
      ...stageReading.issues.map(message => ({ feature: 'dpi' as const, message })),
      ...(activeReading.issue ? [{ feature: 'dpi' as const, message: activeReading.issue }] : []),
      // The G-Wolves exception is deliberate and predates this round; Pro review PR20-03
      // proposed flattening it. Not applied, because this round's rule — an unread value
      // makes the whole device read-only — rests on "a field we cannot read is a field we
      // cannot preserve across a write", and that does not hold here. G-Wolves DPI writes
      // are targeted page commands that never carry the rate byte, and the post-write
      // readback compares the whole settings block, so an unknown rate code is proven to
      // survive rather than assumed to. The rate control itself is still withheld and
      // setPollingRate still refuses. Every other dialect keeps rateWritable in `writable`
      // below, so only G-Wolves may edit DPI while its rate code is unreadable.
      ...(rateReading.issue && !gwolves
        ? [{ feature: 'polling-rate' as const, message: rateReading.issue }]
        : []),
      ...batteryReading.issues.map(message => ({ feature: 'power' as const, message }))
    ];
    const validContext = settingsIndex >= 1 && settingsIndex <= (config?.profileCount ?? 255);
    const advanced =
      config && validContext ? await this.readAdvanced(settingsIndex, config, firmware) : undefined;
    const finalProfile = gwolves ? undefined : decodeCompxProfile(await this.query('profile'), dialect);
    if (finalProfile !== profile)
      throw this.fail('changed-during-read', 'CompX profile changed during the read. Reconnect to refresh.');
    const finalStageReading = readCompxDpiStages(
      await this.query('dpi-stages', settingsIndex),
      settingsIndex,
      dialect
    );
    const finalActiveReading = readCompxActiveStage(
      await this.query('dpi-stage', settingsIndex),
      settingsIndex,
      finalStageReading.stages.length,
      dialect
    );
    const finalRatePayload = await this.query('polling-rate', settingsIndex);
    const finalRateReading = readCompxPolling(finalRatePayload, settingsIndex);
    // Stability is compared on the raw bytes, not the decoded values, so a change
    // inside a field that degraded to null is still detected rather than hidden.
    if (
      JSON.stringify(finalStageReading.raw) !== JSON.stringify(stageReading.raw) ||
      finalActiveReading.raw !== activeReading.raw ||
      finalRateReading.raw !== rateReading.raw
    ) {
      throw this.fail('changed-during-read', 'CompX settings changed during the read. Reconnect to refresh.');
    }
    if (
      config?.dpiXyEnable &&
      advanced &&
      advanced.dpiXy !==
        decodeCompxSetting(await this.query('dpi-xy', settingsIndex), settingsIndex, 'dpi-xy', config.dialect)
    )
      throw this.fail('changed-during-read', 'CompX DPI axes changed during the read.');
    if (config?.dpiXyEnable && advanced) {
      const buttons = [];
      for (let button = 1; button <= 5; button++)
        buttons.push(
          decodeCompxButton(await this.query('button-mapping', settingsIndex, button), settingsIndex, button)
        );
      if (JSON.stringify(buttons) !== JSON.stringify(advanced.buttonAssignments))
        throw this.fail('changed-during-read', 'CompX button assignments changed during the read.');
      for (const [key, operation] of [
        ['hyperMode', 'hyper-mode'],
        ['trackingMode', 'tracking-mode']
      ] as const) {
        if (
          advanced[key] !== undefined &&
          advanced[key] !==
            decodeCompxSetting(
              await this.query(operation, settingsIndex),
              settingsIndex,
              operation,
              config.dialect
            )
        )
          throw this.fail('changed-during-read', 'CompX performance mode changed during the read.');
      }
      if ([...(await this.query('firmware'))].join(',') !== [...firmwareBytes].join(','))
        throw this.fail('changed-during-read', 'CompX firmware changed during the read.');
    }
    if (gwolves) {
      const repeatedAdvanced = await this.readAdvanced(settingsIndex, config!, firmware);
      if (
        finalRatePayload[1] !== ratePayload[1] ||
        JSON.stringify(advanced) !== JSON.stringify(repeatedAdvanced)
      )
        throw this.fail('changed-during-read', 'G-Wolves settings changed during the read.');
      await this.verifyReceiverMouse();
    }
    const macroStore =
      gwolves &&
      firmware === '0.0.9.4' &&
      firmwareBytes.length === 6 &&
      firmwareBytes[4] === 0x56 &&
      firmwareBytes[5] === 0x08
        ? await this.readMacroStore()
        : undefined;
    if (macroStore) {
      const repeated = await this.readMacroStore();
      if (JSON.stringify(macroStore) !== JSON.stringify(repeated))
        throw this.fail('changed-during-read', 'G-Wolves macro store changed during the read.');
      for (const row of advanced!.buttonAssignments!) {
        const native = macroStore.bindings.find(binding => binding.id === row.id && binding.mode === 0)!;
        if (native.type !== row.type || JSON.stringify(native.data) !== JSON.stringify(row.data))
          throw this.fail('changed-during-read', 'G-Wolves macro references changed during the read.');
      }
      if ([...(await this.query('firmware'))].join(',') !== [...firmwareBytes].join(','))
        throw this.fail('changed-during-read', 'G-Wolves macro firmware changed during the read.');
      await this.verifyReceiverMouse();
    }
    const dpiMax = advanced?.sensorModel === 1 ? Math.min(config!.dpiMax, 26000) : config?.dpiMax;
    const contextWritable = !!config && validContext && stages.length <= config.maxStages;
    const dpiWritable =
      contextWritable &&
      stages.every(stage => !!stage && validCompxDpi(stage.x, dpiMax) && validCompxDpi(stage.y, dpiMax));
    const rateWritable = contextWritable && rate !== undefined && config.pollingRates.includes(rate);
    const advancedCaps =
      advanced && contextWritable && stages.every(stage => stage)
        ? this.advancedCapabilities(advanced, config!, stages as CompxDpiStage[])
        : {};
    // gwolves omits rateWritable on purpose: see the PR20-03 note above.
    const writable = gwolves ? contextWritable : !!(dpiWritable && rateWritable);
    const classicStore =
      writable && ['lamzu', 'wlmouse'].includes(dialect) ? await this.readClassicMacroStore() : undefined;
    if (classicStore) {
      const repeated = await this.readClassicMacroStore();
      if (JSON.stringify(classicStore) !== JSON.stringify(repeated))
        throw this.fail('changed-during-read', 'Classic macro settings changed during the read.');
      for (const row of advanced!.buttonAssignments!) {
        const native = classicStore.bindings.find(b => b.profile === profile && b.id === row.id);
        if (native && (native.type !== row.type || JSON.stringify(native.data) !== JSON.stringify(row.data)))
          throw this.fail('changed-during-read', 'Classic macro button references changed during the read.');
      }
      if (decodeCompxProfile(await this.query('profile'), dialect) !== profile)
        throw this.fail('changed-during-read', 'Classic macro profile changed during the read.');
      if ([...(await this.query('firmware'))].join(',') !== [...firmwareBytes].join(','))
        throw this.fail('changed-during-read', 'Classic macro firmware changed during the read.');
      await this.verifyReceiverMouse();
    }
    this.check();
    // A write re-emits a whole record, so any undecoded value stops every write.
    const degraded = valueIssues.length > 0;
    const active = activeStage === null ? null : (stages[activeStage - 1] ?? null);
    const everyStageRead = stages.every(stage => stage);
    const state: CompxDeviceState = {
      adapterId: this.match.adapterId,
      model: this.match.model,
      protocolVersion: 'CompX page-command',
      connection: this.match.connection,
      hardwareVerified: false,
      identityVerified: false,
      writeMode: writable && !degraded ? 'experimental-device' : 'read-only',
      ...(writable && !degraded && dpiWritable && active
        ? {
            dpi: {
              axes: 'xy',
              current: active.x,
              min: 50,
              max: dpiMax!,
              step: 50,
              editableStages: stages.map((_, index) => index + 1)
            }
          }
        : {}),
      ...((gwolves || (config?.dpiXyEnable && advanced?.dpiXy === 1)) && writable && !degraded && dpiWritable
        ? {
            dpiTable: {
              min: 50,
              max: dpiMax!,
              step: 50,
              minStages: 1,
              maxStages: config!.maxStages,
              axes: 'independent' as const,
              ...(gwolves ? {} : { modeGroupId: 'dpiAxes' })
            }
          }
        : {}),
      ...(writable && !degraded && activeStage !== null
        ? { activeDpiStage: { current: activeStage, options: stages.map((_, index) => index + 1) } }
        : {}),
      ...(writable && !degraded && rateWritable && rate !== undefined
        ? { pollingRate: { current: rate, options: [...config!.pollingRates] } }
        : {}),
      evidenceLevel: dialect === 'koone-r11' ? 'source-capture-replayed' : 'source-reviewed-synthetic-tested',
      ...(writable && !degraded ? advancedCaps : {}),
      telemetry: {
        ...(classicStore ? { classicMacroStore: classicStore } : {}),
        ...(macroStore ? { gwolvesMacroStore: macroStore } : {}),
        firmware,
        ...(gwolves ? { settingsIndex, pollingRateCode: ratePayload[1] } : { activeProfile: profile }),
        ...(active ? { dpiX: active.x, dpiY: active.y } : {}),
        // Withheld whole rather than shortened: a partial list would read as if a later
        // stage's value belonged to an earlier stage number.
        ...(everyStageRead ? { dpiStages: stages as CompxDpiStage[] } : {}),
        ...(activeStage === null ? {} : { activeStage }),
        ...(rate === undefined ? {} : { pollingRateHz: rate }),
        ...(batteryReading.percent === null ? {} : { batteryPercent: batteryReading.percent }),
        ...(batteryReading.charging === null ? {} : { charging: batteryReading.charging }),
        ...(advanced
          ? {
              compxSettings: advanced,
              sleepTimeoutSeconds: [0, 0xff00, 0xffff].includes(advanced.sleepSeconds)
                ? null
                : advanced.sleepSeconds
            }
          : {})
      }
    };
    if (degraded) state.featureIssues = [...(state.featureIssues ?? []), ...valueIssues];
    if (macroStore && writable) this.macroCapabilities(state, macroStore);
    if (classicStore) this.publishClassicMacros(state, classicStore);
    this.firmwareSignature = [...firmwareBytes].join(',');
    if (publish) return this.showState(state);
    return structuredClone(state);
  }

  private async classicMacroOperation(op: ClassicMacroOperation): Promise<number[]> {
    const dialect = this.match.dialect as ClassicMacroDialect;
    await this.io(() => this.device.sendFeatureReport!(0, encodeClassicMacroOperation(op, dialect)));
    await this.pause(30);
    for (let n = 0; n < 8; n++) {
      const reply = decodeClassicMacroReply(
        await this.io(() => this.device.receiveFeatureReport!(0)),
        op,
        dialect
      );
      if (!reply.pending) return reply.payload;
      if (n < 7) await this.pause(30);
    }
    throw this.fail('device-not-ready', 'Classic macro response did not complete.');
  }
  private async readClassicMacroStore(): Promise<ClassicMacroSnapshot> {
    const slots: ClassicMacroSnapshot['slots'] = [],
      bindings: ClassicMacroSnapshot['bindings'] = [];
    for (let id = 1; id <= classicMacroSlots(this.match.dialect as ClassicMacroDialect); id++) {
      try {
        const payload = await this.classicMacroOperation({ operation: 'size', slot: id }),
          size = payload.slice(2).reduce((a, b) => a * 256 + b, 0);
        const slot: ClassicMacroSnapshot['slots'][number] = { id, size };
        if (size <= CLASSIC_MACRO_MAX_BYTES) {
          slot.data = [];
          for (let offset = 0; offset < size; offset += 50)
            slot.data.push(
              ...(
                await this.classicMacroOperation({
                  operation: 'read',
                  slot: id,
                  offset,
                  count: Math.min(50, size - offset)
                })
              ).slice(7)
            );
        }
        slots.push(slot);
      } catch (error) {
        this.check();
        slots.push({ id, issue: error instanceof Error ? error.message : String(error) });
      }
    }
    // Storage is global. Read the five normal buttons in all three native
    // profiles before offering replacement or deletion of an unreferenced slot.
    for (let profile = 1; profile <= 3; profile++)
      for (let id = 1; id <= 5; id++) {
        try {
          bindings.push({
            profile,
            ...decodeCompxButton(await this.query('button-mapping', profile, id), profile, id)
          });
        } catch {
          this.check();
        }
      }
    return { slots, bindings };
  }
  private publishClassicMacros(state: CompxDeviceState, store: ClassicMacroSnapshot): void {
    const dialect = this.match.dialect as ClassicMacroDialect;
    state.macros = classicMacroCapabilities(store, dialect);
    const issues = store.slots.filter(s => s.issue).map(s => `Slot ${s.id}: ${s.issue}`);
    if (!classicMacroReferencesKnown(store, dialect))
      issues.push('Some profile button references could not be read or decoded.');
    // Pro review PR20-05: this assigned, so a macro diagnostic erased the dpi/power value
    // issues already collected for this read — losing the very reason the device is
    // read-only. Macro diagnostics are appended to them.
    if (issues.length) (state.featureIssues ??= []).push({ feature: 'macros', message: issues.join(' ') });
    if (state.writeMode === 'read-only') for (const slot of state.macros.slots) slot.editable = false;
    const actions = state.buttonActions;
    if (!actions) return;
    const contents = (id: number) =>
      state.macros!.slots.some(s => s.id === id && s.byteLength > 0 && s.events?.length);
    const defined = state.macros.slots.some(s => contents(s.id));
    const rows = state.telemetry.compxSettings!.buttonAssignments!,
      leftCount = rows.filter(r => compxClassicActionId(r, dialect) === 'mouse.left').length;
    // An established reference remains replaceable even when its slot is empty
    // or unreadable. Contents are required only when creating a new binding.
    if (defined || rows.some(row => classicMacroBinding(row, dialect))) {
      actions.actions.push({
        id: 'macro.binding',
        label: { zh: '设备宏', en: 'Device macro' },
        category: 'macro'
      });
      actions.macro = { actionId: 'macro.binding', modes: ['repeat', 'hold', 'toggle'] };
    }
    for (const row of rows) {
      const macro = classicMacroBinding(row, dialect),
        existing = actions.buttons.find(b => b.id === row.id);
      if (macro)
        actions.buttons.push({
          id: row.id,
          current: 'macro.binding',
          macro,
          options: leftCount === 0 ? ['macro.binding', 'mouse.left'] : actions.actions.map(a => a.id)
        });
      else if (
        existing &&
        defined &&
        leftCount > 0 &&
        !(existing.current === 'mouse.left' && leftCount === 1)
      )
        existing.options.push('macro.binding');
    }
    actions.buttons.sort((a, b) => a.id - b.id);
  }
  private replaceClassicBinding(
    state: CompxDeviceState,
    row: { id: number; type: number; data: number[] }
  ): void {
    const bindings = state.telemetry.classicMacroStore?.bindings;
    const i = bindings?.findIndex(b => b.profile === state.telemetry.activeProfile && b.id === row.id) ?? -1;
    if (bindings && i >= 0)
      bindings[i] = {
        profile: state.telemetry.activeProfile!,
        id: row.id,
        type: row.type,
        data: [...row.data]
      };
  }
  private classicMacroChange(
    slot: number,
    events: DeviceMacroEvent[] | undefined,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState> {
    const unavailable = 'Read the complete macro contents and profile references before editing.';
    return this.writeSetting({ setting: 'macro', item: slot }, consent, () => {
      const shownSlot = this.state?.macros?.slots.find(s => s.id === slot);
      if (!this.state || !shownSlot?.editable)
        throw this.fail('read-only', unavailable, { keepSession: true, setting: 'macro' });
      if (events === undefined && !shownSlot.deletable)
        throw this.fail('rule-violation', 'Unbind this macro before deleting it.', {
          keepSession: true,
          setting: 'macro',
          params: { rule: 'unbind-before-delete' }
        });
      const data = events
        ? encodeClassicMacroEvents(events, this.match.dialect as ClassicMacroDialect)
        : undefined;
      const shown = structuredClone(this.state),
        signature = this.firmwareSignature;
      return async () => {
        if (!this.state || !sameConfiguration(shown, this.state) || signature !== this.firmwareSignature)
          throw this.fail('stale', 'Classic macro settings changed since this request.');
        await this.verifyReceiverMouse();
        const before = await this.readState(false);
        requireDecodedSnapshot(before, 'read-only');
        const beforeSlot = before.macros?.slots.find(s => s.id === slot);
        if (
          !sameConfiguration(shown, before) ||
          signature !== this.firmwareSignature ||
          !beforeSlot?.editable ||
          (events === undefined && !beforeSlot.deletable)
        )
          throw this.fail('stale', 'Classic macro contents or references changed since the displayed read.');
        const old = before.telemetry.classicMacroStore!.slots.find(s => s.id === slot)!;
        if (data ? JSON.stringify(data) === JSON.stringify(old.data) : old.size === 0)
          return this.showState(before);
        const expected = structuredClone(before);
        await this.verifyReceiverMouse();
        if (data) {
          await this.sending(() =>
            this.classicMacroOperation({ operation: 'allocate', slot, size: data.length })
          );
          const size = (await this.verifying(() => this.classicMacroOperation({ operation: 'size', slot })))
            .slice(2)
            .reduce((a, b) => a * 256 + b, 0);
          if (size !== data.length)
            throw this.fail(
              'readback-mismatch',
              'Classic macro allocation readback mismatch. The allocation may have applied.'
            );
          for (let offset = 0; offset < data.length; offset += 51) {
            await this.verifyReceiverMouse();
            const chunk = data.slice(offset, offset + 51);
            await this.sending(() =>
              this.classicMacroOperation({ operation: 'write', slot, offset, data: chunk })
            );
            const read: number[] = [];
            await this.verifying(async () => {
              for (let i = 0; i < chunk.length; i += 50)
                read.push(
                  ...(
                    await this.classicMacroOperation({
                      operation: 'read',
                      slot,
                      offset: offset + i,
                      count: Math.min(50, chunk.length - i)
                    })
                  ).slice(7)
                );
            });
            if (JSON.stringify(read) !== JSON.stringify(chunk))
              throw this.fail(
                'readback-mismatch',
                'Classic macro chunk readback mismatch. The upload may be partial.'
              );
          }
        } else {
          await this.sending(() => this.classicMacroOperation({ operation: 'delete', slot }));
        }
        const slots = expected.telemetry.classicMacroStore!.slots;
        slots[slots.findIndex(s => s.id === slot)] = { id: slot, size: data?.length ?? 0, data: data ?? [] };
        const after = await this.verifying(() => this.readState(false));
        await this.verifyReceiverMouse();
        requireDecodedSnapshot(after, 'write-unconfirmed');
        if (signature !== this.firmwareSignature || !sameConfiguration(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Classic macro full readback mismatch. Reconnect and inspect the device.'
          );
        return this.showState(after);
      };
    });
  }
  private classicMacroBind(
    button: number,
    binding: DeviceMacroBinding,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState> {
    const dialect = this.match.dialect as ClassicMacroDialect;
    const available = (state: CompxDeviceState, target: DeviceMacroBinding = binding) =>
      state.writeMode === 'experimental-device' &&
      state.buttonActions?.buttons.find(b => b.id === button)?.options.includes('macro.binding') &&
      state.macros?.slots.some(s => s.id === target.slot && s.byteLength > 0 && s.events?.length);
    const unavailable = 'Classic macro binding is unavailable. Keep a left-click binding.';
    return this.writeSetting({ setting: 'macroBinding', item: button }, consent, () => {
      if (!validClassicMacroBinding(binding, dialect) || !this.state || !available(this.state))
        throw this.fail('unavailable', unavailable, { keepSession: true, setting: 'macroBinding' });
      const captured = { ...binding },
        shown = structuredClone(this.state),
        signature = this.firmwareSignature;
      return async () => {
        if (!this.state || !sameConfiguration(shown, this.state) || signature !== this.firmwareSignature)
          throw this.fail('stale', 'Classic macro settings changed since this request.');
        await this.verifyReceiverMouse();
        const before = await this.readState(false);
        requireDecodedSnapshot(before, 'read-only');
        if (
          !sameConfiguration(shown, before) ||
          signature !== this.firmwareSignature ||
          !available(before, captured)
        )
          throw this.fail('stale', 'Classic macro settings changed since the displayed read.');
        const q = encodeClassicMacroBinding(before.telemetry.activeProfile!, button, captured, dialect),
          expected = structuredClone(before);
        const row = { id: button, type: q[9], data: [...q.slice(11, 11 + q[10])] };
        const rows = expected.telemetry.compxSettings!.buttonAssignments!;
        rows[rows.findIndex(r => r.id === button)] = row;
        this.replaceClassicBinding(expected, row);
        if (!sameConfiguration(before, expected)) {
          if (!rows.some(row => compxClassicActionId(row, dialect) === 'mouse.left'))
            throw this.fail('rule-violation', 'Keep at least one classic left-click binding.', {
              setting: 'macroBinding',
              params: { rule: 'keep-left-click' }
            });
          await this.verifyReceiverMouse();
          await this.sending(async () => {
            await this.io(() => this.device.sendFeatureReport!(0, q));
            await this.pause(30);
            let acknowledged = false;
            for (let n = 0; n < 8; n++) {
              const view = await this.io(() => this.device.receiveFeatureReport!(0));
              if (view.byteLength !== 64)
                throw this.fail('protocol', 'Invalid classic macro binding ACK length.');
              if (view.getUint8(0) === 0xa1) {
                acknowledged = true;
                break;
              }
              if (view.getUint8(0) !== 0xa0)
                throw this.fail('device-rejected', 'Classic macro binding was not acknowledged.');
              if (n < 7) await this.pause(30);
            }
            if (!acknowledged)
              throw this.fail('write-unconfirmed', 'Classic macro binding did not complete.');
          });
        }
        const after = await this.verifying(() => this.readState(false));
        await this.verifyReceiverMouse();
        requireDecodedSnapshot(after, 'write-unconfirmed');
        if (signature !== this.firmwareSignature || !sameConfiguration(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Classic macro binding readback mismatch. The binding may have applied.'
          );
        return this.showState(after);
      };
    });
  }

  private async macroOperation(operation: GwolvesMacroOperation): Promise<number[]> {
    await this.io(() => this.device.sendFeatureReport!(0, encodeGwolvesMacroOperation(operation)));
    await this.pause(operation.operation === 'chunk-read' ? 50 : 20);
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = decodeGwolvesMacroReply(
        await this.io(() => this.device.receiveFeatureReport!(0)),
        operation
      );
      if (!response.pending) return response.payload;
      if (attempt < 7) await this.pause(20);
    }
    throw this.fail(
      'device-not-ready',
      'G-Wolves macro command did not complete. Reconnect and inspect the device.'
    );
  }
  private async readMacroBinding(button: number, mode: 0 | 1): Promise<GwolvesStoredBinding> {
    const p = await this.macroOperation({ operation: 'binding-read', button, mode });
    return { id: button, mode, type: p[3], data: p.slice(5, 5 + p[4]) };
  }
  private async readMacroStore(): Promise<GwolvesMacroSnapshot> {
    const capacity = await this.macroOperation({ operation: 'capacity' }),
      u32 = (p: number[], start = 0) => p.slice(start, start + 4).reduce((a, b) => a * 256 + b, 0);
    const totalBytes = u32(capacity),
      freeBytes = u32(capacity, 4);
    if (totalBytes !== 102400 || freeBytes > totalBytes || freeBytes % 4096 !== 0)
      throw this.fail('unsupported', 'G-Wolves macro capacity is outside the reviewed firmware.');
    const countBytes = await this.macroOperation({ operation: 'count' }),
      count = countBytes[0] * 256 + countBytes[1];
    if (count > 31) throw this.fail('protocol', 'G-Wolves macro directory exceeds native capacity.');
    const ids: number[] = [];
    do {
      const p = await this.macroOperation({ operation: 'list', skip: ids.length }),
        n = p[0] * 256 + p[1];
      if (n !== Math.min(26, count - ids.length))
        throw this.fail('changed-during-read', 'G-Wolves macro directory changed during the read.');
      for (let i = 0; i < n; i++) ids.push(p[4 + i * 2] * 256 + p[5 + i * 2]);
    } while (ids.length < count);
    if (new Set(ids).size !== ids.length || ids.some(id => id < 1 || id > 65534))
      throw this.fail('protocol', 'Invalid G-Wolves macro directory IDs.');
    const slots: GwolvesMacroSnapshot['slots'] = [];
    for (const id of ids) {
      const p = await this.macroOperation({ operation: 'size', slot: id }),
        size = u32(p, 2);
      if (size < 1 || size > totalBytes)
        throw this.fail('protocol', 'Invalid G-Wolves macro allocation size.');
      const slot: GwolvesMacroSnapshot['slots'][number] = { id, size };
      if (id <= 3 && size <= GWOLVES_MACRO_MAX_BYTES) {
        slot.data = [];
        for (let offset = 0; offset < size; offset += 50) {
          const count = Math.min(50, size - offset),
            chunk = await this.macroOperation({ operation: 'chunk-read', slot: id, offset, count });
          slot.data.push(...chunk.slice(7));
        }
        const again = await this.macroOperation({ operation: 'size', slot: id });
        if (u32(again, 2) !== size)
          throw this.fail('changed-during-read', 'G-Wolves macro size changed while reading contents.');
      }
      slots.push(slot);
    }
    const bindings: GwolvesStoredBinding[] = [];
    for (const id of GWOLVES_MACRO_BUTTON_IDS)
      for (const mode of [0, 1] as const) bindings.push(await this.readMacroBinding(id, mode));
    return { totalBytes, freeBytes, slots: slots.sort((a, b) => a.id - b.id), bindings };
  }
  private macroStoreEditable(store: GwolvesMacroSnapshot): boolean {
    return (
      store.slots.length <= 3 &&
      store.slots.every(
        slot => slot.id <= 3 && slot.size <= GWOLVES_MACRO_MAX_BYTES && slot.data !== undefined
      ) &&
      store.freeBytes === store.totalBytes - store.slots.length * 4096 &&
      store.bindings.every(
        row =>
          ![16, 17, 18].includes(row.type) ||
          (!!gwolvesMacroBinding(row) && store.slots.some(slot => slot.id === gwolvesMacroBinding(row)!.slot))
      )
    );
  }
  private macroCapabilities(state: CompxDeviceState, store: GwolvesMacroSnapshot): void {
    // A read-only device offers no editable macro slot (PR20-01).
    const writable = state.writeMode === 'experimental-device' && this.macroStoreEditable(store);
    const slots = [1, 2, 3].map(id => {
      const slot = store.slots.find(slot => slot.id === id),
        events = slot?.data === undefined ? undefined : decodeGwolvesMacroEvents(slot.data);
      return {
        id,
        byteLength: slot?.size ?? 0,
        editable: writable && (!slot || events !== undefined),
        ...(!slot ? { events: [] } : events ? { events } : {}),
        references: store.bindings.filter(row => gwolvesMacroBinding(row)?.slot === id).length
      };
    });
    state.macros = {
      slots,
      maxBytes: GWOLVES_MACRO_MAX_BYTES,
      maxEvents: GWOLVES_MACRO_MAX_EVENTS,
      keyboardUsages: structuredClone(GWOLVES_KEYBOARD_USAGES.filter(row => row.usage < 224)),
      modifierMasks: [...GWOLVES_MACRO_MODIFIERS],
      mouseButtons: [0, 1, 2, 4, 8, 16],
      delay: { min: 0, max: 0xffffffff },
      repeat: { min: 1, max: 255 },
      storageCost: {
        key: 2,
        modifier: 2,
        mouse: 2,
        wheel: 2,
        delay: [
          { max: 255, bytes: 2 },
          { max: 65535, bytes: 3 },
          { max: 16777215, bytes: 4 },
          { max: 4294967295, bytes: 5 }
        ]
      },
      capacity: { totalBytes: store.totalBytes, freeBytes: store.freeBytes }
    };
    const actions = state.buttonActions;
    if (!actions) return;
    const defined = slots.some(slot => slot.editable && slot.byteLength > 0);
    const rows = state.telemetry.compxSettings!.buttonAssignments!,
      leftCount = rows.filter(row => compxButtonActionId(row) === 'mouse.left').length;
    // A decoded reference can be removed even when its contents are opaque.
    if (defined || rows.some(row => gwolvesMacroBinding(row))) {
      actions.actions.push({
        id: 'macro.binding',
        label: { zh: '设备宏', en: 'Device macro' },
        category: 'macro'
      });
      actions.macro = { actionId: 'macro.binding', modes: ['repeat', 'hold', 'toggle'] };
    }
    for (const row of rows) {
      const macro = gwolvesMacroBinding(row),
        existing = actions.buttons.find(button => button.id === row.id);
      if (macro) {
        const options =
          leftCount === 0 ? ['macro.binding', 'mouse.left'] : actions.actions.map(action => action.id);
        actions.buttons.push({ id: row.id, current: 'macro.binding', macro, options });
      } else if (
        existing &&
        defined &&
        leftCount > 0 &&
        !(existing.current === 'mouse.left' && leftCount === 1)
      )
        existing.options.push('macro.binding');
    }
    actions.buttons.sort((a, b) => a.id - b.id);
  }
  private async writeMacroBinding(row: GwolvesStoredBinding): Promise<void> {
    await this.verifyReceiverMouse();
    await this.sending(() => this.macroOperation({ operation: 'binding-write', binding: row }));
    const read = await this.verifying(() => this.readMacroBinding(row.id, row.mode));
    await this.verifyReceiverMouse();
    if (JSON.stringify(read) !== JSON.stringify(row))
      throw this.fail(
        'readback-mismatch',
        'G-Wolves macro binding readback mismatch. The write may have applied.'
      );
  }
  private replaceExpectedBinding(state: CompxDeviceState, row: GwolvesStoredBinding): void {
    const store = state.telemetry.gwolvesMacroStore!;
    store.bindings[store.bindings.findIndex(binding => binding.id === row.id && binding.mode === row.mode)] =
      { id: row.id, mode: row.mode, type: row.type, data: [...row.data] };
    if (row.mode === 0 && row.id <= 5) {
      const rows = state.telemetry.compxSettings!.buttonAssignments!;
      rows[rows.findIndex(binding => binding.id === row.id)] = {
        id: row.id,
        type: row.type,
        data: [...row.data]
      };
    }
  }
  /** Captures the displayed state and returns the queued G-Wolves macro write. */
  private macroWriteBody(slot: number, data: number[] | undefined): () => Promise<CompxDeviceState> {
    const shown = structuredClone(this.state!),
      signature = this.firmwareSignature;
    return async () => {
      if (!this.state || !sameConfiguration(shown, this.state) || signature !== this.firmwareSignature)
        throw this.fail('stale', 'G-Wolves macro settings changed since this edit was requested.');
      await this.verifyReceiverMouse();
      const before = await this.readState(false);
      requireDecodedSnapshot(before, 'read-only');
      if (
        !sameConfiguration(shown, before) ||
        signature !== this.firmwareSignature ||
        !before.macros?.slots.find(row => row.id === slot)?.editable
      )
        throw this.fail('stale', 'G-Wolves macro store changed since the displayed read.');
      const store = before.telemetry.gwolvesMacroStore!,
        old = store.slots.find(row => row.id === slot);
      if ((!data && !old) || (data && JSON.stringify(data) === JSON.stringify(old?.data)))
        return this.showState(before);
      const expected = structuredClone(before),
        references = store.bindings.filter(row => gwolvesMacroBinding(row)?.slot === slot);
      // Detach every source-proven reference before the slot can disappear or
      // contain partial data. Any failure stops here and requires a fresh read.
      for (const reference of references) {
        const factory: GwolvesStoredBinding = {
          id: reference.id,
          mode: reference.mode,
          type: 1,
          data: [reference.id]
        };
        await this.writeMacroBinding(factory);
        this.replaceExpectedBinding(expected, factory);
      }
      const expectedStore = expected.telemetry.gwolvesMacroStore!;
      await this.verifyReceiverMouse();
      if (data) {
        await this.sending(() => this.macroOperation({ operation: 'allocate', slot, size: data.length }));
        const size = await this.verifying(() => this.macroOperation({ operation: 'size', slot }));
        if (size.slice(2).reduce((a, b) => a * 256 + b, 0) !== data.length)
          throw this.fail('readback-mismatch', 'G-Wolves macro allocation readback mismatch.');
        for (let offset = 0; offset < data.length; offset += 51) {
          await this.verifyReceiverMouse();
          await this.sending(() =>
            this.macroOperation({
              operation: 'chunk-write',
              slot,
              offset,
              data: data.slice(offset, offset + 51)
            })
          );
        }
        expectedStore.slots = expectedStore.slots
          .filter(row => row.id !== slot)
          .concat({ id: slot, size: data.length, data: [...data] })
          .sort((a, b) => a.id - b.id);
        if (!old) expectedStore.freeBytes -= 4096;
      } else {
        await this.sending(() => this.macroOperation({ operation: 'delete', slot }));
        expectedStore.slots = expectedStore.slots.filter(row => row.id !== slot);
        expectedStore.freeBytes += 4096;
      }
      let after = await this.verifying(() => this.readState(false));
      await this.verifyReceiverMouse();
      requireDecodedSnapshot(after, 'write-unconfirmed');
      if (signature !== this.firmwareSignature || !sameConfiguration(expected, after))
        throw this.fail(
          'readback-mismatch',
          'G-Wolves macro readback mismatch. The operation may have partially applied; reconnect and inspect the device.'
        );
      if (data && references.length) {
        for (const reference of references) {
          await this.writeMacroBinding(reference);
          this.replaceExpectedBinding(expected, reference);
        }
        after = await this.verifying(() => this.readState(false));
        await this.verifyReceiverMouse();
        requireDecodedSnapshot(after, 'write-unconfirmed');
        if (signature !== this.firmwareSignature || !sameConfiguration(expected, after))
          throw this.fail(
            'readback-mismatch',
            'G-Wolves macro reference restoration readback mismatch. Reconnect and inspect the device.'
          );
      }
      return this.showState(after);
    };
  }
  setMacro(slot: number, events: DeviceMacroEvent[], consent?: { confirm: true }): Promise<CompxDeviceState> {
    if (this.match.dialect === 'lamzu' || this.match.dialect === 'wlmouse') {
      if (!Array.isArray(events))
        return Promise.reject(
          this.fail('invalid-value', 'Macro events must be an array.', {
            keepSession: true,
            setting: 'macro'
          })
        );
      return this.classicMacroChange(slot, events, consent);
    }
    return this.writeSetting({ setting: 'macro', item: slot }, consent, () => {
      if (
        this.match.dialect !== 'gwolves' ||
        !this.state ||
        !Number.isInteger(slot) ||
        !this.state.macros?.slots.find(row => row.id === slot)?.editable
      )
        throw this.unavailable('G-Wolves macro editing is not available.', 'macro');
      return this.macroWriteBody(slot, encodeGwolvesMacroEvents(events));
    });
  }
  deleteMacro(slot: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    if (this.match.dialect === 'lamzu' || this.match.dialect === 'wlmouse')
      return this.classicMacroChange(slot, undefined, consent);
    return this.writeSetting({ setting: 'macro', item: slot }, consent, () => {
      if (
        this.match.dialect !== 'gwolves' ||
        !this.state ||
        !Number.isInteger(slot) ||
        !this.state.macros?.slots.find(row => row.id === slot)?.editable
      )
        throw this.unavailable('G-Wolves macro deletion is not available.', 'macro');
      return this.macroWriteBody(slot, undefined);
    });
  }
  setMacroBinding(
    button: number,
    binding: DeviceMacroBinding,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState> {
    if (this.match.dialect === 'lamzu' || this.match.dialect === 'wlmouse')
      return this.classicMacroBind(button, binding, consent);
    return this.writeSetting({ setting: 'macroBinding', item: button }, consent, () => {
      if (
        this.match.dialect !== 'gwolves' ||
        !this.state ||
        !Number.isInteger(button) ||
        !validGwolvesMacroBinding(binding) ||
        !this.state.macros?.slots.find(slot => slot.id === binding.slot && slot.byteLength > 0)?.editable ||
        !this.state.buttonActions?.buttons.find(row => row.id === button)?.options.includes('macro.binding')
      )
        throw this.unavailable(
          'G-Wolves macro binding is unavailable. Keep at least one left-click binding.',
          'macroBinding'
        );
      const captured = { slot: binding.slot, mode: binding.mode, repeat: binding.repeat },
        shown = structuredClone(this.state),
        signature = this.firmwareSignature;
      return async () => {
        if (!this.state || !sameConfiguration(shown, this.state) || signature !== this.firmwareSignature)
          throw this.fail('stale', 'G-Wolves macro settings changed since this edit was requested.');
        await this.verifyReceiverMouse();
        const before = await this.readState(false);
        requireDecodedSnapshot(before, 'read-only');
        if (
          !sameConfiguration(shown, before) ||
          signature !== this.firmwareSignature ||
          !before.macros?.slots.find(slot => slot.id === captured.slot && slot.byteLength > 0)?.editable ||
          !before.buttonActions?.buttons.find(row => row.id === button)?.options.includes('macro.binding')
        )
          throw this.fail('stale', 'G-Wolves macro settings changed since the displayed read.');
        const expected = structuredClone(before),
          row = gwolvesMacroBindingRow(button, 0, captured);
        this.replaceExpectedBinding(expected, row);
        if (!sameConfiguration(expected, before)) await this.writeMacroBinding(row);
        const after = await this.verifying(() => this.readState(false));
        await this.verifyReceiverMouse();
        requireDecodedSnapshot(after, 'write-unconfirmed');
        if (signature !== this.firmwareSignature || !sameConfiguration(expected, after))
          throw this.fail(
            'readback-mismatch',
            'G-Wolves macro binding readback mismatch. The write may have applied.'
          );
        return this.showState(after);
      };
    });
  }
  private async readAdvanced(
    profile: number,
    config: CompxConfigCandidate,
    firmware: string
  ): Promise<CompxAdvancedSettings> {
    const read = async (operation: CompxAdvancedRead) =>
      decodeCompxSetting(
        await this.query(operation, operation === 'sensor-model' ? undefined : profile),
        profile,
        operation,
        config.dialect
      );
    const sensorModel = config.dialect === 'lamzu' ? ((await read('sensor-model')) as number) : undefined;
    const lod = (await read('lod')) as { code: number; mode?: number };
    const debounce = (await read('debounce')) as number | number[];
    const lightingEffect =
      config.dialect === 'gwolves' ? ((await read('dpi-lighting')) as CompxLightingEffect) : undefined;
    const brightness = lightingEffect ? ((await read('light-brightness')) as number[]) : undefined;
    const buttonAssignments = [];
    for (let button = 1; button <= 5; button++)
      buttonAssignments.push(
        decodeCompxButton(await this.query('button-mapping', profile, button), profile, button)
      );
    return {
      ...(lightingEffect
        ? { lighting: { ...lightingEffect, brightnessSelector: brightness![0], brightness: brightness![1] } }
        : {}),
      lodCode: lod.code,
      ...(lod.mode === undefined ? {} : { lodMode: lod.mode }),
      ...(sensorModel === undefined ? {} : { sensorModel }),
      debounce: Array.isArray(debounce) ? debounce[0] : (debounce as number),
      ...(Array.isArray(debounce) ? { debounceTrailing: debounce.slice(1) } : {}),
      motionSync: (await read('motion-sync')) as boolean | number,
      angleSnapping: (await read('angle-snapping')) as boolean | number,
      ...(config.dialect === 'gwolves' ? {} : { rippleControl: (await read('ripple-control')) as number }),
      ...(config.dpiXyEnable
        ? {
            hyperMode: (await read('hyper-mode')) as number,
            ...(config.trackingAlways ||
            firmware
              .split('.')
              .reduce((sum, part, index) => sum + Number(part) * [10000, 1000, 100, 1][index], 0) >= 16
              ? { trackingMode: (await read('tracking-mode')) as number }
              : {})
          }
        : {}),
      ...(config.dpiXyEnable ? { dpiXy: (await read('dpi-xy')) as number } : {}),
      angleTuning: (await read('angle-tuning')) as number,
      sleepSeconds: (await read('sleep-timeout')) as number,
      dpiColors: (await read('dpi-colors')) as CompxRgb[],
      ...(config.dialect === 'gwolves'
        ? {
            switchMode: (await read('switch-mode')) as number[],
            competitiveMode: (await read('competitive-mode')) as number,
            liftOffDebounce: (await read('lift-off-debounce')) as number,
            wheelSettings: (await read('wheel-settings')) as number[]
          }
        : {}),
      buttonAssignments
    };
  }

  private advancedCapabilities(
    settings: CompxAdvancedSettings,
    config: CompxConfigCandidate,
    stages: CompxDpiStage[]
  ): Partial<CompxDeviceState> {
    const state: Partial<CompxDeviceState> = {
      ...(typeof settings.motionSync === 'boolean' ? { motionSync: { current: settings.motionSync } } : {}),
      ...(typeof settings.angleSnapping === 'boolean'
        ? { angleSnapping: { current: settings.angleSnapping } }
        : {}),
      ...(settings.dpiColors ? { dpiColors: { colors: structuredClone(settings.dpiColors) } } : {})
    };
    const lod = compxLodValue(settings.lodCode);
    const lodOptions = settings.sensorModel === 1 ? [1, 2] : [...config.lodOptions];
    const classicSensor = settings.sensorModel === undefined || [0, 1, 2].includes(settings.sensorModel);
    if (
      lod !== undefined &&
      lodOptions.includes(lod) &&
      classicSensor &&
      (config.dialect !== 'wlmouse' || settings.lodMode === 0)
    )
      state.liftOffDistance = { current: lod, options: lodOptions };
    if (config.dialect === 'gwolves') {
      const groups: DeviceSettingGroup[] = [];
      const debounce = [settings.debounce, ...(settings.debounceTrailing ?? [])];
      if (
        debounce.length === 4 &&
        debounce.every(value => Number.isInteger(value) && value >= 0 && value <= 50)
      )
        groups.push({
          id: 'clickDebounce',
          label: { zh: '按键消抖', en: 'Click debounce' },
          section: 'buttons',
          presets: [
            [2, 5, 35, 10],
            [3, 10, 35, 20],
            [3, 15, 40, 20],
            [4, 20, 40, 30],
            [4, 25, 40, 30],
            [5, 25, 45, 30]
          ].map(([pressBefore, releaseBefore, pressAfter, releaseAfter], index) => ({
            id: String.fromCharCode(65 + index),
            label: { zh: String.fromCharCode(65 + index), en: String.fromCharCode(65 + index) },
            values: { pressBefore, releaseBefore, pressAfter, releaseAfter }
          })),
          fields: [
            ['pressBefore', '按下前', 'Before press'],
            ['releaseBefore', '松开前', 'Before release'],
            ['pressAfter', '按下后', 'After press'],
            ['releaseAfter', '松开后', 'After release']
          ].map(([key, zh, en], index) => ({
            key,
            label: { zh, en },
            kind: 'number',
            current: debounce[index],
            min: 0,
            max: 50,
            step: 1,
            unit: 'ms'
          }))
        });
      if (settings.switchMode?.length === 2 && settings.switchMode.every(value => value === 0 || value === 1))
        groups.push({
          id: 'switchMode',
          label: { zh: 'SPDT 开关模式', en: 'SPDT switch mode' },
          section: 'buttons',
          fields: [
            ['left', '左键', 'Left button'],
            ['right', '右键', 'Right button']
          ].map(([key, zh, en], index) => ({
            key,
            label: { zh, en },
            kind: 'boolean',
            current: settings.switchMode![index]
          }))
        });
      if (settings.competitiveMode === 0 || settings.competitiveMode === 1)
        groups.push({
          id: 'competitiveMode',
          label: { zh: '竞技模式', en: 'Competitive mode' },
          section: 'performance',
          fields: [
            {
              key: 'enabled',
              label: { zh: '启用', en: 'Enabled' },
              kind: 'boolean',
              current: settings.competitiveMode
            }
          ]
        });
      if (
        settings.liftOffDebounce !== undefined &&
        settings.liftOffDebounce >= 0 &&
        settings.liftOffDebounce <= 20
      )
        groups.push({
          id: 'liftOffDebounce',
          label: { zh: '抬起消抖', en: 'Lift-off debounce' },
          section: 'performance',
          fields: [
            {
              key: 'milliseconds',
              label: { zh: '延迟', en: 'Delay' },
              kind: 'number',
              current: settings.liftOffDebounce,
              min: 0,
              max: 20,
              step: 1,
              unit: 'ms'
            }
          ]
        });
      if (
        settings.wheelSettings?.length === 2 &&
        settings.wheelSettings[0] <= 3 &&
        settings.wheelSettings[1] <= 240
      )
        groups.push({
          id: 'wheelSettings',
          label: { zh: '滚轮设置', en: 'Wheel settings' },
          section: 'buttons',
          fields: [
            {
              key: 'scanLevel',
              label: { zh: '扫描等级', en: 'Scan level' },
              kind: 'number',
              current: settings.wheelSettings[0],
              min: 0,
              max: 3,
              step: 1,
              options: [0, 1, 2, 3],
              optionLabels: {
                0: { zh: 'A', en: 'A' },
                1: { zh: 'B', en: 'B' },
                2: { zh: 'C', en: 'C' },
                3: { zh: 'D', en: 'D' }
              }
            },
            {
              key: 'debounce',
              label: { zh: '消抖', en: 'Debounce' },
              kind: 'number',
              current: settings.wheelSettings[1],
              min: 0,
              max: 240,
              step: 1,
              unit: 'ms'
            }
          ]
        });
      if (
        settings.lighting?.selector === 0 &&
        settings.lighting.mode === 0 &&
        settings.lighting.brightnessSelector === (config.connection === 'wired' ? 1 : 0) &&
        [0, 4, 5].includes(settings.lighting.effect)
      )
        groups.push({
          id: 'dpiLighting',
          label: { zh: 'DPI 灯效', en: 'DPI lighting' },
          section: 'lighting',
          fields: [
            {
              key: 'effect',
              label: { zh: '效果', en: 'Effect' },
              kind: 'number',
              current: settings.lighting.effect,
              min: 0,
              max: 5,
              step: 1,
              options: [0, 4, 5],
              optionLabels: {
                0: { zh: '关闭', en: 'Off' },
                4: { zh: '静态', en: 'Static' },
                5: { zh: '呼吸', en: 'Breathing' }
              }
            }
          ]
        });
      if (groups.length) state.settingGroups = groups;
      if (settings.buttonAssignments) {
        const basic = settings.buttonAssignments.filter(
          row => row.type === 1 && row.data.length === 1 && row.data[0] >= 1 && row.data[0] <= 5
        );
        const leftCount = basic.filter(row => row.data[0] === 1).length;
        const known = settings.buttonAssignments.flatMap(row => {
          const current = compxButtonActionId(row);
          return current
            ? [
                {
                  id: row.id,
                  current,
                  ...(compxKeyboardBinding(row) ? { keyboard: compxKeyboardBinding(row) } : {})
                }
              ]
            : [];
        });
        const actions = [
          ...GWOLVES_BUTTON_ACTIONS.map(({ id, label, category }) => ({ id, label: { ...label }, category })),
          {
            id: 'keyboard.combo',
            label: { zh: '键盘按键 / 组合键', en: 'Keyboard key / shortcut' },
            category: 'keyboard' as const
          }
        ];
        state.buttonActions = {
          actions,
          keyboard: {
            actionId: 'keyboard.combo',
            usages: structuredClone([...GWOLVES_KEYBOARD_USAGES]),
            modifierMask: 15
          },
          buttons: known.map(row => ({
            ...row,
            options:
              leftCount === 0
                ? [...new Set([row.current, 'mouse.left'])]
                : row.current === 'mouse.left' && leftCount === 1
                  ? ['mouse.left']
                  : actions.map(action => action.id)
          }))
        };
        state.buttonMappings = {
          buttons: basic.map(row => ({
            id: row.id,
            current: row.data[0],
            options:
              leftCount === 0
                ? [...new Set([row.data[0], 1])]
                : row.data[0] === 1 && leftCount === 1
                  ? [1]
                  : [1, 2, 3, 4, 5]
          }))
        };
      }
      if (settings.angleTuning >= -30 && settings.angleTuning <= 30)
        state.angleTuning = { current: settings.angleTuning, min: -30, max: 30, step: 1 };
      if (settings.sleepSeconds >= 30 && settings.sleepSeconds <= 600 && settings.sleepSeconds % 5 === 0)
        state.sleepTimeout = {
          current: settings.sleepSeconds / 60,
          min: 0.5,
          max: 10,
          step: 1 / 12,
          values: Array.from({ length: 115 }, (_, index) => (30 + index * 5) / 60)
        };
      return state;
    }
    if (settings.buttonAssignments) {
      const dpiMax = settings.sensorModel === 1 ? Math.min(config.dpiMax, 26000) : config.dpiMax;
      const leftCount = settings.buttonAssignments.filter(
        row => row.type === 1 && row.data.length === 1 && row.data[0] === 1
      ).length;
      const known = settings.buttonAssignments.flatMap(row => {
        const parameterized = compxClassicParameters(row, config.dialect, dpiMax),
          current = parameterized?.current ?? compxClassicActionId(row, config.dialect);
        const keyboard = compxClassicKeyboard(row, config.dialect);
        return current
          ? [
              {
                id: row.id,
                current,
                ...(keyboard ? { keyboard } : {}),
                ...(parameterized ? { parameters: parameterized.parameters } : {})
              }
            ]
          : [];
      });
      const actions: NonNullable<CompxDeviceState['buttonActions']>['actions'] = [
        ...COMPX_CLASSIC_BUTTON_ACTIONS.map(({ id, label, category }) => ({
          id,
          label: { ...label },
          category
        })),
        {
          id: 'keyboard.combo',
          label: { zh: '键盘按键 / 组合键', en: 'Keyboard key / shortcut' },
          category: 'keyboard'
        },
        { id: 'dpi.lock', label: { zh: 'DPI 锁定', en: 'DPI lock' }, category: 'dpi' },
        ...(config.dialect === 'lamzu'
          ? [
              {
                id: 'mouse.repeat-click',
                label: { zh: '重复左键点击', en: 'Repeated left clicks' },
                category: 'mouse' as const
              }
            ]
          : [])
      ];
      state.buttonActions = {
        actions,
        keyboard: {
          actionId: 'keyboard.combo',
          usages: compxClassicKeyboardUsages(config.dialect),
          modifierMask: 15
        },
        parameters: [
          {
            actionId: 'dpi.lock',
            fields: [
              { key: 'dpi', label: { zh: 'DPI', en: 'DPI' }, kind: 'number', min: 50, max: dpiMax, step: 50 }
            ]
          },
          ...(config.dialect === 'lamzu'
            ? [
                {
                  actionId: 'mouse.repeat-click',
                  fields: [
                    {
                      key: 'count',
                      label: { zh: '点击次数', en: 'Click count' },
                      kind: 'number' as const,
                      min: 1,
                      max: 255,
                      step: 1
                    },
                    {
                      key: 'interval',
                      label: { zh: '点击间隔', en: 'Click interval' },
                      kind: 'number' as const,
                      min: 10,
                      max: 65535,
                      step: 1,
                      unit: 'ms' as const
                    }
                  ]
                }
              ]
            : [])
        ],
        buttons: known.map(row => ({
          ...row,
          options:
            leftCount === 0
              ? [...new Set([row.current, 'mouse.left'])]
              : row.current === 'mouse.left' && leftCount === 1
                ? ['mouse.left']
                : actions.map(action => action.id)
        }))
      };
    }
    const hyper = settings.hyperMode,
      tracking = settings.trackingMode;
    if (
      (hyper === 0 || hyper === 1) &&
      (tracking === undefined || tracking === 0 || tracking === 1) &&
      (hyper === 1 || tracking !== 1)
    ) {
      state.settingGroups = [
        ...(state.settingGroups ?? []),
        {
          id: 'performanceMode',
          label: { zh: '性能模式', en: 'Performance mode' },
          section: 'performance',
          description: {
            zh: '20K FPS 包含 Hyper 模式。切换模式会按顺序应用所需设置并回读确认。',
            en: '20K FPS includes Hyper mode. Switching applies the required settings in sequence and verifies them.'
          },
          fields: [
            {
              key: 'mode',
              label: { zh: '模式', en: 'Mode' },
              kind: 'number',
              current: tracking === 1 ? 2 : hyper,
              options: tracking === undefined ? [0, 1] : [0, 1, 2],
              optionLabels: {
                0: { zh: '标准', en: 'Standard' },
                1: { zh: 'Hyper', en: 'Hyper' },
                2: { zh: '20K FPS', en: '20K FPS' }
              }
            }
          ]
        }
      ];
    }
    if (settings.rippleControl === 0 || settings.rippleControl === 1)
      state.settingGroups = [
        ...(state.settingGroups ?? []),
        {
          id: 'rippleControl',
          label: { zh: '波纹修正', en: 'Ripple control' },
          section: 'performance',
          fields: [
            {
              key: 'enabled',
              label: { zh: '启用', en: 'Enabled' },
              kind: 'boolean',
              current: settings.rippleControl
            }
          ]
        }
      ];
    if (config.dpiXyEnable && (settings.dpiXy === 0 || settings.dpiXy === 1)) {
      const locked = settings.dpiXy === 1 && stages.some(stage => stage.x !== stage.y);
      state.settingGroups = [
        ...(state.settingGroups ?? []),
        {
          id: 'dpiAxes',
          label: { zh: '独立 X/Y DPI', en: 'Independent X/Y DPI' },
          section: 'performance',
          ...(locked
            ? {
                description: {
                  zh: '请先将每个 DPI 档的 X 和 Y 设为相同数值并应用，再关闭独立 X/Y。',
                  en: 'Set X and Y to the same value in every DPI stage and apply the table before disabling independent axes.'
                }
              }
            : {}),
          fields: [
            {
              key: 'independent',
              label: { zh: '启用', en: 'Enabled' },
              kind: 'boolean',
              current: settings.dpiXy,
              options: locked ? [1] : [0, 1]
            }
          ]
        }
      ];
    }
    if (settings.debounce <= 15) state.debounce = { current: settings.debounce, min: 0, max: 15, step: 1 };
    if (settings.angleTuning >= -30 && settings.angleTuning <= 30)
      state.angleTuning = { current: settings.angleTuning, min: -30, max: 30, step: 1 };
    const disabled = [0, 0xff00, 0xffff].includes(settings.sleepSeconds);
    const minutes = disabled ? 0 : settings.sleepSeconds / 60;
    const values =
      config.dialect === 'lamzu'
        ? [1 / 6, 0.5, 1, 5, 10, 30]
        : Array.from({ length: 31 }, (_, index) => index);
    if (values.includes(minutes))
      state.sleepTimeout = {
        current: minutes,
        min: values[0],
        max: 30,
        step: config.dialect === 'lamzu' ? 1 / 6 : 1,
        values
      };
    return state;
  }

  read(): Promise<CompxDeviceState> {
    return this.enqueue(() => this.readState());
  }
  private async verifyReceiverMouse(): Promise<void> {
    const config = this.match.configuration;
    if (!config || config.connection !== 'receiver') return;
    const expected = config.expectedMouse;
    const identity = decodeCompxMouseIdentity(await this.query('mouse-identity'));
    // Match both fields from the candidate's explicit companion declaration.
    // Aurora's old 37b0:001c -> 373e:001c alias collides with Tachi Lite in
    // the same pinned model list; it cannot establish a unique attached model.
    if (identity.vendorId !== expected.vendorId || identity.productId !== expected.productId)
      throw this.fail(
        'identity-changed',
        'CompX receiver mouse identity does not match the source-declared model. Reconnect the intended mouse.'
      );
  }

  private write(write: CompxWrite): Promise<void> {
    const frame = encodeCompxWrite(write);
    return this.sending(async () => {
      await this.io(() => this.device.sendFeatureReport!(0, frame));
      const common = this.match.dialect === 'gwolves' ? 20 : this.match.dialect === 'wlmouse' ? 30 : 15;
      await this.pause(common);
      for (let attempt = 0; attempt < 8; attempt++) {
        const response = decodeCompxWriteReply(
          await this.io(() => this.device.receiveFeatureReport!(0)),
          write
        );
        if (response.status === 'ready') {
          await this.pause(common);
          return;
        }
        if (attempt < 7) await this.pause(common);
      }
      throw this.fail(
        'write-unconfirmed',
        'CompX write did not return a ready response. Reconnect and read the actual settings.'
      );
    });
  }

  private change(
    kind: Change,
    value: number,
    consent?: { confirm: true },
    requestedStage?: number
  ): Promise<CompxDeviceState> {
    // Bad input/absent consent cannot trigger even the pre-write refresh.
    return this.writeSetting(changeTarget(kind, value, requestedStage), consent, () => {
      const config = this.match.configuration;
      if (!config || !this.state)
        throw this.fail(
          'read-only',
          'CompX configuration is read-only. Read a supported configuration before writing.',
          { keepSession: true }
        );
      const validValue =
        kind === 'dpi'
          ? !!this.state.dpi && validCompxDpi(value, this.state.dpi.max)
          : kind === 'rate'
            ? !!this.state.pollingRate && Number.isInteger(value) && config.pollingRates.includes(value)
            : kind === 'stage'
              ? Number.isInteger(value) && this.state.activeDpiStage?.options.includes(value)
              : kind === 'liftOffDistance'
                ? this.state.liftOffDistance?.options.includes(value)
                : kind === 'debounce'
                  ? !!this.state.debounce && Number.isInteger(value) && value >= 0 && value <= 15
                  : kind === 'angleTuning'
                    ? !!this.state.angleTuning && Number.isInteger(value) && value >= -30 && value <= 30
                    : kind === 'sleepTimeout'
                      ? this.state.sleepTimeout?.values.includes(value)
                      : !!this.state[kind] && (value === 0 || value === 1);
      if (!validValue)
        throw this.fail('invalid-value', 'Invalid CompX setting for this model and transport.', {
          keepSession: true
        });
      if (
        requestedStage !== undefined &&
        (!Number.isInteger(requestedStage) || !this.state.dpi?.editableStages.includes(requestedStage))
      )
        throw this.fail('unavailable', 'CompX DPI stage is not enabled.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      const shown = structuredClone(this.state),
        shownSignature = this.firmwareSignature;
      return async () => {
        if (!this.state || !sameConfiguration(shown, this.state) || shownSignature !== this.firmwareSignature)
          throw this.fail(
            'stale',
            'CompX settings changed since this edit was requested. Read again before writing.'
          );
        await this.verifyReceiverMouse();
        const before = await this.readState(false),
          beforeSignature = this.firmwareSignature;
        if (
          before.writeMode !== 'experimental-device' ||
          shownSignature !== beforeSignature ||
          !sameConfiguration(shown, before)
        )
          throw this.fail(
            'stale',
            'CompX settings changed since the displayed read. Reconnect and read again before writing.'
          );
        requireDecodedSnapshot(before, 'read-only');
        const expected = structuredClone(before);
        const settingsIndex = before.telemetry.settingsIndex ?? before.telemetry.activeProfile!;
        let write: CompxWrite;
        if (kind === 'dpi') {
          const stage = requestedStage ?? before.telemetry.activeStage;
          if (!before.dpi?.editableStages.includes(stage))
            throw this.fail('unavailable', 'CompX DPI stage is not enabled.', { setting: 'dpiStage' });
          // Preserve the full returned table, including every other X/Y pair and
          // the count. Editing an inactive stage never selects it implicitly.
          expected.telemetry.dpiStages[stage - 1] = { x: value, y: value };
          if (stage === before.telemetry.activeStage) {
            expected.telemetry.dpiX = value;
            expected.telemetry.dpiY = value;
            expected.dpi!.current = value;
          }
          write = {
            target: 2,
            dialect: config.dialect,
            profile: settingsIndex,
            operation: 'dpi-stages',
            stages: expected.telemetry.dpiStages
          };
        } else if (kind === 'stage') {
          if (!before.activeDpiStage?.options.includes(value))
            throw this.fail('unavailable', 'CompX DPI stage is not enabled.', { setting: 'activeDpiStage' });
          expected.telemetry.activeStage = value;
          expected.activeDpiStage!.current = value;
          const selected = expected.telemetry.dpiStages[value - 1];
          expected.telemetry.dpiX = selected.x;
          expected.telemetry.dpiY = selected.y;
          if (expected.dpi) expected.dpi.current = selected.x;
          write = {
            target: 2,
            dialect: config.dialect,
            profile: settingsIndex,
            operation: 'active-stage',
            stage: value
          };
        } else if (kind === 'rate') {
          expected.telemetry.pollingRateHz = value;
          expected.pollingRate!.current = value;
          write = {
            target: 2,
            dialect: config.dialect,
            profile: settingsIndex,
            operation: 'polling-rate',
            value
          };
          if (config.dialect === 'gwolves' && before.telemetry.pollingRateHz !== value)
            expected.telemetry.pollingRateCode = encodeCompxWrite(write)[7];
        } else {
          const settings = expected.telemetry.compxSettings;
          if (!settings || !before[kind])
            throw this.fail('unavailable', 'CompX setting is not available in the current configuration.');
          if (kind === 'liftOffDistance') {
            if (!before.liftOffDistance?.options.includes(value))
              throw this.fail('unavailable', 'CompX LOD is not available.', { setting: 'liftOffDistance' });
            settings.lodCode = encodeCompxLod(value);
            write = {
              target: 2,
              dialect: config.dialect,
              profile: settingsIndex,
              operation: 'lod',
              value,
              ...(config.dialect === 'wlmouse' ? { mode: settings.lodMode } : {})
            };
          } else if (kind === 'debounce') {
            settings.debounce = value;
            write = {
              target: 2,
              dialect: config.dialect,
              profile: settingsIndex,
              operation: 'debounce',
              value
            };
          } else if (kind === 'angleTuning') {
            settings.angleTuning = value;
            write = {
              target: 2,
              dialect: config.dialect,
              profile: settingsIndex,
              operation: 'angle-tuning',
              value
            };
          } else if (kind === 'sleepTimeout') {
            if (!before.sleepTimeout?.values.includes(value))
              throw this.fail('unavailable', 'CompX sleep timeout is not available.', {
                setting: 'sleepTimeout'
              });
            settings.sleepSeconds =
              value === 0
                ? [0, 0xff00, 0xffff].includes(settings.sleepSeconds)
                  ? settings.sleepSeconds
                  : 0xffff
                : Math.round(value * 60);
            write = {
              target: 2,
              dialect: config.dialect,
              profile: settingsIndex,
              operation: 'sleep-timeout',
              value: settings.sleepSeconds
            };
          } else {
            settings[kind] = value === 1;
            write = {
              target: 2,
              dialect: config.dialect,
              profile: settingsIndex,
              operation: kind === 'motionSync' ? 'motion-sync' : 'angle-snapping',
              value: value === 1
            };
          }
        }
        if (sameConfiguration(before, expected)) return this.showState(before);
        await this.verifyReceiverMouse();
        await this.write(write);
        const after = await this.verifying(() => this.readState(false));
        await this.verifyReceiverMouse();
        if (
          after.writeMode !== 'experimental-device' ||
          this.firmwareSignature !== beforeSignature ||
          !sameConfiguration(expected, after)
        )
          throw this.fail(
            'readback-mismatch',
            'CompX write readback mismatch. Reconnect and inspect the actual settings; the write may have applied.'
          );
        return this.showState(after);
      };
    });
  }
  /** The refusal of an edit the displayed state does not offer, before the queue. */
  private unavailable(reason: string, setting: SettingKey): DeviceError {
    return this.fail('unavailable', reason, { keepSession: true, setting });
  }
  // Structured operations use the same invocation snapshot, full preflight and
  // independent post-ACK readback as scalar changes. Caller input is copied
  // before queuing, so later edits cannot change a pending hardware operation.
  /**
   * Captures the displayed state and returns the queued structured write. In the
   * queue it reads the device again and calls plan(before, expected): plan edits
   * `expected` and returns one write, or the writes in order, each with the state
   * it must read back. `before` is fully decoded by then.
   *
   * So each structured setter below runs in two steps. At call time, the
   * callback it passes to writeSetting() checks the input against the displayed
   * state, copies it and calls this function. In the queue, the body returned
   * here reads the device and runs the setter's plan callback on that read.
   */
  private structuredWriteBody(
    plan: (
      before: CompxDeviceState & { telemetry: CompxDecodedTelemetry },
      expected: CompxDeviceState
    ) => CompxWrite | { write: CompxWrite; expected: CompxDeviceState }[]
  ): () => Promise<CompxDeviceState> {
    const shown = structuredClone(this.state!),
      shownSignature = this.firmwareSignature;
    return async () => {
      if (!this.state || !sameConfiguration(shown, this.state) || shownSignature !== this.firmwareSignature)
        throw this.fail(
          'stale',
          'CompX settings changed since this edit was requested. Read again before writing.'
        );
      await this.verifyReceiverMouse();
      const before = await this.readState(false),
        beforeSignature = this.firmwareSignature;
      if (
        before.writeMode !== 'experimental-device' ||
        shownSignature !== beforeSignature ||
        !sameConfiguration(shown, before)
      )
        throw this.fail(
          'stale',
          'CompX settings changed since the displayed read. Reconnect and read again before writing.'
        );
      requireDecodedSnapshot(before, 'read-only');
      const expected = structuredClone(before),
        planned = plan(before, expected);
      if (
        this.match.dialect !== 'gwolves' &&
        JSON.stringify(before.telemetry.compxSettings?.buttonAssignments) !==
          JSON.stringify(expected.telemetry.compxSettings?.buttonAssignments) &&
        !expected.telemetry.compxSettings?.buttonAssignments?.some(
          row => row.type === 1 && row.data.length === 1 && row.data[0] === 1
        )
      )
        throw this.fail('rule-violation', 'Keep at least one CompX left-click binding.', {
          params: { rule: 'keep-left-click' }
        });
      if (expected.telemetry.gwolvesMacroStore)
        for (const row of expected.telemetry.compxSettings!.buttonAssignments!)
          this.replaceExpectedBinding(expected, { ...row, mode: 0 });
      if (expected.telemetry.classicMacroStore)
        for (const row of expected.telemetry.compxSettings!.buttonAssignments!)
          this.replaceClassicBinding(expected, row);
      const steps = Array.isArray(planned) ? planned : [{ write: planned, expected }];
      if (!sameConfiguration(before, expected)) {
        let after = before;
        for (const step of steps) {
          await this.verifyReceiverMouse();
          await this.write(step.write);
          const readback = await this.verifying(() => this.readState(false));
          await this.verifyReceiverMouse();
          if (
            readback.writeMode !== 'experimental-device' ||
            this.firmwareSignature !== beforeSignature ||
            !sameConfiguration(step.expected, readback)
          )
            throw this.fail(
              'readback-mismatch',
              'CompX write readback mismatch. Reconnect and inspect the actual settings; the write may have applied.'
            );
          // A readback that cannot be fully decoded is not a confirmed write.
          requireDecodedSnapshot(readback, 'write-unconfirmed');
          after = readback;
        }
        return this.showState(after);
      }
      return this.showState(before);
    };
  }
  setDpiTable(stages: { x: number; y: number }[], consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.writeSetting({ setting: 'dpiTable' }, consent, () => {
      const table = this.state?.dpiTable;
      if (!this.match.configuration || !this.state || !table)
        throw this.unavailable('CompX DPI table is not available.', 'dpiTable');
      const current = this.state;
      requireDecodedSnapshot(current, 'read-only');
      if (
        !Array.isArray(stages) ||
        stages.length < table.minStages ||
        stages.length > table.maxStages ||
        stages.length < current.telemetry.activeStage ||
        Array.from(stages).some(
          stage => !stage || !validCompxDpi(stage.x, table.max) || !validCompxDpi(stage.y, table.max)
        )
      )
        throw this.fail('invalid-value', 'Invalid CompX DPI table. Keep the active stage in the table.', {
          keepSession: true,
          setting: 'dpiTable'
        });
      const captured = stages.map(({ x, y }) => ({ x, y }));
      return this.structuredWriteBody((before, expected) => {
        if (!before.dpiTable || captured.length < before.telemetry.activeStage)
          throw this.fail('stale', 'CompX active stage is outside the requested table.', {
            setting: 'dpiTable'
          });
        expected.telemetry.dpiStages = captured;
        const active = captured[before.telemetry.activeStage - 1];
        expected.telemetry.dpiX = active.x;
        expected.telemetry.dpiY = active.y;
        return {
          target: 2,
          dialect: this.match.configuration!.dialect,
          profile: before.telemetry.settingsIndex ?? before.telemetry.activeProfile!,
          operation: 'dpi-stages',
          stages: captured
        };
      });
    });
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState> {
    return this.writeSetting({ setting: 'settingGroup', item: id }, consent, () => {
      const group = this.state?.settingGroups?.find(group => group.id === id);
      const supportedGroup =
        this.match.dialect === 'gwolves'
          ? [
              'clickDebounce',
              'switchMode',
              'competitiveMode',
              'liftOffDebounce',
              'wheelSettings',
              'dpiLighting'
            ].includes(id)
          : !!this.match.configuration && ['rippleControl', 'dpiAxes', 'performanceMode'].includes(id);
      if (!supportedGroup || !group)
        throw this.unavailable('CompX setting group is not available.', 'settingGroup');
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).length !== group.fields.length ||
        group.fields.some(
          field =>
            !Object.hasOwn(values, field.key) ||
            !Number.isInteger(values[field.key]) ||
            (field.options !== undefined && !field.options.includes(values[field.key])) ||
            (field.kind === 'boolean'
              ? ![0, 1].includes(values[field.key])
              : values[field.key] < field.min! ||
                values[field.key] > field.max! ||
                (field.options !== undefined && !field.options.includes(values[field.key])))
        )
      )
        throw this.fail('invalid-value', 'Invalid CompX setting group. Supply exactly its complete fields.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      const captured = Object.fromEntries(group.fields.map(field => [field.key, values[field.key]]));
      return this.structuredWriteBody((before, expected) => {
        if (!before.settingGroups?.some(group => group.id === id))
          throw this.fail('stale', 'CompX setting group is no longer available.', {
            setting: 'settingGroup'
          });
        if (id === 'performanceMode') {
          const settings = expected.telemetry.compxSettings!,
            hyper = captured.mode === 0 ? 0 : 1,
            tracking = captured.mode === 2 ? 1 : 0;
          if (
            !before.settingGroups?.find(group => group.id === id)?.fields[0].options?.includes(captured.mode)
          )
            throw this.fail('stale', 'CompX performance mode is no longer available.', {
              setting: 'settingGroup'
            });
          const steps: { write: CompxWrite; expected: CompxDeviceState }[] = [];
          // Both classic UIs set Hyper first, then disable Tracking when leaving it.
          // Entering 20K FPS likewise enables its prerequisite before Tracking.
          for (const [key, operation, value] of [
            ['hyperMode', 'hyper-mode', hyper],
            ['trackingMode', 'tracking-mode', tracking]
          ] as const) {
            if (settings[key] !== undefined && settings[key] !== value) {
              settings[key] = value;
              steps.push({
                write: {
                  target: 2,
                  dialect: this.match.configuration!.dialect,
                  profile: before.telemetry.activeProfile!,
                  operation,
                  value: value === 1
                },
                expected: structuredClone(expected)
              });
            }
          }
          return steps;
        }
        if (id === 'dpiAxes') {
          if (
            captured.independent === 0 &&
            before.telemetry.compxSettings!.dpiXy === 1 &&
            before.telemetry.dpiStages.some(stage => stage.x !== stage.y)
          )
            throw this.fail('rule-violation', 'Synchronize X and Y before disabling independent axes.', {
              setting: 'settingGroup'
            });
          expected.telemetry.compxSettings!.dpiXy = captured.independent;
          return {
            target: 2,
            dialect: this.match.configuration!.dialect,
            profile: before.telemetry.activeProfile!,
            operation: 'dpi-xy',
            value: captured.independent === 1
          };
        }
        if (id === 'rippleControl') {
          expected.telemetry.compxSettings!.rippleControl = captured.enabled;
          return {
            target: 2,
            dialect: this.match.configuration!.dialect,
            profile: before.telemetry.activeProfile!,
            operation: 'ripple-control',
            value: captured.enabled === 1
          };
        }
        const settings = expected.telemetry.compxSettings!,
          base = {
            target: 2 as const,
            dialect: 'gwolves' as const,
            profile: before.telemetry.settingsIndex!
          };
        if (id === 'dpiLighting') {
          const lighting = settings.lighting!;
          lighting.effect = captured.effect;
          return [
            {
              write: {
                ...base,
                operation: 'light-brightness',
                value: lighting.brightness,
                selector: before.connection === 'wired' ? 1 : 0
              },
              expected: structuredClone(before)
            },
            {
              write: {
                ...base,
                operation: 'dpi-lighting',
                effect: captured.effect,
                speed: lighting.speed,
                color: lighting.colors[0]
              },
              expected
            }
          ];
        }
        if (id === 'clickDebounce') {
          const bytes = [
            captured.pressBefore,
            captured.releaseBefore,
            captured.pressAfter,
            captured.releaseAfter
          ];
          settings.debounce = bytes[0];
          settings.debounceTrailing = bytes.slice(1);
          return { ...base, operation: 'click-debounce', values: bytes };
        }
        if (id === 'switchMode') {
          settings.switchMode = [captured.left, captured.right];
          return { ...base, operation: 'switch-mode', left: captured.left, right: captured.right };
        }
        if (id === 'liftOffDebounce') {
          settings.liftOffDebounce = captured.milliseconds;
          return { ...base, operation: 'lift-off-debounce', value: captured.milliseconds };
        }
        if (id === 'wheelSettings') {
          settings.wheelSettings = [captured.scanLevel, captured.debounce];
          return {
            ...base,
            operation: 'wheel-settings',
            scanLevel: captured.scanLevel,
            debounce: captured.debounce
          };
        }
        settings.competitiveMode = captured.enabled;
        return { ...base, operation: 'competitive-mode', value: captured.enabled === 1 };
      });
    });
  }
  setDpiColor(stage: number, color: CompxRgb, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.writeSetting({ setting: 'dpiColor', item: stage }, consent, () => {
      const config = this.match.configuration;
      if (!config || !this.state?.dpiColors)
        throw this.unavailable('CompX DPI colors are not available.', 'dpiColor');
      if (
        !Number.isInteger(stage) ||
        stage < 1 ||
        stage > this.state.dpiColors.colors.length ||
        !validCompxRgb(color)
      )
        throw this.fail('invalid-value', 'Invalid CompX DPI color.', {
          keepSession: true,
          setting: 'dpiColor'
        });
      const captured = { r: color.r, g: color.g, b: color.b };
      return this.structuredWriteBody((before, expected) => {
        const colors = expected.telemetry.compxSettings!.dpiColors!;
        if (!colors || stage > colors.length)
          throw this.fail('stale', 'CompX DPI color is no longer available.', { setting: 'dpiColor' });
        colors[stage - 1] = captured;
        return {
          target: 2,
          dialect: config.dialect,
          profile: before.telemetry.settingsIndex ?? before.telemetry.activeProfile!,
          operation: 'dpi-colors',
          colors
        };
      });
    });
  }
  setButtonMapping(button: number, action: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.writeSetting({ setting: 'buttonMapping', item: button }, consent, () => {
      if (
        this.match.dialect !== 'gwolves' ||
        !this.state ||
        !Number.isInteger(button) ||
        !Number.isInteger(action) ||
        !this.state.buttonMappings?.buttons.find(row => row.id === button)?.options.includes(action)
      )
        throw this.unavailable(
          'CompX button mapping is not available. Keep at least one left-click binding.',
          'buttonMapping'
        );
      return this.structuredWriteBody((before, expected) => {
        if (!before.buttonMappings?.buttons.find(row => row.id === button)?.options.includes(action))
          throw this.fail('stale', 'CompX button mapping is no longer available.', {
            setting: 'buttonMapping'
          });
        const assignments = expected.telemetry.compxSettings!.buttonAssignments!,
          row = assignments.find(row => row.id === button)!;
        row.type = 1;
        row.data = [action];
        return {
          target: 2,
          dialect: 'gwolves',
          profile: before.telemetry.settingsIndex!,
          operation: 'button-mapping',
          button,
          action
        };
      });
    });
  }
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState> {
    return this.writeSetting({ setting: 'keyboardBinding', item: button }, consent, () => {
      if (
        !this.match.configuration ||
        !this.state ||
        !Number.isInteger(button) ||
        !(this.match.dialect === 'gwolves'
          ? validGwolvesKeyboardBinding(binding)
          : validCompxClassicKeyboard(binding, this.match.dialect)) ||
        !this.state.buttonActions?.buttons.find(row => row.id === button)?.options.includes('keyboard.combo')
      )
        throw this.unavailable(
          'CompX keyboard binding is not available. Keep at least one left-click binding.',
          'keyboardBinding'
        );
      const captured = { usage: binding.usage, modifiers: binding.modifiers };
      if (this.match.dialect !== 'gwolves') {
        const rows = this.state.telemetry.compxSettings!.buttonAssignments!,
          row = rows.find(row => row.id === button)!;
        if (
          !rows.some(row => row.type === 1 && row.data.length === 1 && row.data[0] === 1) &&
          (row.type !== 4 ||
            JSON.stringify(row.data) !== JSON.stringify([captured.modifiers, captured.usage]))
        )
          throw this.fail('rule-violation', 'Keep at least one CompX left-click binding.', {
            keepSession: true,
            setting: 'keyboardBinding',
            params: { rule: 'keep-left-click' }
          });
      }
      return this.structuredWriteBody((before, expected) => {
        if (!before.buttonActions?.buttons.find(row => row.id === button)?.options.includes('keyboard.combo'))
          throw this.fail('stale', 'CompX keyboard binding is no longer available.', {
            setting: 'keyboardBinding'
          });
        const row = expected.telemetry.compxSettings!.buttonAssignments!.find(row => row.id === button)!;
        row.type = 4;
        row.data = [captured.modifiers, captured.usage];
        return {
          target: 2,
          dialect: this.match.configuration!.dialect,
          profile: before.telemetry.settingsIndex ?? before.telemetry.activeProfile!,
          operation: 'keyboard-binding',
          button,
          binding: captured
        };
      });
    });
  }
  setButtonParameters(
    button: number,
    actionId: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<CompxDeviceState> {
    return this.writeSetting({ setting: 'buttonParameters', item: button }, consent, () => {
      const cap = this.state?.buttonActions?.parameters?.find(cap => cap.actionId === actionId),
        max = cap?.fields.find(field => field.key === 'dpi')?.max ?? 30000;
      if (
        !cap ||
        !this.state ||
        !Number.isInteger(button) ||
        !this.state.buttonActions?.buttons.find(row => row.id === button)?.options.includes(actionId) ||
        !validCompxClassicParameters(this.match.dialect, actionId, values, max)
      )
        throw this.unavailable(
          'CompX button parameters are not available or invalid. Keep at least one left-click binding.',
          'buttonParameters'
        );
      const captured = { ...values };
      const rows = this.state.telemetry.compxSettings!.buttonAssignments!,
        row = rows.find(row => row.id === button)!,
        desired = compxClassicParameterRow(button, actionId, captured);
      if (
        !rows.some(row => row.type === 1 && row.data.length === 1 && row.data[0] === 1) &&
        (row.type !== desired.type || JSON.stringify(row.data) !== JSON.stringify(desired.data))
      )
        throw this.fail('rule-violation', 'Keep at least one CompX left-click binding.', {
          keepSession: true,
          setting: 'buttonParameters',
          params: { rule: 'keep-left-click' }
        });
      return this.structuredWriteBody((before, expected) => {
        const capability = before.buttonActions?.parameters?.find(cap => cap.actionId === actionId),
          dpiMax = capability?.fields.find(field => field.key === 'dpi')?.max ?? 30000;
        if (
          !capability ||
          !before.buttonActions?.buttons.find(row => row.id === button)?.options.includes(actionId) ||
          !validCompxClassicParameters(this.match.dialect, actionId, captured, dpiMax)
        )
          throw this.fail('stale', 'CompX button parameters are no longer available.', {
            setting: 'buttonParameters'
          });
        const row = expected.telemetry.compxSettings!.buttonAssignments!.find(row => row.id === button)!;
        Object.assign(row, compxClassicParameterRow(button, actionId, captured));
        return {
          target: 2,
          dialect: this.match.configuration!.dialect,
          profile: before.telemetry.activeProfile!,
          operation: 'button-parameters',
          button,
          actionId,
          values: captured,
          dpiMax
        };
      });
    });
  }
  setButtonAction(button: number, actionId: string, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.writeSetting({ setting: 'buttonAction', item: button }, consent, () => {
      const action = (
        this.match.dialect === 'gwolves' ? GWOLVES_BUTTON_ACTIONS : COMPX_CLASSIC_BUTTON_ACTIONS
      ).find(action => action.id === actionId);
      if (
        !this.match.configuration ||
        !this.state ||
        !Number.isInteger(button) ||
        !action ||
        !this.state.buttonActions?.buttons.find(row => row.id === button)?.options.includes(actionId)
      )
        throw this.unavailable(
          'CompX button action is not available. Keep at least one left-click binding.',
          'buttonAction'
        );
      return this.structuredWriteBody((before, expected) => {
        if (!before.buttonActions?.buttons.find(row => row.id === button)?.options.includes(actionId))
          throw this.fail('stale', 'CompX button action is no longer available.', {
            setting: 'buttonAction'
          });
        const row = expected.telemetry.compxSettings!.buttonAssignments!.find(row => row.id === button)!;
        row.type = action.type;
        row.data = [...action.data];
        return {
          target: 2,
          dialect: this.match.configuration!.dialect,
          profile: before.telemetry.settingsIndex ?? before.telemetry.activeProfile!,
          operation: 'button-action',
          button,
          actionId
        };
      });
    });
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.change('dpi', value, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.change('rate', value, consent);
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    if (!Number.isInteger(stage))
      return Promise.reject(
        this.fail('unavailable', 'CompX DPI stage is not enabled.', {
          keepSession: true,
          setting: 'dpiStage'
        })
      );
    return this.change('dpi', value, consent, stage);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.change('stage', stage, consent);
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.change('liftOffDistance', value, consent);
  }
  setDebounce(value: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.change('debounce', value, consent);
  }
  setAngleTuning(value: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.change('angleTuning', value, consent);
  }
  setSleepTimeout(minutes: number, consent?: { confirm: true }): Promise<CompxDeviceState> {
    return this.change('sleepTimeout', minutes, consent);
  }
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<CompxDeviceState> {
    if (typeof value !== 'boolean')
      return Promise.reject(
        this.fail('invalid-value', 'Invalid CompX boolean setting.', {
          keepSession: true,
          setting: 'motionSync'
        })
      );
    return this.change('motionSync', Number(value), consent);
  }
  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<CompxDeviceState> {
    if (typeof value !== 'boolean')
      return Promise.reject(
        this.fail('invalid-value', 'Invalid CompX boolean setting.', {
          keepSession: true,
          setting: 'angleSnapping'
        })
      );
    return this.change('angleSnapping', Number(value), consent);
  }
}

export function createCompxSession(device: HidDevice, options: CompxSessionOptions = {}): CompxReadSession {
  const match = matchCompxAdapter(device);
  const feature = requireTransport(device, ['feature']);
  if (!match || !feature)
    throw new DeviceError('unsupported', 'No reviewed CompX adapter matches this HID device.');
  return new Session(feature, match, options);
}
