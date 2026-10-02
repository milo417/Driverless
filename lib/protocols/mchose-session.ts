import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import type { DeviceKeyboardBinding } from './settings-types';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  createDpiOperationRegistry,
  dpiRequestValue,
  dpiSlotForOffer,
  dpiSlotOffer,
  makeDpiSlotRequest,
  type DpiBankObservation,
  type DpiEditSlotOffer,
  type DpiOperationRequest,
  type DpiOperationResult
} from './dpi-operations';
import {
  MCHOSE_MODEL_SOURCE,
  MCHOSE_PROTOCOL_SOURCE,
  MCHOSE_VENDOR_IDS,
  findMchoseModel,
  mchosePollingRates,
  type MchoseModel
} from './mchose-candidates';
import {
  MCHOSE_ADVANCED_SOURCE,
  MCHOSE_COMMAND,
  decodeMchoseAngle,
  decodeIdentity,
  decodeSettings,
  decodeMchoseReply,
  encodeMchoseFrame,
  encodeMchosePerformance,
  mchoseSettingsKey,
  patchMchoseSettings,
  type MchoseIdentityBody,
  type MchoseSettingsBody,
  mchoseIdentityIssues,
  mchoseSettingsIssues,
  type MchoseReadIssue
} from './mchose-codec';
import {
  MCHOSE_BUTTON_ACTIONS,
  MCHOSE_BUTTON_WIRE_INDEX,
  MCHOSE_KEYBOARD_USAGES,
  encodeMchoseButton,
  mchoseButtonActionId,
  mchoseButtonEditKeepsLeftClick,
  mchoseButtonsHaveKnownLayout,
  mchoseKeyboardBinding,
  patchMchoseButton,
  validMchoseKeyboardBinding
} from './mchose-codec';

export interface MchoseAdapterMatch extends RuntimeAdapterMatch {
  adapterId: 'mchose-mhub-config';
  shortBytes: number;
  longBytes: 64;
}
export interface MchoseSessionOptions extends MouseSessionOptions {
  pollDelayMs?: number;
  settleAfterWriteMs?: number;
  sleepSettleMs?: number;
}

function reportBytes(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      item.reportCount < 1 ||
      item.reportCount > 1024
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}
/** Admit the real feature channel by capacity. The FF0B firmware interface and
 * FF00 MagDock are different protocols; neither is used for configuration. */
export function matchMchoseAdapter(device: HidDevice): MchoseAdapterMatch | null {
  if (
    !device ||
    !MCHOSE_VENDOR_IDS.some(vid => vid === device.vendorId) ||
    (device.vendorId === 0x3837 && device.productId === 0x1012) ||
    !Array.isArray(device.collections) ||
    device.collections.length > 64
  )
    return null;
  const queue: { node: HidCollection; depth: number }[] = device.collections.map(node => ({
    node,
    depth: 0
  }));
  let count = 0,
    channels = 0,
    shortBytes = 0;
  while (queue.length) {
    const { node, depth } = queue.shift()!;
    if (
      ++count > 64 ||
      depth > 8 ||
      !node ||
      !Array.isArray(node.children) ||
      !Array.isArray(node.featureReports)
    )
      return null;
    if (node.usagePage === 0xff01 && node.usage === 1) {
      const short = node.featureReports.filter(report => report?.reportId === 0x11),
        long = node.featureReports.filter(report => report?.reportId === 0x12);
      if (short.length === 1 && long.length === 1) {
        const size = reportBytes(short[0]);
        if (size >= 20 && size <= 64 && reportBytes(long[0]) === 64) {
          channels++;
          shortBytes = size;
        }
      }
    }
    queue.push(...node.children.map(child => ({ node: child, depth: depth + 1 })));
  }
  if (channels !== 1) return null;
  const known = findMchoseModel(device.productId);
  return {
    adapterId: 'mchose-mhub-config',
    model: known?.model ?? 'MCHOSE M HUB endpoint',
    vendorId: device.vendorId,
    productId: device.productId,
    connection: known ? 'wired' : 'unknown',
    hardwareVerified: false,
    writeMode: 'read-only',
    discovery: 'protocol-handshake',
    shortBytes,
    longBytes: 64,
    evidence: [MCHOSE_MODEL_SOURCE, MCHOSE_PROTOCOL_SOURCE, MCHOSE_ADVANCED_SOURCE]
  };
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
/** A refusal that keeps the session and asks for a fresh read. A DPI operation reports it as a conflict. */
const isStale = (error: unknown): boolean => error instanceof DeviceError && error.code === 'stale';
interface DpiTransactionProgress {
  revalidate: () => DpiEditSlotOffer;
  phase: 'preflight' | 'write' | 'readback';
}

class Session extends HidSession<DeviceRuntimeState, MchoseSettingsBody> implements MouseSession {
  private readonly pollDelay: number;
  private readonly settle: number;
  private readonly sleepSettle: number;
  private identity?: MchoseIdentityBody;
  private model?: MchoseModel;
  /** The error behind each DPI edit rejected before a write. setDpiStage rethrows it, so its code reaches the caller. */
  private readonly dpiRejections = new WeakMap<DpiOperationResult, unknown>();
  private readonly dpiSessionId = crypto.randomUUID();
  private dpiConfigRevision = 0;
  readonly dpiOperations = createDpiOperationRegistry({
    snapshot: () => {
      const settings = this.shown,
        identity = this.identity,
        model = this.model;
      // No offers while any value is unread: an offer is an edit affordance, and this
      // build only edits a link and a table it has actually read.
      if (!settings || !identity || this.failure || !this.owned || this.issues.length) return null;
      const slots = settings.xDpi
        .slice(0, settings.enabledDpiCount)
        .map((x, index) => ({ id: String(index + 1), stage: index + 1, x, y: settings.yDpi[index] }));
      const active = this.currentStage(settings),
        linkId = this.wired() ? 'usb' : 'receiver';
      const observed: DpiBankObservation = {
        target: {
          kind: 'stored-bank',
          sessionId: this.dpiSessionId,
          deviceId: `${this.device.vendorId}:${this.device.productId}/${identity.vid}:${identity.pid}`,
          linkId,
          profileId: String(settings.profileIndex),
          bankId: 'dpi'
        },
        enabledSlots: slots,
        activeSlotId: active >= 0 && active < slots.length ? String(active + 1) : undefined
      };
      const rules = model
        ? slots
            .filter(slot => this.validDpi(slot.x))
            .map(slot => ({
              slotId: slot.id,
              axes: 'x-only' as const,
              domain: { kind: 'grid' as const, min: 50, max: model.dpiMax, origin: 50, step: 50 }
            }))
        : [];
      return {
        observed,
        rules,
        revision: {
          config: String(this.dpiConfigRevision),
          capability: JSON.stringify([identity.vid, identity.pid, linkId, rules])
        },
        blockedReason: this.refreshRequired ? 'Read MCHOSE settings again before editing.' : undefined
      };
    },
    write: (request, revalidate) => this.writeDpiOperation(request, revalidate)
  });
  constructor(
    device: HidTransport,
    private readonly match: MchoseAdapterMatch,
    options: MchoseSessionOptions
  ) {
    super(device, options, { label: 'MCHOSE', timeoutMs: options.timeoutMs ?? 1800 });
    this.pollDelay = options.pollDelayMs ?? 90;
    this.settle = options.settleAfterWriteMs ?? 400;
    this.sleepSettle = options.sleepSettleMs ?? 1100;
  }
  protected identityHolds(): boolean {
    const current = matchMchoseAdapter(this.device);
    return (
      !!current &&
      current.vendorId === this.match.vendorId &&
      current.productId === this.match.productId &&
      current.shortBytes === this.match.shortBytes
    );
  }
  private connected(): void {
    this.check();
    this.requireOpen();
  }
  /** Keeps the session and asks for a fresh read before the next edit. */
  private stale(message: string): DeviceError {
    return this.fail('stale', message, { keepSession: true, refresh: true });
  }
  /** GET buffers may contain the prior command or a partially filled reply.
   * Compare consecutive meaningful bodies; scratch padding is not state. */
  private async command(
    command: number,
    bodyBytes: number,
    valid: (raw: Uint8Array<ArrayBuffer>) => boolean,
    key: (raw: Uint8Array<ArrayBuffer>) => string = raw => Array.from(raw).join(',')
  ): Promise<Uint8Array<ArrayBuffer>> {
    this.connected();
    const reportId = command === MCHOSE_COMMAND.settings ? 0x12 : 0x11,
      size = reportId === 0x12 ? 64 : this.match.shortBytes;
    const packet = encodeMchoseFrame(command, new Uint8Array(), size, true);
    let previous: Uint8Array<ArrayBuffer> | undefined;
    for (let attempt = 0; attempt < 12; attempt++) {
      await this.io(() => this.device.sendFeatureReport!(reportId, packet));
      await this.sleep(this.pollDelay);
      const view = await this.io(() => this.device.receiveFeatureReport!(reportId));
      const raw = decodeMchoseReply(view, reportId, size, command, bodyBytes);
      if (!raw || !valid(raw)) {
        previous = undefined;
        continue;
      }
      if (previous && key(raw) === key(previous)) return raw;
      previous = raw;
    }
    throw this.fail(
      'device-not-ready',
      'MCHOSE did not return stable settings. Wake the mouse and reconnect.'
    );
  }
  private async readIdentity(): Promise<MchoseIdentityBody> {
    const raw = await this.command(
      MCHOSE_COMMAND.identity,
      11,
      bytes => {
        const data = decodeIdentity(new DataView(bytes.buffer)); // Identity only. The link mode and status moved out: the audit graded both as values
        // that select no offset, so they degrade in publish() instead of costing the device.
        return MCHOSE_VENDOR_IDS.some(vid => vid === data.vid) && data.pid !== 0 && data.pid !== 0xffff;
      },
      bytes => `${bytes[0]},${bytes[1]},${bytes[2]},${bytes[3]},${bytes[8] & 0xf0}`
    );
    return decodeIdentity(new DataView(raw.buffer));
  }
  private async readSettings(): Promise<MchoseSettingsBody> {
    const raw = await this.command(MCHOSE_COMMAND.settings, 63, bytes => {
      // The stage count and a zero enabled X moved out for the same reason. What stays is
      // a framing guard: an all-zero or all-0xff body is a scratch buffer, not a reply.
      // The command echo and the 63-byte length are already enforced by decodeMchoseReply,
      // and two consecutive equal bodies are still required by command() itself.
      return !(bytes.every(byte => byte === 0) || bytes.every(byte => byte === 0xff));
    });
    return decodeSettings(new DataView(raw.buffer));
  }
  private async refreshIdentity(): Promise<void> {
    const next = await this.readIdentity();
    if (
      this.identity &&
      (next.vid !== this.identity.vid ||
        next.pid !== this.identity.pid ||
        next.connectionMode !== this.identity.connectionMode)
    )
      throw this.fail('identity-changed', 'MCHOSE mouse or connection changed. Reconnect to select it.');
    this.identity = next;
    this.model = findMchoseModel(next.pid);
  }
  private issues: MchoseReadIssue[] = [];
  private linkOf(identity: MchoseIdentityBody): 'wired' | 'receiver' | undefined {
    return identity.connectionMode === 0 ? 'wired' : identity.connectionMode === 1 ? 'receiver' : undefined;
  }
  private async readSnapshot(): Promise<MchoseSettingsBody> {
    // GET67 carries no model ID. Verify GET06 on both sides so a receiver
    // handoff cannot attach another mouse's settings to the established model.
    // Battery, firmware and reserved identity bytes remain live telemetry.
    await this.refreshIdentity();
    const settings = await this.readSettings();
    await this.refreshIdentity();
    // Recomputed from scratch every read: an issue set is never carried over or self-cleared.
    this.issues = [...mchoseIdentityIssues(this.identity!), ...mchoseSettingsIssues(settings)];
    return settings;
  }
  /** True only when the mode is the recorded wired value; an unrecorded mode is neither. */
  private wired(): boolean {
    return this.identity?.connectionMode === 0;
  }
  private linkUsable(): boolean {
    return !this.issues.some(issue => issue.field === 'link-mode' || issue.field === 'link-status');
  }
  private tableUsable(): boolean {
    return !this.issues.some(issue => issue.field === 'dpi-count' || issue.field === 'dpi-stage');
  }
  private rates(): number[] {
    return this.model
      ? mchosePollingRates(this.model, this.device.productId, this.wired(), this.device.vendorId)
      : [];
  }
  private currentStage(settings: MchoseSettingsBody): number {
    return this.wired() ? settings.usbDpiIndex : settings.wirelessDpiIndex;
  }
  private publish(settings: MchoseSettingsBody): DeviceRuntimeState {
    this.connected();
    if (!this.shown || mchoseSettingsKey(this.shown) !== mchoseSettingsKey(settings))
      this.dpiConfigRevision++;
    // Set before the state is built: dpiOperations.describe() below reads both.
    this.shown = structuredClone(settings);
    this.refreshRequired = false;
    const link = this.linkOf(this.identity!),
      linkUsable = this.linkUsable(),
      tableUsable = this.tableUsable();
    // Every link-selected field is withheld while the link is not established: which nibble
    // is current and which rate table applies are both chosen by it, and the vendor's
    // "any non-zero mode is wireless" fallback is not copied.
    const stage = this.currentStage(settings),
      rateIndex = this.wired() ? settings.usbRateIndex : settings.wirelessRateIndex,
      rates = this.rates(),
      rate = linkUsable ? rates[rateIndex] : undefined,
      model = this.model,
      identity = this.identity!;
    // Withheld whole, never shortened: a short list renumbers the stages that the active
    // index and every write address are keyed on.
    const stages = tableUsable ? settings.xDpi.slice(0, settings.enabledDpiCount) : [];
    const validStage = tableUsable && linkUsable && stage >= 0 && stage < stages.length;
    const writable = !!model && this.issues.length === 0;
    const state: DeviceRuntimeState = {
      adapterId: this.match.adapterId,
      model: model?.model ?? 'MCHOSE M HUB mouse',
      connection: link ?? 'unknown',
      settingsTarget: `profile:${settings.profileIndex};link:${link === undefined ? 'unknown' : link === 'wired' ? 'usb' : 'receiver'}`,
      protocolVersion: 'M HUB inverted feature 11/12',
      hardwareVerified: false,
      writeMode: writable ? 'experimental-device' : 'read-only',
      telemetry: {
        activeProfile: settings.profileIndex + 1,
        dpiX: validStage ? stages[stage] : undefined,
        dpiY: validStage ? settings.yDpi[stage] : undefined,
        ...(tableUsable ? { dpiStages: stages.map((x, index) => ({ x, y: settings.yDpi[index] })) } : {}),
        activeStage: validStage ? stage + 1 : undefined,
        pollingRateHz: rate,
        ...(identity.batteryLevel <= 100
          ? { batteryPercent: identity.batteryLevel, charging: identity.chargeStatus !== 0 }
          : {}),
        firmware: `0x${identity.firmwareVersion.toString(16).padStart(8, '0')}`,
        sleepTimeoutSeconds: settings.sleep === 0 ? null : settings.sleep * 60,
        buttonAssignments: MCHOSE_BUTTON_WIRE_INDEX.map((wireIndex, index) => {
          const button = settings.buttonRecords[wireIndex];
          return { id: index + 1, type: button.type, data: [...button.value] };
        })
      }
    };
    state.dpiControl = this.dpiOperations.describe();
    if (model) {
      const offers = state.dpiControl.operations.filter(offer => offer.availability.kind === 'ready');
      const editable = offers.flatMap(offer => {
        const slot = dpiSlotForOffer(state.dpiControl!, offer);
        return slot ? [{ stage: slot.stage, value: slot.x }] : [];
      });
      // Stored-slot writes do not depend on an editable current DPI or a known
      // active index; keep those confirmed slots accessible without guessing it.
      if (validStage && this.validDpi(stages[stage]))
        state.dpi = {
          current: stages[stage],
          min: 50,
          max: model.dpiMax,
          step: 50,
          axes: 'x',
          editableStages: editable.map(slot => slot.stage)
        };
      else if (editable.length) {
        const domain = offers[0].rule.domain;
        if (domain.kind === 'grid')
          state.dpiStageControls = {
            min: domain.min,
            max: domain.max,
            step: domain.step,
            axes: 'x',
            stages: editable
          };
      }
      if (validStage)
        state.activeDpiStage = { current: stage + 1, options: stages.map((_, index) => index + 1) };
      if (linkUsable && rate !== undefined) state.pollingRate = { current: rate, options: rates };
      if (settings.keyDebounce <= 20)
        state.debounce = { current: settings.keyDebounce, min: 0, max: 20, step: 1 };
      state.sleepTimeout = { current: settings.sleep, min: 0, max: 255, step: 1 };
      const lod = settings.sensorFlags & 3;
      if (model.lod.includes(lod === 0 ? 0.7 : lod)) {
        state.liftOffDistance = { current: lod === 0 ? 0.7 : lod, options: [...model.lod] };
        state.motionSync = { current: (settings.sensorFlags & 0x10) !== 0 };
        state.angleSnapping = { current: (settings.sensorFlags & 0x08) !== 0 };
        state.settingGroups = [
          {
            id: 'mchose-ripple',
            label: { zh: '波纹抑制', en: 'Ripple control' },
            section: 'performance',
            fields: [
              {
                key: 'enabled',
                label: { zh: '启用', en: 'Enabled' },
                kind: 'boolean',
                current: Number((settings.sensorFlags & 4) !== 0)
              }
            ]
          }
        ];
        const angle = decodeMchoseAngle(settings.rotationValue);
        if (angle !== undefined) state.angleTuning = { current: angle, min: -30, max: 30, step: 1 };
      }
      // Xat/Kat full-config writer; preserve the observed val=255 marker.
      for (let stage = 1; stage <= settings.enabledDpiCount; stage++)
        if (this.yStageEditable(settings, stage)) {
          (state.settingGroups ??= []).push({
            id: `mchose-dpi-${stage}-y`,
            section: 'performance',
            label: { zh: `档位 ${stage} 的 Y DPI`, en: `Stage ${stage} Y DPI` },
            description: {
              zh: '仅修改存储档位的 Y 值，保留 X 和当前活动档位。',
              en: 'Edit stored Y only, preserving X and the active stage.'
            },
            fields: [
              {
                key: 'y',
                kind: 'number',
                label: { zh: 'Y DPI', en: 'Y DPI' },
                current: settings.yDpi[stage - 1],
                min: 200,
                max: model.dpiMax,
                step: 50
              }
            ]
          });
        }
      if (mchoseButtonsHaveKnownLayout(settings)) {
        state.buttonActions = {
          actions: [
            ...MCHOSE_BUTTON_ACTIONS.map(({ id, label, category }) => ({
              id,
              label: { ...label },
              category
            })),
            {
              id: 'keyboard.combo',
              label: { zh: '键盘按键 / 组合键', en: 'Keyboard key / shortcut' },
              category: 'keyboard'
            }
          ],
          keyboard: {
            actionId: 'keyboard.combo',
            usages: structuredClone([...MCHOSE_KEYBOARD_USAGES]),
            modifierMask: 15
          },
          buttons: MCHOSE_BUTTON_WIRE_INDEX.map((wireIndex, index) => {
            const record = settings.buttonRecords[wireIndex],
              id = index + 1,
              keyboard = mchoseKeyboardBinding(record);
            const options = MCHOSE_BUTTON_ACTIONS.filter(action =>
              mchoseButtonEditKeepsLeftClick(settings, id, action.type, action.value)
            ).map(action => action.id);
            if (mchoseButtonEditKeepsLeftClick(settings, id, 2, 0x000400)) options.push('keyboard.combo');
            return { id, current: mchoseButtonActionId(record), options, ...(keyboard ? { keyboard } : {}) };
          })
        };
      }
    }
    if (this.issues.length)
      state.featureIssues = this.issues.map(issue => ({
        feature:
          issue.field === 'link-mode'
            ? ('profile' as const)
            : issue.field === 'link-status'
              ? ('sensor' as const)
              : ('dpi' as const),
        kind: 'limitation' as const,
        label: issue.field.startsWith('link')
          ? { zh: '连接方式暂不可读', en: 'Link not established' }
          : { zh: '部分 DPI 档位暂不可读', en: 'Some DPI stages unreadable' },
        message: `MCHOSE ${issue.field}${issue.stage ? ` stage ${issue.stage}` : ''}: ${issue.reason}`
      }));
    return this.showState(state, settings);
  }
  private validDpi(value: number): boolean {
    return (
      !!this.model && Number.isInteger(value) && value >= 50 && value <= this.model.dpiMax && value % 50 === 0
    );
  }
  private validY(value: number): boolean {
    return this.validDpi(value) && value >= 200;
  }
  private yStageEditable(settings: MchoseSettingsBody, stage: number): boolean {
    return (
      this.issues.length === 0 &&
      settings.val === 255 &&
      Number.isInteger(stage) &&
      stage >= 1 &&
      stage <= 6 &&
      stage <= settings.enabledDpiCount &&
      this.validY(settings.yDpi[stage - 1])
    );
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.publish(await this.readSnapshot());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      this.connected();
      return this.publish(await this.readSnapshot());
    });
  }
  private async preflight(displayed: string | undefined): Promise<MchoseSettingsBody> {
    this.connected();
    if (
      !this.model ||
      !displayed ||
      !this.shown ||
      this.refreshRequired ||
      mchoseSettingsKey(this.shown) !== displayed
    )
      throw this.stale('Refresh MCHOSE settings before applying this edit.');
    const current = await this.readSnapshot();
    // GET06 can revoke writes without changing the GET67 settings comparison key.
    if (this.issues.length)
      throw this.stale(
        `This MCHOSE device is read-only: ${this.issues.map(issue => issue.reason).join('; ')}`
      );
    if (mchoseSettingsKey(current) !== displayed)
      throw this.stale('MCHOSE settings changed since they were displayed. Refresh before editing.');
    return current;
  }
  private async write(command: number, args: Uint8Array<ArrayBuffer>, sleep = false): Promise<void> {
    this.connected();
    const reportId =
        command === MCHOSE_COMMAND.writeSettings || command === MCHOSE_COMMAND.button ? 0x12 : 0x11,
      size = reportId === 0x12 ? 64 : 20;
    await this.sending(async () => {
      await this.io(() => this.device.sendFeatureReport!(reportId, encodeMchoseFrame(command, args, size)));
      await this.sleep(sleep ? this.sleepSettle : this.settle);
    });
  }
  private set(
    target: WriteTarget,
    operation:
      | 'dpi'
      | 'dpi-y'
      | 'stage'
      | 'rate'
      | 'debounce'
      | 'lod'
      | 'motion'
      | 'angle'
      | 'sleep'
      | 'ripple'
      | 'rotation',
    value: number,
    consent?: { confirm: true },
    requestedStage?: number,
    progress?: DpiTransactionProgress
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (!this.model)
        throw this.fail('unsupported', 'The MCHOSE model has no confirmed setting ranges.', {
          keepSession: true,
          setting: target.setting
        });
      if (this.issues.length)
        throw this.fail(
          'read-only',
          `This MCHOSE device is read-only: ${this.issues.map(issue => issue.reason).join('; ')}`,
          { keepSession: true }
        );
      const valid =
        operation === 'dpi'
          ? this.validDpi(value)
          : operation === 'dpi-y'
            ? this.validY(value)
            : operation === 'rate'
              ? this.rates().includes(value)
              : operation === 'lod'
                ? this.model.lod.includes(value)
                : operation === 'rotation'
                  ? Number.isInteger(value) && value >= -30 && value <= 30
                  : operation === 'motion' || operation === 'angle' || operation === 'ripple'
                    ? [0, 1].includes(value)
                    : Number.isInteger(value) &&
                      value >= 0 &&
                      value <= (operation === 'debounce' ? 20 : operation === 'sleep' ? 255 : 6);
      if (
        !valid ||
        (requestedStage !== undefined &&
          (!Number.isInteger(requestedStage) || requestedStage < 1 || requestedStage > 6)) ||
        (operation === 'stage' && value < 1)
      )
        throw this.fail('invalid-value', 'Unsupported MCHOSE setting value.', {
          keepSession: true,
          setting: target.setting
        });
      if (operation === 'dpi-y' && (!this.shown || !this.yStageEditable(this.shown, requestedStage!)))
        throw this.fail('unavailable', 'The MCHOSE stored Y stage is unavailable.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      if (
        operation === 'rotation' &&
        (!this.shown || decodeMchoseAngle(this.shown.rotationValue) === undefined)
      )
        throw this.fail('unavailable', 'The current MCHOSE angle cannot be decoded.', {
          keepSession: true,
          setting: 'angleTuning'
        });
      const displayed = this.shown ? mchoseSettingsKey(this.shown) : undefined;
      return async () => {
        // Recheck the offer after queue acquisition, before the existing fresh
        // identity/settings preflight. No second lock and no duplicate SET path.
        if (progress) {
          try {
            progress.revalidate();
          } catch (error) {
            throw this.stale(messageOf(error));
          }
        }
        const current = await this.preflight(displayed);
        let expected = current,
          command: number = MCHOSE_COMMAND.writeSettings,
          args: Uint8Array<ArrayBuffer>;
        if (operation === 'dpi-y') {
          if (!this.yStageEditable(current, requestedStage!))
            throw this.stale('The MCHOSE stored Y stage is unavailable.');
          const raw = Uint8Array.from(current.raw);
          new DataView(raw.buffer).setUint16(51 + (requestedStage! - 1) * 2, value, true);
          expected = decodeSettings(new DataView(raw.buffer));
        } else if (operation === 'dpi') {
          const stage = requestedStage === undefined ? this.currentStage(current) : requestedStage - 1;
          if (stage < 0 || stage >= current.enabledDpiCount)
            throw this.stale('The selected MCHOSE DPI stage is not enabled.');
          expected = patchMchoseSettings(current, { dpi: { stage, value } });
        } else if (operation === 'stage') {
          if (value > current.enabledDpiCount)
            throw this.stale('The selected MCHOSE DPI stage is not enabled.');
          expected = patchMchoseSettings(current, { activeStage: value - 1, wired: this.wired() });
        } else if (operation === 'rate')
          expected = patchMchoseSettings(current, {
            rateIndex: this.rates().indexOf(value),
            wired: this.wired()
          });
        else if (operation === 'debounce') expected = patchMchoseSettings(current, { debounce: value });
        else {
          const raw = Uint8Array.from(current.raw);
          if (operation === 'sleep') {
            command = MCHOSE_COMMAND.sleep;
            raw[19] = value;
          } else {
            const lod = current.sensorFlags & 3;
            if (!this.model!.lod.includes(lod === 0 ? 0.7 : lod))
              throw this.stale('The current MCHOSE lift-off setting is unavailable.');
            command = MCHOSE_COMMAND.performance;
            if (operation === 'lod') raw[17] = (raw[17] & 0xfc) | (value === 0.7 ? 0 : value);
            else if (operation === 'rotation') {
              if (decodeMchoseAngle(current.rotationValue) === undefined)
                throw this.stale(
                  'The current MCHOSE angle cannot be decoded. Other settings remain available.'
                );
              raw[49] = value & 255;
            } else {
              const mask = operation === 'motion' ? 0x10 : operation === 'ripple' ? 4 : 0x08;
              raw[17] = (raw[17] & ~mask) | (value ? mask : 0);
            }
          }
          expected = decodeSettings(new DataView(raw.buffer));
        }
        if (mchoseSettingsKey(current) === mchoseSettingsKey(expected)) return this.publish(current);
        if (command === MCHOSE_COMMAND.writeSettings) args = Uint8Array.from(expected.raw);
        else if (command === MCHOSE_COMMAND.sleep) args = Uint8Array.from([value > 0 ? 1 : 0, value]);
        else
          args = encodeMchosePerformance(
            current.sensorFlags,
            operation === 'lod'
              ? { lodIndex: value === 0.7 ? 0 : value }
              : operation === 'motion'
                ? { motionSync: !!value }
                : operation === 'ripple'
                  ? { rippleControl: !!value }
                  : operation === 'rotation'
                    ? { angleTuning: value }
                    : { angleSnapping: !!value }
          );
        if (progress) progress.phase = 'write';
        await this.write(command, args, operation === 'sleep');
        if (progress) progress.phase = 'readback';
        const after = await this.verifying(() => this.readSnapshot());
        if (mchoseSettingsKey(after) !== mchoseSettingsKey(expected))
          throw this.fail(
            'readback-mismatch',
            'MCHOSE settings readback mismatch. Reconnect to read the actual configuration.'
          );
        return this.publish(after);
      };
    });
  }
  private async writeDpiOperation(
    request: DpiOperationRequest,
    revalidate: () => DpiEditSlotOffer
  ): Promise<DpiOperationResult> {
    const progress: DpiTransactionProgress = { revalidate, phase: 'preflight' };
    try {
      const offer = revalidate(),
        slot = dpiSlotForOffer(this.dpiOperations.describe(), offer);
      if (!slot) throw this.stale('The selected MCHOSE DPI stage is unavailable.');
      const state = await this.set(
        { setting: 'dpiStage', item: slot.stage },
        'dpi',
        dpiRequestValue(request),
        { confirm: true },
        slot.stage,
        progress
      );
      return { kind: 'confirmed', state, mutation: progress.phase === 'preflight' ? 'noop' : 'issued' };
    } catch (error) {
      const reason = messageOf(error);
      if (progress.phase !== 'preflight') return { kind: 'uncertain', reason, phase: progress.phase };
      if (isStale(error)) return { kind: 'conflict', reason };
      const rejected: DpiOperationResult = { kind: 'rejected', reason };
      this.dpiRejections.set(rejected, error);
      return rejected;
    }
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set({ setting: 'dpi' }, 'dpi', value, consent);
  }
  async setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    const offer = dpiSlotOffer(this.dpiOperations.describe(), stage);
    if (!offer || consent?.confirm !== true)
      throw this.fail('unavailable', 'The MCHOSE stage edit is unavailable or unconfirmed.', {
        keepSession: true,
        setting: 'dpiStage'
      });
    const result = await this.dpiOperations.execute(makeDpiSlotRequest(offer, value));
    if (result.kind === 'confirmed') return result.state;
    // Only writeDpiOperation returns 'rejected', and it records why.
    if (result.kind === 'rejected') throw this.dpiRejections.get(result);
    throw this.fail(result.kind === 'conflict' ? 'stale' : 'write-unconfirmed', result.reason);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set({ setting: 'activeDpiStage', item: stage }, 'stage', stage, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set({ setting: 'pollingRate' }, 'rate', value, consent);
  }
  setDebounce(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set({ setting: 'debounce' }, 'debounce', value, consent);
  }
  setSleepTimeout(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set({ setting: 'sleepTimeout' }, 'sleep', value, consent);
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set({ setting: 'liftOffDistance' }, 'lod', value, consent);
  }
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return typeof value === 'boolean'
      ? this.set({ setting: 'motionSync' }, 'motion', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Expected a MCHOSE boolean setting.', {
            keepSession: true,
            setting: 'motionSync'
          })
        );
  }
  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return typeof value === 'boolean'
      ? this.set({ setting: 'angleSnapping' }, 'angle', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Expected a MCHOSE boolean setting.', {
            keepSession: true,
            setting: 'angleSnapping'
          })
        );
  }
  setAngleTuning(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set({ setting: 'angleTuning' }, 'rotation', value, consent);
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    const yStage = /^mchose-dpi-([1-6])-y$/.exec(id);
    if (yStage) {
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).length !== 1 ||
        !Object.hasOwn(values, 'y')
      )
        return Promise.reject(
          this.fail('invalid-value', 'Invalid MCHOSE Y setting.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      return this.set({ setting: 'settingGroup', item: id }, 'dpi-y', values.y, consent, Number(yStage[1]));
    }
    if (
      id !== 'mchose-ripple' ||
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values) ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, 'enabled') ||
      ![0, 1].includes(values.enabled)
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid MCHOSE ripple setting.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    return this.set({ setting: 'settingGroup', item: id }, 'ripple', values.enabled, consent);
  }
  private setButton(
    target: WriteTarget,
    button: number,
    type: number,
    value: number,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (!this.model)
        throw this.fail('unsupported', 'The MCHOSE model has no confirmed button mapping.', {
          keepSession: true,
          setting: target.setting
        });
      if (this.issues.length)
        throw this.fail(
          'read-only',
          `This MCHOSE device is read-only: ${this.issues.map(issue => issue.reason).join('; ')}`,
          { keepSession: true }
        );
      if (!Number.isInteger(button) || button < 1 || button > 6)
        throw this.fail('invalid-value', 'Invalid MCHOSE button.', {
          keepSession: true,
          setting: target.setting
        });
      if (!this.shown || !mchoseButtonsHaveKnownLayout(this.shown))
        throw this.fail('stale', 'Refresh the MCHOSE button map before editing.', {
          keepSession: true,
          setting: target.setting
        });
      if (!mchoseButtonEditKeepsLeftClick(this.shown, button, type, value))
        throw this.fail('rule-violation', 'Keep at least one MCHOSE left-click binding.', {
          keepSession: true,
          setting: target.setting,
          params: { rule: 'keep-left-click' }
        });
      const displayed = mchoseSettingsKey(this.shown);
      return async () => {
        const current = await this.preflight(displayed);
        if (!mchoseButtonEditKeepsLeftClick(current, button, type, value))
          throw this.stale('The MCHOSE left-click binding changed. Refresh before editing.');
        const expected = patchMchoseButton(current, button, type, value);
        if (mchoseSettingsKey(expected) === mchoseSettingsKey(current)) return this.publish(current);
        await this.write(MCHOSE_COMMAND.button, encodeMchoseButton(button, type, value));
        const after = await this.verifying(() => this.readSnapshot());
        if (mchoseSettingsKey(after) !== mchoseSettingsKey(expected))
          throw this.fail(
            'readback-mismatch',
            'MCHOSE button readback mismatch. Reconnect to read the actual configuration.'
          );
        return this.publish(after);
      };
    });
  }
  setButtonAction(
    button: number,
    actionId: string,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    const action = MCHOSE_BUTTON_ACTIONS.find(row => row.id === actionId);
    if (!action)
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported MCHOSE button action.', {
          keepSession: true,
          setting: 'buttonAction'
        })
      );
    return this.setButton(
      { setting: 'buttonAction', item: button },
      button,
      action.type,
      action.value,
      consent
    );
  }
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    if (!validMchoseKeyboardBinding(binding))
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported MCHOSE keyboard binding.', {
          keepSession: true,
          setting: 'keyboardBinding'
        })
      );
    return this.setButton(
      { setting: 'keyboardBinding', item: button },
      button,
      2,
      binding.modifiers * 65536 + binding.usage * 256,
      consent
    );
  }
}
export function createMchoseSession(device: HidDevice, options: MchoseSessionOptions = {}): MouseSession {
  const match = matchMchoseAdapter(device),
    feature = requireTransport(device, ['feature', 'input']);
  if (!match || !feature)
    throw new DeviceError(
      'unsupported',
      'No MCHOSE M HUB feature configuration interface matches this device.'
    );
  return new Session(feature, match, options);
}
