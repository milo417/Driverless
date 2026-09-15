import type {HidApi, HidCollection, HidDevice, HidReport} from '../hid';
import type {DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch} from './runtime';
import type {DeviceKeyboardBinding,DeviceMacroBinding,DeviceMacroEvent,DeviceSettingGroup} from './settings-types';
import {canApplyHardwareCommand,type HardwareCommand} from './hardware-commands';
import {decodeScyroxMacro,encodeScyroxMacroBinding,encodeScyroxMacroEvents,encodeScyroxMacroWrite,scyroxMacroBinding,scyroxMacroCapabilities,scyroxMacroSnapshot} from './scyrox-macro-codec';
import {createHidCloser} from './hid-close';
import {decodeScyroxBattery, decodeScyroxFirmware, decodeScyroxInfoReply} from './scyrox-info-codec';
import {SCYROX_CANDIDATES, SCYROX_SOURCE, SCYROX_CONFIG_SOURCE, SCYROX_SENSOR_SOURCE, SCYROX_SLEEP_CODES, findScyroxModel, scyroxLod, type ScyroxModel} from './scyrox-candidates';
import {decodeEepromProfileResponse, decodeEepromResponse, encodeEepromHandshake, encodeEepromRate, encodeEepromRead, encodeEepromSimple, updateEepromScalar} from './eeprom16-codec';
import {SCYROX_ADDRESS as A, SCYROX_DPI_BRIGHTNESS_CODES, decodeScyroxSnapshot, readScyroxSnapshot, encodeScyroxDpi, encodeScyroxDpiColor, encodeScyroxWrite, scyroxAngleTune, scyroxDpiColor, scyroxDpiEffect, scyroxDpiValid, scyroxDpiValues, scyroxScalar, scyroxSnapshotKey, scyroxStageCountOptions, type ScyroxSnapshot} from './scyrox-codec';
import {SCYROX_BUTTON_ACTIONS,SCYROX_MEDIA_ACTIONS,SCYROX_KEYBOARD_USAGES,SCYROX_KEYBOARD_MODIFIERS,encodeScyroxButtonRecord,encodeScyroxKeyboard,encodeScyroxMedia,encodeScyroxShortcutWrite,scyroxButtonCurrent,scyroxButtonKeepsLeft,scyroxButtonRecord,validScyroxKeyboard} from './scyrox-button-codec';

interface OutputDevice extends HidDevice, EventTarget {opened: boolean; open(): Promise<void>; close(): Promise<void>; sendReport(id: number, data: BufferSource): Promise<void>}
export interface ScyroxSessionOptions extends MouseSessionOptions {settleMs?: number}
export interface ScyroxAdapterMatch extends RuntimeAdapterMatch {adapterId: 'scyrox-config'}
function reportSize(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || item.reportSize < 1 || item.reportSize > 32 || !Number.isInteger(item.reportCount) || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}
export function matchScyroxAdapter(device: HidDevice): ScyroxAdapterMatch | null {
  const candidate = SCYROX_CANDIDATES.find(row => row.vendorId === device?.vendorId && row.productId === device?.productId);
  if (!candidate || !Array.isArray(device.collections) || !device.collections.length) return null;
  const queue: {node: HidCollection; depth: number; protectedAncestor: boolean}[] = device.collections.map(node => ({node, depth: 0, protectedAncestor: false}));
  let count = 0, inputs = 0, outputs = 0, channels = 0;
  while (queue.length) {
    const {node, depth, protectedAncestor} = queue.shift()!;
    if (++count > 64 || depth > 8 || !node || !Array.isArray(node.children) || !Array.isArray(node.inputReports) || !Array.isArray(node.outputReports) || !Number.isInteger(node.usagePage) || node.usagePage < 0 || node.usagePage > 65535) return null;
    const ins = node.inputReports.filter(report => report?.reportId === 8), outs = node.outputReports.filter(report => report?.reportId === 8);
    inputs += ins.length; outputs += outs.length;
    // The Scyrox bundle tests the unique input/output report pair rather than
    // a particular vendor usage page. Keep the vendor-only ancestry gate.
    if (!protectedAncestor && node.usagePage >= 0xff00 && node.inputReports.length === 1 && node.outputReports.length === 1 && ins.length === 1 && outs.length === 1 && reportSize(ins[0]) === 16 && reportSize(outs[0]) === 16) channels++;
    queue.push(...node.children.map(child => ({node: child, depth: depth + 1, protectedAncestor: protectedAncestor || node.usagePage < 0xff00})));
  }
  if (channels !== 1 || inputs !== 1 || outputs !== 1) return null;
  return {...candidate, adapterId: 'scyrox-config', discovery: 'protocol-handshake', hardwareVerified: false, writeMode: 'read-only', evidence: [SCYROX_SOURCE, SCYROX_CONFIG_SOURCE, SCYROX_SENSOR_SOURCE]};
}
const owners = new WeakMap<object, symbol>();
const errorOf = (error: unknown): Error => error instanceof Error ? error : new Error(String(error));
const equal = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((value, index) => value === b[index]);
class StaleSettings extends Error {}
class ScyroxSession extends EventTarget implements MouseSession {
  private readonly token = Symbol('scyrox'); private readonly aborter = new AbortController();
  private readonly timeout: number; private readonly settle: number; private readonly consent: boolean; private readonly hidApi?: HidApi;
  private owned = false; private opening?: Promise<void>; private closer?: () => Promise<void>; private terminal?: Error; private tail: Promise<unknown> = Promise.resolve();
  private identity?: string; private mid = 0; private model?: ScyroxModel; private maxRate = 1000;
  private snapshot?: ScyroxSnapshot; private state?: DeviceRuntimeState; private refreshRequired = false;
  private information?: {batteryPercent?: number; charging?: boolean; firmware?: string};
  private informationIssues: NonNullable<DeviceRuntimeState['featureIssues']> = [];
  private pending?: {request: Uint8Array; timer: ReturnType<typeof setTimeout>; resolve: (value: Uint8Array) => void; reject: (error: Error) => void};
  constructor(private readonly device: OutputDevice, private readonly match: ScyroxAdapterMatch, options: ScyroxSessionOptions) {
    super(); this.timeout = options.timeoutMs ?? 1800; this.settle = options.settleMs ?? 20; this.consent = options.confirmRead === true;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000 || !Number.isInteger(this.settle) || this.settle < 0 || this.settle > 1000) throw new Error('Invalid Scyrox timing options.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?: HidApi}).hid);
    this.device.addEventListener('inputreport', this.onInput); this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }
  private onUnplug = (event: Event): void => {if ((event as Event & {device: HidDevice}).device === this.device) this.stop(new Error('Scyrox disconnected.'));};
  private onInput = (event: Event): void => {
    const e = event as Event & {device: HidDevice; reportId: number; data: DataView}, p = this.pending;
    if (!p || e.device !== this.device || e.reportId !== 8 || !(e.data instanceof DataView)) return;
    if (e.data.byteLength && e.data.getUint8(0) !== p.request[0]) return;
    // Late reads for another EEPROM address cannot satisfy this request.
    if (p.request[0] === 8 && e.data.byteLength >= 5 && (e.data.getUint8(2) !== p.request[2] || e.data.getUint8(3) !== p.request[3] || e.data.getUint8(4) !== p.request[4])) return;
    try {
      if (p.request[0] === 14) {const profile = decodeEepromProfileResponse(e.data, p.request); p.resolve(profile === null ? new Uint8Array() : Uint8Array.of(profile));}
      else if ([4, 18].includes(p.request[0])) p.resolve(decodeScyroxInfoReply(e.data, p.request));
      else p.resolve(decodeEepromResponse(e.data, p.request));
    } catch (error) {this.stop(errorOf(error));}
  };
  private check(): void {
    if (this.terminal) throw this.terminal;
    if (!this.consent) throw new Error('Confirm access before reading Scyrox settings.');
    const current = matchScyroxAdapter(this.device);
    if (!current || current.vendorId !== this.match.vendorId || current.productId !== this.match.productId) throw new Error('Scyrox USB identity or configuration channel changed.');
    if (this.owned && owners.get(this.device) !== this.token) throw new Error('Scyrox session ownership changed.');
  }
  private close(): Promise<void> {
    this.closer ??= createHidCloser({device: this.device, ownsDevice: () => this.owned && owners.get(this.device) === this.token, opening: () => this.opening,
      release: () => {if (owners.get(this.device) === this.token) owners.delete(this.device); this.owned = false;}, timeoutMs: this.timeout, label: 'Scyrox'});
    return this.closer();
  }
  private stop(error: Error): void {
    if (this.terminal) return; this.terminal = error; this.snapshot = undefined; this.state = undefined; this.aborter.abort();
    const pending = this.pending; this.pending = undefined; if (pending) {clearTimeout(pending.timer); pending.reject(error);}
    this.device.removeEventListener('inputreport', this.onInput); this.hidApi?.removeEventListener('disconnect', this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect', {detail: error})); void this.close().catch(() => undefined);
  }
  private async bounded<T>(operation: () => Promise<T>): Promise<T> {
    this.check(); let timer: ReturnType<typeof setTimeout> | undefined; let abort = () => {};
    try {return await Promise.race([Promise.resolve().then(() => {this.check(); return operation();}), new Promise<never>((_, reject) => {
      abort = () => reject(this.terminal ?? new Error('Scyrox cancelled.')); this.aborter.signal.addEventListener('abort', abort, {once: true});
      timer = setTimeout(() => {const error = new Error('Scyrox operation timed out.'); this.stop(error); reject(error);}, this.timeout);
    })]);} finally {clearTimeout(timer); this.aborter.signal.removeEventListener('abort', abort);}
  }
  private async delay(): Promise<void> {
    this.check(); await new Promise<void>((resolve, reject) => {
      const abort = () => {clearTimeout(timer); reject(this.terminal ?? new Error('Scyrox cancelled.'));};
      const timer = setTimeout(() => {this.aborter.signal.removeEventListener('abort', abort); resolve();}, this.settle);
      this.aborter.signal.addEventListener('abort', abort, {once: true});
    }); this.check();
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {try {this.check(); return await operation();} catch (error) {
      const failure = errorOf(error); if (failure instanceof StaleSettings) this.refreshRequired = true; else this.stop(failure); throw failure;
    }}); this.tail = result.catch(() => undefined); return result;
  }
  private async open(): Promise<void> {
    this.check(); if (this.device.opened || owners.has(this.device)) throw new Error('Scyrox is already open or opening.');
    owners.set(this.device, this.token); this.owned = true; await this.bounded(() => {this.opening = this.device.open(); return this.opening;}); this.check();
  }
  private query(request: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    this.check(); if (!this.owned || !this.device.opened || this.pending) throw new Error('Connect Scyrox before reading settings.');
    return new Promise((resolve, reject) => {
      let sent = false, received: Uint8Array | undefined;
      const timer = setTimeout(() => {
        if (sent && [4, 18].includes(request[0])) {this.pending = undefined; resolve(new Uint8Array());}
        else this.stop(new Error('Scyrox did not answer the configuration query.'));
      }, this.timeout);
      const finish = () => {if (!sent || !received || this.terminal) return; clearTimeout(timer); this.pending = undefined; resolve(received);};
      this.pending = {request, timer, reject, resolve: value => {received ??= value; finish();}};
      Promise.resolve().then(() => {this.check(); return this.device.sendReport(8, request);}).then(() => {sent = true; finish();}).catch(error => this.stop(errorOf(error)));
    });
  }
  private async identify(): Promise<void> {
    const challenge = new Uint8Array(4); globalThis.crypto.getRandomValues(challenge);
    const hello = await this.query(encodeEepromHandshake(challenge));
    if (hello.length < 7) throw new Error('Scyrox did not return its model identity.');
    const model = findScyroxModel(hello[4], hello[5]);
    if (!model) throw new Error(`Scyrox internal model ${hello[4]}/${hello[5]} is not implemented.`);
    const transport = [{connection: 'receiver', maxRate: 1000}, {connection: 'receiver', maxRate: 4000}, {connection: 'wired', maxRate: 1000}, {connection: 'wired', maxRate: 8000}, {connection: 'receiver', maxRate: 2000}, {connection: 'receiver', maxRate: 8000}][hello[6]];
    if (!transport || transport.connection !== this.match.connection) throw new Error('Scyrox transport does not match the USB endpoint.');
    const online = await this.query(encodeEepromSimple('online'));
    if (online.length < 4 || online[0] !== 1) throw new Error('Scyrox mouse is offline.');
    const key = `${hello[4]},${hello[5]},${hello[6]};${this.match.connection === 'receiver' ? Array.from(online.slice(1, 4)) : 'wired'}`;
    if (this.identity && this.identity !== key) throw new Error('Scyrox model, receiver pairing, or transport changed. Reconnect.');
    this.identity = key; this.model = model; this.mid = hello[5]; this.maxRate = transport.maxRate;
  }
  private async profile(): Promise<number | null> {const raw = await this.query(encodeEepromSimple('profile')); return raw.length ? raw[0] : null;}
  private async readRange(address: number, length: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(length);
    for (let offset = 0; offset < length; offset += 10) bytes.set(await this.query(encodeEepromRead(address + offset, Math.min(10, length - offset))), offset);
    return bytes;
  }
  private async readPass(includeMacros=true): Promise<ScyroxSnapshot> {
    await this.identify(); const profile = await this.profile(); const config = await this.readRange(0, 256);
    const extended = this.model!.sensor === '3955' ? await this.readRange(A.dpi3955, 48) : new Uint8Array();
    const shortcuts = await this.readRange(256, 192), macros:Uint8Array[]=[];
    for(let index=0;includeMacros&&index<6;index++){
      const address=768+index*384,header=await this.readRange(address,32),count=header[31];
      if(count>0&&count<=70){const raw=new Uint8Array(33+count*5);raw.set(header);raw.set(await this.readRange(address+32,1+count*5),32);macros.push(raw);}
      else macros.push(header);
    }
    if (await this.profile() !== profile) throw new Error('Scyrox profile changed during the read.'); await this.identify();
    const snapshot = readScyroxSnapshot(config, extended, profile, this.model!, shortcuts, macros);
    // The vendor clamps here rather than rejecting: V2() does
    // `reportRate > maxReportRate && (reportRate = maxReportRate)`. That substitution is not
    // copied, because it would state a rate the device is not at. The rate is withheld instead.
    if (snapshot.rate !== null && snapshot.rate > this.maxRate) {
      snapshot.issues.push({field: 'polling-rate', raw: [config[0], config[1]],
        reason: `stored rate ${snapshot.rate} Hz is above the ${this.maxRate} Hz this transport reported; the raw code is preserved and no rate is assumed`});
      snapshot.rate = null;
    }
    return snapshot;
  }
  private async readInformation() {
    const firmware = await this.query(encodeEepromSimple('firmware'));
    const battery = decodeScyroxBattery(await this.query(encodeEepromSimple('battery')));
    const firmwareAfter = firmware.length >= 2 ? await this.query(encodeEepromSimple('firmware')) : undefined;
    const version = firmwareAfter && equal(firmware, firmwareAfter) ? decodeScyroxFirmware(firmwareAfter) : undefined;
    const issues: NonNullable<DeviceRuntimeState['featureIssues']> = [];
    if (battery.batteryPercent === undefined || battery.charging === undefined) issues.push({feature: 'power', message: 'Scyrox battery or charge information is unavailable.'});
    if (version === undefined) issues.push({feature: 'sensor', kind: 'limitation', message: 'Scyrox firmware information is unavailable or unstable.', label: {zh: '固件版本未能确认；设置仍通过独立回读验证。', en: 'Firmware version unavailable; settings are verified separately.'}});
    return {values: {...battery, ...(version === undefined ? {} : {firmware: version})}, issues};
  }
  private async readSnapshot(includeInformation = false): Promise<ScyroxSnapshot> {
    const first = await this.readPass();
    const information = includeInformation ? await this.readInformation() : undefined;
    const second = await this.readPass();
    if (scyroxSnapshotKey(first) !== scyroxSnapshotKey(second)) throw new Error('Scyrox settings changed while being read.');
    if (information) {this.information = information.values; this.informationIssues = information.issues;}
    return second;
  }
  private rates(): number[] {return [125, 250, 500, 1000, 2000, 4000, 8000].filter(value => value <= this.maxRate);}
  private publish(snapshot: ScyroxSnapshot): DeviceRuntimeState {
    this.check(); const model = this.model!, scalar = (address: number) => scyroxScalar(snapshot, address), stages = snapshot.stages;
    const lod = scyroxLod(model), lodValue = lod.find(([, code]) => code === scalar(A.lod))?.[0];
    const debounce = scalar(A.debounce), motion = scalar(A.motion), angle = scalar(A.angle), sleep = scalar(A.sleep), groups: DeviceSettingGroup[] = [];
    const booleanGroup = (id: string, zh: string, en: string, address: number, available = true) => {
      const current = scalar(address); if (available && current !== undefined && [0, 1].includes(current)) groups.push({id, label: {zh, en}, section: 'performance', fields: [{key: 'enabled', label: {zh: '启用', en: 'Enabled'}, kind: 'boolean', current, options: [0, 1]}]});
    };
    booleanGroup('rippleControl', '波纹修正', 'Ripple control', A.ripple);
    booleanGroup('competitiveMode', '竞技模式', 'Competitive mode', A.competitive);
    booleanGroup('scanning20k', '20K 扫描', '20K scanning', A.scanning20k, scalar(A.competitive) === 1);
    const sensorMode = scalar(A.sensorMode);
    if (this.match.connection === 'receiver' && snapshot.rate !== null && snapshot.rate < 2000 && scalar(A.fps20k) === 0 && sensorMode !== undefined && [0, 1].includes(sensorMode)) groups.push({id: 'sensorMode', label: {zh: '传感器模式', en: 'Sensor mode'}, section: 'performance', fields: [{key: 'mode', label: {zh: '模式', en: 'Mode'}, kind: 'number', current: sensorMode, options: [0, 1], optionLabels: {0: {zh: '普通', en: 'LP'}, 1: {zh: '高性能', en: 'HP'}}}]});
    const tuning = scyroxAngleTune(snapshot), counts = scyroxStageCountOptions(snapshot, model);
    if (tuning) groups.push({id: 'angleTune', label: {zh: '角度调整', en: 'Angle adjustment'}, section: 'performance',
      description: tuning.enabled ? {zh: '调整当前已启用的角度，保存后独立回读确认。', en: 'Adjust the enabled angle and verify it with independent readback.'} :
        {zh: '显示已存储角度。保存一个不同的角度会先启用角度调整，再保存新值。', en: 'Shows the stored angle. Saving a different angle enables adjustment before storing the new value.'},
      fields: [{key: 'degrees', label: {zh: '角度（°）', en: 'Angle (°)'}, kind: 'number', current: tuning.degrees, min: -30, max: 30, step: 1, options: Array.from({length: 61}, (_, index) => index - 30)}]});
    if (snapshot.stagesUsable && counts.includes(snapshot.count)) groups.push({id: 'stageCount', label: {zh: '启用的 DPI 档数', en: 'Enabled DPI stages'}, section: 'performance',
      description: {zh: '只启用已读取且有效的存储档位。减少档数前，请先选择要保留的活动档位；其他档位内容保持不变。', en: 'Enable only valid stored stages. Select a retained active stage before reducing the count; other stored values stay unchanged.'},
      fields: [{key: 'count', label: {zh: '档数', en: 'Stage count'}, kind: 'number', current: snapshot.count, min: 1, max: 5, step: 1, options: counts}]});
    for (let stage = 1; stage <= 5; stage++) {
      const color = scyroxDpiColor(snapshot, stage);
      if (color) groups.push({id: `dpiColor:${stage}`, label: {zh: `DPI 档位 ${stage} 颜色`, en: `DPI stage ${stage} color`}, section: 'lighting', color: {r: 'r', g: 'g', b: 'b'},
        description: {zh: '修改已保存的档位颜色，不启用档位或切换灯效。', en: 'Save the stage color without enabling a stage or changing the lighting mode.'},
        fields: (['r', 'g', 'b'] as const).map(key => ({key, label: {zh: key.toUpperCase(), en: key.toUpperCase()}, kind: 'number', current: color[key], min: 0, max: 255, step: 1}))});
    }
    const effect = scyroxDpiEffect(snapshot);
    if (effect.mode !== undefined) groups.push({id: 'dpiEffectMode', label: {zh: 'DPI 指示灯模式', en: 'DPI indicator mode'}, section: 'lighting',
      description: {zh: '关闭保留已存模式；启用时先保存模式，再开启指示灯。', en: 'Off retains the stored mode. Enabling stores the mode before turning on the indicator.'},
      fields: [{key: 'mode', label: {zh: '灯效模式', en: 'Effect mode'}, kind: 'number', current: effect.mode, options: [0, 1, 2], optionLabels: {0: {zh: '关闭', en: 'Off'}, 1: {zh: '常亮', en: 'Steady'}, 2: {zh: '呼吸', en: 'Breathing'}}}]});
    if (effect.brightness !== undefined) groups.push({id: 'dpiEffectBrightness', label: {zh: 'DPI 指示灯亮度', en: 'DPI indicator brightness'}, section: 'lighting',
      description: {zh: '修改存储亮度档位，不改变灯效或开启状态。', en: 'Edit the stored brightness level without changing the mode or enabling the light.'},
      fields: [{key: 'level', label: {zh: '亮度档位', en: 'Brightness level'}, kind: 'number', current: effect.brightness, options: Array.from({length: 10}, (_, index) => index + 1)}]});
    if (effect.speed !== undefined) groups.push({id: 'dpiEffectSpeed', label: {zh: 'DPI 指示灯速度', en: 'DPI indicator speed'}, section: 'lighting',
      description: {zh: '保存原厂滑块的速度档位，不改变灯效或开启状态。', en: 'Save a native slider speed level without changing the mode or enabling the light.'},
      fields: [{key: 'level', label: {zh: '速度档位', en: 'Speed level'}, kind: 'number', current: effect.speed, options: [1, 2, 3, 4, 5]}]});
    const values = model.sensor === '3955' ? scyroxDpiValues(model) : undefined;
    const readIssues: NonNullable<DeviceRuntimeState['featureIssues']> = snapshot.issues.map(issue => ({
      feature: issue.field === 'polling-rate' ? 'polling-rate' as const : 'dpi' as const, kind: 'limitation' as const,
      label: issue.field === 'polling-rate' ? {zh: '回报率暂不可读', en: 'Polling rate unreadable'} : {zh: 'DPI 档位暂不可读', en: 'DPI stages unreadable'},
      message: `Scyrox ${issue.field}${issue.stage === undefined ? '' : ` (stage ${issue.stage})`}: ${issue.reason}`}));
    const state: DeviceRuntimeState = {adapterId: this.match.adapterId, model: model.sensor === '3950' ? model.model : `${model.model} (MID ${this.mid})`, connection: this.match.connection,
      protocolVersion: `Scyrox EEPROM report 8 / PAW${model.sensor}`, settingsTarget: `CID 62 / MID ${this.mid} / ${snapshot.profile === null ? 'fixed profile' : `profile ${snapshot.profile}`}`, hardwareVerified: false,
      // Every write re-decodes the whole snapshot strictly, so one undecoded field stops all of them.
      writeMode: snapshot.issues.length ? 'read-only' : 'experimental-device',
      // Withheld whole rather than shortened: a partial list would read as if a later
      // stage's value belonged to an earlier stage number.
      ...(snapshot.stagesUsable ? {dpi: {current: stages[snapshot.active].x, min: model.sensor === '3950' ? 50 : 1, max: model.maxDpi, step: model.sensor === '3950' ? 50 : 1, axes: 'xy', editableStages: stages.map((_, i) => i + 1), ...(values ? {values} : {})},
      activeDpiStage: {current: snapshot.active + 1, options: stages.map((_, i) => i + 1)}} : {}),
      ...(snapshot.rate === null ? {} : {pollingRate: {current: snapshot.rate, options: this.rates()}}),
      ...(lodValue !== undefined ? {liftOffDistance: {current: lodValue, options: lod.map(([mm]) => mm)}} : {}),
      ...(debounce !== undefined && debounce <= model.maxDebounce ? {debounce: {current: debounce, min: 0, max: model.maxDebounce, step: 1}} : {}),
      ...(motion !== undefined && [0, 1].includes(motion) ? {motionSync: {current: motion === 1}} : {}),
      ...(angle !== undefined && [0, 1].includes(angle) ? {angleSnapping: {current: angle === 1}} : {}),
      ...(sleep !== undefined && sleep === scalar(A.performance) && SCYROX_SLEEP_CODES.includes(sleep) ? {sleepTimeout: {current: sleep / 6, min: 1 / 6, max: 30, step: 1 / 6, values: SCYROX_SLEEP_CODES.map(code => code / 6)}} : {}),
      ...(groups.length ? {settingGroups: groups} : {}), ...(readIssues.length || this.informationIssues.length ? {featureIssues: [...structuredClone(this.informationIssues), ...readIssues]} : {}),
      telemetry: {...this.information, ...(snapshot.stagesUsable ? {dpiX: stages[snapshot.active].x, dpiY: stages[snapshot.active].y, dpiStages: stages, activeStage: snapshot.active + 1} : {}), ...(snapshot.rate === null ? {} : {pollingRateHz: snapshot.rate}), ...(snapshot.profile === null ? {} : {activeProfile: snapshot.profile}), ...(sleep === undefined ? {} : {sleepTimeoutSeconds: sleep * 10})}};
    state.buttonActions={
      actions:[...SCYROX_BUTTON_ACTIONS.map(({id,label,category})=>({id,label:{...label},category})),...SCYROX_MEDIA_ACTIONS.map(({id,label,category})=>({id,label:{...label},category})),{id:'keyboard.combo',label:{zh:'键盘按键 / 组合键',en:'Keyboard key / shortcut'},category:'keyboard'},{id:'macro.binding',label:{zh:'宏',en:'Macro'},category:'macro'}],
      keyboard:{actionId:'keyboard.combo',usages:structuredClone([...SCYROX_KEYBOARD_USAGES]),modifierMask:15,modifierOptions:[...SCYROX_KEYBOARD_MODIFIERS]},
      macro:{actionId:'macro.binding',modes:['repeat','hold','toggle']},
      buttons:Array.from({length:6},(_,index)=>{
        const id=index+1,record=scyroxButtonRecord(snapshot.config,id)!,current=scyroxButtonCurrent(snapshot.config,snapshot.shortcuts,id);
        const options=record.valid?SCYROX_BUTTON_ACTIONS.filter(action=>scyroxButtonKeepsLeft(snapshot.config,id,action.type,action.value)).map(action=>action.id):[];
        if(record.valid&&scyroxButtonKeepsLeft(snapshot.config,id,5,0))options.push(...SCYROX_MEDIA_ACTIONS.map(row=>row.id),'keyboard.combo','macro.binding');
        const macro=scyroxMacroBinding(snapshot.config,id);
        return {id,...current,...(macro?{current:'macro.binding',macro}:{}),options,macroSlots:[id]};
      }),
    };
    state.macros=scyroxMacroCapabilities(snapshot.macros,snapshot.config);
    state.telemetry!.buttonAssignments=Array.from({length:6},(_,index)=>{const row=scyroxButtonRecord(snapshot.config,index+1)!;return {id:index+1,type:row.type,data:Array.from(row.raw.slice(1,3))};});
    this.snapshot = structuredClone(snapshot); this.state = structuredClone(state); this.refreshRequired = false;
    this.dispatchEvent(new CustomEvent('statechange', {detail: structuredClone(state)})); return structuredClone(state);
  }
  connect(): Promise<DeviceRuntimeState> {return this.enqueue(async () => {if (!this.owned) await this.open(); return this.publish(await this.readSnapshot(true));});}
  read(): Promise<DeviceRuntimeState> {return this.enqueue(async () => this.publish(await this.readSnapshot(true)));}
  private edit(kind: 'dpi' | 'stage' | 'rate' | 'lod' | 'debounce' | 'motion' | 'angle' | 'sleep' | 'rippleControl' | 'competitiveMode' | 'scanning20k' | 'sensorMode' | 'angleTune' | 'stageCount' | 'dpiColor' | 'dpiEffectMode' | 'dpiEffectBrightness' | 'dpiEffectSpeed', value: number, consent?: {confirm: true}, stage?: number): Promise<DeviceRuntimeState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Confirm the Scyrox setting change.'));
    if (!this.snapshot || !this.state || !this.model || this.refreshRequired) return Promise.reject(new Error('Refresh Scyrox settings before editing.'));
    const shown = scyroxSnapshotKey(this.snapshot), state = this.state, model = this.model;
    const group = state.settingGroups?.find(row => row.id === kind);
    const valid = kind === 'dpi' ? scyroxDpiValid(value, model) && (stage === undefined || state.dpi?.editableStages?.includes(stage)) :
      kind === 'stage' ? state.activeDpiStage?.options.includes(value) : kind === 'rate' ? state.pollingRate?.options.includes(value) :
      kind === 'lod' ? state.liftOffDistance?.options.includes(value) : kind === 'debounce' ? !!state.debounce && Number.isInteger(value) && value >= 0 && value <= model.maxDebounce :
      kind === 'motion' ? !!state.motionSync && [0, 1].includes(value) : kind === 'angle' ? !!state.angleSnapping && [0, 1].includes(value) :
      kind === 'sleep' ? state.sleepTimeout?.values?.includes(value) : kind === 'dpiColor' ? Number.isInteger(value) && value >= 0 && value <= 0xffffff && stage !== undefined && !!scyroxDpiColor(this.snapshot, stage) : group?.fields[0].options?.includes(value);
    if (!valid) return Promise.reject(new Error('Value is outside the displayed Scyrox control options.'));
    return this.enqueue(async () => {
      if (this.refreshRequired || !this.snapshot || scyroxSnapshotKey(this.snapshot) !== shown) throw new StaleSettings('Refresh Scyrox settings before applying this queued edit.');
      const before = await this.readSnapshot(); if (scyroxSnapshotKey(before) !== shown) throw new StaleSettings('Scyrox settings changed since they were displayed. Refresh before editing.');
      // A snapshot with an undecoded value cannot be preserved across a write.
      if (before.issues.length) throw new StaleSettings(`Scyrox is read-only because a field could not be decoded: ${before.issues.map(issue => issue.reason).join('; ')}`);
      let config: Uint8Array = before.config.slice();
      const extended = model.sensor === '3955' ? before.dpi.slice() : new Uint8Array();
      const writes: {address: number; data: Uint8Array}[] = [];
      if (kind === 'dpi') {
        const index = stage === undefined ? before.active : stage - 1, data = encodeScyroxDpi(value, value, model), wide = model.sensor === '3955', address = (wide ? A.dpi3955 : A.dpi) + index * data.length;
        if (wide) extended.set(data, index * data.length); else config.set(data, address);
        writes.push({address, data});
      } else if (kind === 'dpiColor') {
        const address = A.dpiColor + (stage! - 1) * 4, data = encodeScyroxDpiColor(value);
        config.set(data, address); writes.push({address, data});
      } else if (kind === 'dpiEffectMode') {
        const changes = value === 0 ? [[A.dpiEffectEnabled, 0]] : [[A.dpiEffectMode, value], [A.dpiEffectEnabled, 1]];
        for (const [address, code] of changes) {
          config = updateEepromScalar(config, address, code);
          writes.push({address, data: config.slice(address, address + 2)});
        }
      } else if (kind === 'angleTune') {
        const tuning = scyroxAngleTune(before);
        if (!tuning) throw new StaleSettings('The Scyrox angle records are unavailable. Refresh before editing.');
        if (!tuning.enabled) {
          config = updateEepromScalar(config, A.angleTuneState, 1);
          writes.push({address: A.angleTuneState, data: config.slice(A.angleTuneState, A.angleTuneState + 2)});
        }
        config = updateEepromScalar(config, A.angleTune, value < 0 ? value + 256 : value);
        writes.push({address: A.angleTune, data: config.slice(A.angleTune, A.angleTune + 2)});
      } else {
        const addresses = kind === 'sleep' ? [A.sleep, A.performance] : [({stage: A.active, stageCount: A.count, rate: A.rate, lod: A.lod, debounce: A.debounce, motion: A.motion, angle: A.angle, rippleControl: A.ripple, competitiveMode: A.competitive, scanning20k: A.scanning20k, sensorMode: A.sensorMode, dpiEffectBrightness: A.dpiEffectBrightness, dpiEffectSpeed: A.dpiEffectSpeed} as const)[kind]];
        const code = kind === 'sleep' ? Math.round(value * 6) : kind === 'stage' ? value - 1 : kind === 'rate' ? encodeEepromRate(value) : kind === 'lod' ? scyroxLod(model).find(([mm]) => mm === value)![1] : kind === 'dpiEffectBrightness' ? SCYROX_DPI_BRIGHTNESS_CODES[value - 1] : value;
        for (const address of addresses) {config = updateEepromScalar(config, address, code); writes.push({address, data: config.slice(address, address + 2)});}
      }
      const expected = decodeScyroxSnapshot(config, extended, before.profile, model, before.shortcuts, before.macros);
      if (scyroxSnapshotKey(expected) === shown) return this.publish(before);
      let intermediate = before;
      for (const {address, data} of writes) {
        const previous = address >= A.dpi3955 ? intermediate.dpi.slice(address - A.dpi3955, address - A.dpi3955 + data.length) : intermediate.config.slice(address, address + data.length);
        if (equal(previous, data)) continue;
        await this.bounded(() => this.device.sendReport(8, encodeScyroxWrite(address, data))); await this.delay();
        // An acknowledgement or echoed write never proves persistence.
        const readback = await this.query(encodeEepromRead(address, data.length)); if (!equal(readback, data)) throw new Error('Scyrox did not retain the requested setting.');
        const nextConfig = intermediate.config.slice(), nextExtended = model.sensor === '3955' ? intermediate.dpi.slice() : new Uint8Array();
        if (address >= A.dpi3955) nextExtended.set(data, address - A.dpi3955); else nextConfig.set(data, address);
        const expectedIntermediate = decodeScyroxSnapshot(nextConfig, nextExtended, before.profile, model, before.shortcuts, before.macros);
        intermediate = await this.readSnapshot(); if (scyroxSnapshotKey(intermediate) !== scyroxSnapshotKey(expectedIntermediate)) throw new Error('Scyrox readback changed another setting or profile.');
      }
      if (scyroxSnapshotKey(intermediate) !== scyroxSnapshotKey(expected)) throw new Error('Scyrox readback differs from the requested change.'); return this.publish(intermediate);
    });
  }
  setDpi(value: number, consent: {confirm: true}): Promise<DeviceRuntimeState> {return this.edit('dpi', value, consent);}
  setDpiStage(stage: number, value: number, consent: {confirm: true}): Promise<DeviceRuntimeState> {return this.edit('dpi', value, consent, stage);}
  setActiveDpiStage(stage: number, consent: {confirm: true}): Promise<DeviceRuntimeState> {return this.edit('stage', stage, consent);}
  setPollingRate(value: number, consent: {confirm: true}): Promise<DeviceRuntimeState> {return this.edit('rate', value, consent);}
  setLiftOffDistance(value: number, consent: {confirm: true}): Promise<DeviceRuntimeState> {return this.edit('lod', value, consent);}
  setDebounce(value: number, consent: {confirm: true}): Promise<DeviceRuntimeState> {return this.edit('debounce', value, consent);}
  setMotionSync(value: boolean, consent: {confirm: true}): Promise<DeviceRuntimeState> {return typeof value === 'boolean' ? this.edit('motion', Number(value), consent) : Promise.reject(new Error('Motion sync must be boolean.'));}
  setAngleSnapping(value: boolean, consent: {confirm: true}): Promise<DeviceRuntimeState> {return typeof value === 'boolean' ? this.edit('angle', Number(value), consent) : Promise.reject(new Error('Angle snapping must be boolean.'));}
  setSleepTimeout(value: number, consent: {confirm: true}): Promise<DeviceRuntimeState> {return this.edit('sleep', value, consent);}
  setSettingGroup(id: string, values: Record<string, number>, consent: {confirm: true}): Promise<DeviceRuntimeState> {
    if (/^dpiColor:[1-5]$/.test(id)) {
      if (!values || Object.getPrototypeOf(values) !== Object.prototype || Object.keys(values).length !== 3 || !['r', 'g', 'b'].every(key => Object.hasOwn(values, key) && Number.isInteger(values[key]) && values[key] >= 0 && values[key] <= 255)) return Promise.reject(new Error('Invalid Scyrox color fields.'));
      return this.edit('dpiColor', values.r * 65536 + values.g * 256 + values.b, consent, Number(id.slice(9)));
    }
    const key = id === 'sensorMode' || id === 'dpiEffectMode' ? 'mode' : id === 'dpiEffectBrightness' || id === 'dpiEffectSpeed' ? 'level' : id === 'angleTune' ? 'degrees' : id === 'stageCount' ? 'count' : 'enabled';
    if (!['rippleControl', 'competitiveMode', 'scanning20k', 'sensorMode', 'angleTune', 'stageCount', 'dpiEffectMode', 'dpiEffectBrightness', 'dpiEffectSpeed'].includes(id) || !values || Object.getPrototypeOf(values) !== Object.prototype || Object.keys(values).length !== 1 || !Object.hasOwn(values, key)) return Promise.reject(new Error('Invalid Scyrox setting group.'));
    return this.edit(id as 'rippleControl' | 'competitiveMode' | 'scanning20k' | 'sensorMode' | 'angleTune' | 'stageCount' | 'dpiEffectMode' | 'dpiEffectBrightness' | 'dpiEffectSpeed', values[key], consent);
  }
  private editButton(button:number,type:number,value:number,shortcut:Uint8Array|undefined,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm the Scyrox button change.'));
    if(!this.snapshot||!this.model||this.refreshRequired)return Promise.reject(new Error('Refresh Scyrox settings before editing.'));
    if(!scyroxButtonRecord(this.snapshot.config,button)?.valid)return Promise.reject(new Error('The Scyrox button record is not readable.'));
    if(!scyroxButtonKeepsLeft(this.snapshot.config,button,type,value))return Promise.reject(new Error('Keep at least one Scyrox left-click binding.'));
    const shown=scyroxSnapshotKey(this.snapshot),model=this.model,data=encodeScyroxButtonRecord(type,value),capturedShortcut=shortcut?.slice();
    return this.enqueue(async()=>{
      if(this.refreshRequired||!this.snapshot||scyroxSnapshotKey(this.snapshot)!==shown)throw new StaleSettings('Refresh Scyrox settings before applying this queued edit.');
      const before=await this.readSnapshot();if(scyroxSnapshotKey(before)!==shown)throw new StaleSettings('Scyrox settings changed since they were displayed. Refresh before editing.');
      // A snapshot with an undecoded value cannot be preserved across a write.
      if (before.issues.length) throw new StaleSettings(`Scyrox is read-only because a field could not be decoded: ${before.issues.map(issue => issue.reason).join('; ')}`);
      if(!scyroxButtonKeepsLeft(before.config,button,type,value))throw new StaleSettings('The Scyrox left-click binding changed. Refresh before editing.');
      const config=before.config.slice(),shortcuts=before.shortcuts.slice(),address=96+(button-1)*4;
      const writes:{address:number;data:Uint8Array;shortcutOffset?:number}[]=[];
      // Match the official order: write shortcut press/release events first,
      // then bind this physical button to its own shortcut slot.
      if(capturedShortcut){
        if(shortcuts.length!==192)throw new StaleSettings('Read the Scyrox shortcut storage before editing.');
        shortcuts.set(capturedShortcut,(button-1)*32);
        for(let offset=0;offset<capturedShortcut.length;offset+=10)writes.push({address:256+(button-1)*32+offset,data:capturedShortcut.slice(offset,offset+10),shortcutOffset:offset});
      }
      config.set(data,address);writes.push({address,data});
      const expected=decodeScyroxSnapshot(config,model.sensor==='3955'?before.dpi:new Uint8Array(),before.profile,model,shortcuts,before.macros);
      if(scyroxSnapshotKey(expected)===shown)return this.publish(before);
      let intermediate=before;
      for(const write of writes){
        const previous=write.shortcutOffset===undefined?intermediate.config.slice(write.address,write.address+write.data.length):intermediate.shortcuts.slice(write.address-256,write.address-256+write.data.length);
        if(equal(previous,write.data))continue;
        const packet=write.shortcutOffset===undefined?encodeScyroxWrite(write.address,write.data):encodeScyroxShortcutWrite(button,write.shortcutOffset,write.data);
        await this.bounded(()=>this.device.sendReport(8,packet));await this.delay();
        const retained=await this.query(encodeEepromRead(write.address,write.data.length));if(!equal(retained,write.data))throw new Error('Scyrox did not retain the requested button setting.');
        const nextConfig=intermediate.config.slice(),nextShortcuts=intermediate.shortcuts.slice();
        if(write.shortcutOffset===undefined)nextConfig.set(write.data,write.address);else nextShortcuts.set(write.data,write.address-256);
        const expectedIntermediate=decodeScyroxSnapshot(nextConfig,model.sensor==='3955'?before.dpi:new Uint8Array(),before.profile,model,nextShortcuts,before.macros);
        intermediate=await this.readSnapshot();if(scyroxSnapshotKey(intermediate)!==scyroxSnapshotKey(expectedIntermediate))throw new Error('Scyrox button readback changed another setting or profile.');
      }
      if(scyroxSnapshotKey(intermediate)!==scyroxSnapshotKey(expected))throw new Error('Scyrox button readback differs from the requested change.');return this.publish(intermediate);
    });
  }
  setButtonAction(button:number,actionId:string,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    const action=SCYROX_BUTTON_ACTIONS.find(row=>row.id===actionId);if(action)return this.editButton(button,action.type,action.value,undefined,consent);
    const media=SCYROX_MEDIA_ACTIONS.find(row=>row.id===actionId);if(media)return this.editButton(button,5,0,encodeScyroxMedia(media.usage),consent);
    return Promise.reject(new Error('Unsupported Scyrox button action.'));
  }
  setKeyboardBinding(button:number,binding:DeviceKeyboardBinding,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(!validScyroxKeyboard(binding))return Promise.reject(new Error('Unsupported Scyrox keyboard binding.'));
    return this.editButton(button,5,0,encodeScyroxKeyboard(binding),consent);
  }
  private editMacro(command:HardwareCommand,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm the Scyrox macro change.'));
    if(!this.snapshot||!this.state||!this.model||this.refreshRequired)return Promise.reject(new Error('Refresh Scyrox settings before editing.'));
    if(!canApplyHardwareCommand(this.state,command))return Promise.reject(new Error('This Scyrox macro edit is outside the displayed supported values.'));
    const shown=scyroxSnapshotKey(this.snapshot),model=this.model;command=structuredClone(command);
    return this.enqueue(async()=>{
      if(this.refreshRequired||!this.snapshot||scyroxSnapshotKey(this.snapshot)!==shown)throw new StaleSettings('Refresh Scyrox settings before applying this queued edit.');
      const before=await this.readSnapshot();if(scyroxSnapshotKey(before)!==shown)throw new StaleSettings('Scyrox settings changed since they were displayed. Refresh before editing.');
      // A snapshot with an undecoded value cannot be preserved across a write.
      if (before.issues.length) throw new StaleSettings(`Scyrox is read-only because a field could not be decoded: ${before.issues.map(issue => issue.reason).join('; ')}`);
      const expected=structuredClone(before);
      let verifyMacroTarget:(()=>Promise<Uint8Array>)|undefined;
      const editingMacro=command.kind==='macro'||command.kind==='deleteMacro';
      // A single identity/profile-bracketed non-macro pass guards each chunk.
      // Full macro storage is compared at the initial and final boundaries.
      const guard=async()=>{
        const current=editingMacro?await this.readPass(false):await this.readSnapshot();
        if(current.profile!==expected.profile||!equal(current.config,expected.config)||!equal(current.dpi,expected.dpi)||!equal(current.shortcuts,expected.shortcuts)||(!editingMacro&&scyroxSnapshotKey(current)!==scyroxSnapshotKey(expected)))throw Error('Scyrox changed during the macro edit. Reconnect and inspect the settings.');
      };
      const write=async(address:number,data:Uint8Array,previous:Uint8Array,frame:Uint8Array<ArrayBuffer>,accept:()=>void)=>{
        if(equal(data,previous))return;
        await guard();
        if(!equal(await this.readRange(address,previous.length),previous))throw Error('The Scyrox target record changed before the write.');
        await this.bounded(()=>this.device.sendReport(8,frame));await this.delay();
        if(!equal(await this.readRange(address,data.length),data))throw Error('Scyrox did not retain the macro edit. It may be partial; reconnect and inspect the settings.');
        accept();
        if(editingMacro)await guard();
      };
      const button=async(id:number,data:Uint8Array)=>{
        const address=96+(id-1)*4;
        if(!scyroxButtonKeepsLeft(expected.config,id,data[0],data[1]*256+data[2]))throw Error('Keep at least one Scyrox left-click binding.');
        await write(address,data,expected.config.slice(address,address+4),encodeScyroxWrite(address,data),()=>expected.config.set(data,address));
      };
      if(command.kind==='macroBinding')await button(command.button,encodeScyroxMacroBinding(command.button,command.binding));
      else if(command.kind==='macro'||command.kind==='deleteMacro'){
        const slot=command.slot,index=slot-1,address=768+index*384,live=await this.readRange(address,384);
        if(!equal(scyroxMacroSnapshot(live),expected.macros[index]))throw Error('The Scyrox stored macro changed before the edit.');
        const target=live.slice(),savedBindings:{id:number;raw:Uint8Array}[]=[];
        verifyMacroTarget=async()=>{
          const actual=await this.readRange(address,384);
          if(!equal(actual,target))throw Error('The complete Scyrox macro slot differs from the planned result. Reconnect and inspect the settings.');
          return actual;
        };
        if(command.kind==='macro'){
          const requested=encodeScyroxMacroEvents(command.events);
          // An unchanged event stream needs no binding or storage writes.
          if(equal(live.slice(31,31+requested.length),requested)){
            const unchanged=await this.readSnapshot();
            if(scyroxSnapshotKey(unchanged)!==shown)throw new StaleSettings('Scyrox settings changed during the unchanged macro check.');
            await verifyMacroTarget();await guard();
            return this.publish(unchanged);
          }
        }
        for(let id=1;id<=6;id++)if(scyroxMacroBinding(expected.config,id)?.slot===slot)savedBindings.push({id,raw:expected.config.slice(96+(id-1)*4,100+(id-1)*4)});
        // No active button can execute partially replaced event storage.
        for(const binding of savedBindings)await button(binding.id,encodeScyroxButtonRecord(0,0));
        if(command.kind==='macro'){
          const data=encodeScyroxMacroEvents(command.events);if(!data[0])throw Error('Save at least one Scyrox macro action.');
          if(target[0]<1||target[0]>30){const name=new TextEncoder().encode(`Macro ${slot}`);target.fill(255,0,31);target[0]=name.length;target.set(name,1);}
          target.set(data,31);
        }else target.fill(0);
        const chunks:{offset:number;data:Uint8Array}[]=[];
        for(let offset=0;offset<31;offset+=10)chunks.push({offset,data:target.slice(offset,Math.min(31,offset+10))});
        const end=command.kind==='macro'?33+target[31]*5:384;
        for(let offset=32;offset<end;offset+=10)chunks.push({offset,data:target.slice(offset,Math.min(end,offset+10))});
        // Publish the native count after its records and checksum are retained.
        chunks.push({offset:31,data:target.slice(31,32)});
        for(const {offset,data} of chunks)await write(address+offset,data,live.slice(offset,offset+data.length),encodeScyroxMacroWrite(slot,offset,data),()=>{live.set(data,offset);expected.macros[index]=scyroxMacroSnapshot(live);});
        if(command.kind==='macro'){
          if(JSON.stringify(decodeScyroxMacro(expected.macros[index]))!==JSON.stringify(command.events))throw Error('Scyrox macro readback has different actions or timing.');
          if(savedBindings.length&&scyroxSnapshotKey(await this.readSnapshot())!==scyroxSnapshotKey(expected))throw Error('Scyrox changed before restoring macro references.');
          for(const binding of savedBindings){await verifyMacroTarget();await button(binding.id,binding.raw);}
        }
      }else throw Error('Unsupported Scyrox macro edit.');
      const after=await this.readSnapshot();if(scyroxSnapshotKey(after)!==scyroxSnapshotKey(expected))throw Error('Scyrox macro readback changed another setting or profile.');
      if(verifyMacroTarget){await verifyMacroTarget();await guard();}
      // Decode again with the captured model before publishing the completed edit.
      return this.publish(decodeScyroxSnapshot(after.config,model.sensor==='3955'?after.dpi:new Uint8Array(),after.profile,model,after.shortcuts,after.macros));
    });
  }
  setMacro(slot:number,events:DeviceMacroEvent[],consent:{confirm:true}):Promise<DeviceRuntimeState>{return this.editMacro({kind:'macro',slot,events},consent);}
  deleteMacro(slot:number,consent:{confirm:true}):Promise<DeviceRuntimeState>{return this.editMacro({kind:'deleteMacro',slot},consent);}
  setMacroBinding(button:number,binding:DeviceMacroBinding,consent:{confirm:true}):Promise<DeviceRuntimeState>{return this.editMacro({kind:'macroBinding',button,binding},consent);}
  cancel(): void {this.stop(new Error('Scyrox session cancelled.'));}
  async disconnect(): Promise<void> {this.stop(new Error('Scyrox session closed.')); await this.close();}
}
export function createScyroxSession(device: HidDevice, options: ScyroxSessionOptions = {}): MouseSession {
  const match = matchScyroxAdapter(device); if (!match) throw new Error('This is not a confirmed Scyrox configuration endpoint.');
  return new ScyroxSession(device as OutputDevice, match, options);
}
