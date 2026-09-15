import { createHidCloser } from './hid-close';
import type {HidApi,HidDevice,HidReport} from '../hid';
import type {DeviceRuntimeState} from './runtime';
import {STEELSERIES_CANDIDATE as C,STEELSERIES_POLLING} from './steelseries-candidates';
import {readSteelSeriesPolling,readSteelSeriesTable,encodeSteelSeriesDpi,encodeSteelSeriesActiveStage,encodeSteelSeriesDpiTable,encodeSteelSeriesPolling,sameSteelSeriesConfig,steelSeriesCommand,steelSeriesDpi,steelSeriesDpiCode,steelSeriesInput,type SteelSeriesConfig} from './steelseries-codec';
export interface SteelSeriesAdapterMatch {
  adapterId:'steelseries-rival3'; model:string; vendorId:number; productId:number;
  connection:'wired'; hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}
export interface SteelSeriesDeviceState extends DeviceRuntimeState {
  adapterId:'steelseries-rival3'; model:string; protocolVersion:string; connection:'wired';
  hardwareVerified:false; identityVerified:false;
  /** 'read-only' whenever a value in the reply could not be decoded. */
  writeMode:'experimental-device' | 'read-only'; evidenceLevel:'source-reviewed-synthetic-tested';
  /** Withheld whole when the stage table cannot be trusted; never published short. */
  dpi?:{current:number; min:number; max:number; step:number;editableStages:number[]};
  activeDpiStage?:{current:number;options:number[]};
  pollingRate?:{current:number;options:number[]};
  telemetry:{firmware:string;activeStage?:number;dpiStages?:{x:number;y:number}[];dpiX?:number;dpiY?:number;pollingRateHz?:number};
}
export interface SteelSeriesSessionOptions {hidApi?:HidApi;timeoutMs?:number;confirmRead?:boolean}
export interface SteelSeriesSession extends EventTarget {
  connect():Promise<SteelSeriesDeviceState>;read():Promise<SteelSeriesDeviceState>;
  setDpi(value:number,consent?:{confirm:true}):Promise<SteelSeriesDeviceState>;
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<SteelSeriesDeviceState>;
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<SteelSeriesDeviceState>;
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<SteelSeriesDeviceState>;
  setPollingRate(value:number,consent?:{confirm:true}):Promise<SteelSeriesDeviceState>;
  cancel():void;disconnect():Promise<void>;
}
interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
const OWNERS = new WeakMap<object,symbol>();
function exactReport(list:HidReport[],size:number):boolean {
  return Array.isArray(list) && list.length === 1 && list[0]?.reportId === 0 && Array.isArray(list[0].items) && list[0].items.length === 1 && list[0].items[0]?.reportSize === 8 && list[0].items[0]?.reportCount === size;
}
export function matchSteelSeriesAdapter(device:HidDevice):SteelSeriesAdapterMatch|null {
  if (!device || device.vendorId !== C.vendorId || device.productId !== C.productId || !Array.isArray(device.collections) || device.collections.length !== 1) return null;
  const c = device.collections[0];
  // Descriptor recovered from the exact official firmware. Reject mouse/keyboard,
  // sync interface FF00, duplicate channels, children and alternate report shapes.
  if (!c || c.usagePage !== 0xffc0 || c.usage !== 1 || !Array.isArray(c.children) || c.children.length || !exactReport(c.inputReports,32) || !exactReport(c.outputReports,32) || !exactReport(c.featureReports,514)) return null;
  return {adapterId:'steelseries-rival3',model:C.model,vendorId:C.vendorId,productId:C.productId,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[C.sourceUrl]};
}
class Session extends EventTarget implements SteelSeriesSession {
  private closer?:()=>Promise<void>;
  private readonly token = Symbol('steelseries'); private readonly aborter = new AbortController();
  private readonly timeout:number; private readonly hidApi?:HidApi;
  private tail:Promise<unknown> = Promise.resolve(); private opening?:Promise<void>;
  private owned = false; private failure?:Error; private displayed?:SteelSeriesConfig;
  private pending?:{resolve:(bytes:Uint8Array)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:SteelSeriesSessionOptions) {
    super(); this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid SteelSeries timeout.');
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug = (event:Event):void => {if ((event as Event & {device:HidDevice}).device === this.device) this.end(new Error('SteelSeries device disconnected.'));};
  private onInput = (event:Event):void => {
    try {
      const input = event as Event & {device:OutputDevice;reportId:number;data:DataView};
      if (input.device !== this.device || input.reportId !== 0 || !this.pending) throw new Error('Unexpected SteelSeries input report.');
      const bytes = steelSeriesInput(input.data); const pending = this.pending; this.pending = undefined; pending.resolve(bytes);
    } catch(error) {this.end(error instanceof Error ? error : new Error(String(error)));}
  };
  private check():void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for experimental SteelSeries reads.');
    if (!matchSteelSeriesAdapter(this.device)) throw new Error('SteelSeries identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('SteelSeries ownership changed.');
  }
  private connected():void {this.check();if (!this.owned || !this.device.opened) throw new Error('Connect the SteelSeries device first.');}
  private end(error:Error):void {
    if (this.failure) return; this.failure = error; this.displayed = undefined;
    this.pending?.reject(error);this.pending = undefined;this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect',this.onUnplug);this.device.removeEventListener('inputreport',this.onInput);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(() => undefined);
  }
  private close():Promise<void> {
    this.closer ??= createHidCloser({
      device:this.device, ownsDevice:() => this.owned && OWNERS.get(this.device) === this.token,
      opening:() => this.opening,
      release:() => { if (OWNERS.get(this.device) === this.token) OWNERS.delete(this.device); this.owned = false; },
      timeoutMs:this.timeout, label:'SteelSeries',
    });
    return this.closer();
  }

  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort = ()=>{};
    try {
      const value = await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure ?? new Error('SteelSeries session cancelled.'));
        this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('SteelSeries communication timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return value;
    } finally {clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private delay(ms:number):Promise<void> {
    this.check();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure ?? new Error('SteelSeries cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},ms);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try {this.check();return await operation();} catch(error) {this.end(error instanceof Error?error:new Error(String(error)));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private async query(command:number,...parameters:number[]):Promise<Uint8Array> {
    this.connected();await this.delay(10);
    return this.io(async()=>{
      const reply=new Promise<Uint8Array>((resolve,reject)=>{this.pending={resolve,reject};});
      // Observe rejection immediately if sendReport fails or cancellation wins.
      void reply.catch(()=>undefined);
      await this.device.sendReport(0,steelSeriesCommand(command,...parameters));this.check();return reply;
    });
  }
  private async readConfig():Promise<SteelSeriesConfig> {
    const reading=readSteelSeriesTable(await this.query(0x1b,0));const table=reading.table;
    const dcpi:number[]=[];
    // Firmware GET13 takes a zero-based preset selector. Account for hidden DCPI
    // bytes and reject unsupported multipliers rather than display a guessed DPI.
    for(let slot=0;slot<5;slot++) {
      const reply=await this.query(0x13,0,slot);
      if (reply[0] !== table[4+slot] || reply[1] !== 0 || reply[2] !== table[2]-1 || reply[3] !== table[3]-1 || reply.slice(4).some(Boolean)) throw new Error('SteelSeries preset changed or uses unsupported DCPI.');
      dcpi.push(reply[1]);
    }
    // GG's descriptor erroneously names 04 as GET. Firmware dispatch proves 14.
    const polling=readSteelSeriesPolling(await this.query(0x14,0));
    return {table,pollingCode:polling.code,dcpi,stagesUsable:reading.stagesUsable,
      issues:[...reading.issues,...(polling.issue ? [polling.issue] : [])]};
  }
  private async stableConfig():Promise<SteelSeriesConfig> {
    const a=await this.readConfig();const b=await this.readConfig();
    if (!sameSteelSeriesConfig(a,b)) throw new Error('SteelSeries settings changed during read.');return b;
  }
  private publish(config:SteelSeriesConfig):SteelSeriesDeviceState {
    this.connected();
    const stages=config.stagesUsable?Array.from(config.table.slice(4,4+config.table[2]),steelSeriesDpi):[];
    const hz=config.pollingCode===null?undefined:STEELSERIES_POLLING[config.pollingCode-1];
    const state:SteelSeriesDeviceState={adapterId:'steelseries-rival3',model:C.model,protocolVersion:'Rival 3 firmware 0.81; output/input report 0',connection:'wired',hardwareVerified:false,identityVerified:false,
      // Every write re-emits the whole table, so one undecoded field stops all of them.
      writeMode:config.issues.length?'read-only':'experimental-device',evidenceLevel:'source-reviewed-synthetic-tested',
      // Withheld whole rather than shortened: a partial list would read as if a later
      // stage's value belonged to an earlier stage number.
      ...(config.stagesUsable?{dpi:{current:stages[config.table[3]-1],min:200,max:8500,step:100,editableStages:stages.map((_,i)=>i+1)},activeDpiStage:{current:config.table[3],options:stages.map((_,i)=>i+1)}}:{}),
      ...(hz===undefined?{}:{pollingRate:{current:hz,options:[...STEELSERIES_POLLING]}}),
      ...(config.issues.length?{featureIssues:config.issues.map(issue=>({
        feature:issue.field==='polling-code'?'polling-rate' as const:'dpi' as const, kind:'limitation' as const,
        label:issue.field==='polling-code'?{zh:'回报率暂不可读',en:'Polling rate unreadable'}:{zh:'DPI 档位暂不可读',en:'DPI stages unreadable'},
        message:`SteelSeries ${issue.field}${issue.stage===undefined?'':` (stage ${issue.stage})`}: ${issue.reason}`}))}:{}),
      telemetry:{firmware:`${C.firmwareMajor}.${C.firmwareMinor}`,...(config.stagesUsable?{activeStage:config.table[3],dpiStages:stages.map(x=>({x,y:x})),dpiX:stages[config.table[3]-1],dpiY:stages[config.table[3]-1]}:{}),...(hz===undefined?{}:{pollingRateHz:hz})}};
    if(config.stagesUsable)state.dpiTable={min:200,max:8500,step:100,minStages:1,maxStages:5,axes:'linked'};
    this.displayed=structuredClone(config);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  connect():Promise<SteelSeriesDeviceState> {return this.enqueue(async()=>{
    if (!this.owned) {
      if (this.device.opened || OWNERS.has(this.device)) throw new Error('SteelSeries device is already open or opening in another session.');
      OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);
      await this.io(()=>{this.opening=this.device.open();return this.opening;});
      const fw=await this.query(0x10,0);
      if (fw[0] !== C.firmwareMinor || fw[1] !== C.firmwareMajor || fw.slice(2).some(Boolean)) throw new Error('Unreviewed SteelSeries firmware. Only Rival 3 firmware 0.81 is enabled.');
    }
    return this.publish(await this.stableConfig());
  });}
  read():Promise<SteelSeriesDeviceState> {return this.enqueue(async()=>this.publish(await this.stableConfig()));}
  private async write(snapshot:SteelSeriesConfig,build:(c:SteelSeriesConfig)=>{frame:Uint8Array<ArrayBuffer>;expected:SteelSeriesConfig}):Promise<SteelSeriesDeviceState> {
    const before=await this.stableConfig();
    // Re-checked on the fresh read: the displayed snapshot is not trusted at the write boundary.
    if (before.issues.length) throw new Error(`SteelSeries is read-only because a value could not be decoded: ${before.issues.map(issue=>issue.reason).join('; ')}`);
    if (!sameSteelSeriesConfig(before,snapshot)) throw new Error('SteelSeries settings changed since they were displayed. Reconnect and read settings before editing.');
    const {frame,expected}=build(before);if (sameSteelSeriesConfig(before,expected)) return this.publish(before);
    await this.io(()=>this.device.sendReport(0,frame));await this.delay(50);
    // Verify live settings before committing flash, then query hardware again.
    if (!sameSteelSeriesConfig(await this.stableConfig(),expected)) throw new Error('SteelSeries live readback mismatch.');
    await this.io(()=>this.device.sendReport(0,steelSeriesCommand(0x09,0)));await this.delay(200);
    const after=await this.stableConfig();if (!sameSteelSeriesConfig(after,expected)) throw new Error('SteelSeries post-save readback mismatch.');return this.publish(after);
  }
  private snapshot(consent?:{confirm:true}):SteelSeriesConfig {
    if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for SteelSeries writes.');
    if (!this.displayed) throw this.failure ?? new Error('Connect the SteelSeries device first.');
    // Every setter funnels through here, so one gate covers all of them.
    if (this.displayed.issues.length) throw new Error(`SteelSeries is read-only because a value could not be decoded: ${this.displayed.issues.map(issue=>issue.reason).join('; ')}`);
    return structuredClone(this.displayed);
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<SteelSeriesDeviceState> {
    try {const snapshot=this.snapshot(consent);steelSeriesDpiCode(value);const stage=snapshot.table[3];return this.enqueue(()=>this.write(snapshot,c=>encodeSteelSeriesDpi(c,stage,value)));} catch(e) {return Promise.reject(e);}
  }
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<SteelSeriesDeviceState> {
    try {const snapshot=this.snapshot(consent);encodeSteelSeriesDpi(snapshot,stage,value);return this.enqueue(()=>this.write(snapshot,c=>encodeSteelSeriesDpi(c,stage,value)));} catch(e) {return Promise.reject(e);}
  }
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<SteelSeriesDeviceState> {
    try {
      const snapshot=this.snapshot(consent);
      encodeSteelSeriesDpiTable(snapshot,stages);
      const requested=stages.map(({x,y})=>({x,y}));
      return this.enqueue(()=>this.write(snapshot,c=>encodeSteelSeriesDpiTable(c,requested)));
    } catch(error) {return Promise.reject(error);}
  }
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<SteelSeriesDeviceState> {
    try {const snapshot=this.snapshot(consent);encodeSteelSeriesActiveStage(snapshot,stage);return this.enqueue(()=>this.write(snapshot,c=>encodeSteelSeriesActiveStage(c,stage)));} catch(e) {return Promise.reject(e);}
  }
  setPollingRate(value:number,consent?:{confirm:true}):Promise<SteelSeriesDeviceState> {
    try {const snapshot=this.snapshot(consent);encodeSteelSeriesPolling(snapshot,value);return this.enqueue(()=>this.write(snapshot,c=>encodeSteelSeriesPolling(c,value)));} catch(e) {return Promise.reject(e);}
  }
  cancel():void {this.end(new Error('SteelSeries session cancelled.'));}
  async disconnect():Promise<void> {this.cancel();await this.close();}
}
export function createSteelSeriesSession(device:HidDevice,options:SteelSeriesSessionOptions={}):SteelSeriesSession {
  const output=device as OutputDevice;
  if (!matchSteelSeriesAdapter(device) || !['open','close','sendReport','addEventListener','removeEventListener'].every(k=>typeof output[k as keyof OutputDevice]==='function')) throw new Error('No reviewed SteelSeries adapter matches this HID device.');
  return new Session(output,{...options});
}
