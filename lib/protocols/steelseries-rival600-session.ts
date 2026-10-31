import { matchSteelSeriesRival600Adapter } from './steelseries-rival600-match';
export { matchSteelSeriesRival600Adapter } from './steelseries-rival600-match';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {createHidCloser} from './hid-close';
import {RIVAL600,rival600Read,rival600Decode,rival600SameSnapshot,rival600NominalPolling,type Rival600ReadKind,type Rival600Snapshot} from './steelseries-rival600-codec';

interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
export interface Rival600ReadOnlySession extends MouseSession {getRawSnapshot():Rival600Snapshot|null}
const OWNERS=new WeakMap<object,symbol>();
class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('steelseries-rival600');private readonly aborter=new AbortController();private readonly descriptor:string;private readonly timeout:number;private readonly hidApi?:HidApi;
  private snapshot?:Rival600Snapshot;private tail:Promise<unknown>=Promise.resolve();private owned=false;private failure?:Error;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private pending?:{kind:Rival600ReadKind;resolve:(bytes:Uint8Array)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid Rival 600 timeout.');
    this.descriptor=JSON.stringify(device.collections);this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Rival 600 device disconnected.'));};
  private onInput=(event:Event):void=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView};
    if(input.device!==this.device)return;
    try{
      if(input.reportId!==0||!this.pending||!(input.data instanceof DataView))throw new Error('Unexpected Rival 600 input report.');
      const bytes=rival600Decode(this.pending.kind,input.data),pending=this.pending;this.pending=undefined;pending.resolve(bytes);
    }catch(error){this.end(error instanceof Error?error:new Error(String(error)));}
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for Rival 600 reads.');
    if(!matchSteelSeriesRival600Adapter(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('Rival 600 identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('Rival 600 ownership changed.');
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.snapshot=undefined;this.pending?.reject(error);this.pending=undefined;this.aborter.abort();
    this.device.removeEventListener('inputreport',this.onInput);this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Rival600'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Rival 600 session cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Rival 600 timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.end(error instanceof Error?error:new Error(String(error)));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect the Rival 600 first.');}
  private delay():Promise<void> {
    this.connected();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('Rival 600 cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},RIVAL600.spacingMs);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private async query(kind:Rival600ReadKind):Promise<Uint8Array> {
    this.connected();await this.delay();
    return this.io(async()=>{
      this.connected();if(this.pending)throw new Error('Concurrent Rival 600 request.');
      const reply=new Promise<Uint8Array>((resolve,reject)=>{this.pending={kind,resolve,reject};});void reply.catch(()=>undefined);
      await this.device.sendReport(0,Uint8Array.from(rival600Read(kind)));this.connected();return reply;
    });
  }
  private async capture():Promise<Rival600Snapshot> {
    const firmware=await this.query('firmware'),active=await this.query('active'),polling=await this.query('polling'),firmwareTail=await this.query('firmware');
    if(!firmware.every((value,index)=>value===firmwareTail[index]))throw new Error('Rival 600 reported firmware changed during read.');
    return{firmware,firmwareTail,active,polling,activeRaw:active[0],pollingRaw:polling[0]};
  }
  private async readState():Promise<DeviceRuntimeState> {
    this.connected();const first=await this.capture(),second=await this.capture();
    if(!rival600SameSnapshot(first,second))throw new Error('Rival 600 information changed during read. Reconnect before retrying.');
    this.connected();const polling=rival600NominalPolling(second.pollingRaw);
    const telemetry:NonNullable<DeviceRuntimeState['telemetry']>={firmware:RIVAL600.firmware};
    if(second.activeRaw===1||second.activeRaw===2)telemetry.activeStage=second.activeRaw;
    if(polling!==null)telemetry.pollingRateHz=polling;
    const state:DeviceRuntimeState={adapterId:'steelseries-rival600',model:RIVAL600.model,connection:'wired',protocolVersion:'Rival 600 reported 2.52; read-only information',writeMode:'read-only',hardwareVerified:false,telemetry,
      featureIssues:[{feature:'sensor',kind:'limitation',label:{zh:'仅显示固件、活动档和标称回报率',en:'Firmware, active slot and nominal polling only'},message:'DPI reads can change device settings, so they are disabled. These read-only values have not been verified on hardware. Polling is a nominal setting, not a measured frequency.'}]};
    if(second.activeRaw!==1&&second.activeRaw!==2)state.featureIssues!.push({feature:'sensor',kind:'limitation',label:{zh:'活动档读数尚未识别',en:'Unknown active slot value'},message:`Raw active slot ${second.activeRaw} is outside the reviewed values 1 and 2. No active slot is shown.`});
    if(polling===null)state.featureIssues!.push({feature:'polling-rate',kind:'limitation',label:{zh:'回报率读数尚未识别',en:'Unknown polling value'},message:`Raw polling value ${second.pollingRaw} has no reviewed nominal rate. No default rate is assumed.`});
    this.snapshot=structuredClone(second);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.connected();return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('Rival 600 device is already open or opening.');OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);await this.io(()=>{this.opening=this.device.open();return this.opening;});}
    return this.readState();
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.readState());}
  getRawSnapshot():Rival600Snapshot|null {this.check();return this.snapshot?structuredClone(this.snapshot):null;}
  private async rejectWrite():Promise<never>{this.check();throw new Error('Rival 600 adapter is read-only; configuration writes are unavailable.');}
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
  cancel():void{this.end(new Error('Rival 600 session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createSteelSeriesRival600Session(device:HidDevice,options:MouseSessionOptions={}):Rival600ReadOnlySession {
  const output=device as OutputDevice;
  if(!matchSteelSeriesRival600Adapter(device)||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No reviewed Rival 600 control interface.');
  return new Session(output,{...options});
}
