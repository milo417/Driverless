import type {
  DeviceKeyboardBinding,
  DeviceMacroBinding,
  DeviceMacroEvent,
  DeviceSettingGroup
} from './settings-types';
import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport, type InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  ATK_EEPROM_CANDIDATES,
  ATK_EEPROM_IDENTITIES,
  type AtkEepromCandidate
} from './atk-eeprom-candidates';
import {
  ATK_NATIVE_CANDIDATES,
  ATK_NATIVE_IDENTITIES,
  ATK_NATIVE_SOURCE_SHA,
  isNativeEepromSensor,
  NATIVE_EEPROM_RANGES
} from './atk-native-eeprom-data';
import { eepromControlProfile } from './eeprom16-controlprofiles';
import { VGN_EEPROM_CANDIDATES } from './vgn-candidates';
import { canApplyHardwareCommand, type HardwareCommand } from './hardware-commands';
import {
  EEPROM_BUTTON_ACTIONS,
  decodeEepromMacro,
  eepromButtonCapabilities,
  eepromButtonRecord,
  eepromMacroBinding,
  eepromMacroCapabilities,
  eepromMacroSlotCount,
  encodeEepromMacroBinding,
  encodeEepromMacroEvents,
  encodeEepromShortcut
} from './eeprom16-buttons-macros';
import {
  decodeEepromScalar,
  readEepromDpi,
  decodeEepromResponse,
  decodeEepromProfileResponse,
  readEepromSystem,
  eepromDpiValues,
  encodeEepromConfigWrite,
  encodeEepromDpi,
  encodeEepromHandshake,
  encodeEepromRate,
  encodeEepromRead,
  encodeEepromSimple,
  updateEepromScalar,
  type EepromDpiFormat,
  encodeEepromButtonWrite,
  encodeEepromShortcutWrite,
  encodeEepromMacroWrite
} from './eeprom16-codec';

const ATK_SOURCE = 'https://bpcdn.atkgear.com/hub-v3/production/3.2.24/static/index-DepLl9Z8.js';
const VGN_SOURCE = 'https://hub.vgnlab.com/assets/index-LRMymwW9.js';
type Match = RuntimeAdapterMatch & {
  family: 'atk' | 'vgn';
  candidate: AtkEepromCandidate | (typeof VGN_EEPROM_CANDIDATES)[number];
};
type Snapshot = {
  profile: number | null;
  system: Uint8Array;
  rawStages: Uint8Array;
  controls: Uint8Array;
  performance: Uint8Array;
  lod: Uint8Array;
  buttons: Uint8Array;
  shortcuts: Uint8Array[];
  macros: Uint8Array[];
  stages: ({ x: number; y: number } | null)[];
  count: number;
  active: number;
  rate: number | null;
  stagesUsable: boolean;
  issues: string[];
};
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);
const sameRows = (a: Uint8Array[], b: Uint8Array[]) =>
  a.length === b.length && a.every((row, i) => equal(row, b[i]));
const sameSnapshot = (a: Snapshot, b: Snapshot, includeMacros = true) =>
  a.profile === b.profile &&
  (['system', 'rawStages', 'controls', 'performance', 'lod', 'buttons'] as const).every(key =>
    equal(a[key], b[key])
  ) &&
  sameRows(a.shortcuts, b.shortcuts) &&
  (!includeMacros || sameRows(a.macros, b.macros));
const macroSnapshot = (raw: Uint8Array) => raw.slice(0, raw[31] > 0 && raw[31] <= 70 ? 33 + raw[31] * 5 : 32);

function bytes(report: HidReport): number {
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
  return bits % 8 === 0 ? bits / 8 : -1;
}
function hasChannel(device: HidDevice): boolean {
  if (!Array.isArray(device.collections) || !device.collections.length) return false;
  const queue: { collection: HidCollection; depth: number; protectedAncestor: boolean }[] =
    device.collections.map(collection => ({ collection, depth: 0, protectedAncestor: false }));
  let count = 0;
  let input = 0;
  let output = 0;
  let valid = 0;
  while (queue.length) {
    const { collection: c, depth, protectedAncestor } = queue.shift()!;
    if (
      ++count > 64 ||
      depth > 8 ||
      !c ||
      !Array.isArray(c.children) ||
      !Array.isArray(c.inputReports) ||
      !Array.isArray(c.outputReports)
    )
      return false;
    if (
      !Number.isInteger(c.usagePage) ||
      c.usagePage < 0 ||
      c.usagePage > 65535 ||
      !Number.isInteger(c.usage) ||
      c.usage < 0 ||
      c.usage > 65535
    )
      return false;
    const ins = c.inputReports.filter(r => r?.reportId === 8);
    const outs = c.outputReports.filter(r => r?.reportId === 8);
    input += ins.length;
    output += outs.length;
    if (
      !protectedAncestor &&
      [0xff02, 0xff04].includes(c.usagePage) &&
      c.usage === 2 &&
      ins.length === 1 &&
      outs.length === 1 &&
      bytes(ins[0]) === 16 &&
      bytes(outs[0]) === 16
    )
      valid++;
    queue.push(
      ...c.children.map(collection => ({
        collection,
        depth: depth + 1,
        protectedAncestor: protectedAncestor || c.usagePage < 0xff00
      }))
    );
  }
  return valid === 1 && input === 1 && output === 1;
}
export function matchEeprom16Adapter(device: HidDevice): Match | null {
  if (!device || !Number.isInteger(device.vendorId) || !Number.isInteger(device.productId)) return null;
  const vgn = VGN_EEPROM_CANDIDATES.find(
    row => row.vendorId === device.vendorId && row.productId === device.productId
  );
  const native = ATK_NATIVE_CANDIDATES.find(
    row => row.vendorId === device.vendorId && row.productId === device.productId
  );
  const candidate =
    vgn ??
    ATK_EEPROM_CANDIDATES.find(
      row => row.vendorId === device.vendorId && row.productId === device.productId
    ) ??
    native;
  if (!candidate || !hasChannel(device)) return null;
  const family = vgn ? 'vgn' : 'atk';
  return {
    family,
    candidate,
    adapterId: `${family}-eeprom-config`,
    model: candidate.model,
    vendorId: device.vendorId,
    productId: device.productId,
    connection: candidate.connection,
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [
      vgn
        ? VGN_SOURCE
        : native === candidate
          ? `ATK HUB 3.2.25 native source SHA256 ${ATK_NATIVE_SOURCE_SHA}`
          : ATK_SOURCE
    ]
  };
}

class EepromSession extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private identityKey?: string;
  private identityBytes?: Uint8Array;
  private receiverIdentity?: Uint8Array;
  private sensor: EepromDpiFormat = 'vgn';
  private model: string;
  private connection: 'wired' | 'receiver';
  private maxRate = 1000;

  constructor(
    device: HidTransport,
    private readonly match: Match,
    options: MouseSessionOptions
  ) {
    super(device, options, { label: 'Mouse', timeoutMs: options.timeoutMs ?? 1800, input: 'construct' });
    this.model = match.model;
    this.connection = match.candidate.connection;
  }
  protected identityHolds(): boolean {
    const now = matchEeprom16Adapter(this.device);
    return (
      !!now &&
      now.adapterId === this.match.adapterId &&
      now.productId === this.match.productId &&
      now.vendorId === this.match.vendorId
    );
  }
  /** The reply to `request`, or undefined when the input report answers another command. */
  private reply(input: InputReport, request: Uint8Array): { value: Uint8Array } | undefined {
    if (input.reportId !== 8 || !(input.data instanceof DataView)) return undefined;
    if (input.data.byteLength > 0 && input.data.getUint8(0) !== request[0]) return undefined;
    if (this.match.family === 'vgn' && request[0] === 14) {
      const profile = decodeEepromProfileResponse(input.data, request);
      return { value: profile === null ? new Uint8Array() : Uint8Array.of(profile) };
    }
    return { value: decodeEepromResponse(input.data, request) };
  }
  private query(request: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    this.check();
    this.requireOpen();
    // A fast device replies before sendReport settles; the core waits for both.
    return this.request({
      send: () => this.device.sendReport!(8, request),
      accept: input => this.reply(input, request)
    });
  }
  private async identify(initial: boolean): Promise<void> {
    if (this.match.family === 'atk') {
      const raw = await this.query(encodeEepromSimple('identity'));
      if (raw.length < 2)
        throw this.fail('protocol', 'ATK mouse did not return its internal model identity.');
      const key = `${raw[0]},${raw[1]}`;
      const candidate = this.match.candidate as AtkEepromCandidate;
      const identity =
        ATK_EEPROM_IDENTITIES.find(row => row.cid === raw[0] && row.mid === raw[1]) ??
        ATK_NATIVE_IDENTITIES.find(row => row.cid === raw[0] && row.mid === raw[1]);
      if (!identity || !candidate.identityKeys.includes(key))
        throw this.fail('unsupported', `ATK internal model ${key} is not implemented for this endpoint.`);
      if (!initial && (key !== this.identityKey || !this.identityBytes || !equal(raw, this.identityBytes)))
        throw this.fail('identity-changed', 'The mouse attached to this endpoint changed.');
      this.identityKey = key;
      this.identityBytes = raw.slice();
      this.sensor = identity.sensor;
      this.model = identity.model;
    }
    // Preserve the vendor's randomized request field. Its response handler does
    // not compare these bytes; no echoed nonce or authenticated identity is claimed.
    const challenge = new Uint8Array(4);
    crypto.getRandomValues(challenge);
    const hello = await this.query(encodeEepromHandshake(challenge));
    if (hello.length < 7) throw this.fail('protocol', 'Mouse transport identity is incomplete.');
    const key = `${hello[4]},${hello[5]}`;
    if (this.match.family === 'atk' && key !== this.identityKey)
      throw this.fail('protocol', 'ATK identity queries disagree.');
    const transport: Record<number, { connection: 'wired' | 'receiver'; maxRate: number }> = {
      0: { connection: 'receiver', maxRate: 1000 },
      1: { connection: 'receiver', maxRate: 4000 },
      2: { connection: 'wired', maxRate: 1000 },
      3: { connection: 'wired', maxRate: 8000 },
      4: { connection: 'receiver', maxRate: 2000 },
      5: { connection: 'receiver', maxRate: 8000 }
    };
    if (this.match.family === 'atk') {
      transport[6] = { connection: 'wired', maxRate: 2000 };
      transport[7] = { connection: 'wired', maxRate: 4000 };
    }
    const mode = transport[hello[6]];
    if (!mode) throw this.fail('unsupported', 'Unknown mouse transport mode.');
    if (mode.connection !== this.match.candidate.connection)
      throw this.fail('unsupported', 'Mouse transport does not match this USB endpoint.');
    if (
      !initial &&
      (this.connection !== mode.connection ||
        this.maxRate !== mode.maxRate ||
        (this.match.family === 'vgn' && this.identityKey !== key))
    )
      throw this.fail('identity-changed', 'Mouse transport or internal identity changed.');
    if (this.match.family === 'vgn') this.identityKey = key;
    this.connection = mode.connection;
    this.maxRate = mode.maxRate;
    if (this.connection === 'receiver') {
      const online = await this.query(encodeEepromSimple('online'));
      if (online.length < 4 || online[0] !== 1)
        throw this.fail('device-not-ready', 'The receiver has no online mouse.');
      const identity = online.slice(1, 4);
      if (!initial && (!this.receiverIdentity || !equal(identity, this.receiverIdentity)))
        throw this.fail('identity-changed', 'The mouse paired with this receiver changed.');
      this.receiverIdentity = identity;
    }
  }
  private async profile(): Promise<number | null> {
    const body = await this.query(encodeEepromSimple('profile'));
    if (this.match.family === 'vgn' && body.length === 0) return null;
    if (body.length < 1) throw this.fail('protocol', 'Mouse did not return its active profile.');
    return body[0];
  }
  private async readRange(address: number, length: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(length);
    for (let offset = 0; offset < length; offset += 10)
      bytes.set(await this.query(encodeEepromRead(address + offset, Math.min(10, length - offset))), offset);
    return bytes;
  }
  private async buttonMacroSnapshot(
    includeMacros = true
  ): Promise<Pick<Snapshot, 'buttons' | 'shortcuts' | 'macros'>> {
    const known = eepromControlProfile(
      this.match.family,
      this.sensor,
      this.identityKey!
    ).advancedControlsKnown;
    if (!known) return { buttons: new Uint8Array(), shortcuts: [], macros: [] };
    const buttons = await this.readRange(96, 24),
      shortcuts: Uint8Array[] = [],
      macros: Uint8Array[] = [];
    for (let i = 0; i < 6; i++) shortcuts.push(await this.readRange(256 + i * 32, 32));
    for (let i = 0; includeMacros && i < eepromMacroSlotCount(this.match.family); i++) {
      const address = 768 + i * 384,
        head = await this.readRange(address, 32),
        count = head[31];
      if (count > 0 && count <= 70) {
        const raw = new Uint8Array(33 + count * 5);
        raw.set(head);
        raw.set(await this.readRange(address + 32, count * 5 + 1), 32);
        macros.push(raw);
      } else macros.push(head);
    }
    return { buttons, shortcuts, macros };
  }
  private async snapshot(includeMacros = true): Promise<Snapshot> {
    const profile = await this.profile();
    const system = await this.query(encodeEepromRead(0, 10));
    const parsed = readEepromSystem(system);
    const rawStages = new Uint8Array(32);
    // Both vendors read these four fixed blocks unconditionally; the stage count never
    // sizes the transfer, so a bad count cannot shorten or lengthen what is read.
    for (let pair = 0; pair < 4; pair++) {
      rawStages.set(await this.query(encodeEepromRead(12 + pair * 8, 8)), pair * 8);
      if (this.connection === 'receiver') await this.sleep(10);
    }
    const issues = [...parsed.issues];
    const stageCount = parsed.stagesUsable ? parsed.count : 8;
    const stages = Array.from({ length: stageCount }, (_, i) => {
      const reading = readEepromDpi(rawStages.slice(i * 4, i * 4 + 4), this.sensor);
      if (reading.x === null || reading.y === null) {
        issues.push(`DPI stage ${i + 1} of ${stageCount}: ${reading.issues.join('; ')}`);
        return null;
      }
      return { x: reading.x, y: reading.y };
    });
    const nativeCoreOnly = isNativeEepromSensor(this.sensor);
    const lod = nativeCoreOnly ? new Uint8Array() : await this.query(encodeEepromRead(10, 2));
    const controls = nativeCoreOnly ? new Uint8Array() : await this.query(encodeEepromRead(169, 10));
    const performance =
      this.match.family === 'atk' && !nativeCoreOnly
        ? await this.query(encodeEepromRead(181, 6))
        : new Uint8Array();
    for (const row of [lod, controls, performance])
      for (let i = 0; i < row.length; i += 2) decodeEepromScalar(row, i);
    for (const [address, row] of [
      [10, lod],
      [169, controls],
      [181, performance]
    ] as const) {
      if (row.length && !equal(row, await this.query(encodeEepromRead(address, row.length))))
        throw this.fail('changed-during-read', 'Mouse controls changed while being read.');
    }
    const extra = await this.buttonMacroSnapshot(includeMacros),
      again = await this.buttonMacroSnapshot(includeMacros);
    if (
      !equal(extra.buttons, again.buttons) ||
      !sameRows(extra.shortcuts, again.shortcuts) ||
      !sameRows(extra.macros, again.macros)
    )
      throw this.fail('changed-during-read', 'Mouse buttons or macros changed while being read.');
    const after = await this.query(encodeEepromRead(0, 10));
    if (!equal(system, after) || (await this.profile()) !== profile)
      throw this.fail(
        'changed-during-read',
        'Mouse settings changed while being read. Reconnect and try again.'
      );
    if (parsed.rate !== null && parsed.rate > this.maxRate)
      throw this.fail('unsupported', 'Polling rate exceeds the reported transport capability.');
    return { profile, system, rawStages, controls, performance, lod, stages, ...extra, ...parsed, issues };
  }
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.check();
    const values = eepromDpiValues(this.sensor);
    const { count, active, stages, rate, stagesUsable, issues } = snapshot;
    // A partially read record is never editable: every write re-emits a whole stage
    // record, which would have to carry back bytes this build did not decode.
    const degraded = issues.length > 0;
    const activeStage = stagesUsable ? (stages[active] ?? null) : null;
    const stageNumbers = stagesUsable ? Array.from({ length: count }, (_, i) => i + 1) : [];
    const options = [125, 250, 500, 1000, 2000, 4000, 8000].filter(value => value <= this.maxRate);
    const profile = eepromControlProfile(this.match.family, this.sensor, this.identityKey!);
    const scalar = (bytes: Uint8Array, offset = 0) =>
      bytes.length > offset + 1 ? decodeEepromScalar(bytes, offset) : undefined;
    const lod = profile.lod.find(([, code]) => code === scalar(snapshot.lod))?.[0];
    const debounce = scalar(snapshot.controls, 0),
      motion = scalar(snapshot.controls, 2),
      angle = scalar(snapshot.controls, 6),
      ripple = scalar(snapshot.controls, 8);
    const seconds = Number(scalar(snapshot.controls, 4)) * 10;
    const sleepKnown =
      profile.sleepSeconds.includes(seconds) &&
      (this.match.family === 'vgn' ||
        (decodeEepromScalar(snapshot.performance, 0) === 1 &&
          decodeEepromScalar(snapshot.performance, 2) * 10 === seconds));
    const groups: DeviceSettingGroup[] = [];
    if (profile.ripple && ripple !== undefined && [0, 1].includes(ripple))
      groups.push({
        id: 'rippleControl',
        label: { zh: '波纹修正', en: 'Ripple control' },
        section: 'performance',
        fields: [
          {
            key: 'enabled',
            label: { zh: '启用', en: 'Enabled' },
            kind: 'boolean',
            current: ripple,
            min: 0,
            max: 1,
            step: 1,
            options: [0, 1]
          }
        ]
      });
    if (this.match.family === 'atk' && snapshot.performance.length) {
      const mode = decodeEepromScalar(snapshot.performance, 4);
      if (profile.sensorModes.includes(mode))
        groups.push({
          id: 'sensorMode',
          label: { zh: '传感器性能', en: 'Sensor performance' },
          section: 'performance',
          fields: [
            {
              key: 'mode',
              label: { zh: '模式', en: 'Mode' },
              kind: 'number',
              current: mode,
              options: profile.sensorModes,
              optionLabels: {
                0: { zh: '基础', en: 'Basic' },
                1: { zh: '竞技', en: 'Competitive' },
                2: { zh: '竞技 MAX', en: 'Competitive MAX' }
              }
            }
          ]
        });
    }
    const state: DeviceRuntimeState = {
      adapterId: this.match.adapterId,
      model: this.model,
      protocolVersion: `${this.match.family.toUpperCase()} EEPROM report 8`,
      connection: this.connection,
      hardwareVerified: false,
      writeMode: degraded ? 'read-only' : 'experimental-device',
      ...(activeStage === null
        ? {}
        : {
            dpi: {
              current: activeStage.x,
              min: values[0],
              max: values.at(-1)!,
              step: isNativeEepromSensor(this.sensor)
                ? NATIVE_EEPROM_RANGES[this.sensor].xStep
                : this.sensor === 'PAW3950Ultra'
                  ? 10
                  : 50,
              axes: 'xy',
              editableStages: degraded ? [] : stageNumbers,
              ...(this.sensor === 'PAW3950Ultra' || isNativeEepromSensor(this.sensor) ? { values } : {})
            }
          }),
      ...(lod === undefined
        ? {}
        : { liftOffDistance: { current: lod, options: profile.lod.map(([mm]) => mm) } }),
      ...(debounce !== undefined && profile.debounce.includes(debounce)
        ? {
            debounce: {
              current: debounce,
              min: profile.debounce[0],
              max: 20,
              step: 1,
              values: profile.debounce
            }
          }
        : {}),
      ...(profile.advancedControlsKnown && motion !== undefined && [0, 1].includes(motion)
        ? { motionSync: { current: motion === 1 } }
        : {}),
      ...(profile.advancedControlsKnown && angle !== undefined && [0, 1].includes(angle)
        ? { angleSnapping: { current: angle === 1 } }
        : {}),
      ...(groups.length ? { settingGroups: groups } : {}),
      ...(snapshot.buttons.length
        ? {
            buttonActions: eepromButtonCapabilities(snapshot.buttons, snapshot.shortcuts, this.match.family),
            macros: eepromMacroCapabilities(snapshot.macros, snapshot.buttons, this.match.family)
          }
        : {}),
      ...(sleepKnown
        ? {
            sleepTimeout: {
              current: seconds / 60,
              min: profile.sleepSeconds[0] / 60,
              max: profile.sleepSeconds.at(-1)! / 60,
              step: 1 / 6,
              values: profile.sleepSeconds.map(value => value / 60)
            }
          }
        : {}),
      ...(rate === null ? {} : { pollingRate: { current: rate, options } }),
      ...(stagesUsable ? { activeDpiStage: { current: active + 1, options: stageNumbers } } : {}),
      // The stage table is withheld whole when any stage failed: a shortened list would
      // read as if a later stage's value belonged to an earlier stage number.
      telemetry: {
        ...(snapshot.profile === null ? {} : { activeProfile: snapshot.profile }),
        ...(activeStage === null ? {} : { dpiX: activeStage.x, dpiY: activeStage.y }),
        ...(stages.every(stage => stage) ? { dpiStages: stages as { x: number; y: number }[] } : {}),
        ...(stagesUsable ? { activeStage: active + 1 } : {}),
        ...(rate === null ? {} : { pollingRateHz: rate })
      }
    };
    if (degraded)
      state.featureIssues = issues.map(issue =>
        issue.startsWith('polling rate')
          ? {
              feature: 'polling-rate',
              kind: 'limitation',
              label: { zh: '回报率暂不可读', en: 'Polling rate unreadable' },
              message: `${issue}. 本次只读不写。`
            }
          : {
              feature: 'dpi',
              kind: 'limitation',
              label: { zh: '部分 DPI 档位暂不可读', en: 'Some DPI stages unreadable' },
              message: `${issue}. 其字节原样保留，未解码期间一律拒绝写入。`
            }
      );
    return this.showState(state, snapshot);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.state) {
        await this.open();
        await this.identify(true);
      }
      return this.publish(await this.snapshot());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.state) throw this.fail('not-connected', 'Connect the mouse first.');
      await this.identify(false);
      return this.publish(await this.snapshot());
    });
  }
  private change(
    target: WriteTarget,
    kind: 'dpi' | 'rate' | 'stage',
    value: number,
    consent: { confirm: true },
    requestedStage?: number
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      if (
        !Number.isInteger(value) ||
        (requestedStage !== undefined &&
          (!Number.isInteger(requestedStage) || requestedStage < 1 || requestedStage > 8))
      )
        throw this.fail('invalid-value', 'Invalid mouse setting value.', {
          keepSession: true,
          setting: target.setting
        });
      const shownState = this.state ? structuredClone(this.state) : undefined;
      const shown = this.shown ? structuredClone(this.shown) : undefined;
      if (!shownState || !shown)
        throw this.fail('not-connected', 'Connect the mouse first.', {
          keepSession: true,
          setting: target.setting
        });
      if (kind === 'dpi') {
        const dpi = shownState.dpi;
        const valid =
          !!dpi &&
          (dpi.values
            ? dpi.values.includes(value)
            : value >= dpi.min && value <= dpi.max && (value - dpi.min) % dpi.step === 0);
        if (!valid)
          throw this.fail('invalid-value', 'DPI is outside the displayed supported values.', {
            keepSession: true,
            setting: target.setting
          });
        if (requestedStage !== undefined && !dpi?.editableStages?.includes(requestedStage))
          throw this.fail('unavailable', 'DPI stage is not enabled.', {
            keepSession: true,
            setting: 'dpiStage'
          });
      } else if (kind === 'rate') {
        if (!shownState.pollingRate?.options.includes(value))
          throw this.fail('invalid-value', 'Polling rate is outside the displayed supported values.', {
            keepSession: true,
            setting: 'pollingRate'
          });
      } else if (!shownState.activeDpiStage?.options.includes(value))
        throw this.fail('unavailable', 'DPI stage is not enabled.', {
          keepSession: true,
          setting: 'activeDpiStage'
        });
      return async () => {
        if (!this.state || !shown) throw this.fail('not-connected', 'Connect the mouse first.');
        if (!this.shown || !sameSnapshot(shown, this.shown))
          throw this.fail(
            'stale',
            'Mouse settings changed since this edit was requested. Read the displayed settings again before applying a change.'
          );
        await this.identify(false);
        const before = await this.snapshot();
        let system = before.system;
        let rawStages = before.rawStages;
        let address = 0;
        let data: Uint8Array;
        if (!sameSnapshot(before, shown))
          throw this.fail(
            'stale',
            'Mouse settings changed since they were displayed. Reconnect and read them again before applying a change.'
          );
        if (kind === 'dpi') {
          const stage = requestedStage === undefined ? before.active : requestedStage - 1;
          if (stage < 0 || stage >= before.count)
            throw this.fail('unavailable', 'DPI stage is not enabled.', { setting: target.setting });
          const encoded = encodeEepromDpi(value, value, this.sensor);
          rawStages = rawStages.slice();
          rawStages.set(encoded, stage * 4);
          const pair = Math.floor(stage / 2);
          address = 12 + pair * 8;
          data = rawStages.slice(pair * 8, pair * 8 + 8);
        } else if (kind === 'rate') {
          if (value > this.maxRate)
            throw this.fail('invalid-value', 'Polling rate exceeds this connection’s supported range.', {
              setting: 'pollingRate'
            });
          system = updateEepromScalar(system, 0, encodeEepromRate(value));
          data = system;
        } else {
          if (value < 1 || value > before.count)
            throw this.fail('unavailable', 'DPI stage is not enabled.', { setting: 'activeDpiStage' });
          system = updateEepromScalar(system, 4, value - 1);
          data = system;
        }
        if (equal(before.system, system) && equal(before.rawStages, rawStages)) return this.publish(before);
        const request = encodeEepromConfigWrite(address, data);
        await this.sending(async () => {
          await this.io(() => this.device.sendReport!(8, request));
          // Vendor write replies are not accepted as proof that settings changed.
          // Give the EEPROM write time to settle, then issue a new read request.
          await this.sleep(20);
        });
        const written = await this.verifying(() => this.query(encodeEepromRead(address, data.length)));
        if (!equal(written, data))
          throw this.fail('readback-mismatch', 'Mouse did not retain the requested setting.');
        await this.identify(false);
        const after = await this.snapshot();
        if (!sameSnapshot(after, { ...before, system, rawStages }))
          throw this.fail(
            'readback-mismatch',
            'Mouse readback differs from the requested change or altered another setting.'
          );
        return this.publish(after);
      };
    });
  }
  private controlChange(
    kind:
      | 'liftOffDistance'
      | 'debounce'
      | 'motionSync'
      | 'angleSnapping'
      | 'sleepTimeout'
      | 'rippleControl'
      | 'sensorMode',
    value: number | boolean,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    const target: WriteTarget =
      kind === 'rippleControl' || kind === 'sensorMode'
        ? { setting: 'settingGroup', item: kind }
        : { setting: kind };
    return this.writeSetting(target, consent, () => {
      const shown = this.shown ? structuredClone(this.shown) : undefined;
      const capability =
        kind === 'rippleControl' || kind === 'sensorMode'
          ? this.state?.settingGroups?.find(group => group.id === kind)
          : this.state?.[kind];
      if (!shown || !capability)
        throw this.fail('unavailable', 'This control is not supported by the displayed mouse settings.', {
          keepSession: true,
          setting: target.setting
        });
      const profile = eepromControlProfile(this.match.family, this.sensor, this.identityKey!);
      const valid =
        kind === 'motionSync' || kind === 'angleSnapping' || kind === 'rippleControl'
          ? typeof value === 'boolean'
          : typeof value === 'number' &&
            Number.isFinite(value) &&
            (kind === 'liftOffDistance'
              ? profile.lod.some(([mm]) => mm === value)
              : kind === 'debounce'
                ? profile.debounce.includes(value)
                : kind === 'sensorMode'
                  ? profile.sensorModes.includes(value)
                  : profile.sleepSeconds.some(seconds => seconds / 60 === value));
      if (!valid)
        throw this.fail('invalid-value', 'Value is outside this control’s displayed supported values.', {
          keepSession: true,
          setting: target.setting
        });
      return async () => {
        if (!this.shown || !sameSnapshot(shown, this.shown))
          throw this.fail('stale', 'Mouse settings changed since this edit was requested.');
        await this.identify(false);
        const before = await this.snapshot();
        if (!sameSnapshot(before, shown))
          throw this.fail('stale', 'Mouse settings changed since they were displayed.');
        const expected = structuredClone(before);
        const writes: { address: number; data: Uint8Array }[] = [];
        if (kind === 'liftOffDistance') {
          expected.lod = updateEepromScalar(before.lod, 0, profile.lod.find(([mm]) => mm === value)![1]);
          if (!equal(expected.lod, before.lod)) writes.push({ address: 10, data: expected.lod });
        } else if (kind === 'sensorMode') {
          expected.performance = updateEepromScalar(before.performance, 4, Number(value));
          if (!equal(expected.performance, before.performance))
            writes.push({ address: 181, data: expected.performance });
        } else {
          const offset =
            kind === 'debounce'
              ? 0
              : kind === 'motionSync'
                ? 2
                : kind === 'sleepTimeout'
                  ? 4
                  : kind === 'rippleControl'
                    ? 8
                    : 6;
          const code =
            kind === 'motionSync' || kind === 'angleSnapping' || kind === 'rippleControl'
              ? value
                ? 1
                : 0
              : kind === 'sleepTimeout'
                ? Math.round(Number(value) * 6)
                : Number(value);
          expected.controls = updateEepromScalar(before.controls, offset, code);
          if (!equal(expected.controls, before.controls))
            writes.push(
              this.match.family === 'atk'
                ? { address: 169, data: expected.controls }
                : { address: 169 + offset, data: expected.controls.slice(offset, offset + 2) }
            );
          if (kind === 'sleepTimeout' && this.match.family === 'atk') {
            expected.performance = updateEepromScalar(updateEepromScalar(before.performance, 0, 1), 2, code);
            if (!equal(expected.performance, before.performance))
              writes.push({ address: 181, data: expected.performance });
          }
        }
        if (!writes.length) return this.publish(before);
        for (const [index, { address, data }] of writes.entries()) {
          if (index > 0) {
            await this.identify(false);
            // The first sleep row is already applied; reject identity or any
            // unrelated drift before sending the second, preserving old bytes.
            const intermediate = await this.snapshot();
            if (!sameSnapshot(intermediate, { ...before, controls: expected.controls }))
              throw this.fail(
                'changed-during-read',
                'Mouse changed during coupled sleep write. Reconnect and inspect settings.'
              );
          }
          await this.sending(async () => {
            await this.io(() => this.device.sendReport!(8, encodeEepromConfigWrite(address, data)));
            await this.sleep(20);
          });
          if (!equal(data, await this.verifying(() => this.query(encodeEepromRead(address, data.length)))))
            throw this.fail(
              'readback-mismatch',
              'Mouse did not retain the requested control. A coupled change may be partial; reconnect and inspect settings.'
            );
        }
        await this.identify(false);
        const after = await this.snapshot();
        if (!sameSnapshot(after, expected))
          throw this.fail(
            'readback-mismatch',
            'Mouse readback differs from the requested control or altered another setting.'
          );
        return this.publish(after);
      };
    });
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    if (!values || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).length !== 1)
      return Promise.reject(
        this.fail('invalid-value', 'Invalid EEPROM setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    if (id === 'sensorMode' && Object.hasOwn(values, 'mode'))
      return this.controlChange('sensorMode', values.mode, consent);
    if (id === 'rippleControl' && Object.hasOwn(values, 'enabled') && [0, 1].includes(values.enabled))
      return this.controlChange('rippleControl', values.enabled === 1, consent);
    return Promise.reject(
      this.fail('invalid-value', 'Invalid EEPROM setting group.', {
        keepSession: true,
        setting: 'settingGroup'
      })
    );
  }
  private buttonMacroChange(
    target: WriteTarget,
    command: HardwareCommand,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(target, consent, () => {
      const shown = this.shown ? structuredClone(this.shown) : undefined;
      if (!shown || !this.state || !canApplyHardwareCommand(this.state, command))
        throw this.fail(
          'invalid-value',
          'This button or macro edit is outside the displayed supported values.',
          { keepSession: true, setting: target.setting }
        );
      const request = structuredClone(command);
      return () => this.applyButtonMacro(shown, request);
    });
  }
  private async applyButtonMacro(shown: Snapshot, command: HardwareCommand): Promise<DeviceRuntimeState> {
    if (!this.shown || !sameSnapshot(shown, this.shown))
      throw this.fail('stale', 'Mouse settings changed since this edit was requested.');
    await this.identify(false);
    const before = await this.snapshot();
    if (!sameSnapshot(before, shown))
      throw this.fail('stale', 'Mouse settings changed since they were displayed.');
    const expected = structuredClone(before);
    let verifyMacroTarget: (() => Promise<Uint8Array>) | undefined;
    const editingMacro = command.kind === 'macro' || command.kind === 'deleteMacro';
    // Between chunks protect identity, profile, references and all non-macro
    // settings. Other macro payloads are compared at transaction boundaries.
    const guard = async () => {
      await this.identify(false);
      if (!sameSnapshot(await this.snapshot(!editingMacro), expected, !editingMacro))
        throw this.fail(
          'changed-during-read',
          'Mouse changed during this edit. Reconnect and inspect the settings.'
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
        throw this.fail('changed-during-read', 'The target record changed before this write.');
      await this.sending(async () => {
        await this.io(() => this.device.sendReport!(8, frame));
        await this.sleep(20);
      });
      if (!equal(await this.verifying(() => this.readRange(address, data.length)), data))
        throw this.fail(
          'readback-mismatch',
          'Mouse did not retain the edit. It may be partial; reconnect and inspect the settings.'
        );
      accept();
      if (editingMacro) await guard();
    };
    const button = async (id: number, data: Uint8Array) => {
      const offset = (id - 1) * 4;
      await write(
        96 + offset,
        data,
        expected.buttons.slice(offset, offset + 4),
        encodeEepromButtonWrite(id, data),
        () => expected.buttons.set(data, offset)
      );
    };
    if (command.kind === 'buttonAction') {
      const action = EEPROM_BUTTON_ACTIONS.find(action => action.id === command.actionId);
      if (!action)
        throw this.fail('invalid-value', 'Unsupported EEPROM button action.', { setting: 'buttonAction' });
      await button(command.button, eepromButtonRecord(action.type, action.value));
    } else if (command.kind === 'keyboardBinding') {
      const id = command.button,
        data = encodeEepromShortcut(command.binding);
      // Disable the target while its multi-packet shortcut is replaced.
      await button(id, eepromButtonRecord(0, 0));
      for (let offset = 0; offset < data.length; offset += 10) {
        const chunk = data.slice(offset, offset + 10),
          row = expected.shortcuts[id - 1];
        await write(
          256 + (id - 1) * 32 + offset,
          chunk,
          row.slice(offset, offset + chunk.length),
          encodeEepromShortcutWrite(id, offset, chunk),
          () => row.set(chunk, offset)
        );
      }
      await button(id, eepromButtonRecord(5, 0));
    } else if (command.kind === 'macroBinding') {
      await button(
        command.button,
        encodeEepromMacroBinding(command.button, command.binding, this.match.family)
      );
    } else if (command.kind === 'macro' || command.kind === 'deleteMacro') {
      const slot = command.slot,
        index = slot - 1,
        address = 768 + index * 384;
      const live = await this.readRange(address, 384);
      if (!equal(macroSnapshot(live), expected.macros[index]))
        throw this.fail('stale', 'The stored macro changed before this edit.');
      const target = live.slice(),
        savedBindings: { id: number; raw: Uint8Array }[] = [];
      verifyMacroTarget = async () => {
        const actual = await this.readRange(address, 384);
        if (!equal(actual, target))
          throw this.fail(
            'readback-mismatch',
            'The complete macro slot differs from the planned result. Reconnect and inspect the settings.'
          );
        return actual;
      };
      for (let id = 1; id <= 6; id++) {
        const raw = expected.buttons.slice((id - 1) * 4, id * 4);
        if (eepromMacroBinding(raw, id, this.match.family)?.slot === slot) savedBindings.push({ id, raw });
      }
      for (const binding of savedBindings) await button(binding.id, eepromButtonRecord(0, 0));
      if (command.kind === 'macro') {
        const encoded = encodeEepromMacroEvents(command.events, this.match.family);
        if (!encoded[0])
          throw this.fail('invalid-value', 'Save at least one macro action.', { setting: 'macro' });
        if (target[0] < 1 || target[0] > 30) {
          const name = new TextEncoder().encode(`Macro ${slot}`);
          target.fill(255, 0, 31);
          target[0] = name.length;
          target.set(name, 1);
        }
        target.set(encoded, 31);
      } else if (this.match.family === 'vgn') target.fill(0);
      else {
        target[31] = 0;
        target[32] = 85;
      }
      const chunks: { offset: number; data: Uint8Array }[] = [];
      // Keep the old event count until the event bytes/checksum are complete.
      for (let offset = 0; offset < 31; offset += 10)
        chunks.push({ offset, data: target.slice(offset, Math.min(31, offset + 10)) });
      const end =
        command.kind === 'deleteMacro' && this.match.family === 'vgn'
          ? 384
          : command.kind === 'macro'
            ? 33 + target[31] * 5
            : 33;
      for (let offset = 32; offset < end; offset += 10)
        chunks.push({ offset, data: target.slice(offset, Math.min(end, offset + 10)) });
      chunks.push({ offset: 31, data: target.slice(31, 32) });
      for (const { offset, data } of chunks) {
        await write(
          address + offset,
          data,
          live.slice(offset, offset + data.length),
          encodeEepromMacroWrite(slot, offset, data, this.match.family),
          () => {
            live.set(data, offset);
            expected.macros[index] = macroSnapshot(live);
          }
        );
      }
      if (command.kind === 'macro') {
        if (
          JSON.stringify(decodeEepromMacro(expected.macros[index], this.match.family)) !==
          JSON.stringify(command.events)
        )
          throw this.fail('readback-mismatch', 'Macro readback has different actions or timing.');
        if (savedBindings.length) {
          await this.identify(false);
          if (!sameSnapshot(await this.snapshot(), expected))
            throw this.fail('changed-during-read', 'Mouse changed before restoring macro references.');
        }
        for (const binding of savedBindings) {
          await verifyMacroTarget();
          await button(binding.id, binding.raw);
        }
      }
    } else throw this.fail('internal', 'Unsupported EEPROM edit.');
    await this.identify(false);
    const after = await this.snapshot();
    if (!sameSnapshot(after, expected))
      throw this.fail(
        'readback-mismatch',
        'Mouse readback differs from the edit or altered another setting.'
      );
    if (verifyMacroTarget) {
      await verifyMacroTarget();
      await guard();
    }
    return this.publish(after);
  }
  setButtonAction(button: number, actionId: string, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.buttonMacroChange(
      { setting: 'buttonAction', item: button },
      { kind: 'buttonAction', button, actionId },
      consent
    );
  }
  setKeyboardBinding(
    button: number,
    binding: DeviceKeyboardBinding,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.buttonMacroChange(
      { setting: 'keyboardBinding', item: button },
      { kind: 'keyboardBinding', button, binding },
      consent
    );
  }
  setMacro(
    slot: number,
    events: DeviceMacroEvent[],
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.buttonMacroChange({ setting: 'macro', item: slot }, { kind: 'macro', slot, events }, consent);
  }
  deleteMacro(slot: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.buttonMacroChange({ setting: 'macro', item: slot }, { kind: 'deleteMacro', slot }, consent);
  }
  setMacroBinding(
    button: number,
    binding: DeviceMacroBinding,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.buttonMacroChange(
      { setting: 'macroBinding', item: button },
      { kind: 'macroBinding', button, binding },
      consent
    );
  }
  setLiftOffDistance(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.controlChange('liftOffDistance', value, consent);
  }
  setDebounce(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.controlChange('debounce', value, consent);
  }
  setMotionSync(value: boolean, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.controlChange('motionSync', value, consent);
  }
  setAngleSnapping(value: boolean, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.controlChange('angleSnapping', value, consent);
  }
  setSleepTimeout(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.controlChange('sleepTimeout', value, consent);
  }
  setDpi(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'dpi' }, 'dpi', value, consent);
  }
  setDpiStage(stage: number, value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'dpiStage', item: stage }, 'dpi', value, consent, stage);
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'pollingRate' }, 'rate', value, consent);
  }
  setActiveDpiStage(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.change({ setting: 'activeDpiStage', item: value }, 'stage', value, consent);
  }
}
export function createEeprom16Session(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const match = matchEeprom16Adapter(device);
  const output = requireTransport(device, ['output', 'input']);
  if (!match || !output)
    throw new DeviceError('unsupported', 'No ATK/VGN configuration adapter matches this HID endpoint.');
  return new EepromSession(output, match, options);
}
