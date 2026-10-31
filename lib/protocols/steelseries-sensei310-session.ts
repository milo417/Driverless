import { matchSteelSeriesSensei310Adapter } from './steelseries-sensei310-match';
export { matchSteelSeriesSensei310Adapter } from './steelseries-sensei310-match';
import {createHidCloser} from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {SENSEI310,copySensei310Bytes,sensei310Read,sensei310DecodeFirmware,sensei310DecodeStatus,sensei310DecodeActive,sensei310DecodeScalar,sensei310SameSettings,sensei310NominalDpi,sensei310NominalPollingRate,type Sensei310ReadKind,type Sensei310Snapshot} from './steelseries-sensei310-codec';

interface OutputDevice extends HidDevice,EventTarget {
  opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>;
}
export interface Sensei310ReadOnlySession extends MouseSession { getRawSnapshot():Sensei310Snapshot|null }
const OWNERS=new WeakMap<object,symbol>();
class UnstableRead extends Error {}
class Sensei310Session extends EventTarget implements Sensei310ReadOnlySession {
  private readonly token=Symbol('steelseries-sensei310');
  private readonly aborter=new AbortController();
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private tail:Promise<unknown>=Promise.resolve();
  private opening?:Promise<void>;
  private closer?:()=>Promise<void>;
  private owned=false;
  private failure?:Error;
  private snapshot?:Sensei310Snapshot;
  private pending?:{resolve:(bytes:Uint8Array)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid Sensei 310 timeout.');
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Sensei 310 device disconnected.'));};
  private onInput=(event:Event):void=>{
    try{
      const input=event as Event&{device:OutputDevice;reportId:number;data:DataView};
      if(input.device!==this.device||input.reportId!==0||!this.pending||!(input.data instanceof DataView)||input.data.byteLength!==64)throw new Error('Unexpected Sensei 310 input report.');
      const bytes=copySensei310Bytes(input.data),pending=this.pending;this.pending=undefined;pending.resolve(bytes);
    }catch(error){this.end(error instanceof Error?error:new Error(String(error)));}
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for experimental Sensei 310 reads.');
    if(!matchSteelSeriesSensei310Adapter(this.device))throw new Error('Sensei 310 identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('Sensei 310 ownership changed.');
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect the Sensei 310 first.');}
  private end(error:Error):void {
    if(this.failure)return;
    this.failure=error;this.snapshot=undefined;this.pending?.reject(error);this.pending=undefined;this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect',this.onUnplug);this.device.removeEventListener('inputreport',this.onInput);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void>{
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Sensei 310'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T>{
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const value=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Sensei 310 cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Sensei 310 communication timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return value;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private delay(milliseconds:number):Promise<void>{
    this.check();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('Sensei 310 cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},milliseconds);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.snapshot=undefined;if(!(error instanceof UnstableRead))this.end(error instanceof Error?error:new Error(String(error)));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private async query(kind:Sensei310ReadKind,stage?:number):Promise<Uint8Array>{
    this.connected();const frame=sensei310Read(kind,stage);await this.delay(10);
    return this.io(async()=>{
      if(this.pending)throw new Error('Concurrent Sensei 310 request.');
      const reply=new Promise<Uint8Array>((resolve,reject)=>{this.pending={resolve,reject};});void reply.catch(()=>undefined);
      await this.device.sendReport(0,Uint8Array.from(frame));this.connected();return reply;
    });
  }
  private async firmware():Promise<Uint8Array>{
    const value=sensei310DecodeFirmware(await this.query('firmware'));
    if(value.version!==SENSEI310.firmware)throw new Error('Unreviewed Sensei 310 firmware. Only reported revision 1.36 is reviewed.');return value.frame;
  }
  private async readSnapshot():Promise<Sensei310Snapshot>{
    const firmware=await this.firmware(),status=sensei310DecodeStatus(await this.query('status'));
    const first=sensei310DecodeScalar(await this.query('slot',1)),second=sensei310DecodeScalar(await this.query('slot',2));
    const active=sensei310DecodeActive(await this.query('active'));
    const polling=sensei310DecodeScalar(await this.query('polling')),mode=sensei310DecodeScalar(await this.query('mode'));
    await this.firmware();
    if(first.value!==status.dpiUnits[0]||second.value!==status.dpiUnits[1]||active.activeStage!==status.activeStage)throw new UnstableRead('Sensei 310 independent settings reads disagree. Read again.');
    return{firmware:SENSEI310.firmware,activeStage:active.activeStage,dpiUnits:status.dpiUnits,pollingSelector:polling.value,mode:mode.value,
      frames:{firmware,status:status.frame,slots:[first.frame,second.frame],active:active.frame,polling:polling.frame,mode:mode.frame}};
  }
  private async stableSnapshot():Promise<Sensei310Snapshot>{
    const first=await this.readSnapshot(),second=await this.readSnapshot();
    if(!sensei310SameSettings(first,second))throw new UnstableRead('Sensei 310 settings changed during read. Read again.');return second;
  }
  private publish(snapshot:Sensei310Snapshot):DeviceRuntimeState {
    this.connected();
    const stages=snapshot.dpiUnits.map(sensei310NominalDpi),current=stages[snapshot.activeStage-1],polling=sensei310NominalPollingRate(snapshot.pollingSelector);
    const telemetry:NonNullable<DeviceRuntimeState['telemetry']>={firmware:SENSEI310.firmware,activeStage:snapshot.activeStage};
    if(typeof current==='number'){telemetry.dpiX=current;telemetry.dpiY=current;}
    if(stages.every((value):value is number=>value!==null))telemetry.dpiStages=stages.map(x=>({x,y:x}));
    if(polling!==null)telemetry.pollingRateHz=polling;
    const state:DeviceRuntimeState={adapterId:'steelseries-sensei310',model:SENSEI310.model,connection:'wired',protocolVersion:'Sensei 310 1.36; nominal configuration telemetry; read-only native GETs',hardwareVerified:false,writeMode:'read-only',telemetry};
    if(stages.some(value=>value===null))(state.featureIssues??=[]).push({feature:'dpi',kind:'limitation',label:{zh:'DPI 存储值超出已核验范围',en:'Unreviewed stored DPI value'},message:`Stored native CPI register bytes: ${snapshot.dpiUnits.join(', ')}. Only raw 0..119 have a reviewed nominal DPI conversion; unknown entries are omitted. Writes remain unavailable.`});
    if(polling===null)(state.featureIssues??=[]).push({feature:'polling-rate',kind:'limitation',label:{zh:'回报率选择值尚未核验',en:'Unreviewed polling selector'},message:`Native polling selector: ${snapshot.pollingSelector} is outside reviewed 1..4; nominal Hz is unavailable. Writes remain unavailable.`});
    this.snapshot=structuredClone(snapshot);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.connected();return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){
      if(this.device.opened||OWNERS.has(this.device))throw new Error('Sensei 310 is already open or opening in another session.');
      OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);
      await this.io(()=>{this.opening=this.device.open();return this.opening;});await this.delay(200);
    }
    return this.publish(await this.stableSnapshot());
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>this.publish(await this.stableSnapshot()));}
  getRawSnapshot():Sensei310Snapshot|null{this.check();return this.snapshot?structuredClone(this.snapshot):null;}
  setDpi():Promise<DeviceRuntimeState>{return Promise.reject(new Error('Sensei 310 is read-only; DPI writes are not implemented.'));}
  setPollingRate():Promise<DeviceRuntimeState>{return Promise.reject(new Error('Sensei 310 is read-only; polling writes are not implemented.'));}
  cancel():void{this.end(new Error('Sensei 310 session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createSteelSeriesSensei310Session(device:HidDevice,options:MouseSessionOptions={}):Sensei310ReadOnlySession{
  const output=device as OutputDevice;
  if(!matchSteelSeriesSensei310Adapter(device)||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No reviewed Sensei 310 adapter matches this HID device.');
  return new Sensei310Session(output,{...options});
}
