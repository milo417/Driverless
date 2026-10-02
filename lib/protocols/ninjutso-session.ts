import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError, type SettingKey } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import type { DeviceKeyboardBinding, DeviceMacroBinding, DeviceMacroEvent } from './settings-types';
import {
  NINJUTSO_BUTTON_ACTIONS,
  encodeNinjutsoButtonWrites,
  encodeNinjutsoKeyboard,
  ninjutsoButtonCapabilities,
  ninjutsoButtonCurrent,
  ninjutsoButtonOffset,
  ninjutsoButtonRecord
} from './ninjutso-buttons';
import {
  encodeNinjutsoMacroBinding,
  encodeNinjutsoMacroEvents,
  encodeNinjutsoMacroRead,
  encodeNinjutsoMacroWrites,
  ninjutsoMacroReferences,
  ninjutsoMacroStore,
  updateNinjutsoMacroDirectory,
  type NinjutsoMacroSlot
} from './ninjutso-macros';
import {
  decodeNinjutsoV2Angle,
  encodeNinjutsoV2AngleWrite,
  encodeNinjutsoV2Read,
  inspectNinjutsoV2ControlReply,
  inspectNinjutsoV2Configuration,
  readNinjutsoV2Configuration,
  type NinjutsoReadIssue,
  normalizeNinjutsoV2Reply,
  encodeNinjutsoV2DpiWrite,
  encodeNinjutsoV2PollingWrite,
  encodeNinjutsoV2ActiveStageWrite,
  encodeNinjutsoV2MotionSyncWrite,
  encodeNinjutsoV2LodWrite,
  encodeNinjutsoV2ButtonDelayWrite,
  type NinjutsoV2ControlQuery,
  type NinjutsoV2Format
} from './ninjutso-codec';

const MICE = [0xae11, 0xae12, 0xae13, 0xae14, 0xae15, 0xae16];
const RECEIVERS = [0xae1c, 0xae8c, 0xae8a];
const SOURCE = 'https://www.ninjaforce.co/_nuxt/BiYPX5p0.js';
const NOMINAL_8K_LOD_MM = [0.7, 1, 2];
export interface NinjutsoAdapterMatch extends RuntimeAdapterMatch {
  format: NinjutsoV2Format;
}
export interface NinjutsoSessionOptions extends MouseSessionOptions {
  commandIntervalMs?: number;
}
function reportBits(report: HidReport): number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (
      !Number.isInteger(item.reportSize) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      !Number.isInteger(item.reportCount) ||
      item.reportCount < 1 ||
      item.reportCount > 8192
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits;
}
/** Exact source PID candidates plus one unambiguous, unprotected vendor channel. */
export function matchNinjutsoAdapter(device: HidDevice): NinjutsoAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== 0x1915 ||
    ![...MICE, ...RECEIVERS].includes(device.productId) ||
    !Array.isArray(device.collections) ||
    device.collections.length > 64
  )
    return null;
  const pending: { collection: HidCollection; depth: number; protectedParent: boolean }[] =
    device.collections.map(collection => ({ collection, depth: 0, protectedParent: false }));
  let visited = 0,
    controlCount = 0,
    configCount = 0,
    controlCollection: HidCollection | undefined,
    configCollection: HidCollection | undefined;
  let format: NinjutsoV2Format | undefined;
  while (pending.length) {
    const { collection, depth, protectedParent } = pending.shift()!;
    if (
      ++visited > 64 ||
      depth > 8 ||
      !collection ||
      !Array.isArray(collection.children) ||
      !Array.isArray(collection.featureReports) ||
      !Number.isInteger(collection.usagePage) ||
      collection.usagePage < 0 ||
      collection.usagePage > 65535 ||
      !Number.isInteger(collection.usage) ||
      collection.usage < 0 ||
      collection.usage > 65535
    )
      return null;
    const protectedCollection = protectedParent || collection.usagePage < 0xff00;
    for (const report of collection.featureReports) {
      if (!report) return null;
      if (report.reportId !== 4 && report.reportId !== 5) continue;
      if (protectedCollection) return null;
      const bits = reportBits(report);
      if (report.reportId === 5) {
        controlCount++;
        if (bits !== 31 * 8) return null;
        controlCollection = collection;
      } else {
        configCount++;
        if (bits !== 73 * 8 && bits !== 703 * 8) return null;
        format = bits === 73 * 8 ? 'short-73' : 'long-703';
        configCollection = collection;
      }
    }
    pending.push(
      ...collection.children.map(collection => ({
        collection,
        depth: depth + 1,
        protectedParent: protectedCollection
      }))
    );
  }
  if (controlCount !== 1 || configCount !== 1 || controlCollection !== configCollection || !format)
    return null;
  return {
    adapterId: 'ninjutso-sora-v2',
    model: 'Ninjutso Sora V2',
    vendorId: device.vendorId,
    productId: device.productId,
    connection: RECEIVERS.includes(device.productId) ? 'receiver' : 'wired',
    format,
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [
      SOURCE,
      'https://www.ninjaforce.co/_nuxt/C1GOt8qE.js',
      'https://www.ninjaforce.co/_nuxt/DnKJfvde.js'
    ]
  };
}
interface Snapshot {
  state: DeviceRuntimeState;
  raw: Uint8Array;
  macros: NinjutsoMacroSlot[];
  mousePid: number;
  endpointFirmware: string;
  maximum: 26000 | 30000;
}
function readOnlyError(snapshot: Snapshot): DeviceError | undefined {
  if (snapshot.state.writeMode !== 'read-only') return;
  return new DeviceError(
    'read-only',
    `This Ninjutso device is read-only: ${(snapshot.state.featureIssues ?? []).map(issue => issue.message).join('; ')}`
  );
}
function configurationSettings(raw: Uint8Array): number[] {
  return [...raw.slice(9, raw.length - 2)].filter((_, index) => index < 7 || index > 10);
}
function sameSnapshot(a: Snapshot, b: Snapshot): boolean {
  // Source body settings include button/macro state. Exclude only battery/link
  // telemetry and checksum; leave unknown settings intact in stale/readback checks.
  return (
    a.mousePid === b.mousePid &&
    a.endpointFirmware === b.endpointFirmware &&
    a.state.telemetry!.firmware === b.state.telemetry!.firmware &&
    a.state.telemetry!.activeProfile === b.state.telemetry!.activeProfile &&
    JSON.stringify(a.macros) === JSON.stringify(b.macros) &&
    JSON.stringify(configurationSettings(a.raw)) === JSON.stringify(configurationSettings(b.raw))
  );
}
class NinjutsoSession extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private readonly interval: number;
  constructor(
    device: HidTransport,
    private readonly match: NinjutsoAdapterMatch,
    options: NinjutsoSessionOptions
  ) {
    super(device, options, { label: 'Ninjutso', timeoutMs: options.timeoutMs ?? 1800 });
    this.interval = options.commandIntervalMs ?? 90;
  }
  protected identityHolds(): boolean {
    const match = matchNinjutsoAdapter(this.device);
    return !!match && match.productId === this.match.productId && match.format === this.match.format;
  }
  /** The vendor's gap between commands. With no gap there is no timer, only the check. */
  private async pause() {
    if (this.interval) await this.sleep(this.interval);
    else this.check();
  }
  /** Shows a snapshot: the UI gets its state, and later edits compare against it. */
  private show(snapshot: Snapshot): DeviceRuntimeState {
    return this.showState(snapshot.state, snapshot);
  }
  private async exchange(packet: { reportId: 4 | 5; data: Uint8Array<ArrayBuffer> }): Promise<DataView> {
    await this.io(() => this.device.sendFeatureReport!(packet.reportId, packet.data));
    await this.pause();
    return normalizeNinjutsoV2Reply(
      await this.io(() => this.device.receiveFeatureReport!(packet.reportId)),
      packet.reportId,
      packet.data.length
    );
  }
  private async control(query: NinjutsoV2ControlQuery) {
    return inspectNinjutsoV2ControlReply(await this.exchange(encodeNinjutsoV2Read(query)), query);
  }
  private async profile(): Promise<number> {
    const reply = await this.control({ operation: 'profile' });
    if (reply.operation !== 'profile') throw this.fail('protocol', 'Invalid Ninjutso profile response.');
    return reply.profile;
  }
  /**
   * Ported from the official readPaired: the 0x28 query is issued once more when the PID
   * comes back zero, and once more when the reply answers another opcode. A miss after
   * those retries fails the connect; nothing is guessed from a frame that is not ours.
   */
  private async pairedMousePid(): Promise<number> {
    const read = async (): Promise<number | undefined> => {
      try {
        const reply = await this.control({ operation: 'paired-mouse-pid' });
        return reply.operation === 'paired-mouse-pid' ? reply.productId : undefined;
      } catch (error) {
        if (error instanceof Error && /paired-mouse reply command/.test(error.message)) return undefined;
        throw error;
      }
    };
    let pid = await read();
    if (pid === 0) pid = await read();
    if (pid === undefined) pid = await read();
    if (pid === undefined) throw this.fail('protocol', 'Unexpected Ninjutso paired-mouse reply command.');
    return pid;
  }
  private async identity() {
    let mousePid = this.match.productId;
    const endpoint = await this.control({ operation: 'firmware', target: 'device' });
    if (endpoint.operation !== 'firmware') throw this.fail('protocol', 'Invalid Ninjutso firmware response.');
    let firmware = endpoint.firmwareHex;
    if (this.match.connection === 'receiver') {
      mousePid = await this.pairedMousePid();
      if (!MICE.includes(mousePid))
        throw this.fail('unsupported', 'Ninjutso receiver has no supported attached mouse.');
      // Each 8K receiver uses a different sensor branch in the official UI.
      if ((this.match.productId === 0xae8a) !== mousePid >= 0xae14)
        throw this.fail('unsupported', 'Ninjutso receiver and mouse variant do not match.');
      const mouse = await this.control({ operation: 'firmware', target: 'paired-mouse' });
      if (mouse.operation !== 'firmware')
        throw this.fail('protocol', 'Invalid Ninjutso mouse firmware response.');
      firmware = mouse.firmwareHex;
      const status = await this.control({ operation: 'status' });
      if (status.operation !== 'status' || !status.online)
        throw this.fail('device-not-ready', 'Ninjutso receiver is offline.');
    }
    return { mousePid, firmware, endpointFirmware: endpoint.firmwareHex };
  }
  private async readMacroSlot(profile: number, id: number): Promise<NinjutsoMacroSlot> {
    const slot: NinjutsoMacroSlot = { id },
      reads: number[][] = [];
    const read = async (index = 0, total = 0) => {
      const packet = encodeNinjutsoMacroRead(this.match.format, profile, id, index, total),
        view = await this.exchange(packet);
      const raw = Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
      reads.push(raw);
      // Source supplies explicit opcode/profile/slot/chunk addresses. Require the
      // complete request tuple before interpreting zero as an empty device slot.
      if (packet.data.slice(0, 8).some((value, i) => raw[i + 1] !== value)) return undefined;
      return raw;
    };
    const first = await read();
    if (!first) return { ...slot, opaque: reads };
    const count = first[9],
      size = 1 + count * 4;
    slot.count = count;
    if (this.match.format === 'long-703') {
      if (size > first.length - 9 || first.slice(9 + size).some(Boolean)) return { ...slot, opaque: reads };
      slot.data = first.slice(9, 9 + size);
      return slot;
    }
    const total = Math.ceil(size / 64),
      data: number[] = [];
    for (let index = 0; index < total; index++) {
      const chunk = await read(index, total);
      if (!chunk) return { ...slot, opaque: reads };
      const length = Math.min(64, size - index * 64);
      if (chunk.slice(9 + length).some(Boolean)) return { ...slot, opaque: reads };
      data.push(...chunk.slice(9, 9 + length));
    }
    if (data[0] !== count)
      throw this.fail('changed-during-read', 'Ninjutso macro size changed during reading.');
    slot.data = data;
    return slot;
  }
  private async readMacroSlots(profile: number): Promise<NinjutsoMacroSlot[]> {
    const slots: NinjutsoMacroSlot[] = [];
    for (let id = 1; id <= 6; id++) slots.push(await this.readMacroSlot(profile, id));
    return slots;
  }
  private macroDirectoryKnown(raw: Uint8Array, mousePid: number): boolean {
    if (mousePid >= 0xae14) return false;
    try {
      const expected = raw.slice();
      updateNinjutsoMacroDirectory(expected, mousePid);
      return expected.slice(63, 70).every((value, i) => value === raw[63 + i]);
    } catch {
      return false;
    }
  }
  private macroCapabilities(
    state: DeviceRuntimeState,
    slots: NinjutsoMacroSlot[],
    raw: Uint8Array,
    mousePid: number
  ): void {
    state.macros = ninjutsoMacroStore(slots, raw, mousePid);
    const refs = ninjutsoMacroReferences(raw, mousePid),
      directory = this.macroDirectoryKnown(raw, mousePid);
    for (const slot of state.macros.slots) if (slot.references && !directory) slot.deletable = false;
    const issues: NonNullable<DeviceRuntimeState['featureIssues']> = [];
    if (slots.some(slot => slot.data === undefined))
      issues.push({ feature: 'macros', message: '部分宏槽未返回完整、匹配的设备数据，相关槽暂不可编辑。' });
    if (mousePid >= 0xae14)
      issues.push({
        feature: 'macros',
        kind: 'limitation',
        message: 'Ninjutso 3950 macro reference directory is not established.',
        label: {
          zh: '宏内容可编辑，暂不支持更改宏绑定或删除已绑定宏。',
          en: 'Macro contents can be edited. Binding changes and deletion of assigned macros are not supported yet.'
        }
      });
    else if (!directory)
      issues.push({
        feature: 'macros',
        kind: 'limitation',
        message: 'Ninjutso macro directory does not match button records.',
        label: {
          zh: '设备宏引用目录与按键数据不一致，暂不更改宏绑定。',
          en: 'The macro directory and button records disagree. Macro bindings cannot be changed.'
        }
      });
    if (!refs.complete)
      issues.push({
        feature: 'macros',
        kind: 'limitation',
        message: 'Ninjutso macro references are incomplete.',
        label: {
          zh: '存在未识别的按键引用，暂不编辑宏存储。',
          en: 'Some button references are unrecognized. Macro storage is currently read-only.'
        }
      });
    // Appended, not assigned: a macro diagnostic must not erase the value issues collected
    // for this read — they are the reason the device is read-only. Same defect Pro found in
    // CompX (PR20-05); it is easy to write and invisible until something depends on it.
    if (issues.length) (state.featureIssues ??= []).push(...issues);
    const actions = state.buttonActions;
    if (!actions || !directory || !refs.complete) return;
    const slotsWithContent = state.macros.slots
      .filter(slot => slot.events?.length && slot.byteLength > 0)
      .map(slot => slot.id);
    if (!slotsWithContent.length && !refs.bindings.length) return;
    actions.actions.push({
      id: 'macro.binding',
      label: { zh: '设备宏', en: 'Device macro' },
      category: 'macro'
    });
    actions.macro = { actionId: 'macro.binding', modes: ['repeat', 'hold', 'toggle'] };
    const left = actions.buttons.filter(row => row.current === 'mouse.left').length;
    for (const row of actions.buttons) {
      const binding = refs.bindings.find(binding => binding.button === row.id)?.binding;
      if (binding) {
        row.current = 'macro.binding';
        row.macro = binding;
        row.macroSlots = slotsWithContent;
        row.options =
          left === 0
            ? ['macro.binding', 'mouse.left']
            : actions.actions.filter(action => !action.id.startsWith('custom-')).map(action => action.id);
      } else if (
        slotsWithContent.length &&
        !row.current.startsWith('custom-') &&
        left > 0 &&
        !(row.current === 'mouse.left' && left === 1)
      ) {
        row.options.push('macro.binding');
        row.macroSlots = slotsWithContent;
      }
    }
  }
  private async readSnapshot(publish: boolean): Promise<Snapshot> {
    this.requireOpen();
    const identity = await this.identity(),
      profile = await this.profile();
    const frame = await this.exchange(
      encodeNinjutsoV2Read({ operation: 'configuration', format: this.match.format, profile })
    );
    const parsed = readNinjutsoV2Configuration(frame, this.match.format),
      values = parsed.observations;
    const issues: NinjutsoReadIssue[] = [...parsed.issues];
    const raw = new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength).slice();
    const maximum = identity.mousePid >= 0xae14 ? 30000 : 26000;
    // The model ceiling is this build's, not the device's: the vendor's computeDpi reads
    // the constant res.slice(12,20) and applies no bound. Same shape as Razer STAGE-CEILING.
    const outOfRange = values.dpiStages.filter(dpi => dpi < 50 || dpi > maximum);
    if (outOfRange.length)
      issues.push({
        field: 'dpi-stages',
        offset: 21,
        raw: [...raw.slice(21, 29)],
        strictMessage: 'Ninjutso returned an out-of-range DPI stage.',
        reason: `stage values ${outOfRange.join(', ')} are outside this model's 50-${maximum} range; the raw table is preserved and withheld whole`
      });
    if (this.match.connection === 'receiver' && !values.online)
      throw this.fail('device-not-ready', 'Ninjutso configuration reports an offline receiver.');
    const options = [0xae8c, 0xae8a].includes(this.match.productId) ? [1000, 2000, 4000, 8000] : [1000];
    // Non-8K paths are fixed 1K in the official client; never invent support
    // from a stored rate code belonging to another connection mode.
    const rate = options.length === 1 ? 1000 : values.pollingRateFromCodeHz;
    const tableUsable = !issues.some(issue => issue.field === 'dpi-stages');
    const rateUsable = !issues.some(issue => issue.field === 'polling-rate') && rate !== undefined;
    const macros = await this.readMacroSlots(profile);
    const repeatedFrame = await this.exchange(
      encodeNinjutsoV2Read({ operation: 'configuration', format: this.match.format, profile })
    );
    // The repeat read is a stability check; its bytes are compared below, so it uses the
    // same tolerant reader rather than re-imposing the value conditions.
    readNinjutsoV2Configuration(repeatedFrame, this.match.format);
    const repeatedRaw = new Uint8Array(
      repeatedFrame.buffer,
      repeatedFrame.byteOffset,
      repeatedFrame.byteLength
    );
    if (JSON.stringify(configurationSettings(raw)) !== JSON.stringify(configurationSettings(repeatedRaw)))
      throw this.fail('changed-during-read', 'Ninjutso settings changed during reading.');
    const repeatedMacros = await this.readMacroSlots(profile);
    if (JSON.stringify(macros) !== JSON.stringify(repeatedMacros))
      throw this.fail('changed-during-read', 'Ninjutso macros changed during reading.');
    const finalProfile = await this.profile(),
      finalIdentity = await this.identity();
    if (profile !== finalProfile || JSON.stringify(identity) !== JSON.stringify(finalIdentity))
      throw this.fail('changed-during-read', 'Ninjutso profile or attached identity changed during reading.');
    // 8K nominal millimeters combine the manufacturer's 0.7/1/2 mm spec with
    // NinjaForce's ordered Ultra low/Low/Medium codes. USB itself returns a code.
    const lod =
      maximum === 30000
        ? [0, 1, 2].includes(values.lodRaw)
          ? { current: NOMINAL_8K_LOD_MM[values.lodRaw], options: [...NOMINAL_8K_LOD_MM] }
          : undefined
        : [1, 2].includes(values.lodRaw)
          ? { current: values.lodRaw, options: [1, 2], levels: { 1: 'low' as const, 2: 'medium' as const } }
          : undefined;
    const angle = [0xae14, 0xae15, 0xae16, 0xae8a].includes(this.match.productId)
      ? decodeNinjutsoV2Angle(raw[35])
      : undefined;
    const state: DeviceRuntimeState = {
      adapterId: this.match.adapterId,
      model: 'Ninjutso Sora V2',
      protocolVersion: `NinjaForce report 4/${this.match.format}`,
      hardwareVerified: false,
      // A field this build could not read is a field it cannot preserve across a write.
      writeMode: issues.length ? 'read-only' : 'experimental-device',
      ...ninjutsoButtonCapabilities(raw, identity.mousePid),
      // min 100 is the write floor, not the read floor: word 0 decodes to 50 and a device
      // reporting it is displayed, but no reviewed vendor source names the UI minimum, so
      // writes stay at 100 (I05 in the Ninjutso comparison). Reads accept 50 above.
      // Withheld whole, never shortened: the stage numbers key every write address.
      ...(tableUsable
        ? {
            dpi: {
              current: values.activeDpi!,
              min: 100,
              max: maximum,
              step: 50,
              axes: 'xy' as const,
              editableStages: values.dpiStages.map((_value, index) => index + 1)
            }
          }
        : {}),
      ...(lod ? { liftOffDistance: lod } : {}),
      ...(angle === undefined ? {} : { angleTuning: { current: angle, min: -30, max: 30, step: 1 } }),
      ...([0, 1].includes(values.motionSyncRaw)
        ? { motionSync: { current: values.motionSyncRaw === 1 } }
        : {}),
      ...([0, 1, 2].includes(values.buttonDelayRaw)
        ? {
            settingGroups: [
              {
                id: 'slamClick',
                label: { zh: '防误触发', en: 'Slam-Click' },
                section: 'performance' as const,
                fields: [
                  {
                    key: 'level',
                    label: { zh: '档位', en: 'Level' },
                    kind: 'number' as const,
                    current: values.buttonDelayRaw,
                    min: 0,
                    max: 2,
                    step: 1,
                    options: [0, 1, 2],
                    optionLabels: {
                      0: { zh: '低', en: 'Low' },
                      1: { zh: '中', en: 'Medium' },
                      2: { zh: '高', en: 'High' }
                    }
                  }
                ]
              }
            ]
          }
        : {}),
      ...(tableUsable
        ? {
            activeDpiStage: {
              current: values.activeDpiStage + 1,
              options: values.dpiStages.map((_value, index) => index + 1)
            }
          }
        : {}),
      ...(rateUsable ? { pollingRate: { current: rate!, options } } : {}),
      telemetry: {
        firmware: identity.firmware,
        activeProfile: profile,
        ...(tableUsable
          ? {
              dpiX: values.activeDpi,
              dpiY: values.activeDpi,
              dpiStages: values.dpiStages.map(value => ({ x: value, y: value })),
              activeStage: values.activeDpiStage + 1
            }
          : {}),
        ...(rateUsable ? { pollingRateHz: rate } : {}),
        ...(values.batteryPercent === undefined ? {} : { batteryPercent: values.batteryPercent }),
        ...(values.charging === undefined ? {} : { charging: values.charging })
      }
    };
    if (issues.length)
      state.featureIssues = issues.map(issue => ({
        feature:
          issue.field === 'polling-rate'
            ? ('polling-rate' as const)
            : issue.field === 'dpi-stages'
              ? ('dpi' as const)
              : ('power' as const),
        kind: 'limitation' as const,
        label: { zh: '部分设置暂不可读', en: 'Some settings unreadable' },
        message: `Ninjutso ${issue.field} at byte ${issue.offset}: ${issue.reason}`
      }));
    // The source SET clears disabled table slots. Avoid modifying dormant data
    // when this firmware returns nonzero values outside the enabled stage count.
    if (tableUsable && !raw.slice(21 + values.dpiStageCount * 2, 29).every(value => value === 0))
      delete state.dpi;
    state.telemetry!.buttonAssignments = Array.from({ length: 7 }, (_, i) => {
      const record = ninjutsoButtonRecord(raw, identity.mousePid, i + 1);
      return { id: i + 1, type: record[0], data: [...record.slice(1)] };
    });
    this.macroCapabilities(state, macros, raw, identity.mousePid);
    const snapshot: Snapshot = {
      state,
      raw,
      macros,
      mousePid: identity.mousePid,
      endpointFirmware: identity.endpointFirmware,
      maximum
    };
    this.check();
    if (publish) this.show(snapshot);
    return snapshot;
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return (await this.readSnapshot(true)).state;
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => (await this.readSnapshot(true)).state);
  }
  private change(
    target: WriteTarget,
    kind:
      'dpi' | 'dpi-stage' | 'active-stage' | 'rate' | 'motion-sync' | 'lod' | 'button-delay' | 'angle-tune',
    value: number,
    consent?: { confirm: true },
    requestedStage?: number
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (kind === 'lod' ? !Number.isFinite(value) : !Number.isInteger(value))
        throw this.fail('invalid-value', 'Invalid Ninjutso setting value.', {
          keepSession: true,
          setting: target.setting
        });
      const shown = this.shown;
      if (!shown)
        throw this.fail('stale', 'Read the Ninjutso configuration before writing.', {
          keepSession: true,
          setting: target.setting
        });
      const targetStage =
        kind === 'dpi'
          ? shown.state.activeDpiStage?.current
          : kind === 'dpi-stage'
            ? requestedStage
            : undefined;
      if (kind === 'dpi' || kind === 'dpi-stage') {
        if (!shown.state.dpi || value < 100 || value > shown.maximum || value % 50 !== 0)
          throw this.fail('invalid-value', 'Ninjutso setting is outside the supported range.', {
            keepSession: true,
            setting: target.setting
          });
        if (!Number.isInteger(targetStage) || !shown.state.dpi.editableStages?.includes(targetStage!))
          throw this.fail('unavailable', 'Ninjutso DPI stage is not enabled.', {
            keepSession: true,
            setting: target.setting
          });
      } else if (kind === 'angle-tune') {
        if (!shown.state.angleTuning || value < -30 || value > 30)
          throw this.fail(
            'unavailable',
            'Ninjutso angle tuning is unavailable or outside the supported range.',
            { keepSession: true, setting: 'angleTuning' }
          );
      } else if (kind === 'button-delay') {
        if (!shown.state.settingGroups?.some(group => group.id === 'slamClick') || ![0, 1, 2].includes(value))
          throw this.fail(
            'unavailable',
            'Ninjutso Slam-Click is unavailable in the displayed configuration.',
            { keepSession: true, setting: 'settingGroup' }
          );
      } else if (kind === 'lod') {
        if (!shown.state.liftOffDistance?.options.includes(value))
          throw this.fail(
            'unavailable',
            'Ninjutso LOD setting is unavailable in the displayed configuration.',
            { keepSession: true, setting: 'liftOffDistance' }
          );
      } else if (kind === 'motion-sync') {
        if (!shown.state.motionSync || ![0, 1].includes(value))
          throw this.fail(
            'unavailable',
            'Ninjutso MotionSync is unavailable in the displayed configuration.',
            { keepSession: true, setting: 'motionSync' }
          );
      } else if (kind === 'active-stage') {
        if (!shown.state.activeDpiStage?.options.includes(value))
          throw this.fail('unavailable', 'Ninjutso DPI stage is not enabled.', {
            keepSession: true,
            setting: 'activeDpiStage'
          });
      } else if (!shown.state.pollingRate?.options.includes(value))
        throw this.fail('invalid-value', 'Ninjutso setting is outside the supported range.', {
          keepSession: true,
          setting: 'pollingRate'
        });
      // Silent preflight/readback snapshots must not replace the displayed baseline.
      const displayed = structuredClone(shown);
      return async () => {
        if (!this.shown || !sameSnapshot(displayed, this.shown))
          throw this.fail(
            'stale',
            'Ninjutso settings changed since this edit was requested. Reconnect and read again before applying the change.'
          );
        const before = await this.readSnapshot(false);
        // Telemetry is excluded from sameSnapshot, but can revoke write capability.
        const freshBlocked = readOnlyError(before);
        if (freshBlocked) throw freshBlocked;
        if (!sameSnapshot(displayed, before))
          throw this.fail('stale', 'Ninjutso settings changed. Read again before applying the change.');
        if (
          (kind === 'dpi' || kind === 'dpi-stage') &&
          (!before.state.dpi || !before.state.dpi.editableStages?.includes(targetStage!))
        )
          throw this.fail('unavailable', 'Ninjutso DPI table cannot be edited.', { setting: target.setting });
        if (kind === 'active-stage' && !before.state.activeDpiStage?.options.includes(value))
          throw this.fail('unavailable', 'Ninjutso DPI stage is not enabled.', { setting: 'activeDpiStage' });
        const current =
          kind === 'angle-tune'
            ? before.state.angleTuning!.current
            : kind === 'button-delay'
              ? before.raw[34]
              : kind === 'lod'
                ? before.state.liftOffDistance!.current
                : kind === 'motion-sync'
                  ? Number(before.state.motionSync!.current)
                  : kind === 'rate'
                    ? before.state.pollingRate!.current
                    : kind === 'active-stage'
                      ? before.state.activeDpiStage!.current
                      : before.state.telemetry!.dpiStages![targetStage! - 1].x;
        if (current === value) return this.show(before);
        const expected = structuredClone(before),
          profile = before.state.telemetry!.activeProfile!;
        let packet: { reportId: 5; data: Uint8Array<ArrayBuffer> };
        if (kind === 'dpi' || kind === 'dpi-stage') {
          const stages = before.state.telemetry!.dpiStages!.map(stage => stage.x),
            index = targetStage! - 1;
          stages[index] = value;
          packet = encodeNinjutsoV2DpiWrite(profile, stages, before.maximum);
          const word = value / 50 - 1;
          expected.raw[21 + index * 2] = word & 255;
          expected.raw[22 + index * 2] = word >> 8;
        } else if (kind === 'angle-tune') {
          packet = encodeNinjutsoV2AngleWrite(profile, value);
          expected.raw[35] = value & 255;
        } else if (kind === 'button-delay') {
          packet = encodeNinjutsoV2ButtonDelayWrite(profile, value);
          expected.raw[34] = value;
        } else if (kind === 'lod') {
          const rawLod = before.maximum === 30000 ? NOMINAL_8K_LOD_MM.indexOf(value) : value;
          packet = encodeNinjutsoV2LodWrite(profile, rawLod, before.maximum === 30000);
          expected.raw[31] = rawLod;
        } else if (kind === 'motion-sync') {
          packet = encodeNinjutsoV2MotionSyncWrite(profile, value === 1);
          expected.raw[32] = value;
        } else if (kind === 'active-stage') {
          packet = encodeNinjutsoV2ActiveStageWrite(profile, value - 1);
          expected.raw[29] = value - 1;
        } else {
          packet = encodeNinjutsoV2PollingWrite(profile, value);
          expected.raw[33] = [1000, 2000, 4000, 8000].indexOf(value);
        }
        await this.sending(async () => {
          await this.io(() => this.device.sendFeatureReport!(packet.reportId, packet.data));
          await this.pause();
        });
        // Official setters provide no response ACK. Success requires separate GETs.
        const after = await this.verifying(() => this.readSnapshot(false));
        if (!sameSnapshot(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Ninjutso write readback did not match. Reconnect to inspect the device.'
          );
        return this.show(after);
      };
    });
  }
  setDpi(value: number, consent?: { confirm: true }) {
    return this.change({ setting: 'dpi' }, 'dpi', value, consent);
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }) {
    return this.change({ setting: 'dpiStage', item: stage }, 'dpi-stage', value, consent, stage);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }) {
    return this.change({ setting: 'activeDpiStage', item: stage }, 'active-stage', stage, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }) {
    return this.change({ setting: 'pollingRate' }, 'rate', value, consent);
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }) {
    return this.change({ setting: 'liftOffDistance' }, 'lod', value, consent);
  }
  setMotionSync(value: boolean, consent?: { confirm: true }) {
    if (typeof value !== 'boolean')
      return Promise.reject(
        this.fail('invalid-value', 'Ninjutso MotionSync requires a boolean.', {
          keepSession: true,
          setting: 'motionSync'
        })
      );
    return this.change({ setting: 'motionSync' }, 'motion-sync', Number(value), consent);
  }
  setAngleTuning(value: number, consent?: { confirm: true }) {
    return this.change({ setting: 'angleTuning' }, 'angle-tune', value, consent);
  }
  setSettingGroup(id: string, values: Record<string, number>, consent?: { confirm: true }) {
    if (
      id !== 'slamClick' ||
      !values ||
      Array.isArray(values) ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, 'level')
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Ninjutso setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    return this.change({ setting: 'settingGroup', item: id }, 'button-delay', values.level, consent);
  }
  private changeButton(
    setting: SettingKey,
    button: number,
    actionId: string,
    record: Uint8Array<ArrayBuffer>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting, item: button }, consent, () => {
      const shown = this.shown,
        row = shown?.state.buttonActions?.buttons.find(row => row.id === button);
      if (
        !shown ||
        !Number.isInteger(button) ||
        !row?.options.includes(actionId) ||
        actionId.startsWith('custom-')
      )
        throw this.fail('unavailable', 'This Ninjutso button action is unavailable.', {
          keepSession: true,
          setting
        });
      const displayed = structuredClone(shown),
        desired = record.slice();
      return async () => {
        if (!this.shown || !sameSnapshot(displayed, this.shown))
          throw this.fail(
            'stale',
            'Ninjutso settings changed since this edit was requested. Read again before writing.'
          );
        const before = await this.readSnapshot(false);
        const freshBlocked = readOnlyError(before);
        if (freshBlocked) throw freshBlocked;
        if (!sameSnapshot(displayed, before))
          throw this.fail('stale', 'Ninjutso settings changed. Read again before applying the change.');
        const current = before.state.buttonActions?.buttons.find(row => row.id === button);
        if (!current?.options.includes(actionId))
          throw this.fail('stale', 'This Ninjutso button action is no longer available.', { setting });
        const existing = ninjutsoButtonRecord(before.raw, before.mousePid, button);
        // Reset records and explicit mouse records have the same meaning. Keep the
        // stored representation when the user reselects the current fixed action.
        const parameterized = actionId === 'keyboard.combo' || actionId === 'macro.binding';
        if (parameterized ? existing.every((value, i) => value === desired[i]) : current.current === actionId)
          return this.show(before);
        const expected = structuredClone(before),
          offset = ninjutsoButtonOffset(before.mousePid);
        expected.raw.set(desired, offset + (button - 1) * 4);
        if (existing[0] === 5 || desired[0] === 5) {
          if (!this.macroDirectoryKnown(before.raw, before.mousePid))
            throw this.fail('unsupported', 'Ninjutso macro reference directory is not established.', {
              setting
            });
          updateNinjutsoMacroDirectory(expected.raw, before.mousePid);
        }
        if (
          !Array.from({ length: 7 }, (_, i) =>
            ninjutsoButtonCurrent(ninjutsoButtonRecord(expected.raw, expected.mousePid, i + 1), i + 1)
          ).some(row => row.current === 'mouse.left')
        )
          throw this.fail('rule-violation', 'Keep at least one Ninjutso left-click binding.', {
            setting,
            params: { rule: 'keep-left-click' }
          });
        const profile = before.state.telemetry!.activeProfile!;
        const packets = encodeNinjutsoButtonWrites(profile, expected.raw.slice(offset, offset + 28));
        // NinjaForce setBtn sends the complete table, then restores the same active
        // DPI stage. No automatic retry: a partial failure invalidates the session.
        packets.push(encodeNinjutsoV2ActiveStageWrite(profile, before.raw[29]));
        await this.sending(async () => {
          for (const packet of packets) {
            await this.io(() => this.device.sendFeatureReport!(packet.reportId, packet.data));
            await this.pause();
          }
        });
        const after = await this.verifying(() => this.readSnapshot(false));
        if (!sameSnapshot(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Ninjutso button readback did not match. Reconnect to inspect the device.'
          );
        return this.show(after);
      };
    });
  }
  setButtonAction(button: number, actionId: string, consent?: { confirm: true }) {
    const action = NINJUTSO_BUTTON_ACTIONS.find(row => row.id === actionId);
    if (!action)
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported Ninjutso button action.', {
          keepSession: true,
          setting: 'buttonAction'
        })
      );
    return this.changeButton('buttonAction', button, actionId, Uint8Array.from(action.record), consent);
  }
  setButtonMapping(button: number, action: number, consent?: { confirm: true }) {
    if (!Number.isInteger(action) || action < 1 || action > 7)
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported Ninjutso mouse button action.', {
          keepSession: true,
          setting: 'buttonMapping'
        })
      );
    const mapped = NINJUTSO_BUTTON_ACTIONS[action - 1];
    return this.changeButton('buttonMapping', button, mapped.id, Uint8Array.from(mapped.record), consent);
  }
  setKeyboardBinding(button: number, binding: DeviceKeyboardBinding, consent?: { confirm: true }) {
    let record: Uint8Array<ArrayBuffer>;
    try {
      record = encodeNinjutsoKeyboard(binding);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.changeButton('keyboardBinding', button, 'keyboard.combo', record, consent);
  }
  setMacroBinding(button: number, binding: DeviceMacroBinding, consent?: { confirm: true }) {
    let record: Uint8Array<ArrayBuffer>;
    try {
      record = encodeNinjutsoMacroBinding(binding);
    } catch (error) {
      return Promise.reject(error);
    }
    if (!this.shown?.state.macros?.slots.some(slot => slot.id === binding.slot && slot.events?.length))
      return Promise.reject(
        this.fail('unavailable', 'Read a non-empty Ninjutso macro before binding it.', {
          keepSession: true,
          setting: 'macroBinding'
        })
      );
    return this.changeButton('macroBinding', button, 'macro.binding', record, consent);
  }
  private changeMacro(
    slot: number,
    events: DeviceMacroEvent[] | undefined,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'macro', item: slot }, consent, () => {
      const shown = this.shown,
        current = shown?.state.macros?.slots.find(row => row.id === slot),
        deleting = events === undefined;
      if (
        !shown ||
        !Number.isInteger(slot) ||
        !current?.editable ||
        (deleting && current.deletable === false)
      )
        throw this.fail('unavailable', 'This Ninjutso macro operation is unavailable.', {
          keepSession: true,
          setting: 'macro'
        });
      if (!deleting && (!Array.isArray(events) || !events.length))
        throw this.fail('invalid-value', 'Use Delete to remove a Ninjutso macro.', {
          keepSession: true,
          setting: 'macro'
        });
      const data = encodeNinjutsoMacroEvents(deleting ? [] : events!);
      const displayed = structuredClone(shown),
        desired = data.slice();
      return async () => {
        if (!this.shown || !sameSnapshot(displayed, this.shown))
          throw this.fail(
            'stale',
            'Ninjutso settings changed since this macro edit was requested. Read again before writing.'
          );
        const before = await this.readSnapshot(false);
        const freshBlocked = readOnlyError(before);
        if (freshBlocked) throw freshBlocked;
        if (!sameSnapshot(displayed, before))
          throw this.fail(
            'stale',
            'Ninjutso settings or macros changed. Read again before applying the change.'
          );
        const existing = before.macros.find(row => row.id === slot)!;
        const references = ninjutsoMacroReferences(before.raw, before.mousePid).bindings.filter(
          row => row.binding.slot === slot
        );
        if (
          existing.data?.length === desired.length &&
          existing.data.every((value, i) => value === desired[i]) &&
          (!deleting || references.length === 0)
        )
          return this.show(before);
        const expected = structuredClone(before),
          profile = before.state.telemetry!.activeProfile!;
        expected.macros[slot - 1] = { id: slot, count: desired[0], data: [...desired] };
        if (deleting && references.length) {
          if (!this.macroDirectoryKnown(before.raw, before.mousePid))
            throw this.fail('unsupported', 'Ninjutso macro reference directory is not established.', {
              setting: 'macro'
            });
          for (const row of references)
            expected.raw.fill(
              0,
              ninjutsoButtonOffset(before.mousePid) + (row.button - 1) * 4,
              ninjutsoButtonOffset(before.mousePid) + row.button * 4
            );
          updateNinjutsoMacroDirectory(expected.raw, before.mousePid);
          if (
            !Array.from({ length: 7 }, (_, i) =>
              ninjutsoButtonCurrent(ninjutsoButtonRecord(expected.raw, expected.mousePid, i + 1), i + 1)
            ).some(row => row.current === 'mouse.left')
          )
            throw this.fail('rule-violation', 'Keep at least one Ninjutso left-click binding.', {
              setting: 'macro',
              params: { rule: 'keep-left-click' }
            });
        }
        const macroPackets = encodeNinjutsoMacroWrites(this.match.format, profile, slot, desired);
        await this.sending(async () => {
          for (const packet of macroPackets) {
            await this.io(() => this.device.sendFeatureReport!(packet.reportId, packet.data));
            await this.pause();
          }
        });
        if (deleting && references.length) {
          const offset = ninjutsoButtonOffset(before.mousePid),
            packets = encodeNinjutsoButtonWrites(profile, expected.raw.slice(offset, offset + 28));
          packets.push(encodeNinjutsoV2ActiveStageWrite(profile, before.raw[29]));
          await this.sending(async () => {
            for (const packet of packets) {
              await this.io(() => this.device.sendFeatureReport!(packet.reportId, packet.data));
              await this.pause();
            }
          });
        }
        const after = await this.verifying(() => this.readSnapshot(false));
        if (!sameSnapshot(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Ninjutso macro readback did not match. Reconnect to inspect the device.'
          );
        return this.show(after);
      };
    });
  }
  setMacro(slot: number, events: DeviceMacroEvent[], consent?: { confirm: true }) {
    if (!Array.isArray(events))
      return Promise.reject(
        this.fail('invalid-value', 'Ninjutso macro events must be an array.', {
          keepSession: true,
          setting: 'macro'
        })
      );
    return this.changeMacro(slot, events, consent);
  }
  deleteMacro(slot: number, consent?: { confirm: true }) {
    return this.changeMacro(slot, undefined, consent);
  }
}
export function createNinjutsoSession(device: HidDevice, options: NinjutsoSessionOptions = {}): MouseSession {
  const match = matchNinjutsoAdapter(device),
    feature = requireTransport(device, ['feature']);
  if (!match || !feature)
    throw new DeviceError('unsupported', 'No matching Ninjutso Sora V2 configuration channel.');
  return new NinjutsoSession(feature, match, options);
}
