import type { WriteResult } from './write-result';
import { aeroxButtonCapabilities, decodeAeroxButtons, encodeAeroxButton } from './steelseries-aerox-buttons';
import {
  AEROX3_REACTIVE_GROUP,
  aeroxReactiveGroup,
  decodeAeroxReactive,
  encodeAeroxReactive
} from './steelseries-aerox-reactive';
import type { HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  AEROX3,
  AEROX3_BRIGHTNESS_GROUP,
  aeroxCommand,
  aeroxInput,
  aeroxReply,
  encodeAeroxActiveStage,
  encodeAeroxBrightness,
  encodeAeroxDpi,
  encodeAeroxPolling,
  encodeAeroxTable,
  readAeroxTable,
  sameAeroxConfig,
  verifyAeroxAck,
  verifyAeroxFirmware,
  verifyAeroxSlot,
  type AeroxConfig,
  type AeroxEdit
} from './steelseries-aerox-codec';
// GG's Aerox and Rival 3 DPI and polling maps agree; their frames and stage selectors differ.
import { STEELSERIES_POLLING } from './steelseries-candidates';
import { steelSeriesDpi } from './steelseries-codec';

function exactReport(reports: HidReport[], bytes: number): boolean {
  return (
    Array.isArray(reports) &&
    reports.length === 1 &&
    reports[0]?.reportId === 0 &&
    Array.isArray(reports[0].items) &&
    reports[0].items.length === 1 &&
    reports[0].items[0]?.reportSize === 8 &&
    reports[0].items[0]?.reportCount === bytes
  );
}
export function matchSteelSeriesAerox3Adapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== AEROX3.vendorId ||
    device.productId !== AEROX3.productId ||
    !Array.isArray(device.collections) ||
    device.collections.length !== 1
  )
    return null;
  const channel = device.collections[0];
  if (
    !channel ||
    channel.usagePage !== 0xffc0 ||
    channel.usage !== 1 ||
    !Array.isArray(channel.children) ||
    channel.children.length ||
    !exactReport(channel.inputReports, 64) ||
    !exactReport(channel.outputReports, 64) ||
    !exactReport(channel.featureReports, 514)
  )
    return null;
  return {
    adapterId: 'steelseries-aerox3',
    model: AEROX3.model,
    vendorId: AEROX3.vendorId,
    productId: AEROX3.productId,
    connection: 'wired',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [AEROX3.source]
  };
}

class AeroxSession extends HidSession<DeviceRuntimeState, AeroxConfig> implements MouseSession {
  constructor(device: HidTransport, options: MouseSessionOptions) {
    super(device, options, {
      label: 'Aerox',
      timeoutMs: options.timeoutMs ?? 1800,
      input: 'open',
      unsolicitedInput: 'end'
    });
  }
  protected identityHolds(): boolean {
    return matchSteelSeriesAerox3Adapter(this.device) !== null;
  }
  /** An edit that keeps the session forgets the shown settings, so the next edit asks for a fresh read. */
  protected kept(): void {
    this.shown = undefined;
  }
  private async exchange(frame: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    this.connected();
    await this.sleep(10);
    let replied = false;
    const reply = await this.request({
      send: async () => {
        await this.device.sendReport!(0, frame);
        this.check();
      },
      // One reply per command: a second one ends the session, like any unsolicited input.
      accept: input => {
        if (replied || input.reportId !== 0) throw this.fail('protocol', 'Unexpected Aerox input report.');
        const bytes = aeroxInput(input.data);
        if (bytes[0] !== frame[0])
          throw this.fail('protocol', 'Aerox reply does not match the pending command.');
        replied = true;
        return { value: bytes };
      }
    });
    this.check();
    return reply;
  }
  private query(command: number, ...parameters: number[]): Promise<Uint8Array> {
    return this.exchange(aeroxCommand(command, ...parameters));
  }
  private async readConfig(): Promise<AeroxConfig> {
    const reading = readAeroxTable(await this.query(0xad));
    const table = reading.table;
    // The slot and active-stage cross-reads exist to confirm the table this build decoded.
    // With the table withheld there is nothing to confirm them against, and the raw 0xAD
    // bytes already key stability; they are skipped, never compared against a null.
    if (table) {
      for (let slot = 0; slot < 5; slot++) verifyAeroxSlot(await this.query(0xac, slot), table, slot);
      if (aeroxReply(await this.query(0xae), 0xae, 1)[0] !== table.active)
        throw this.fail('changed-during-read', 'Aerox active-stage read disagrees with the DPI table.');
    }
    const pollingCode = aeroxReply(await this.query(0xab), 0xab, 1)[0];
    const brightness = aeroxReply(await this.query(0xa3), 0xa3, 1)[0];
    const buttons = decodeAeroxButtons(await this.query(0xaa));
    const reactive = decodeAeroxReactive(await this.query(0xa6));
    return {
      table,
      tableRaw: reading.raw,
      tableIssues: reading.issues,
      pollingCode,
      brightness,
      buttons,
      reactive
    };
  }
  private stableConfig(): Promise<AeroxConfig> {
    return this.readStable(
      () => this.readConfig(),
      sameAeroxConfig,
      () =>
        this.fail('changed-during-read', 'Aerox settings changed during read. Read again before editing.', {
          keepSession: true
        })
    );
  }
  private publish(config: AeroxConfig): DeviceRuntimeState {
    this.connected();
    const table = config.table;
    // A withheld table cannot be indexed and cannot be offered for editing. The rest of the
    // config was read independently and stays; the whole session goes read-only because
    // every write re-reads and compares the entire config, table included.
    const state: DeviceRuntimeState = {
      adapterId: 'steelseries-aerox3',
      model: AEROX3.model,
      connection: 'wired',
      protocolVersion: `Aerox 3 ${AEROX3.firmware}; 64-byte report 0`,
      hardwareVerified: false,
      writeMode: table ? 'experimental-device' : 'read-only',
      telemetry: { firmware: AEROX3.firmware },
      featureIssues: [],
      settingGroups: [],
      buttonActions: aeroxButtonCapabilities(config.buttons)
    };
    if (table) {
      const stages = table.codes.slice(0, table.count).map(steelSeriesDpi);
      const stageIds = stages.map((_, index) => index + 1);
      const current = stages[table.active];
      state.dpi = { current, min: 200, max: 8500, step: 100, editableStages: stageIds };
      state.dpiTable = { min: 200, max: 8500, step: 100, minStages: 1, maxStages: 5, axes: 'linked' };
      state.activeDpiStage = { current: table.active + 1, options: stageIds };
      Object.assign(state.telemetry!, {
        activeStage: table.active + 1,
        dpiX: current,
        dpiY: current,
        dpiStages: stages.map(x => ({ x, y: x }))
      });
    } else
      state.featureIssues!.push(
        ...config.tableIssues.map(issue => ({
          feature: 'dpi' as const,
          kind: 'limitation' as const,
          label: { zh: '部分设置暂不可读', en: 'Some settings unreadable' },
          message: `Aerox ${issue.field} at byte ${issue.offset}: ${issue.reason}`
        }))
      );
    if (config.pollingCode >= 1 && config.pollingCode <= 4) {
      const hz = STEELSERIES_POLLING[config.pollingCode - 1];
      state.pollingRate = { current: hz, options: [...STEELSERIES_POLLING] };
      state.telemetry!.pollingRateHz = hz;
    } else
      state.featureIssues!.push({
        feature: 'polling-rate',
        message: 'Aerox returned an unsupported polling code. DPI remains independently readable.'
      });
    if (config.brightness <= 100)
      state.settingGroups!.push({
        id: AEROX3_BRIGHTNESS_GROUP,
        section: 'lighting',
        label: { zh: 'Aerox 灯光亮度', en: 'Aerox lighting brightness' },
        description: {
          zh: '调整亮度，保留现有灯效。保存后独立回读。',
          en: 'Change brightness while preserving the current effect. Independently read back after saving.'
        },
        fields: [
          {
            key: 'brightness',
            label: { zh: '亮度（%）', en: 'Brightness (%)' },
            kind: 'number',
            current: config.brightness,
            min: 0,
            max: 100,
            step: 1
          }
        ]
      });
    else
      state.featureIssues!.push({
        feature: 'lighting',
        message:
          'Aerox returned an unsupported brightness value. Other independently read settings remain available.'
      });
    const reactive = aeroxReactiveGroup(config.reactive);
    if (reactive) state.settingGroups!.push(reactive);
    else
      state.featureIssues!.push({
        feature: 'lighting',
        message:
          'Aerox returned invalid reactive-lighting flags. Other independently read settings remain available.'
      });
    return this.showState(state, config);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        await this.open();
        await this.sleep(500);
        verifyAeroxFirmware(await this.query(0x90));
      }
      return this.publish(await this.stableConfig());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => this.publish(await this.stableConfig()));
  }
  private edit(
    target: WriteTarget,
    consent: { confirm: true } | undefined,
    build: (config: AeroxConfig) => AeroxEdit
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown) throw this.fail('stale', 'Read Aerox settings before editing.');
      const snapshot = structuredClone(this.shown);
      const edit = build(snapshot);
      return () => this.write(snapshot, edit);
    });
  }
  private async write(snapshot: AeroxConfig, edit: AeroxEdit): Promise<DeviceRuntimeState> {
    if (!this.shown) throw this.fail('stale', 'Read Aerox settings before editing.', { keepSession: true });
    const before = await this.stableConfig();
    if (!sameAeroxConfig(before, snapshot))
      throw this.fail('stale', 'Aerox settings changed since display. Read again before editing.', {
        keepSession: true
      });
    if (sameAeroxConfig(before, edit.expected)) return this.publish(before);
    await this.sending(async () => {
      verifyAeroxAck(await this.exchange(edit.frame), edit.frame[0]);
      await this.sleep(50);
    });
    if (!sameAeroxConfig(await this.verifying(() => this.stableConfig()), edit.expected))
      throw this.fail(
        'readback-mismatch',
        'Aerox live readback mismatch. No save was sent. Read again before editing.',
        { keepSession: true }
      );
    // SAVE ACK does not certify nonvolatile persistence.
    await this.sending(async () => {
      verifyAeroxAck(await this.query(0x11), 0x11);
      await this.sleep(200);
    });
    const after = await this.verifying(() => this.stableConfig());
    if (!sameAeroxConfig(after, edit.expected))
      throw this.fail('readback-mismatch', 'Aerox post-save readback mismatch. Read again before editing.', {
        keepSession: true
      });
    return this.publish(after);
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    // edit() has already refused a withheld table; the fallback stage only satisfies the type and encodeAeroxDpi rejects it.
    return this.edit({ setting: 'dpi' }, consent, config =>
      encodeAeroxDpi(config, (config.table?.active ?? -1) + 1, value)
    );
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit({ setting: 'dpiStage', item: stage }, consent, config =>
      encodeAeroxDpi(config, stage, value)
    );
  }
  setDpiTable(
    stages: { x: number; y: number }[],
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit({ setting: 'dpiTable' }, consent, config => encodeAeroxTable(config, stages));
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit({ setting: 'activeDpiStage', item: stage }, consent, config =>
      encodeAeroxActiveStage(config, stage)
    );
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit({ setting: 'pollingRate' }, consent, config => encodeAeroxPolling(config, value));
  }
  setButtonAction(
    button: number,
    actionId: string,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit({ setting: 'buttonAction', item: button }, consent, config =>
      encodeAeroxButton(config, button, actionId)
    );
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.edit({ setting: 'settingGroup', item: id }, consent, config => {
      if (id === AEROX3_REACTIVE_GROUP) return encodeAeroxReactive(config, values);
      if (
        id !== AEROX3_BRIGHTNESS_GROUP ||
        !values ||
        Object.keys(values).length !== 1 ||
        !Object.hasOwn(values, 'brightness')
      )
        throw this.fail('invalid-value', 'Unknown or incomplete Aerox setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      return encodeAeroxBrightness(config, values.brightness);
    });
  }
}

// Registry uses this exact factory; firmware gating stays inside connect().
export function createSteelSeriesAerox3Session(
  device: HidDevice,
  options: MouseSessionOptions = {}
): MouseSession {
  const output = requireTransport(device, ['output', 'input']);
  if (!matchSteelSeriesAerox3Adapter(device) || !output)
    throw new DeviceError('unsupported', 'No reviewed Aerox 3 adapter matches this HID device.');
  return new AeroxSession(output, options);
}
