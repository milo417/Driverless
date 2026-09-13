import { createHidCloser } from './hid-close';
import { FINALMOUSE_DEVICES } from './adapter-metadata';
import type { HidApi, HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceSettingGroup } from './settings-types';
import { decodeFinalmouseValue, decodeFinalmouseColor, decodeFinalmouseClickModes, decodeFinalmouseActuation, decodeFinalmouseMsp, decodeFinalmouseFirmware, encodeFinalmouseRead, encodeFinalmouseWrite, encodeFinalmouseColorWrite, encodeFinalmouseClickModesWrite, encodeFinalmouseActuationWrite, finalmouseActuationMmToUm, finalmouseActuationUmToMm, FINALMOUSE_DPI_LIMITS, FINALMOUSE_BASE_RATES, FINALMOUSE_BHOP_MODES, FINALMOUSE_BHOP_WINDOWS_MS, FINALMOUSE_ULX_LED_MODES, FINALMOUSE_SLX_LED_MODES, finalmouseCommand, finalmouseFirmwareSupportsBhop, type FinalmouseFamily, type FinalmouseRead, type FinalmouseSetting, type FinalmouseFirmware, type FinalmouseColor, type FinalmouseClickModes, type FinalmouseActuation, type FinalmouseMsp } from './finalmouse-codec';

export interface FinalmouseAdapterMatch {
  adapterId:'finalmouse-xpanel-config'; model:string; vendorId:number; productId:number;
  connection:'wired' | 'receiver'; family:FinalmouseFamily; outputReportId:number; inputReportId:number;
  hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}
export interface FinalmouseDeviceState {
  adapterId:'finalmouse-xpanel-config'; model:string; protocolVersion:string;
  connection:'wired' | 'receiver'; hardwareVerified:false; identityVerified:false;
  writeMode:'experimental-device'; evidenceLevel:'source-reviewed-synthetic-tested';
  dpi:{current:number; min:number; max:number; step:number};
  pollingRate:{current:number; options:number[]};
  liftOffDistance?:{current:number; options:number[]};
  motionSync?:{current:boolean};
  settingGroups?:DeviceSettingGroup[];
  telemetry:{dpiX:number; dpiY:number; pollingRateHz:number; firmware?:string};
}
export interface FinalmouseSessionOptions { hidApi?:HidApi; timeoutMs?:number; confirmRead?:boolean }
export class FinalmouseReadbackError extends Error {
  readonly code = 'FINALMOUSE_READBACK_MISMATCH';
  constructor(readonly setting:FinalmouseRead, readonly expected:unknown, readonly observed:unknown) {
    super(`Finalmouse setting readback mismatch. Setting: ${setting}; expected: ${JSON.stringify(expected)}; observed: ${JSON.stringify(observed)}.`);
    this.name = 'FinalmouseReadbackError';
  }
}
export interface FinalmouseSession extends EventTarget {
  connect():Promise<FinalmouseDeviceState>; read():Promise<FinalmouseDeviceState>;
  setDpi(value:number, consent?:{confirm:true}):Promise<FinalmouseDeviceState>;
  setPollingRate(value:number, consent?:{confirm:true}):Promise<FinalmouseDeviceState>;
  setLiftOffDistance(value:number, consent?:{confirm:true}):Promise<FinalmouseDeviceState>;
  setMotionSync(value:boolean, consent?:{confirm:true}):Promise<FinalmouseDeviceState>;
  setSettingGroup(id:string, values:Record<string,number>, consent?:{confirm:true}):Promise<FinalmouseDeviceState>;
  cancel():void; disconnect():Promise<void>;
}
interface OutputDevice extends HidDevice, EventTarget {
  opened:boolean; open():Promise<void>; close():Promise<void>;
  sendReport(id:number, data:BufferSource):Promise<void>;
}
interface Pending {
  operation:FinalmouseRead; optional:boolean; resolve(value:number|FinalmouseColor|FinalmouseClickModes|FinalmouseActuation|FinalmouseMsp|FinalmouseFirmware):void; reject(error:Error):void;
  timer:ReturnType<typeof setTimeout>;
}
type NumericAdvancedRead = Exclude<FinalmouseSetting, 'dpi'|'polling-rate'>;
type AdvancedRead = Exclude<FinalmouseRead,'dpi'|'polling-rate'|'mouse-firmware'>;
type Snapshot = {dpi:number; 'polling-rate':number; 'mouse-firmware'?:FinalmouseFirmware; 'indicator-color'?:FinalmouseColor; 'click-mode'?:FinalmouseClickModes; 'tmr-actuation'?:FinalmouseActuation; 'tmr-msp'?:FinalmouseMsp} & Partial<Record<NumericAdvancedRead,number>>;
const sameColor = (a:FinalmouseColor|undefined, b:FinalmouseColor|undefined) => a?.r === b?.r && a?.g === b?.g && a?.b === b?.b;
const sameModes = (a:FinalmouseClickModes|undefined,b:FinalmouseClickModes|undefined) => a?.left===b?.left&&a?.right===b?.right;
const sameActuation = (a:FinalmouseActuation|undefined,b:FinalmouseActuation|undefined) => a?.leftUm===b?.leftUm&&a?.rightUm===b?.rightUm&&a?.leftHysteresisUm===b?.leftHysteresisUm&&a?.rightHysteresisUm===b?.rightHysteresisUm;
const sameMsp = (a:FinalmouseMsp|undefined,b:FinalmouseMsp|undefined) => a?.leftUm===b?.leftUm&&a?.rightUm===b?.rightUm;
const sameSnapshot = (a:Snapshot, b:Snapshot) => (['dpi','polling-rate','lift-off-distance','motion-sync','bhop-mode','bhop-passthrough','indicator-mode'] as const).every(key => a[key] === b[key])
  && sameColor(a['indicator-color'], b['indicator-color']) && sameModes(a['click-mode'],b['click-mode']) && sameActuation(a['tmr-actuation'],b['tmr-actuation']) && sameMsp(a['tmr-msp'],b['tmr-msp'])
  && JSON.stringify(a['mouse-firmware']?.raw) === JSON.stringify(b['mouse-firmware']?.raw);

const SOURCE = 'https://xpanel.finalmouse.com/_app/immutable/chunks/';

const OWNERS = new WeakMap<object, symbol>();

function reportBytes(report:HidReport):number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchFinalmouseAdapter(device:HidDevice):FinalmouseAdapterMatch | null {
  if (!device || device.vendorId !== 0x361d || !Number.isInteger(device.productId) || !Array.isArray(device.collections)) return null;
  const model = FINALMOUSE_DEVICES[device.productId];
  if (!model) return null;
  const outputReportId = model[2] === 'slx' ? 1 : 4;
  const inputReportId = model[2] === 'slx' ? 2 : 5;
  const pending:{collection:HidCollection; depth:number; protectedParent:boolean}[] = device.collections.map(collection => ({collection, depth:0, protectedParent:collection?.usagePage < 0xff00}));
  let visited = 0; let matches = 0; let inputs = 0; let outputs = 0;
  while (pending.length) {
    const {collection, depth, protectedParent} = pending.shift()!;
    if (++visited > 64 || depth > 8 || !collection || !Array.isArray(collection.inputReports) || !Array.isArray(collection.outputReports) || !Array.isArray(collection.children)) return null;
    if (!Number.isInteger(collection.usagePage) || collection.usagePage < 0 || collection.usagePage > 65535 || !Number.isInteger(collection.usage) || collection.usage < 0 || collection.usage > 65535) return null;
    const inReports = collection.inputReports.filter(report => report?.reportId === inputReportId);
    const outReports = collection.outputReports.filter(report => report?.reportId === outputReportId);
    inputs += inReports.length; outputs += outReports.length;
    const vendor = model[2] === 'slx' ? collection.usagePage === 0xff00 : collection.usagePage >= 0xff00;
    if (!protectedParent && vendor && inReports.length === 1 && outReports.length === 1 && reportBytes(inReports[0]) === 63 && reportBytes(outReports[0]) === 63) matches++;
    pending.push(...collection.children.map(child => ({collection:child, depth:depth + 1, protectedParent:protectedParent || collection.usagePage < 0xff00})));
  }
  if (matches !== 1 || inputs !== 1 || outputs !== 1) return null;
  return {adapterId:'finalmouse-xpanel-config', model:model[0], connection:model[1], family:model[2], vendorId:device.vendorId, productId:device.productId,
    outputReportId, inputReportId, hardwareVerified:false, writeMode:'experimental-device', evidence:[`${SOURCE}ZBMmZATE.js`, `${SOURCE}B8wiu7R1.js`, `${SOURCE}Do-R1UTi.js`]};
}

class Session extends EventTarget implements FinalmouseSession {
  private readonly token = Symbol('finalmouse-session');
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private readonly aborter = new AbortController();
  private readonly consent:boolean;
  private tail:Promise<unknown> = Promise.resolve();
  private opening?:Promise<void>;
  private owned = false;
  private state?:FinalmouseDeviceState;
  private snapshot?:Snapshot;
  private readonly advanced = new Map<AdvancedRead, boolean>();
  private firmwareEstablished?:boolean;
  private eightKhzObserved = false;
  private failure?:Error;
  private readonly closeDevice:()=>Promise<void>;
  private pending?:Pending;

  constructor(private readonly device:OutputDevice, private readonly match:FinalmouseAdapterMatch, options:FinalmouseSessionOptions) {
    super(); this.consent = options.confirmRead === true; this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Finalmouse timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?:HidApi}).hid);
    this.closeDevice = createHidCloser({device:this.device, ownsDevice:() => this.owned && OWNERS.get(this.device) === this.token, opening:() => this.opening, release:() => { if (OWNERS.get(this.device) === this.token) OWNERS.delete(this.device); this.owned = false; }, timeoutMs:this.timeout, label:'Finalmouse'});
    this.device.addEventListener('inputreport', this.onInput);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }

  private onUnplug = (event:Event):void => {
    if ((event as Event & {device:HidDevice}).device === this.device) this.end(new Error('Finalmouse device disconnected.'));
  };

  private onInput = (event:Event):void => {
    const input = event as Event & {device:HidDevice; reportId:number; data:DataView};
    const pending = this.pending;
    if (!pending || input.device !== this.device || input.reportId !== this.match.inputReportId || !(input.data instanceof DataView)) return;
    if (input.data.byteLength >= 2 && (input.data.getUint8(1) & 0x7f) !== finalmouseCommand(this.match.family, pending.operation)) return;
    try { pending.resolve(pending.operation === 'mouse-firmware' ? decodeFinalmouseFirmware(input.data, this.match.family)
      : pending.operation === 'indicator-color' ? decodeFinalmouseColor(input.data, this.match.family)
      : pending.operation === 'click-mode' ? decodeFinalmouseClickModes(input.data,this.match.family)
      : pending.operation === 'tmr-actuation' ? decodeFinalmouseActuation(input.data,this.match.family)
      : pending.operation === 'tmr-msp' ? decodeFinalmouseMsp(input.data,this.match.family)
      : decodeFinalmouseValue(input.data, this.match.family, pending.operation)); }
    catch (error) {
      // An optional, first-use query may be absent or use an unreviewed firmware
      // response shape. Ignore it until the bounded probe expires; core reads
      // and subsequent reads of established capabilities remain strict.
      if (!pending.optional) this.end(error instanceof Error ? error : new Error(String(error)));
    }
  };

  private check():void {
    if (this.failure) throw this.failure;
    if (!this.consent) throw new Error('Explicit confirmation is required for experimental Finalmouse reads.');
    const match = matchFinalmouseAdapter(this.device);
    if (!match || match.productId !== this.match.productId || match.family !== this.match.family) throw new Error('Finalmouse HID identity changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('Finalmouse session ownership changed.');
  }

  private end(error:Error):void {
    if (this.failure) return;
    this.failure = error; this.state = undefined; this.snapshot = undefined; this.aborter.abort();
    const pending = this.pending; this.pending = undefined;
    if (pending) { clearTimeout(pending.timer); pending.reject(error); }
    this.device.removeEventListener('inputreport', this.onInput);
    this.hidApi?.removeEventListener('disconnect', this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect', {detail:error}));
    void this.close().catch(() => undefined);
  }

  private close():Promise<void> { return this.closeDevice(); }

  private async open():Promise<void> {
    if (this.device.opened || OWNERS.has(this.device)) throw new Error('Finalmouse device is already open or opening in another session.');
    OWNERS.set(this.device, this.token); this.owned = true;
    let timer:ReturnType<typeof setTimeout> | undefined;
    let onAbort:()=>void = () => undefined;
    try {
      await Promise.race([Promise.resolve().then(() => { this.check(); this.opening = this.device.open(); return this.opening; }), new Promise<never>((_, reject) => {
        onAbort = () => reject(this.failure ?? new Error('Finalmouse session cancelled.'));
        this.aborter.signal.addEventListener('abort', onAbort, {once:true});
        timer = setTimeout(() => { const error = new Error('Finalmouse open timed out.'); this.end(error); reject(error); }, this.timeout);
      })]);
    } finally { clearTimeout(timer); this.aborter.signal.removeEventListener('abort', onAbort); }
    this.check();
  }

  private query(operation:'mouse-firmware', optional?:boolean):Promise<FinalmouseFirmware|undefined>;
  private query(operation:'indicator-color', optional?:false):Promise<FinalmouseColor>;
  private query(operation:'indicator-color', optional:true):Promise<FinalmouseColor|undefined>;
  private query(operation:'click-mode', optional?:false):Promise<FinalmouseClickModes>;
  private query(operation:'click-mode', optional:true):Promise<FinalmouseClickModes|undefined>;
  private query(operation:'tmr-actuation', optional?:false):Promise<FinalmouseActuation>;
  private query(operation:'tmr-actuation', optional:true):Promise<FinalmouseActuation|undefined>;
  private query(operation:'tmr-msp', optional?:false):Promise<FinalmouseMsp>;
  private query(operation:'tmr-msp', optional:true):Promise<FinalmouseMsp|undefined>;
  private query(operation:FinalmouseSetting, optional?:false):Promise<number>;
  private query(operation:NumericAdvancedRead, optional:true):Promise<number|undefined>;
  private query(operation:FinalmouseRead, optional=false):Promise<number|FinalmouseColor|FinalmouseClickModes|FinalmouseActuation|FinalmouseMsp|FinalmouseFirmware|undefined> {
    this.check();
    if (!this.device.opened || this.pending) throw new Error('Finalmouse connection is not ready.');
    return new Promise((resolve, reject) => {
      let sent = false; let reply:number | FinalmouseColor | FinalmouseClickModes | FinalmouseActuation | FinalmouseMsp | FinalmouseFirmware | undefined;
      const timer = setTimeout(() => {
        if (optional && sent && !this.failure) {this.pending = undefined; resolve(undefined);}
        else this.end(new Error('Finalmouse communication timed out. Reconnect before trying again.'));
      }, this.timeout);
      const finish = () => {
        if (!sent || reply === undefined || this.failure) return;
        clearTimeout(timer); this.pending = undefined; resolve(reply);
      };
      this.pending = {operation, optional, timer, reject, resolve:value => { reply ??= value; finish(); }};
      Promise.resolve().then(() => { this.check(); return this.device.sendReport(this.match.outputReportId, encodeFinalmouseRead(this.match.family, operation)); })
        .then(() => { sent = true; finish(); })
        .catch(error => this.end(error instanceof Error ? error : new Error(String(error))));
    });
  }

  private write(operation:FinalmouseSetting, value:number):Promise<void> { return this.writeFrame(encodeFinalmouseWrite(operation,value)); }
  private writeColor(color:FinalmouseColor):Promise<void> { return this.writeFrame(encodeFinalmouseColorWrite(color)); }
  private writeClickModes(modes:FinalmouseClickModes):Promise<void> { return this.writeFrame(encodeFinalmouseClickModesWrite(modes)); }
  private writeActuation(values:Pick<FinalmouseActuation,'leftUm'|'rightUm'>):Promise<void> { return this.writeFrame(encodeFinalmouseActuationWrite(values)); }
  private async writeFrame(frame:Uint8Array<ArrayBuffer>):Promise<void> {
    this.check();
    if (!this.device.opened || this.pending) throw new Error('Finalmouse connection is not ready.');
    let timer:ReturnType<typeof setTimeout> | undefined;
    let abort:()=>void = () => undefined;
    try {
      await Promise.race([Promise.resolve().then(() => {
        this.check(); return this.device.sendReport(this.match.outputReportId, frame);
      }), new Promise<never>((_, reject) => {
        abort = () => reject(this.failure ?? new Error('Finalmouse session cancelled.'));
        this.aborter.signal.addEventListener('abort', abort, {once:true});
        timer = setTimeout(() => { const error = new Error('Finalmouse write timed out.'); this.end(error); reject(error); }, this.timeout);
      })]);
    } finally { clearTimeout(timer); this.aborter.signal.removeEventListener('abort', abort); }
    this.check();
    // No SET acknowledgement contract exists in XPanel. Drain notifications while
    // no query is pending; this guard alone does not establish that radio settings
    // have settled. verifyReadback follows it with bounded independent GETs.
    await this.wait(30);
  }

  private async wait(milliseconds:number):Promise<void> {
    this.check();
    await new Promise<void>((resolve, reject) => {
      const aborted = () => {clearTimeout(guard); reject(this.failure ?? new Error('Finalmouse session cancelled.'));};
      const guard = setTimeout(() => {this.aborter.signal.removeEventListener('abort', aborted); resolve();}, milliseconds);
      this.aborter.signal.addEventListener('abort', aborted, {once:true});
    });
    this.check();
  }

  private async verifyReadback<T>(operation:FinalmouseRead, expected:T, read:()=>Promise<T>, matches:(observed:T, expected:T)=>boolean = Object.is):Promise<void> {
    const deadline = Date.now() + this.timeout;
    let observed = await read();
    while (!matches(observed, expected)) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new FinalmouseReadbackError(operation, expected, observed);
      // A receiver can still report the old value after accepting a SET. Retry
      // only valid GET replies, never the write. Parsing/transport/identity errors
      // remain fatal, and the caller still verifies a complete final snapshot.
      await this.wait(Math.min(50, remaining));
      observed = await read();
    }
  }

  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const result = this.tail.then(async () => {
      try { this.check(); return await operation(); }
      catch (error) { const failure = error instanceof Error ? error : new Error(String(error)); this.end(failure); throw failure; }
    });
    this.tail = result.catch(() => undefined);
    return result;
  }

  private async readSnapshot():Promise<Snapshot> {
    const first = await this.readPass(), second = await this.readPass();
    if (!sameSnapshot(first, second)) throw new Error('Finalmouse settings changed during the complete snapshot read. Reconnect to refresh.');
    return second;
  }

  private async readPass():Promise<Snapshot> {
    if (!this.device.opened || !this.owned) throw new Error('Connect the Finalmouse device first.');
    const dpi = await this.query('dpi');
    const pollingRateHz = await this.query('polling-rate');
    const snapshot:Snapshot = {dpi, 'polling-rate':pollingRateHz};
    const readOptional = async (operation:NumericAdvancedRead) => {
      const established = this.advanced.get(operation);
      if (established === false) return;
      const value = established ? await this.query(operation) : await this.query(operation, true);
      if (established === undefined) this.advanced.set(operation, value !== undefined);
      if (value !== undefined) snapshot[operation] = value;
    };
    for (const operation of ['lift-off-distance','motion-sync'] as const) await readOptional(operation);
    if (this.match.family === 'ulx' && this.firmwareEstablished !== false) {
      const firmware = await this.query('mouse-firmware', this.firmwareEstablished !== true);
      if (this.firmwareEstablished === undefined) this.firmwareEstablished = firmware !== undefined;
      if (firmware !== undefined) snapshot['mouse-firmware'] = firmware;
    }
    if (this.supportsBhop(snapshot)) for (const operation of ['bhop-mode','bhop-passthrough'] as const) await readOptional(operation);
    if (this.match.family === 'slx') {
      const readTmr = async <T>(operation:'click-mode' | 'tmr-actuation' | 'tmr-msp', query:(optional:boolean)=>Promise<T|undefined>, store:(value:T)=>void) => {
        const established = this.advanced.get(operation);
        if (established === false) return;
        const value = await query(established !== true);
        if (established === undefined) this.advanced.set(operation, value !== undefined);
        if (value !== undefined) store(value);
      };
      await readTmr('click-mode', optional => optional ? this.query('click-mode', true) : this.query('click-mode'), value => { snapshot['click-mode'] = value; });
      await readTmr('tmr-actuation', optional => optional ? this.query('tmr-actuation', true) : this.query('tmr-actuation'), value => { snapshot['tmr-actuation'] = value; });
      await readTmr('tmr-msp', optional => optional ? this.query('tmr-msp', true) : this.query('tmr-msp'), value => { snapshot['tmr-msp'] = value; });
    }
    if (this.match.connection === 'receiver') {
      await readOptional('indicator-mode');
      if (this.match.family === 'slx') {
        const established = this.advanced.get('indicator-color');
        if (established !== false) {
          const color = established ? await this.query('indicator-color') : await this.query('indicator-color', true);
          if (established === undefined) this.advanced.set('indicator-color', color !== undefined);
          if (color !== undefined) snapshot['indicator-color'] = color;
        }
      }
    }
    this.check();
    return snapshot;
  }

  private supportsBhop(snapshot:Snapshot):boolean {
    return this.match.family === 'slx' || finalmouseFirmwareSupportsBhop(snapshot['mouse-firmware']);
  }

  private publish(snapshot:Snapshot):FinalmouseDeviceState {
    this.check();
    const dpi = snapshot.dpi, pollingRateHz = snapshot['polling-rate'];
    const lod = snapshot['lift-off-distance'], motion = snapshot['motion-sync'];
    this.eightKhzObserved ||= pollingRateHz === 8000;
    const state:FinalmouseDeviceState = {adapterId:'finalmouse-xpanel-config', model:this.match.model, protocolVersion:`Finalmouse ${this.match.family.toUpperCase()} control`, connection:this.match.connection,
      hardwareVerified:false, identityVerified:false, writeMode:'experimental-device', evidenceLevel:'source-reviewed-synthetic-tested', dpi:{current:dpi, ...FINALMOUSE_DPI_LIMITS},
      pollingRate:{current:pollingRateHz, options:[...FINALMOUSE_BASE_RATES, ...(this.eightKhzObserved && (motion !== 1 || pollingRateHz === 8000) ? [8000] : [])]},
      ...(lod !== undefined && [1,2].includes(lod) ? {liftOffDistance:{current:lod, options:[1,2]}} : {}),
      ...(pollingRateHz !== 8000 && motion !== undefined && [0,1].includes(motion) ? {motionSync:{current:motion === 1}} : {}),
      telemetry:{dpiX:dpi, dpiY:dpi, pollingRateHz,...(snapshot['mouse-firmware']?.text ? {firmware:snapshot['mouse-firmware'].text} : {})}};
    const groups:DeviceSettingGroup[] = [];
    if (this.supportsBhop(snapshot)) {
      const mode = snapshot['bhop-mode'], passthrough = snapshot['bhop-passthrough'];
      if (mode !== undefined && (FINALMOUSE_BHOP_MODES as readonly number[]).includes(mode)) groups.push({id:'bhopMode', label:{zh:'Bhop 模式',en:'Bhop mode'},section:'buttons',fields:[{key:'mode',label:{zh:'过滤方向',en:'Filter direction'},kind:'number',current:mode,options:[...FINALMOUSE_BHOP_MODES],optionLabels:{0:{zh:'关闭',en:'Off'},1:{zh:'向上滚动',en:'Scroll up'},2:{zh:'向下滚动',en:'Scroll down'},3:{zh:'双向',en:'Both'}}}]});
      if (passthrough !== undefined && (FINALMOUSE_BHOP_WINDOWS_MS as readonly number[]).includes(passthrough)) groups.push({id:'bhopPassthrough',label:{zh:'Bhop 连续滚动窗口',en:'Bhop pass-through window'},section:'buttons',fields:[{key:'passthroughMs',label:{zh:'时间窗口',en:'Time window'},kind:'number',current:passthrough,unit:'ms',options:[...FINALMOUSE_BHOP_WINDOWS_MS]}]});
    }
    const click = snapshot['click-mode'], actuation = snapshot['tmr-actuation'], msp = snapshot['tmr-msp'];
    if (click && [click.left,click.right].every(value => value === 0 || value === 1)) {
      groups.push({id:'tmrClickMode',label:{zh:'TMR-DS 点击模式',en:'TMR-DS click mode'},description:{zh:'模拟模式需要对应按键已完成校准。',en:'Analog mode requires calibration for that click.'},section:'buttons',fields:[
        {key:'left',label:{zh:'左键',en:'Left click'},kind:'number',current:click.left,options:[0,1],optionLabels:{0:{zh:'机械',en:'Mechanical'},1:{zh:'模拟',en:'Analog'}}},
        {key:'right',label:{zh:'右键',en:'Right click'},kind:'number',current:click.right,options:[0,1],optionLabels:{0:{zh:'机械',en:'Mechanical'},1:{zh:'模拟',en:'Analog'}}},
      ]});
      const addActuation = (side:'left'|'right', id:string, label:{zh:string;en:string}) => {
        const threshold = actuation?.[`${side}Um`], sideMsp = msp?.[`${side}Um`];
        if (click[side] !== 1 || !Number.isInteger(threshold) || threshold! < 1 || threshold! > 850 || !Number.isInteger(sideMsp) || sideMsp! < 1) return;
        const current = finalmouseActuationUmToMm(threshold!, sideMsp!);
        groups.push({id,label,description:{zh:'数值按设备当前 MSP 校准曲线换算。',en:'Converted with the device’s current MSP calibration.'},section:'buttons',fields:[{key:'actuationMm',label:{zh:'触发行程',en:'Actuation'},kind:'number',current,min:0.01,max:0.4,step:0.01,unit:'mm'}]});
      };
      addActuation('left','tmrLeftActuation',{zh:'左键 TMR-DS 行程',en:'Left TMR-DS actuation'});
      addActuation('right','tmrRightActuation',{zh:'右键 TMR-DS 行程',en:'Right TMR-DS actuation'});
    }
    if (this.match.connection === 'receiver') {
      const mode = snapshot['indicator-mode'];
      const modes = this.match.family === 'slx' ? FINALMOUSE_SLX_LED_MODES : FINALMOUSE_ULX_LED_MODES;
      if (mode !== undefined && (modes as readonly number[]).includes(mode)) groups.push({id:'receiverLedMode',label:{zh:'接收器指示灯',en:'Receiver indicator'},section:'lighting',fields:[{key:'mode',label:{zh:'显示模式',en:'Display mode'},kind:'number',current:mode,options:[...modes],optionLabels:{0:{zh:'关闭',en:'Off'},1:{zh:'电量',en:'Battery level'},2:this.match.family === 'slx' ? {zh:'自定义颜色',en:'Custom color'} : {zh:'常亮白色',en:'Solid white'},4:{zh:'TMR-DS 状态',en:'TMR-DS status'}}}]});
      const color = snapshot['indicator-color'];
      if (this.match.family === 'slx' && mode === 2 && color) groups.push({id:'receiverLedColor',label:{zh:'接收器自定义颜色',en:'Receiver custom color'},description:{zh:'只在自定义颜色模式下使用。',en:'Used by Custom color mode.'},section:'lighting',color:{r:'r',g:'g',b:'b'},fields:[
        {key:'r',label:{zh:'红',en:'Red'},kind:'number',current:color.r,min:0,max:255,step:1},
        {key:'g',label:{zh:'绿',en:'Green'},kind:'number',current:color.g,min:0,max:255,step:1},
        {key:'b',label:{zh:'蓝',en:'Blue'},kind:'number',current:color.b,min:0,max:255,step:1},
      ]});
    }
    if (groups.length) state.settingGroups = groups;
    this.snapshot = structuredClone(snapshot);
    this.state = structuredClone(state);
    this.dispatchEvent(new CustomEvent('statechange', {detail:structuredClone(state)}));
    return structuredClone(state);
  }

  connect():Promise<FinalmouseDeviceState> { return this.enqueue(async () => { if (!this.state) await this.open(); return this.publish(await this.readSnapshot()); }); }
  read():Promise<FinalmouseDeviceState> { return this.enqueue(async () => this.publish(await this.readSnapshot())); }
  private setValue(operation:FinalmouseSetting, value:number, consent?:{confirm:true}):Promise<FinalmouseDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Finalmouse writes.'));
    try { encodeFinalmouseWrite(operation, value); } catch (error) { return Promise.reject(error); }
    if (!this.state || !this.snapshot) return Promise.reject(this.failure ?? new Error('Connect the Finalmouse device first.'));
    if (operation === 'polling-rate' && !this.state.pollingRate.options.includes(value)) return Promise.reject(new Error('Finalmouse polling rate requires firmware evidence and compatible MotionSync settings.'));
    if (operation === 'lift-off-distance' && !this.state.liftOffDistance) return Promise.reject(new Error('Finalmouse lift-off distance is unavailable in the displayed settings.'));
    if (operation === 'motion-sync' && !this.state.motionSync) return Promise.reject(new Error('Finalmouse MotionSync is unavailable in the displayed settings.'));
    if (operation === 'indicator-mode' && !this.state.settingGroups?.some(group => group.id === 'receiverLedMode')) return Promise.reject(new Error('Finalmouse receiver indicator mode is unavailable in the displayed settings.'));
    const groupId = operation === 'bhop-mode' ? 'bhopMode' : operation === 'bhop-passthrough' ? 'bhopPassthrough' : undefined;
    if (groupId && !this.state.settingGroups?.some(group => group.id === groupId)) return Promise.reject(new Error('Finalmouse Bhop setting is unavailable in the displayed settings.'));
    const displayed = structuredClone(this.snapshot);
    return this.enqueue(async () => {
      if (!this.state || !this.snapshot || !sameSnapshot(displayed, this.snapshot)) throw new Error('Finalmouse settings changed since this edit was requested. Read them again before editing.');
      const before = await this.readSnapshot();
      if (!sameSnapshot(before, displayed)) throw new Error('Finalmouse settings changed since they were displayed. Read them again before editing.');
      // Keep the separately established 8 kHz policy: Bhop firmware support does
      // not prove the receiver/radio firmware combination supports that rate.
      if (operation === 'polling-rate' && !this.state.pollingRate.options.includes(value)) throw new Error('Finalmouse polling rate requires firmware evidence.');
      if (before[operation] === value) return this.publish(before);
      await this.write(operation, value);
      await this.verifyReadback(operation, value, () => this.query(operation));
      const after = await this.readSnapshot();
      if (!sameSnapshot(after, {...before, [operation]:value})) throw new Error('Finalmouse readback differs from the requested setting or changed another setting.');
      return this.publish(after);
    });
  }
  setDpi(value:number, consent?:{confirm:true}):Promise<FinalmouseDeviceState> { return this.setValue('dpi', value, consent); }
  setPollingRate(value:number, consent?:{confirm:true}):Promise<FinalmouseDeviceState> { return this.setValue('polling-rate', value, consent); }
  setLiftOffDistance(value:number, consent?:{confirm:true}):Promise<FinalmouseDeviceState> { return this.setValue('lift-off-distance', value, consent); }
  setMotionSync(value:boolean, consent?:{confirm:true}):Promise<FinalmouseDeviceState> {
    if (typeof value !== 'boolean') return Promise.reject(new Error('Invalid Finalmouse MotionSync value.'));
    return this.setValue('motion-sync', Number(value), consent);
  }
  setSettingGroup(id:string, values:Record<string,number>, consent?:{confirm:true}):Promise<FinalmouseDeviceState> {
    if (id === 'receiverLedColor') return this.setReceiverLedColor(values, consent);
    if (id === 'tmrClickMode') return this.setTmrClickModes(values, consent);
    if (id === 'tmrLeftActuation' || id === 'tmrRightActuation') return this.setTmrActuation(id === 'tmrLeftActuation' ? 'left' : 'right', values, consent);
    const operation = id === 'bhopMode' ? 'bhop-mode' : id === 'bhopPassthrough' ? 'bhop-passthrough' : id === 'receiverLedMode' ? 'indicator-mode' : undefined;
    const key = id === 'bhopPassthrough' ? 'passthroughMs' : 'mode';
    if (!operation || !values || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).length !== 1 || !Object.hasOwn(values,key)) return Promise.reject(new Error('Invalid Finalmouse setting group.'));
    if (id === 'receiverLedMode') {
      const modes = this.match.family === 'slx' ? FINALMOUSE_SLX_LED_MODES : FINALMOUSE_ULX_LED_MODES;
      if (this.match.connection !== 'receiver' || !(modes as readonly number[]).includes(values[key])) return Promise.reject(new Error('Finalmouse receiver indicator mode is unavailable.'));
    }
    return this.setValue(operation, values[key], consent);
  }
  private setReceiverLedColor(values:Record<string,number>, consent?:{confirm:true}):Promise<FinalmouseDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Finalmouse writes.'));
    if (!values || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).length !== 3 || !['r','g','b'].every(key => Object.hasOwn(values,key))) return Promise.reject(new Error('Invalid Finalmouse receiver color group.'));
    const color:FinalmouseColor = {r:values.r, g:values.g, b:values.b};
    try { encodeFinalmouseColorWrite(color); } catch (error) { return Promise.reject(error); }
    if (this.match.family !== 'slx' || this.match.connection !== 'receiver' || !this.state?.settingGroups?.some(group => group.id === 'receiverLedColor') || !this.snapshot) return Promise.reject(new Error('Finalmouse receiver custom color is unavailable in the displayed settings.'));
    const displayed = structuredClone(this.snapshot);
    return this.enqueue(async () => {
      if (!this.state || !this.snapshot || !sameSnapshot(displayed, this.snapshot)) throw new Error('Finalmouse settings changed since this edit was requested. Read them again before editing.');
      const before = await this.readSnapshot();
      if (!sameSnapshot(before, displayed)) throw new Error('Finalmouse settings changed since they were displayed. Read them again before editing.');
      if (sameColor(before['indicator-color'], color)) return this.publish(before);
      await this.writeColor(color);
      await this.verifyReadback('indicator-color', color, () => this.query('indicator-color'), sameColor);
      const after = await this.readSnapshot();
      if (!sameSnapshot(after, {...before, 'indicator-color':color})) throw new Error('Finalmouse readback differs from the requested setting or changed another setting.');
      return this.publish(after);
    });
  }
  private setTmrClickModes(values:Record<string,number>, consent?:{confirm:true}):Promise<FinalmouseDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Finalmouse writes.'));
    if (!values || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).length !== 2 || !['left','right'].every(key => Object.hasOwn(values,key))) return Promise.reject(new Error('Invalid Finalmouse TMR-DS click-mode group.'));
    const modes:FinalmouseClickModes = {left:values.left, right:values.right};
    try { encodeFinalmouseClickModesWrite(modes); } catch (error) { return Promise.reject(error); }
    if (this.match.family !== 'slx' || !this.state?.settingGroups?.some(group => group.id === 'tmrClickMode') || !this.snapshot) return Promise.reject(new Error('Finalmouse TMR-DS click modes are unavailable in the displayed settings.'));
    const displayed = structuredClone(this.snapshot);
    return this.enqueue(async () => {
      if (!this.state || !this.snapshot || !sameSnapshot(displayed,this.snapshot)) throw new Error('Finalmouse settings changed since this edit was requested. Read them again before editing.');
      const before = await this.readSnapshot();
      if (!sameSnapshot(before,displayed)) throw new Error('Finalmouse settings changed since they were displayed. Read them again before editing.');
      if (sameModes(before['click-mode'],modes)) return this.publish(before);
      await this.writeClickModes(modes);
      await this.verifyReadback('click-mode', modes, () => this.query('click-mode'), sameModes);
      const after = await this.readSnapshot();
      if (!sameSnapshot(after,{...before,'click-mode':modes})) throw new Error('Finalmouse readback differs from the requested setting or changed another setting.');
      return this.publish(after);
    });
  }
  private setTmrActuation(side:'left'|'right', values:Record<string,number>, consent?:{confirm:true}):Promise<FinalmouseDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Finalmouse writes.'));
    if (!values || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).length !== 1 || !Object.hasOwn(values,'actuationMm')) return Promise.reject(new Error('Invalid Finalmouse TMR-DS actuation group.'));
    const millimeters = values.actuationMm;
    const groupId = `tmr${side === 'left' ? 'Left' : 'Right'}Actuation`;
    if (this.match.family !== 'slx' || !this.state?.settingGroups?.some(group => group.id === groupId) || !this.snapshot) return Promise.reject(new Error('Finalmouse TMR-DS actuation is unavailable in the displayed settings.'));
    try { finalmouseActuationMmToUm(millimeters,this.snapshot['tmr-msp']![`${side}Um`]); } catch (error) { return Promise.reject(error); }
    const displayed = structuredClone(this.snapshot);
    return this.enqueue(async () => {
      if (!this.state || !this.snapshot || !sameSnapshot(displayed,this.snapshot)) throw new Error('Finalmouse settings changed since this edit was requested. Read them again before editing.');
      const before = await this.readSnapshot();
      if (!sameSnapshot(before,displayed)) throw new Error('Finalmouse settings changed since they were displayed. Read them again before editing.');
      const actuation = before['tmr-actuation'], msp = before['tmr-msp'];
      if (!actuation || !msp) throw new Error('Finalmouse TMR-DS calibration changed. Read settings again.');
      const expected:FinalmouseActuation = {...actuation,[`${side}Um`]:finalmouseActuationMmToUm(millimeters,msp[`${side}Um`])};
      if (sameActuation(actuation,expected)) return this.publish(before);
      await this.writeActuation({leftUm:expected.leftUm,rightUm:expected.rightUm});
      await this.verifyReadback('tmr-actuation', expected, () => this.query('tmr-actuation'), sameActuation);
      const after = await this.readSnapshot();
      if (!sameSnapshot(after,{...before,'tmr-actuation':expected})) throw new Error('Finalmouse readback differs from the requested setting or changed another setting.');
      return this.publish(after);
    });
  }
  cancel():void { this.end(new Error('Finalmouse session cancelled.')); }
  async disconnect():Promise<void> { this.cancel(); await this.close(); }
}

export function createFinalmouseSession(device:HidDevice, options:FinalmouseSessionOptions = {}):FinalmouseSession {
  const match = matchFinalmouseAdapter(device); const output = device as OutputDevice;
  if (!match || typeof output.open !== 'function' || typeof output.close !== 'function' || typeof output.sendReport !== 'function' || typeof output.addEventListener !== 'function' || typeof output.removeEventListener !== 'function') throw new Error('No reviewed Finalmouse configuration candidate matches this HID device.');
  return new Session(output, match, options);
}
