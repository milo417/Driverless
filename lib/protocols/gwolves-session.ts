import { createHidCloser } from './hid-close';
import type {HidApi,HidDevice,HidReport} from '../hid';
import {GWOLVES_CANDIDATES,GWOLVES_SOURCE} from './gwolves-candidates';
import {GWOLVES_DPI_LIMITS,GWOLVES_PROFILE_BYTES,GWOLVES_RATES,GWOLVES_REPORT_ID,decodeGWolvesProfile,decodeGWolvesReply,readGWolvesProfile,encodeGWolvesDpi,encodeGWolvesPolling,encodeGWolvesRead,sameGWolvesProfile,validGWolvesDpiValue,type GWolvesDpiValue,type GWolvesProfileReading} from './gwolves-codec';

export interface GwolvesAdapterMatch {
  adapterId:'gwolves-htx-config'; model:string; vendorId:number; productId:number;
  connection:'wired'; hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}
export interface GwolvesDeviceState {
  adapterId:'gwolves-htx-config'; model:string; protocolVersion:string; connection:'wired';
  hardwareVerified:false; identityVerified:false;
  /** Read-only whenever any stored field failed to decode; writes would rewrite bytes we did not read. */
  writeMode:'experimental-device' | 'read-only';
  evidenceLevel:'source-reviewed-synthetic-tested';
  dpi:{current:number; min:number; max:number; step:number; axes:'x'; editableStages:number[]};
  /** Absent when the stored polling code is outside the reviewed table. */
  pollingRate?:{current:number; options:number[]};
  /** Omitted entirely when any stage failed to decode: a shortened table would make
   *  the surviving values look like they belong to the wrong stage numbers. */
  telemetry:{dpiX:number; dpiY:number; dpiStages?:{x:number; y:number}[]; activeStage:number; pollingRateHz?:number};
  featureIssues?:{feature:'dpi' | 'polling-rate'; kind:'limitation'; label:{zh:string; en:string}; message:string}[];
}
export interface GwolvesSessionOptions {hidApi?:HidApi; timeoutMs?:number; confirmRead?:boolean}
export interface GwolvesSession extends EventTarget {
  connect():Promise<GwolvesDeviceState>; read():Promise<GwolvesDeviceState>;
  /** Scalar controls edit X only; {x,y} explicitly sets both axes. */
  setDpi(value:GWolvesDpiValue,consent?:{confirm:true}):Promise<GwolvesDeviceState>;
  setDpiStage(stage:number,value:GWolvesDpiValue,consent?:{confirm:true}):Promise<GwolvesDeviceState>;
  setPollingRate(value:number,consent?:{confirm:true}):Promise<GwolvesDeviceState>;
  cancel():void; disconnect():Promise<void>;
}
interface OutputDevice extends HidDevice,EventTarget {
  opened:boolean; open():Promise<void>; close():Promise<void>;
  sendReport(id:number,data:BufferSource):Promise<void>;
}
interface Pending {frame:Uint8Array; resolve(value:Uint8Array):void; reject(error:Error):void; timer:ReturnType<typeof setTimeout>}
const OWNERS = new WeakMap<object,symbol>();
function reportBytes(report:HidReport):number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}
export function matchGwolvesAdapter(device:HidDevice):GwolvesAdapterMatch | null {
  if (!device || device.vendorId !== 0x33e4 || device.productId !== 0x5618 || !Array.isArray(device.collections) || !device.collections.length || device.collections.length > 32) return null;
  let channels = 0; let inputs = 0; let outputs = 0;
  for (const top of device.collections) {
    if (!top || !Array.isArray(top.inputReports) || !Array.isArray(top.outputReports) || !Array.isArray(top.children) || !Number.isInteger(top.usagePage) || top.usagePage < 0 || top.usagePage > 65535 || !Number.isInteger(top.usage) || top.usage < 0 || top.usage > 65535) return null;
    const ins = top.inputReports.filter(report => report?.reportId === 8);
    const outs = top.outputReports.filter(report => report?.reportId === 8);
    inputs += ins.length; outputs += outs.length;
    if (top.usagePage === 0xff02 && top.usage >= 0 && top.usage <= 65535 && ins.length === 1 && outs.length === 1 && reportBytes(ins[0]) === 16 && reportBytes(outs[0]) === 16) channels++;
    // Reviewed descriptor shape has no nested control collections. Reject
    // children until their protected usages and report flattening are reviewed.
    if (top.children.length) return null;
  }
  if (channels !== 1 || inputs !== 1 || outputs !== 1) return null;
  return {adapterId:'gwolves-htx-config',model:GWOLVES_CANDIDATES[0].model,vendorId:device.vendorId,productId:device.productId,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[GWOLVES_SOURCE,'https://github.com/OpenMouse-Project/mouse-protocol/pull/31']};
}
class Session extends EventTarget implements GwolvesSession {
  private closer?:()=>Promise<void>;
  private readonly token = Symbol('gwolves-session');
  private readonly aborter = new AbortController();
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private readonly consent:boolean;
  private tail:Promise<unknown> = Promise.resolve();
  private opening?:Promise<void>;

  private owned = false;
  private failure?:Error;
  private pending?:Pending;
  private state?:GwolvesDeviceState;
  private published?:Uint8Array;
  constructor(private readonly device:OutputDevice,private readonly match:GwolvesAdapterMatch,options:GwolvesSessionOptions) {
    super(); this.consent = options.confirmRead === true; this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid G-Wolves timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?:HidApi}).hid);
    this.device.addEventListener('inputreport',this.onInput);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug = (event:Event):void => {
    if ((event as Event & {device:HidDevice}).device === this.device) this.end(new Error('G-Wolves device disconnected.'));
  };
  private onInput = (event:Event):void => {
    const input = event as Event & {device:HidDevice; reportId:number; data:DataView};
    const pending = this.pending;
    if (!pending || input.device !== this.device || input.reportId !== GWOLVES_REPORT_ID) return;
    // Ignore unrelated asynchronous command notifications; a malformed response
    // for this transaction terminates it, instead of becoming a guessed value.
    if (input.data instanceof DataView && input.data.byteLength && input.data.getUint8(0) !== pending.frame[0]) return;
    try {this.check(); const reply = decodeGWolvesReply(input.data,pending.frame); if (reply) pending.resolve(reply);}
    catch (error) {this.end(error instanceof Error ? error : new Error(String(error)));}
  };
  private check():void {
    if (this.failure) throw this.failure;
    if (!this.consent) throw new Error('Explicit confirmation is required for experimental G-Wolves reads.');
    const current = matchGwolvesAdapter(this.device);
    if (!current || current.productId !== this.match.productId) throw new Error('G-Wolves identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('G-Wolves session ownership changed.');
  }
  private connected():void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the G-Wolves device first.');
  }
  private end(error:Error):void {
    if (this.failure) return;
    this.failure = error; this.state = undefined; this.published = undefined; this.aborter.abort();
    const pending = this.pending; this.pending = undefined;
    if (pending) {clearTimeout(pending.timer); pending.reject(error);}
    this.device.removeEventListener('inputreport',this.onInput);
    this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));
    void this.close().catch(() => undefined);
  }
  private close():Promise<void> {
    this.closer ??= createHidCloser({
      device:this.device, ownsDevice:() => this.owned && OWNERS.get(this.device) === this.token,
      opening:() => this.opening,
      release:() => { if (OWNERS.get(this.device) === this.token) OWNERS.delete(this.device); this.owned = false; },
      timeoutMs:this.timeout, label:'G-Wolves',
    });
    return this.closer();
  }

  private async open():Promise<void> {
    this.check();
    if (this.device.opened || OWNERS.has(this.device)) throw new Error('G-Wolves device is already open or opening in another session.');
    OWNERS.set(this.device,this.token); this.owned = true;
    let timer:ReturnType<typeof setTimeout> | undefined; let abort:()=>void = () => undefined;
    try {
      await Promise.race([Promise.resolve().then(() => {this.check(); this.opening = this.device.open(); return this.opening;}),new Promise<never>((_,reject) => {
        abort = () => reject(this.failure ?? new Error('G-Wolves session cancelled.'));
        this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer = setTimeout(() => {const error = new Error('G-Wolves open timed out.'); this.end(error); reject(error);},this.timeout);
      })]);
    } finally {clearTimeout(timer); this.aborter.signal.removeEventListener('abort',abort);}
    this.connected();
  }
  private delay():Promise<void> {
    this.check();
    return new Promise((resolve,reject) => {
      const abort = () => {clearTimeout(timer); reject(this.failure ?? new Error('G-Wolves session cancelled.'));};
      const timer = setTimeout(() => {this.aborter.signal.removeEventListener('abort',abort); resolve();},20);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private async exchange(frame:Uint8Array<ArrayBuffer>):Promise<Uint8Array> {
    this.connected();
    if (this.pending) throw new Error('G-Wolves transaction is already pending.');
    const response = await new Promise<Uint8Array>((resolve,reject) => {
      let sent = false; let reply:Uint8Array | undefined;
      const timer = setTimeout(() => this.end(new Error('G-Wolves communication timed out. Reconnect before retrying.')),this.timeout);
      const finish = () => {
        if (!sent || !reply || this.failure) return;
        try {this.connected();} catch (error) {this.end(error instanceof Error ? error : new Error(String(error))); return;}
        clearTimeout(timer); this.pending = undefined; resolve(reply);
      };
      this.pending = {frame,timer,reject,resolve:value => {reply ??= value; finish();}};
      Promise.resolve().then(() => {this.connected(); return this.device.sendReport(GWOLVES_REPORT_ID,frame);})
        .then(() => {sent = true; finish();})
        .catch(error => this.end(error instanceof Error ? error : new Error(String(error))));
    });
    await this.delay(); return response;
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const result = this.tail.then(async () => {
      try {this.check(); return await operation();}
      catch (error) {const failure = error instanceof Error ? error : new Error(String(error)); this.end(failure); throw failure;}
    });
    this.tail = result.catch(() => undefined); return result;
  }
  private async readProfile():Promise<GWolvesProfileReading> {
    this.connected(); const bytes = new Uint8Array(GWOLVES_PROFILE_BYTES);
    for (let address = 0; address < bytes.length; address += 10) {
      const length = Math.min(10,bytes.length-address);
      bytes.set(await this.exchange(encodeGWolvesRead(address,length)),address);
    }
    return readGWolvesProfile(bytes);
  }
  private async stableProfile():Promise<GWolvesProfileReading> {
    const before = await this.readProfile(); const after = await this.readProfile();
    if (!sameGWolvesProfile(before.bytes,after.bytes)) throw new Error('G-Wolves profile changed during the read. Reconnect to refresh.');
    return after;
  }
  private publish(profile:GWolvesProfileReading):GwolvesDeviceState {
    this.connected(); const active = profile.stages[profile.activeStage];
    // The selected stage carries the device's current DPI. Without it there is no
    // state worth showing, so this one field stays fatal in both contracts.
    if (!active) throw new Error('G-Wolves active DPI stage could not be decoded.');
    const degraded = profile.issues.length > 0;
    const state:GwolvesDeviceState = {adapterId:'gwolves-htx-config',model:this.match.model,protocolVersion:'G-Wolves EEPROM report 8',connection:'wired',hardwareVerified:false,identityVerified:false,writeMode:degraded ? 'read-only' : 'experimental-device',evidenceLevel:'source-reviewed-synthetic-tested',
      // A partially decoded record is never editable: every write rewrites the whole
      // stage table, which would have to carry back bytes this decoder did not read.
      dpi:{current:active.x,...GWOLVES_DPI_LIMITS,axes:'x',editableStages:degraded ? [] : profile.stages.map((_,index)=>index+1)},
      telemetry:{dpiX:active.x,dpiY:active.y,activeStage:profile.activeStage+1}};
    if (profile.stages.every(stage => stage)) state.telemetry.dpiStages = profile.stages.map(stage => ({...stage!}));
    if (profile.pollingRateHz !== null) {
      state.pollingRate = {current:profile.pollingRateHz,options:[...GWOLVES_RATES]};
      state.telemetry.pollingRateHz = profile.pollingRateHz;
    }
    if (degraded) state.featureIssues = profile.issues.map(issue => issue.scope === 'polling-rate'
      ? {feature:'polling-rate',kind:'limitation',label:{zh:'回报率暂不可读',en:'Polling rate unreadable'},
         message:`${issue.reason} The stored code is outside the reviewed table, so polling is not shown and writes are refused.`}
      : {feature:'dpi',kind:'limitation',label:{zh:'部分 DPI 档位暂不可读',en:'Some DPI stages unreadable'},
         message:`DPI stage ${issue.stage} of ${profile.stages.length}: ${issue.reason} The stage table is withheld so no value is shown against the wrong stage, its bytes are preserved, and every write is refused while it stays undecoded.`});
    this.state = structuredClone(state); this.published = Uint8Array.from(profile.bytes);
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)})); return structuredClone(state);
  }
  connect():Promise<GwolvesDeviceState> {return this.enqueue(async () => {if (!this.state) await this.open(); return this.publish(await this.stableProfile());});}
  read():Promise<GwolvesDeviceState> {return this.enqueue(async () => this.publish(await this.stableProfile()));}
  private setValue(operation:'dpi' | 'polling',value:GWolvesDpiValue,consent?:{confirm:true},stage?:number):Promise<GwolvesDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for G-Wolves writes.'));
    if (operation === 'dpi' ? !validGWolvesDpiValue(value) : !GWOLVES_RATES.some(rate => rate === value)) return Promise.reject(new Error('Unsupported G-Wolves setting value.'));
    if (!this.state) return Promise.reject(this.failure ?? new Error('Connect the G-Wolves device first.'));
    // Refused before any I/O: a write re-emits the whole record, so a field this
    // decoder never read would be replaced by a guess.
    if (this.state.writeMode === 'read-only') return Promise.reject(new Error('This G-Wolves record is read-only: a stored field was not decoded, so writes are refused.'));
    if (stage !== undefined && (!Number.isInteger(stage) || !this.state.dpi.editableStages.includes(stage))) return Promise.reject(new Error('G-Wolves DPI stage is not enabled.'));
    // Capture explicit axes before queuing so caller mutation cannot change a SET.
    const captured = typeof value === 'number' ? value : {x:value.x,y:value.y};
    const shown = this.published ? Uint8Array.from(this.published) : undefined;
    return this.enqueue(async () => {
      if (!shown || !this.published || !sameGWolvesProfile(shown,this.published)) throw new Error('G-Wolves displayed configuration changed while this edit was queued. Refresh before editing again.');
      const reading = await this.stableProfile();
      if (!sameGWolvesProfile(reading.bytes,shown)) throw new Error('G-Wolves configuration changed since it was displayed. Reconnect to refresh before editing.');
      // Strict decode at the write boundary, not at display time: the record has to be
      // fully readable right now, or this edit would rewrite bytes nobody decoded.
      const before = decodeGWolvesProfile(reading.bytes);
      const {frame,expected} = operation === 'polling' && typeof captured === 'number' ? encodeGWolvesPolling(before,captured) : encodeGWolvesDpi(before,captured,stage);
      if (sameGWolvesProfile(before.bytes,expected)) return this.publish(reading);
      await this.exchange(frame);
      const after = await this.stableProfile();
      if (!sameGWolvesProfile(after.bytes,expected)) throw new Error('G-Wolves configuration readback mismatch. Reconnect to read the device.');
      return this.publish(after);
    });
  }
  setDpi(value:GWolvesDpiValue,consent?:{confirm:true}):Promise<GwolvesDeviceState> {return this.setValue('dpi',value,consent);}
  setDpiStage(stage:number,value:GWolvesDpiValue,consent?:{confirm:true}):Promise<GwolvesDeviceState> {
    if (!Number.isInteger(stage)) return Promise.reject(new Error('G-Wolves DPI stage is not enabled.'));
    return this.setValue('dpi',value,consent,stage);
  }
  setPollingRate(value:number,consent?:{confirm:true}):Promise<GwolvesDeviceState> {return this.setValue('polling',value,consent);}
  cancel():void {this.end(new Error('G-Wolves session cancelled.'));}
  async disconnect():Promise<void> {this.cancel(); await this.close();}
}
export function createGwolvesSession(device:HidDevice,options:GwolvesSessionOptions = {}):GwolvesSession {
  const match = matchGwolvesAdapter(device); const output = device as OutputDevice;
  if (!match || !['open','close','sendReport','addEventListener','removeEventListener'].every(key => typeof output[key as keyof OutputDevice] === 'function')) throw new Error('No reviewed G-Wolves configuration adapter matches this HID device.');
  return new Session(output,match,{...options});
}
