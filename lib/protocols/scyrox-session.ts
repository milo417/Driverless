import type { WriteResult } from './write-result';
import { sameBytes as equal } from './bytes';
import { scyroxRuntimeState } from './scyrox-state';
import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import type { HidTransport, InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import type { DeviceKeyboardBinding, DeviceMacroBinding, DeviceMacroEvent } from './settings-types';
import { canApplyHardwareCommand, type HardwareCommand } from './hardware-commands';
import {
  decodeScyroxMacro,
  encodeScyroxMacroBinding,
  encodeScyroxMacroEvents,
  encodeScyroxMacroWrite,
  scyroxMacroBinding,
  scyroxMacroSnapshot
} from './scyrox-macro-codec';
import { decodeScyroxBattery, decodeScyroxFirmware, decodeScyroxInfoReply } from './scyrox-info-codec';
import {
  SCYROX_CANDIDATES,
  SCYROX_SOURCE,
  SCYROX_CONFIG_SOURCE,
  SCYROX_SENSOR_SOURCE,
  findScyroxModel,
  scyroxLod,
  type ScyroxModel
} from './scyrox-candidates';
import {
  decodeEepromProfileResponse,
  decodeEepromResponse,
  encodeEepromHandshake,
  encodeEepromRate,
  encodeEepromRead,
  encodeEepromSimple,
  updateEepromScalar
} from './eeprom16-codec';
import {
  SCYROX_ADDRESS as A,
  SCYROX_DPI_BRIGHTNESS_CODES,
  decodeScyroxSnapshot,
  readScyroxSnapshot,
  encodeScyroxDpi,
  encodeScyroxDpiColor,
  encodeScyroxWrite,
  scyroxAngleTune,
  scyroxDpiColor,
  scyroxDpiValid,
  scyroxSnapshotKey,
  type ScyroxSnapshot
} from './scyrox-codec';
import {
  SCYROX_BUTTON_ACTIONS,
  SCYROX_MEDIA_ACTIONS,
  encodeScyroxButtonRecord,
  encodeScyroxKeyboard,
  encodeScyroxMedia,
  encodeScyroxShortcutWrite,
  scyroxButtonKeepsLeft,
  scyroxButtonRecord,
  validScyroxKeyboard
} from './scyrox-button-codec';

export interface ScyroxSessionOptions extends MouseSessionOptions {
  settleMs?: number;
}
export interface ScyroxAdapterMatch extends RuntimeAdapterMatch {
  adapterId: 'scyrox-config';
}
function reportSize(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      !Number.isInteger(item.reportCount) ||
      item.reportCount < 1 ||
      item.reportCount > 1024
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}
export function matchScyroxAdapter(device: HidDevice): ScyroxAdapterMatch | null {
  const candidate = SCYROX_CANDIDATES.find(
    row => row.vendorId === device?.vendorId && row.productId === device?.productId
  );
  if (!candidate || !Array.isArray(device.collections) || !device.collections.length) return null;
  const queue: { node: HidCollection; depth: number; protectedAncestor: boolean }[] = device.collections.map(
    node => ({ node, depth: 0, protectedAncestor: false })
  );
  let count = 0,
    inputs = 0,
    outputs = 0,
    channels = 0;
  while (queue.length) {
    const { node, depth, protectedAncestor } = queue.shift()!;
    if (
      ++count > 64 ||
      depth > 8 ||
      !node ||
      !Array.isArray(node.children) ||
      !Array.isArray(node.inputReports) ||
      !Array.isArray(node.outputReports) ||
      !Number.isInteger(node.usagePage) ||
      node.usagePage < 0 ||
      node.usagePage > 65535
    )
      return null;
    const ins = node.inputReports.filter(report => report?.reportId === 8),
      outs = node.outputReports.filter(report => report?.reportId === 8);
    inputs += ins.length;
    outputs += outs.length;
    // The Scyrox bundle tests the unique input/output report pair rather than
    // a particular vendor usage page. Keep the vendor-only ancestry gate.
    if (
      !protectedAncestor &&
      node.usagePage >= 0xff00 &&
      node.inputReports.length === 1 &&
      node.outputReports.length === 1 &&
      ins.length === 1 &&
      outs.length === 1 &&
      reportSize(ins[0]) === 16 &&
      reportSize(outs[0]) === 16
    )
      channels++;
    queue.push(
      ...node.children.map(child => ({
        node: child,
        depth: depth + 1,
        protectedAncestor: protectedAncestor || node.usagePage < 0xff00
      }))
    );
  }
  if (channels !== 1 || inputs !== 1 || outputs !== 1) return null;
  return {
    ...candidate,
    adapterId: 'scyrox-config',
    discovery: 'protocol-handshake',
    hardwareVerified: false,
    writeMode: 'read-only',
    evidence: [SCYROX_SOURCE, SCYROX_CONFIG_SOURCE, SCYROX_SENSOR_SOURCE]
  };
}
type EditKind =
  | 'dpi'
  | 'stage'
  | 'rate'
  | 'lod'
  | 'debounce'
  | 'motion'
  | 'angle'
  | 'sleep'
  | 'rippleControl'
  | 'competitiveMode'
  | 'scanning20k'
  | 'sensorMode'
  | 'angleTune'
  | 'stageCount'
  | 'dpiColor'
  | 'dpiEffectMode'
  | 'dpiEffectBrightness'
  | 'dpiEffectSpeed';
/** What an edit changes, as the write gate names it. */
function editTarget(kind: EditKind, value: number, stage?: number): WriteTarget {
  switch (kind) {
    case 'dpi':
      return stage === undefined ? { setting: 'dpi' } : { setting: 'dpiStage', item: stage };
    case 'stage':
      return { setting: 'activeDpiStage', item: value };
    case 'rate':
      return { setting: 'pollingRate' };
    case 'lod':
      return { setting: 'liftOffDistance' };
    case 'debounce':
      return { setting: 'debounce' };
    case 'motion':
      return { setting: 'motionSync' };
    case 'angle':
      return { setting: 'angleSnapping' };
    case 'sleep':
      return { setting: 'sleepTimeout' };
    // Stage colors and the other groups are published as setting groups.
    case 'dpiColor':
      return { setting: 'settingGroup', item: `dpiColor:${stage}` };
    default:
      return { setting: 'settingGroup', item: kind };
  }
}
/** Queued edits re-read the device; a difference keeps the session and needs a new read. */
const STALE = { keepSession: true, refresh: true };
class ScyroxSession extends HidSession<DeviceRuntimeState, ScyroxSnapshot> implements MouseSession {
  private readonly settle: number;
  private identity?: string;
  private mid = 0;
  private model?: ScyroxModel;
  private maxRate = 1000;
  private information?: { batteryPercent?: number; charging?: boolean; firmware?: string };
  private informationIssues: NonNullable<DeviceRuntimeState['featureIssues']> = [];
  constructor(
    device: HidTransport,
    private readonly match: ScyroxAdapterMatch,
    options: ScyroxSessionOptions
  ) {
    super(device, options, { label: 'Scyrox', timeoutMs: options.timeoutMs ?? 1800, input: 'construct' });
    this.settle = options.settleMs ?? 20;
  }
  protected identityHolds(): boolean {
    const current = matchScyroxAdapter(this.device);
    return (
      !!current && current.vendorId === this.match.vendorId && current.productId === this.match.productId
    );
  }
  /** The reply to `request`, or undefined when the input report answers another command. */
  private reply(input: InputReport, request: Uint8Array): { value: Uint8Array } | undefined {
    if (input.reportId !== 8 || !(input.data instanceof DataView)) return undefined;
    if (input.data.byteLength && input.data.getUint8(0) !== request[0]) return undefined;
    // Late reads for another EEPROM address cannot satisfy this request.
    if (
      request[0] === 8 &&
      input.data.byteLength >= 5 &&
      (input.data.getUint8(2) !== request[2] ||
        input.data.getUint8(3) !== request[3] ||
        input.data.getUint8(4) !== request[4])
    )
      return undefined;
    if (request[0] === 14) {
      const profile = decodeEepromProfileResponse(input.data, request);
      return { value: profile === null ? new Uint8Array() : Uint8Array.of(profile) };
    }
    if ([4, 18].includes(request[0])) return { value: decodeScyroxInfoReply(input.data, request) };
    return { value: decodeEepromResponse(input.data, request) };
  }
  private query(request: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    this.check();
    this.requireOpen();
    return this.request({
      send: () => this.device.sendReport!(8, request),
      accept: input => this.reply(input, request),
      // Battery (4) and firmware (18) may stay silent once sent: an empty reply, not a lost device.
      onTimeout: sent => (sent && [4, 18].includes(request[0]) ? { value: new Uint8Array() } : 'end')
    });
  }
  private async identify(): Promise<void> {
    const challenge = new Uint8Array(4);
    globalThis.crypto.getRandomValues(challenge);
    const hello = await this.query(encodeEepromHandshake(challenge));
    if (hello.length < 7) throw this.fail('protocol', 'Scyrox did not return its model identity.');
    const model = findScyroxModel(hello[4], hello[5]);
    if (!model)
      throw this.fail('unsupported', `Scyrox internal model ${hello[4]}/${hello[5]} is not implemented.`);
    const transport = [
      { connection: 'receiver', maxRate: 1000 },
      { connection: 'receiver', maxRate: 4000 },
      { connection: 'wired', maxRate: 1000 },
      { connection: 'wired', maxRate: 8000 },
      { connection: 'receiver', maxRate: 2000 },
      { connection: 'receiver', maxRate: 8000 }
    ][hello[6]];
    if (!transport || transport.connection !== this.match.connection)
      throw this.fail('unsupported', 'Scyrox transport does not match the USB endpoint.');
    const online = await this.query(encodeEepromSimple('online'));
    if (online.length < 4 || online[0] !== 1) throw this.fail('device-not-ready', 'Scyrox mouse is offline.');
    const key = `${hello[4]},${hello[5]},${hello[6]};${this.match.connection === 'receiver' ? Array.from(online.slice(1, 4)) : 'wired'}`;
    if (this.identity && this.identity !== key)
      throw this.fail('identity-changed', 'Scyrox model, receiver pairing, or transport changed. Reconnect.');
    this.identity = key;
    this.model = model;
    this.mid = hello[5];
    this.maxRate = transport.maxRate;
  }
  private async profile(): Promise<number | null> {
    const raw = await this.query(encodeEepromSimple('profile'));
    return raw.length ? raw[0] : null;
  }
  private async readRange(address: number, length: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(length);
    for (let offset = 0; offset < length; offset += 10)
      bytes.set(await this.query(encodeEepromRead(address + offset, Math.min(10, length - offset))), offset);
    return bytes;
  }
  private async readPass(includeMacros = true): Promise<ScyroxSnapshot> {
    await this.identify();
    const profile = await this.profile();
    const config = await this.readRange(0, 256);
    const extended = this.model!.sensor === '3955' ? await this.readRange(A.dpi3955, 48) : new Uint8Array();
    const shortcuts = await this.readRange(256, 192),
      macros: Uint8Array[] = [];
    for (let index = 0; includeMacros && index < 6; index++) {
      const address = 768 + index * 384,
        header = await this.readRange(address, 32),
        count = header[31];
      if (count > 0 && count <= 70) {
        const raw = new Uint8Array(33 + count * 5);
        raw.set(header);
        raw.set(await this.readRange(address + 32, 1 + count * 5), 32);
        macros.push(raw);
      } else macros.push(header);
    }
    if ((await this.profile()) !== profile)
      throw this.fail('changed-during-read', 'Scyrox profile changed during the read.');
    await this.identify();
    const snapshot = readScyroxSnapshot(config, extended, profile, this.model!, shortcuts, macros);
    // The vendor clamps here rather than rejecting: V2() does
    // `reportRate > maxReportRate && (reportRate = maxReportRate)`. That substitution is not
    // copied, because it would state a rate the device is not at. The rate is withheld instead.
    if (snapshot.rate !== null && snapshot.rate > this.maxRate) {
      snapshot.issues.push({
        field: 'polling-rate',
        raw: [config[0], config[1]],
        reason: `stored rate ${snapshot.rate} Hz is above the ${this.maxRate} Hz this transport reported; the raw code is preserved and no rate is assumed`
      });
      snapshot.rate = null;
    }
    return snapshot;
  }
  private async readInformation() {
    const firmware = await this.query(encodeEepromSimple('firmware'));
    const battery = decodeScyroxBattery(await this.query(encodeEepromSimple('battery')));
    const firmwareAfter = firmware.length >= 2 ? await this.query(encodeEepromSimple('firmware')) : undefined;
    const version =
      firmwareAfter && equal(firmware, firmwareAfter) ? decodeScyroxFirmware(firmwareAfter) : undefined;
    const issues: NonNullable<DeviceRuntimeState['featureIssues']> = [];
    if (battery.batteryPercent === undefined || battery.charging === undefined)
      issues.push({ feature: 'power', message: 'Scyrox battery or charge information is unavailable.' });
    if (version === undefined)
      issues.push({
        feature: 'sensor',
        kind: 'limitation',
        message: 'Scyrox firmware information is unavailable or unstable.',
        label: {
          zh: '固件版本未能确认；设置仍通过独立回读验证。',
          en: 'Firmware version unavailable; settings are verified separately.'
        }
      });
    return { values: { ...battery, ...(version === undefined ? {} : { firmware: version }) }, issues };
  }
  private async readSnapshot(includeInformation = false): Promise<ScyroxSnapshot> {
    const first = await this.readPass();
    const information = includeInformation ? await this.readInformation() : undefined;
    const second = await this.readPass();
    if (scyroxSnapshotKey(first) !== scyroxSnapshotKey(second))
      throw this.fail('changed-during-read', 'Scyrox settings changed while being read.');
    if (information) {
      this.information = information.values;
      this.informationIssues = information.issues;
    }
    return second;
  }
  private publish(snapshot: ScyroxSnapshot): DeviceRuntimeState {
    this.check();
    return this.showState(
      scyroxRuntimeState(snapshot, {
        model: this.model!,
        match: this.match,
        mid: this.mid,
        maxRate: this.maxRate,
        information: this.information,
        informationIssues: this.informationIssues
      }),
      snapshot
    );
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.publish(await this.readSnapshot(true));
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => this.publish(await this.readSnapshot(true)));
  }
  private edit(
    kind: EditKind,
    value: number,
    consent: { confirm: true },
    stage?: number
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting(editTarget(kind, value, stage), consent, () => {
      if (!this.shown || !this.state || !this.model || this.refreshRequired)
        throw this.fail('stale', 'Refresh Scyrox settings before editing.');
      const shown = scyroxSnapshotKey(this.shown),
        state = this.state,
        model = this.model;
      const group = state.settingGroups?.find(row => row.id === kind);
      const valid =
        kind === 'dpi'
          ? scyroxDpiValid(value, model) &&
            (stage === undefined || state.dpi?.editableStages?.includes(stage))
          : kind === 'stage'
            ? state.activeDpiStage?.options.includes(value)
            : kind === 'rate'
              ? state.pollingRate?.options.includes(value)
              : kind === 'lod'
                ? state.liftOffDistance?.options.includes(value)
                : kind === 'debounce'
                  ? !!state.debounce && Number.isInteger(value) && value >= 0 && value <= model.maxDebounce
                  : kind === 'motion'
                    ? !!state.motionSync && [0, 1].includes(value)
                    : kind === 'angle'
                      ? !!state.angleSnapping && [0, 1].includes(value)
                      : kind === 'sleep'
                        ? state.sleepTimeout?.values?.includes(value)
                        : kind === 'dpiColor'
                          ? Number.isInteger(value) &&
                            value >= 0 &&
                            value <= 0xffffff &&
                            stage !== undefined &&
                            !!scyroxDpiColor(this.shown, stage)
                          : group?.fields[0].options?.includes(value);
      if (!valid) throw this.fail('invalid-value', 'Value is outside the displayed Scyrox control options.');
      return async () => {
        if (this.refreshRequired || !this.shown || scyroxSnapshotKey(this.shown) !== shown)
          throw this.fail('stale', 'Refresh Scyrox settings before applying this queued edit.', STALE);
        const before = await this.readSnapshot();
        if (scyroxSnapshotKey(before) !== shown)
          throw this.fail(
            'stale',
            'Scyrox settings changed since they were displayed. Refresh before editing.',
            STALE
          );
        // A snapshot with an undecoded value cannot be preserved across a write.
        if (before.issues.length)
          throw this.fail(
            'read-only',
            `Scyrox is read-only because a field could not be decoded: ${before.issues.map(issue => issue.reason).join('; ')}`,
            STALE
          );
        let config: Uint8Array = before.config.slice();
        const extended = model.sensor === '3955' ? before.dpi.slice() : new Uint8Array();
        const writes: { address: number; data: Uint8Array }[] = [];
        if (kind === 'dpi') {
          const index = stage === undefined ? before.active : stage - 1,
            data = encodeScyroxDpi(value, value, model),
            wide = model.sensor === '3955',
            address = (wide ? A.dpi3955 : A.dpi) + index * data.length;
          if (wide) extended.set(data, index * data.length);
          else config.set(data, address);
          writes.push({ address, data });
        } else if (kind === 'dpiColor') {
          const address = A.dpiColor + (stage! - 1) * 4,
            data = encodeScyroxDpiColor(value);
          config.set(data, address);
          writes.push({ address, data });
        } else if (kind === 'dpiEffectMode') {
          const changes =
            value === 0
              ? [[A.dpiEffectEnabled, 0]]
              : [
                  [A.dpiEffectMode, value],
                  [A.dpiEffectEnabled, 1]
                ];
          for (const [address, code] of changes) {
            config = updateEepromScalar(config, address, code);
            writes.push({ address, data: config.slice(address, address + 2) });
          }
        } else if (kind === 'angleTune') {
          const tuning = scyroxAngleTune(before);
          if (!tuning)
            throw this.fail(
              'stale',
              'The Scyrox angle records are unavailable. Refresh before editing.',
              STALE
            );
          if (!tuning.enabled) {
            config = updateEepromScalar(config, A.angleTuneState, 1);
            writes.push({
              address: A.angleTuneState,
              data: config.slice(A.angleTuneState, A.angleTuneState + 2)
            });
          }
          config = updateEepromScalar(config, A.angleTune, value < 0 ? value + 256 : value);
          writes.push({ address: A.angleTune, data: config.slice(A.angleTune, A.angleTune + 2) });
        } else {
          const addresses =
            kind === 'sleep'
              ? [A.sleep, A.performance]
              : [
                  (
                    {
                      stage: A.active,
                      stageCount: A.count,
                      rate: A.rate,
                      lod: A.lod,
                      debounce: A.debounce,
                      motion: A.motion,
                      angle: A.angle,
                      rippleControl: A.ripple,
                      competitiveMode: A.competitive,
                      scanning20k: A.scanning20k,
                      sensorMode: A.sensorMode,
                      dpiEffectBrightness: A.dpiEffectBrightness,
                      dpiEffectSpeed: A.dpiEffectSpeed
                    } as const
                  )[kind]
                ];
          const code =
            kind === 'sleep'
              ? Math.round(value * 6)
              : kind === 'stage'
                ? value - 1
                : kind === 'rate'
                  ? encodeEepromRate(value)
                  : kind === 'lod'
                    ? scyroxLod(model).find(([mm]) => mm === value)![1]
                    : kind === 'dpiEffectBrightness'
                      ? SCYROX_DPI_BRIGHTNESS_CODES[value - 1]
                      : value;
          for (const address of addresses) {
            config = updateEepromScalar(config, address, code);
            writes.push({ address, data: config.slice(address, address + 2) });
          }
        }
        const expected = decodeScyroxSnapshot(
          config,
          extended,
          before.profile,
          model,
          before.shortcuts,
          before.macros
        );
        if (scyroxSnapshotKey(expected) === shown) return this.publish(before);
        let intermediate = before;
        for (const { address, data } of writes) {
          const previous =
            address >= A.dpi3955
              ? intermediate.dpi.slice(address - A.dpi3955, address - A.dpi3955 + data.length)
              : intermediate.config.slice(address, address + data.length);
          if (equal(previous, data)) continue;
          await this.sending(async () => {
            await this.io(() => this.device.sendReport!(8, encodeScyroxWrite(address, data)));
            await this.sleep(this.settle);
          });
          // An acknowledgement or echoed write never proves persistence.
          const readback = await this.verifying(() => this.query(encodeEepromRead(address, data.length)));
          if (!equal(readback, data))
            throw this.fail('readback-mismatch', 'Scyrox did not retain the requested setting.');
          const nextConfig = intermediate.config.slice(),
            nextExtended = model.sensor === '3955' ? intermediate.dpi.slice() : new Uint8Array();
          if (address >= A.dpi3955) nextExtended.set(data, address - A.dpi3955);
          else nextConfig.set(data, address);
          const expectedIntermediate = decodeScyroxSnapshot(
            nextConfig,
            nextExtended,
            before.profile,
            model,
            before.shortcuts,
            before.macros
          );
          intermediate = await this.readSnapshot();
          if (scyroxSnapshotKey(intermediate) !== scyroxSnapshotKey(expectedIntermediate))
            throw this.fail('readback-mismatch', 'Scyrox readback changed another setting or profile.');
        }
        if (scyroxSnapshotKey(intermediate) !== scyroxSnapshotKey(expected))
          throw this.fail('readback-mismatch', 'Scyrox readback differs from the requested change.');
        return this.publish(intermediate);
      };
    });
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit('dpi', value, consent);
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit('dpi', value, consent, stage);
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit('stage', stage, consent);
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit('rate', value, consent);
  }
  setLiftOffDistance(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit('lod', value, consent);
  }
  setDebounce(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit('debounce', value, consent);
  }
  setMotionSync(value: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return typeof value === 'boolean'
      ? this.edit('motion', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Motion sync must be boolean.', {
            keepSession: true,
            setting: 'motionSync'
          })
        );
  }
  setAngleSnapping(value: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return typeof value === 'boolean'
      ? this.edit('angle', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Angle snapping must be boolean.', {
            keepSession: true,
            setting: 'angleSnapping'
          })
        );
  }
  setSleepTimeout(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit('sleep', value, consent);
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    if (/^dpiColor:[1-5]$/.test(id)) {
      if (
        !values ||
        Object.getPrototypeOf(values) !== Object.prototype ||
        Object.keys(values).length !== 3 ||
        !['r', 'g', 'b'].every(
          key =>
            Object.hasOwn(values, key) &&
            Number.isInteger(values[key]) &&
            values[key] >= 0 &&
            values[key] <= 255
        )
      )
        return Promise.reject(
          this.fail('invalid-value', 'Invalid Scyrox color fields.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      return this.edit(
        'dpiColor',
        values.r * 65536 + values.g * 256 + values.b,
        consent,
        Number(id.slice(9))
      );
    }
    const key =
      id === 'sensorMode' || id === 'dpiEffectMode'
        ? 'mode'
        : id === 'dpiEffectBrightness' || id === 'dpiEffectSpeed'
          ? 'level'
          : id === 'angleTune'
            ? 'degrees'
            : id === 'stageCount'
              ? 'count'
              : 'enabled';
    if (
      ![
        'rippleControl',
        'competitiveMode',
        'scanning20k',
        'sensorMode',
        'angleTune',
        'stageCount',
        'dpiEffectMode',
        'dpiEffectBrightness',
        'dpiEffectSpeed'
      ].includes(id) ||
      !values ||
      Object.getPrototypeOf(values) !== Object.prototype ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, key)
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Scyrox setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    return this.edit(
      id as
        | 'rippleControl'
        | 'competitiveMode'
        | 'scanning20k'
        | 'sensorMode'
        | 'angleTune'
        | 'stageCount'
        | 'dpiEffectMode'
        | 'dpiEffectBrightness'
        | 'dpiEffectSpeed',
      values[key],
      consent
    );
  }
  private editButton(
    setting: 'buttonAction' | 'keyboardBinding',
    button: number,
    type: number,
    value: number,
    shortcut: Uint8Array | undefined,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting({ setting, item: button }, consent, () => {
      if (!this.shown || !this.model || this.refreshRequired)
        throw this.fail('stale', 'Refresh Scyrox settings before editing.', { setting });
      if (!scyroxButtonRecord(this.shown.config, button)?.valid)
        throw this.fail('read-only', 'The Scyrox button record is not readable.', {
          setting
        });
      if (!scyroxButtonKeepsLeft(this.shown.config, button, type, value))
        throw this.fail('rule-violation', 'Keep at least one Scyrox left-click binding.', {
          setting,
          params: { rule: 'keep-left-click' }
        });
      const shown = scyroxSnapshotKey(this.shown),
        model = this.model,
        data = encodeScyroxButtonRecord(type, value),
        capturedShortcut = shortcut?.slice();
      return async () => {
        if (this.refreshRequired || !this.shown || scyroxSnapshotKey(this.shown) !== shown)
          throw this.fail('stale', 'Refresh Scyrox settings before applying this queued edit.', STALE);
        const before = await this.readSnapshot();
        if (scyroxSnapshotKey(before) !== shown)
          throw this.fail(
            'stale',
            'Scyrox settings changed since they were displayed. Refresh before editing.',
            STALE
          );
        // A snapshot with an undecoded value cannot be preserved across a write.
        if (before.issues.length)
          throw this.fail(
            'read-only',
            `Scyrox is read-only because a field could not be decoded: ${before.issues.map(issue => issue.reason).join('; ')}`,
            STALE
          );
        if (!scyroxButtonKeepsLeft(before.config, button, type, value))
          throw this.fail('stale', 'The Scyrox left-click binding changed. Refresh before editing.', STALE);
        const config = before.config.slice(),
          shortcuts = before.shortcuts.slice(),
          address = 96 + (button - 1) * 4;
        const writes: { address: number; data: Uint8Array; shortcutOffset?: number }[] = [];
        // Match the official order: write shortcut press/release events first,
        // then bind this physical button to its own shortcut slot.
        if (capturedShortcut) {
          if (shortcuts.length !== 192)
            throw this.fail('stale', 'Read the Scyrox shortcut storage before editing.', STALE);
          shortcuts.set(capturedShortcut, (button - 1) * 32);
          for (let offset = 0; offset < capturedShortcut.length; offset += 10)
            writes.push({
              address: 256 + (button - 1) * 32 + offset,
              data: capturedShortcut.slice(offset, offset + 10),
              shortcutOffset: offset
            });
        }
        config.set(data, address);
        writes.push({ address, data });
        const expected = decodeScyroxSnapshot(
          config,
          model.sensor === '3955' ? before.dpi : new Uint8Array(),
          before.profile,
          model,
          shortcuts,
          before.macros
        );
        if (scyroxSnapshotKey(expected) === shown) return this.publish(before);
        let intermediate = before;
        for (const write of writes) {
          const previous =
            write.shortcutOffset === undefined
              ? intermediate.config.slice(write.address, write.address + write.data.length)
              : intermediate.shortcuts.slice(write.address - 256, write.address - 256 + write.data.length);
          if (equal(previous, write.data)) continue;
          const packet =
            write.shortcutOffset === undefined
              ? encodeScyroxWrite(write.address, write.data)
              : encodeScyroxShortcutWrite(button, write.shortcutOffset, write.data);
          await this.sending(async () => {
            await this.io(() => this.device.sendReport!(8, packet));
            await this.sleep(this.settle);
          });
          const retained = await this.verifying(() =>
            this.query(encodeEepromRead(write.address, write.data.length))
          );
          if (!equal(retained, write.data))
            throw this.fail('readback-mismatch', 'Scyrox did not retain the requested button setting.');
          const nextConfig = intermediate.config.slice(),
            nextShortcuts = intermediate.shortcuts.slice();
          if (write.shortcutOffset === undefined) nextConfig.set(write.data, write.address);
          else nextShortcuts.set(write.data, write.address - 256);
          const expectedIntermediate = decodeScyroxSnapshot(
            nextConfig,
            model.sensor === '3955' ? before.dpi : new Uint8Array(),
            before.profile,
            model,
            nextShortcuts,
            before.macros
          );
          intermediate = await this.readSnapshot();
          if (scyroxSnapshotKey(intermediate) !== scyroxSnapshotKey(expectedIntermediate))
            throw this.fail(
              'readback-mismatch',
              'Scyrox button readback changed another setting or profile.'
            );
        }
        if (scyroxSnapshotKey(intermediate) !== scyroxSnapshotKey(expected))
          throw this.fail('readback-mismatch', 'Scyrox button readback differs from the requested change.');
        return this.publish(intermediate);
      };
    });
  }
  setButtonAction(
    button: number,
    actionId: string,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    const action = SCYROX_BUTTON_ACTIONS.find(row => row.id === actionId);
    if (action) return this.editButton('buttonAction', button, action.type, action.value, undefined, consent);
    const media = SCYROX_MEDIA_ACTIONS.find(row => row.id === actionId);
    if (media) return this.editButton('buttonAction', button, 5, 0, encodeScyroxMedia(media.usage), consent);
    return Promise.reject(
      this.fail('invalid-value', 'Unsupported Scyrox button action.', {
        keepSession: true,
        setting: 'buttonAction'
      })
    );
  }
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    if (!validScyroxKeyboard(binding))
      return Promise.reject(
        this.fail('invalid-value', 'Unsupported Scyrox keyboard binding.', {
          keepSession: true,
          setting: 'keyboardBinding'
        })
      );
    return this.editButton('keyboardBinding', button, 5, 0, encodeScyroxKeyboard(binding), consent);
  }
  private editMacro(
    target: WriteTarget,
    command: HardwareCommand,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown || !this.state || !this.model || this.refreshRequired)
        throw this.fail('stale', 'Refresh Scyrox settings before editing.', {
          setting: target.setting
        });
      if (!canApplyHardwareCommand(this.state, command))
        throw this.fail(
          'invalid-value',
          'This Scyrox macro edit is outside the displayed supported values.',
          { setting: target.setting }
        );
      const shown = scyroxSnapshotKey(this.shown),
        model = this.model,
        request = structuredClone(command);
      return () => this.applyMacroEdit(shown, model, request);
    });
  }
  private async applyMacroEdit(
    shown: string,
    model: ScyroxModel,
    command: HardwareCommand
  ): Promise<DeviceRuntimeState> {
    if (this.refreshRequired || !this.shown || scyroxSnapshotKey(this.shown) !== shown)
      throw this.fail('stale', 'Refresh Scyrox settings before applying this queued edit.', STALE);
    const before = await this.readSnapshot();
    if (scyroxSnapshotKey(before) !== shown)
      throw this.fail(
        'stale',
        'Scyrox settings changed since they were displayed. Refresh before editing.',
        STALE
      );
    // A snapshot with an undecoded value cannot be preserved across a write.
    if (before.issues.length)
      throw this.fail(
        'read-only',
        `Scyrox is read-only because a field could not be decoded: ${before.issues.map(issue => issue.reason).join('; ')}`,
        STALE
      );
    const expected = structuredClone(before);
    let verifyMacroTarget: (() => Promise<Uint8Array>) | undefined;
    const editingMacro = command.kind === 'macro' || command.kind === 'deleteMacro';
    // A single identity/profile-bracketed non-macro pass guards each chunk.
    // Full macro storage is compared at the initial and final boundaries.
    const guard = async () => {
      const current = editingMacro ? await this.readPass(false) : await this.readSnapshot();
      if (
        current.profile !== expected.profile ||
        !equal(current.config, expected.config) ||
        !equal(current.dpi, expected.dpi) ||
        !equal(current.shortcuts, expected.shortcuts) ||
        (!editingMacro && scyroxSnapshotKey(current) !== scyroxSnapshotKey(expected))
      )
        throw this.fail(
          'changed-during-read',
          'Scyrox changed during the macro edit. Reconnect and inspect the settings.'
        );
    };
    const write = async (
      address: number,
      data: Uint8Array,
      previous: Uint8Array,
      frame: Uint8Array<ArrayBuffer>,
      accept: () => void
    ) => {
      if (equal(data, previous)) return;
      await guard();
      if (!equal(await this.readRange(address, previous.length), previous))
        throw this.fail('changed-during-read', 'The Scyrox target record changed before the write.');
      await this.sending(async () => {
        await this.io(() => this.device.sendReport!(8, frame));
        await this.sleep(this.settle);
      });
      if (!equal(await this.verifying(() => this.readRange(address, data.length)), data))
        throw this.fail(
          'readback-mismatch',
          'Scyrox did not retain the macro edit. It may be partial; reconnect and inspect the settings.'
        );
      accept();
      if (editingMacro) await guard();
    };
    const button = async (id: number, data: Uint8Array) => {
      const address = 96 + (id - 1) * 4;
      if (!scyroxButtonKeepsLeft(expected.config, id, data[0], data[1] * 256 + data[2]))
        throw this.fail('rule-violation', 'Keep at least one Scyrox left-click binding.', {
          setting: 'macroBinding',
          params: { rule: 'keep-left-click' }
        });
      await write(
        address,
        data,
        expected.config.slice(address, address + 4),
        encodeScyroxWrite(address, data),
        () => expected.config.set(data, address)
      );
    };
    if (command.kind === 'macroBinding')
      await button(command.button, encodeScyroxMacroBinding(command.button, command.binding));
    else if (command.kind === 'macro' || command.kind === 'deleteMacro') {
      const slot = command.slot,
        index = slot - 1,
        address = 768 + index * 384,
        live = await this.readRange(address, 384);
      if (!equal(scyroxMacroSnapshot(live), expected.macros[index]))
        throw this.fail('stale', 'The Scyrox stored macro changed before the edit.');
      const target = live.slice(),
        savedBindings: { id: number; raw: Uint8Array }[] = [];
      verifyMacroTarget = async () => {
        const actual = await this.readRange(address, 384);
        if (!equal(actual, target))
          throw this.fail(
            'readback-mismatch',
            'The complete Scyrox macro slot differs from the planned result. Reconnect and inspect the settings.'
          );
        return actual;
      };
      if (command.kind === 'macro') {
        const requested = encodeScyroxMacroEvents(command.events);
        // An unchanged event stream needs no binding or storage writes.
        if (equal(live.slice(31, 31 + requested.length), requested)) {
          const unchanged = await this.readSnapshot();
          if (scyroxSnapshotKey(unchanged) !== shown)
            throw this.fail('stale', 'Scyrox settings changed during the unchanged macro check.', STALE);
          await verifyMacroTarget();
          await guard();
          return this.publish(unchanged);
        }
      }
      for (let id = 1; id <= 6; id++)
        if (scyroxMacroBinding(expected.config, id)?.slot === slot)
          savedBindings.push({ id, raw: expected.config.slice(96 + (id - 1) * 4, 100 + (id - 1) * 4) });
      // No active button can execute partially replaced event storage.
      for (const binding of savedBindings) await button(binding.id, encodeScyroxButtonRecord(0, 0));
      if (command.kind === 'macro') {
        const data = encodeScyroxMacroEvents(command.events);
        if (!data[0])
          throw this.fail('invalid-value', 'Save at least one Scyrox macro action.', { setting: 'macro' });
        if (target[0] < 1 || target[0] > 30) {
          const name = new TextEncoder().encode(`Macro ${slot}`);
          target.fill(255, 0, 31);
          target[0] = name.length;
          target.set(name, 1);
        }
        target.set(data, 31);
      } else target.fill(0);
      const chunks: { offset: number; data: Uint8Array }[] = [];
      for (let offset = 0; offset < 31; offset += 10)
        chunks.push({ offset, data: target.slice(offset, Math.min(31, offset + 10)) });
      const end = command.kind === 'macro' ? 33 + target[31] * 5 : 384;
      for (let offset = 32; offset < end; offset += 10)
        chunks.push({ offset, data: target.slice(offset, Math.min(end, offset + 10)) });
      // Publish the native count after its records and checksum are retained.
      chunks.push({ offset: 31, data: target.slice(31, 32) });
      for (const { offset, data } of chunks)
        await write(
          address + offset,
          data,
          live.slice(offset, offset + data.length),
          encodeScyroxMacroWrite(slot, offset, data),
          () => {
            live.set(data, offset);
            expected.macros[index] = scyroxMacroSnapshot(live);
          }
        );
      if (command.kind === 'macro') {
        if (JSON.stringify(decodeScyroxMacro(expected.macros[index])) !== JSON.stringify(command.events))
          throw this.fail('readback-mismatch', 'Scyrox macro readback has different actions or timing.');
        if (
          savedBindings.length &&
          scyroxSnapshotKey(await this.readSnapshot()) !== scyroxSnapshotKey(expected)
        )
          throw this.fail('changed-during-read', 'Scyrox changed before restoring macro references.');
        for (const binding of savedBindings) {
          await verifyMacroTarget();
          await button(binding.id, binding.raw);
        }
      }
    } else throw this.fail('internal', 'Unsupported Scyrox macro edit.');
    const after = await this.readSnapshot();
    if (scyroxSnapshotKey(after) !== scyroxSnapshotKey(expected))
      throw this.fail('readback-mismatch', 'Scyrox macro readback changed another setting or profile.');
    if (verifyMacroTarget) {
      await verifyMacroTarget();
      await guard();
    }
    // Decode again with the captured model before publishing the completed edit.
    return this.publish(
      decodeScyroxSnapshot(
        after.config,
        model.sensor === '3955' ? after.dpi : new Uint8Array(),
        after.profile,
        model,
        after.shortcuts,
        after.macros
      )
    );
  }
  setMacro(
    slot: number,
    events: DeviceMacroEvent[],
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.editMacro({ setting: 'macro', item: slot }, { kind: 'macro', slot, events }, consent);
  }
  deleteMacro(slot: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.editMacro({ setting: 'macro', item: slot }, { kind: 'deleteMacro', slot }, consent);
  }
  setMacroBinding(
    button: number,
    binding: DeviceMacroBinding,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.editMacro(
      { setting: 'macroBinding', item: button },
      { kind: 'macroBinding', button, binding },
      consent
    );
  }
}
export function createScyroxSession(device: HidDevice, options: ScyroxSessionOptions = {}): MouseSession {
  const match = matchScyroxAdapter(device);
  if (!match) throw new DeviceError('unsupported', 'This is not a confirmed Scyrox configuration endpoint.');
  return new ScyroxSession(device as HidTransport, match, options);
}
