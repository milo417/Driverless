import { matchSteelSeriesSenseiTenAdapter } from './steelseries-sensei-ten-match';
export { matchSteelSeriesSenseiTenAdapter } from './steelseries-sensei-ten-match';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {createHidCloser} from './hid-close';
import {SENSEI_TEN,senseiTenRead,senseiTenDecode,senseiTenDpiFactor,senseiTenSameSnapshot,senseiTenNominalDpi,senseiTenNominalPolling,type SenseiTenReadKind,type SenseiTenSnapshot} from './steelseries-sensei-ten-codec';

interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
export interface SenseiTenReadOnlySession extends MouseSession {getRawSnapshot():SenseiTenSnapshot|null}
const OWNERS=new WeakMap<object,symbol>();
class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('steelseries-sensei-ten');private readonly aborter=new AbortController();private readonly descriptor:string;private readonly timeout:number;private readonly hidApi?:HidApi;
  private snapshot?:SenseiTenSnapshot;private tail:Promise<unknown>=Promise.resolve();private owned=false;private failure?:Error;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private pending?:{kind:SenseiTenReadKind;resolve:(bytes:Uint8Array)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid Sensei Ten timeout.');
    this.descriptor=JSON.stringify(device.collections);this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Sensei Ten device disconnected.'));};
  private onInput=(event:Event):void=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView};
    if(input.device!==this.device)return;
    try{
      if(input.reportId!==0||!this.pending||!(input.data instanceof DataView))throw new Error('Unexpected Sensei Ten input report.');
      const bytes=senseiTenDecode(this.pending.kind,input.data),pending=this.pending;this.pending=undefined;pending.resolve(bytes);
    }catch(error){this.end(error instanceof Error?error:new Error(String(error)));}
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for Sensei Ten reads.');
    if(!matchSteelSeriesSenseiTenAdapter(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('Sensei Ten identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('Sensei Ten ownership changed.');
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.snapshot=undefined;this.pending?.reject(error);this.pending=undefined;this.aborter.abort();
    this.device.removeEventListener('inputreport',this.onInput);this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Sensei Ten'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Sensei Ten session cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Sensei Ten timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.end(error instanceof Error?error:new Error(String(error)));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect the Sensei Ten first.');}
  private delay():Promise<void> {
    this.connected();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('Sensei Ten cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},SENSEI_TEN.spacingMs);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private async query(kind:SenseiTenReadKind):Promise<Uint8Array> {
    this.connected();await this.delay();
    return this.io(async()=>{
      this.connected();if(this.pending)throw new Error('Concurrent Sensei Ten request.');
      const reply=new Promise<Uint8Array>((resolve,reject)=>{this.pending={kind,resolve,reject};});void reply.catch(()=>undefined);
      await this.device.sendReport(0,Uint8Array.from(senseiTenRead(kind)));this.connected();return reply;
    });
  }
  private async capture():Promise<SenseiTenSnapshot> {
    const firmware=await this.query('firmware'),dpi=await this.query('dpi'),polling=await this.query('polling'),firmwareTail=await this.query('firmware');
    if(!firmware.every((value,index)=>value===firmwareTail[index]))throw new Error('Sensei Ten firmware changed during read.');
    return{firmware,firmwareTail,dpi,polling,enableMask:dpi[0],activeStage:dpi[1],dpiFactors:Array.from({length:5},(_,slot)=>senseiTenDpiFactor(dpi,slot)),pollingCode:polling[0]};
  }
  private async readState():Promise<DeviceRuntimeState> {
    this.connected();const first=await this.capture(),second=await this.capture();
    if(!senseiTenSameSnapshot(first,second))throw new Error('Sensei Ten settings changed during read. Reconnect before retrying.');
    this.connected();const activeEnabled=!!(second.enableMask&(1<<(second.activeStage-1))),current=activeEnabled?senseiTenNominalDpi(second.dpiFactors[second.activeStage-1]):null,polling=senseiTenNominalPolling(second.pollingCode);
    const enabledCount=[1,3,7,15,31].indexOf(second.enableMask)+1,stages=second.dpiFactors.slice(0,enabledCount).map(senseiTenNominalDpi);
    const telemetry:NonNullable<DeviceRuntimeState['telemetry']>={firmware:SENSEI_TEN.firmware};
    if(activeEnabled)telemetry.activeStage=second.activeStage;
    if(current!==null){telemetry.dpiX=current;telemetry.dpiY=current;}
    if(enabledCount>0&&stages.every((value):value is number=>value!==null))telemetry.dpiStages=stages.map(x=>({x,y:x}));
    if(polling!==null)telemetry.pollingRateHz=polling;
    const state:DeviceRuntimeState={adapterId:'steelseries-sensei-ten',model:SENSEI_TEN.model,connection:'wired',protocolVersion:'Sensei Ten nominal0.11; own native GETs; configured telemetry',writeMode:'read-only',hardwareVerified:false,telemetry,
      featureIssues:[{feature:'dpi',kind:'limitation',label:{zh:'仅读取配置值；禁用档位原始值保留',en:'Configured values only; disabled slots retained raw'},message:'DPI is the original nominal factor × 50, not measured sensitivity. Stage telemetry includes only a fully interpreted enabled prefix. All five raw slots and the enable mask remain in the session snapshot. Writes are unavailable.'},
        {feature:'polling-rate',kind:'limitation',label:{zh:'回报率为读取的配置值，非实测',en:'Polling is a configured value, not measured'},message:'Only native polling codes1..4 have a reviewed nominal Hz conversion. Firmware reports nominal0.11 without a build hash; no full-image authentication is claimed. Writes are unavailable.'}]};
    if(current===null||enabledCount===0||stages.some(value=>value===null))state.featureIssues!.push({feature:'dpi',kind:'limitation',label:{zh:'未知 DPI 或启用掩码未投射为档位',en:'Unknown DPI or enable mask omitted from stage telemetry'},message:`Raw enable mask=${second.enableMask}; factors=${second.dpiFactors.join(',')}. Unknown or zero factors are not replaced with defaults.`});
    if(polling===null)state.featureIssues!.push({feature:'polling-rate',kind:'limitation',label:{zh:'未知回报率编码未换算',en:'Unknown polling code is not converted'},message:`Raw polling code=${second.pollingCode}; no default rate is assumed.`});
    this.snapshot=structuredClone(second);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.connected();return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('Sensei Ten device is already open or opening.');OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);await this.io(()=>{this.opening=this.device.open();return this.opening;});}
    return this.readState();
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.readState());}
  getRawSnapshot():SenseiTenSnapshot|null {this.check();return this.snapshot?structuredClone(this.snapshot):null;}
  setDpi():Promise<never>{return Promise.reject(new Error('Sensei Ten adapter is read-only.'));}
  setPollingRate():Promise<never>{return Promise.reject(new Error('Sensei Ten adapter is read-only.'));}
  cancel():void{this.end(new Error('Sensei Ten session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createSteelSeriesSenseiTenSession(device:HidDevice,options:MouseSessionOptions={}):SenseiTenReadOnlySession {
  const output=device as OutputDevice;
  if(!matchSteelSeriesSenseiTenAdapter(device)||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No reviewed Sensei Ten control interface.');
  return new Session(output,{...options});
}
