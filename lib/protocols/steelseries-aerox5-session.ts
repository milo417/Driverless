import { matchSteelSeriesAerox5Adapter } from './steelseries-aerox5-match';
export { matchSteelSeriesAerox5Adapter } from './steelseries-aerox5-match';
import {createHidCloser} from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {AEROX5,aerox5Read,copyAerox5Bytes,aerox5DecodeFirmware,aerox5DecodeTable,aerox5DecodeSlot,aerox5DecodeActive,aerox5DecodePolling,aerox5SameSettings,aerox5NominalDpi,aerox5NominalPollingRate,type Aerox5ReadKind,type Aerox5Snapshot} from './steelseries-aerox5-codec';

interface OutputDevice extends HidDevice,EventTarget {
  opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>;
}
export interface Aerox5ReadOnlySession extends MouseSession {getRawSnapshot():Aerox5Snapshot|null}
const OWNERS=new WeakMap<object,symbol>();
class UnstableRead extends Error {}
class Aerox5Session extends EventTarget implements Aerox5ReadOnlySession {
  private readonly token=Symbol('steelseries-aerox5');
  private readonly aborter=new AbortController();
  private readonly timeout:number;
  private readonly descriptor:string;
  private readonly hidApi?:HidApi;
  private tail:Promise<unknown>=Promise.resolve();
  private opening?:Promise<void>;
  private closer?:()=>Promise<void>;
  private owned=false;
  private failure?:Error;
  private snapshot?:Aerox5Snapshot;
  private pending?:{resolve:(bytes:Uint8Array)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid Aerox 5 timeout.');
    this.descriptor=JSON.stringify(device.collections);
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Aerox 5 device disconnected.'));};
  private onInput=(event:Event):void=>{
    try{
      const input=event as Event&{device:OutputDevice;reportId:number;data:DataView};
      if(input.device!==this.device||input.reportId!==0||!this.pending||!(input.data instanceof DataView)||input.data.byteLength!==64)throw new Error('Unexpected Aerox 5 input report.');
      const bytes=copyAerox5Bytes(input.data),pending=this.pending;this.pending=undefined;pending.resolve(bytes);
    }catch(error){this.end(error instanceof Error?error:new Error(String(error)));}
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for experimental Aerox 5 reads.');
    if(!matchSteelSeriesAerox5Adapter(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('Aerox 5 identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('Aerox 5 ownership changed.');
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect the Aerox 5 first.');}
  private end(error:Error):void {
    if(this.failure)return;
    this.failure=error;this.snapshot=undefined;this.pending?.reject(error);this.pending=undefined;this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect',this.onUnplug);this.device.removeEventListener('inputreport',this.onInput);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void>{
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Aerox 5'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T>{
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const value=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Aerox 5 cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Aerox 5 communication timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return value;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private delay(milliseconds:number):Promise<void>{
    this.check();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('Aerox 5 cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},milliseconds);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.snapshot=undefined;if(!(error instanceof UnstableRead))this.end(error instanceof Error?error:new Error(String(error)));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private async query(kind:Aerox5ReadKind,index?:number):Promise<Uint8Array>{
    this.connected();const frame=aerox5Read(kind,index);await this.delay(10);
    return this.io(async()=>{
      if(this.pending)throw new Error('Concurrent Aerox 5 request.');
      const reply=new Promise<Uint8Array>((resolve,reject)=>{this.pending={resolve,reject};});void reply.catch(()=>undefined);
      await this.device.sendReport(0,frame);this.connected();return reply;
    });
  }
  private async firmware():Promise<Uint8Array>{return aerox5DecodeFirmware(await this.query('firmware')).frame;}
  private async readSnapshot():Promise<Aerox5Snapshot>{
    const head=await this.firmware(),table=aerox5DecodeTable(await this.query('table'));
    const slots=[];
    for(let index=0;index<5;index++)slots.push(aerox5DecodeSlot(await this.query('slot',index)));
    const active=aerox5DecodeActive(await this.query('active')),polling=aerox5DecodePolling(await this.query('polling')),tail=await this.firmware();
    if(active.active!==table.table.active||slots.some((slot,index)=>slot.enabled!==(index<table.table.count)||slot.code!==table.table.codes[index]))throw new UnstableRead('Aerox 5 independent table, stage or active reads disagree. Read again.');
    return{firmware:AEROX5.firmware,table:table.table,pollingSelector:polling.selector,frames:{firmware:[head,tail],table:table.frame,slots:slots.map(slot=>slot.frame),active:active.frame,polling:polling.frame}};
  }
  private async stableSnapshot():Promise<Aerox5Snapshot>{
    const first=await this.readSnapshot(),second=await this.readSnapshot();
    if(!aerox5SameSettings(first,second))throw new UnstableRead('Aerox 5 settings changed during read. Read again.');return second;
  }
  private publish(snapshot:Aerox5Snapshot):DeviceRuntimeState {
    this.connected();
    const stages=snapshot.table.codes.slice(0,snapshot.table.count).map(aerox5NominalDpi),current=stages[snapshot.table.active],polling=aerox5NominalPollingRate(snapshot.pollingSelector);
    const telemetry:NonNullable<DeviceRuntimeState['telemetry']>={firmware:AEROX5.firmware,activeStage:snapshot.table.active+1};
    if(typeof current==='number'){telemetry.dpiX=current;telemetry.dpiY=current;}
    if(stages.every((value):value is number=>value!==null))telemetry.dpiStages=stages.map(x=>({x,y:x}));
    if(polling!==null)telemetry.pollingRateHz=polling;
    const state:DeviceRuntimeState={adapterId:'steelseries-aerox5',model:AEROX5.model,connection:'wired',protocolVersion:'Aerox 5 1.0.1 +local; nominal configuration telemetry; read-only native GETs',hardwareVerified:false,writeMode:'read-only',telemetry,
      featureIssues:[{feature:'sensor',kind:'limitation',label:{zh:'原厂源码核验的只读配置；未实机验证',en:'Source-reviewed read-only configuration; hardware unverified'},message:'The full reported firmware string1.0.1 +local is checked before and after each round, but +local does not authenticate an image hash. DPI and polling are nominal settings, not physical measurements. All configuration writes remain unavailable.'}]};
    if(stages.some(value=>value===null))state.featureIssues!.push({feature:'dpi',kind:'limitation',label:{zh:'DPI 存储值超出已核验范围',en:'Unreviewed stored DPI value'},message:`Enabled native CPI codes: ${snapshot.table.codes.slice(0,snapshot.table.count).join(', ')}. Only the180 original host dictionary entries have nominal DPI conversions; unknown entries are omitted, never extrapolated.`});
    if(polling===null)state.featureIssues!.push({feature:'polling-rate',kind:'limitation',label:{zh:'回报率选择值尚未核验',en:'Unreviewed polling selector'},message:`Native polling selector${snapshot.pollingSelector} is outside reviewed1..4; nominal Hz is unavailable.`});
    this.snapshot=structuredClone(snapshot);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.connected();return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){
      if(this.device.opened||OWNERS.has(this.device))throw new Error('Aerox 5 is already open or opening in another session.');
      OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);
      await this.io(()=>{this.opening=this.device.open();return this.opening;});await this.delay(500);
    }
    return this.publish(await this.stableSnapshot());
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>this.publish(await this.stableSnapshot()));}
  getRawSnapshot():Aerox5Snapshot|null{this.check();return this.snapshot?structuredClone(this.snapshot):null;}
  private async rejectWrite():Promise<never>{this.check();throw new Error('Aerox 5 is read-only; configuration writes are not implemented.');}
  setDpi():Promise<never>{return this.rejectWrite();}
  setPollingRate():Promise<never>{return this.rejectWrite();}
  setDpiStage():Promise<never>{return this.rejectWrite();}
  setDpiTable():Promise<never>{return this.rejectWrite();}
  setDpiColor():Promise<never>{return this.rejectWrite();}
  setSettingGroup():Promise<never>{return this.rejectWrite();}
  setActiveDpiStage():Promise<never>{return this.rejectWrite();}
  setLiftOffDistance():Promise<never>{return this.rejectWrite();}
  setDebounce():Promise<never>{return this.rejectWrite();}
  setMotionSync():Promise<never>{return this.rejectWrite();}
  setAngleSnapping():Promise<never>{return this.rejectWrite();}
  setAngleTuning():Promise<never>{return this.rejectWrite();}
  setSleepTimeout():Promise<never>{return this.rejectWrite();}
  setButtonMapping():Promise<never>{return this.rejectWrite();}
  setButtonAction():Promise<never>{return this.rejectWrite();}
  setKeyboardBinding():Promise<never>{return this.rejectWrite();}
  setButtonParameters():Promise<never>{return this.rejectWrite();}
  setMacro():Promise<never>{return this.rejectWrite();}
  deleteMacro():Promise<never>{return this.rejectWrite();}
  setMacroBinding():Promise<never>{return this.rejectWrite();}
  cancel():void{this.end(new Error('Aerox 5 session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createSteelSeriesAerox5Session(device:HidDevice,options:MouseSessionOptions={}):Aerox5ReadOnlySession{
  const output=device as OutputDevice;
  if(!matchSteelSeriesAerox5Adapter(device)||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No reviewed ordinary wired Aerox 5 adapter matches this HID device.');
  return new Aerox5Session(output,{...options});
}
