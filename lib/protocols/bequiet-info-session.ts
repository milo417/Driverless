import { matchBequietInfoAdapter } from './bequiet-info-match';
export { BEQUIET_INFO_SOURCE, BEQUIET_INFO_CANDIDATES, matchBequietInfoAdapter } from './bequiet-info-match';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {createHidCloser} from './hid-close';
import {decodeBequietInfoReply,encodeBequietInfoGet,decodeBequietBatteryReply,encodeBequietBatteryGet,type BequietInfoReply,type BequietBatteryReply} from './bequiet-info-codec';
export interface BequietInfoState extends DeviceRuntimeState {rawSnapshot:{identityBody:number[];batteryReport:number[];levelRaw:number;chargingRaw:number}}
export interface BequietInfoSession extends MouseSession {connect():Promise<BequietInfoState>;read():Promise<BequietInfoState>}
interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
const OWNERS=new WeakMap<object,symbol>();
// Never recycle IDs on the same HID object after cancel/replacement: a late frame must not match a new query.
const LAST_REQUEST=new WeakMap<object,number>();
class Session extends EventTarget implements BequietInfoSession {
  private readonly token=Symbol('bequiet-info');private readonly aborter=new AbortController();private readonly descriptor:string;private readonly timeout:number;private readonly hidApi?:HidApi;
  private tail:Promise<unknown>=Promise.resolve();private owned=false;private failure?:Error;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private readonly vendorId:number;private readonly productId:number;
  private pending?:{requestId:number;kind:'identity'|'battery';resolve:(reply:BequietInfoReply|BequietBatteryReply)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:MouseSessionOptions){
    super();this.vendorId=device.vendorId;this.productId=device.productId;this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid be quiet information timeout.');
    this.descriptor=JSON.stringify(device.collections);this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('be quiet information device disconnected.'));};
  private onInput=(event:Event):void=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView};if(input.device!==this.device||input.reportId!==0)return;
    try{
      if(!this.pending||!(input.data instanceof DataView)||input.data.byteLength!==64)throw new Error('Unexpected be quiet information input or report length.');
      const bytes=new Uint8Array(input.data.buffer,input.data.byteOffset,input.data.byteLength).slice(),reply=this.pending.kind==='identity'?decodeBequietInfoReply(bytes,this.pending.requestId,this.device.productId):decodeBequietBatteryReply(bytes,this.pending.requestId);
      const pending=this.pending;this.pending=undefined;pending.resolve(reply);
    }catch(error){this.end(error instanceof Error?error:new Error(String(error)));}
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for be quiet information reads.');
    if(this.device.vendorId!==this.vendorId||this.device.productId!==this.productId||!matchBequietInfoAdapter(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('be quiet identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('be quiet information ownership changed.');
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.pending?.reject(error);this.pending=undefined;this.aborter.abort();
    this.device.removeEventListener('inputreport',this.onInput);this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'be quiet information'});return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('be quiet information session cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('be quiet information timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.end(error instanceof Error?error:new Error(String(error)));throw error;}});this.tail=task.catch(()=>undefined);return task;
  }
  private query(kind:'identity'):Promise<BequietInfoReply>;
  private query(kind:'battery'):Promise<BequietBatteryReply>;
  private query(kind:'identity'|'battery'):Promise<BequietInfoReply|BequietBatteryReply> {
    this.check();if(!this.owned||!this.device.opened||this.pending)throw new Error('Connect be quiet information first.');
    const requestId=(LAST_REQUEST.get(this.device)??0)+1;if(requestId>255)throw new Error('be quiet information request IDs exhausted. Reconnect the device to obtain a fresh HID object.');LAST_REQUEST.set(this.device,requestId);
    const request=kind==='identity'?encodeBequietInfoGet(requestId):encodeBequietBatteryGet(requestId);
    return this.io(async()=>{
      const reply=new Promise<BequietInfoReply|BequietBatteryReply>((resolve,reject)=>{this.pending={requestId,kind,resolve,reject};});void reply.catch(()=>undefined);
      await this.device.sendReport(0,request);this.check();return reply;
    });
  }
  private async readState():Promise<BequietInfoState> {
    if((LAST_REQUEST.get(this.device)??0)>252)throw new Error('be quiet information request IDs exhausted. Reconnect the device to obtain a fresh HID object.');
    const first=await this.query('identity'),battery=await this.query('battery'),second=await this.query('identity');if(!first.comparable.every((value,index)=>value===second.comparable[index]))throw new Error('be quiet information or unknown padding changed between independent reads.');
    this.check();if(!this.device.opened)throw new Error('be quiet information device closed before publication.');
    const match=matchBequietInfoAdapter(this.device)!;
    const state:BequietInfoState={adapterId:'bequiet-info',model:match.model,connection:'wired',protocolVersion:`QLink anonymous DEVICE_INFO/1; raw identity ${Array.from(second.identity,value=>value.toString(16).padStart(2,'0')).join(' ')}`,
      writeMode:'read-only',hardwareVerified:false,telemetry:{firmware:'1.34.0',...(battery.batteryPercent===undefined?{}:{batteryPercent:battery.batteryPercent})},
      rawSnapshot:{identityBody:Array.from(second.identity),batteryReport:Array.from(battery.batteryReport),levelRaw:battery.levelRaw,chargingRaw:battery.chargingRaw},
      featureIssues:[{feature:'sensor',kind:'limitation',message:'Source1.34 identity and cached battery reads only; hardware unverified. No lease, mode or settings operations.',label:{zh:'仅读取固件身份和缓存电量，未实机验证。DPI、回报率及配置修改尚未接入。',en:'Firmware identity and cached battery reads only; hardware unverified. DPI, polling and configuration changes are not implemented.'}},
        ...(battery.batteryPercent===undefined?[{feature:'power' as const,kind:'limitation' as const,message:'Battery level is outside the known percent range; raw bytes are retained.',label:{zh:'电量编码未知，已保留原始值。',en:'Unknown battery level code; raw values are retained.'}}]:[])]};
    if(battery.batteryPercent!==undefined)state.featureMeta={telemetry:{batteryPercent:{schemaVersion:1,observation:'cached-response',evidenceIds:['research/artifacts/bequiet-info-admission-20261021.json','research/artifacts/bequiet-battery-readonly-20261021.json'],sourceFirmware:state.telemetry!.firmware}}};
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.check();if(!this.device.opened)throw new Error('be quiet information device closed before publication.');return structuredClone(state);
  }
  connect():Promise<BequietInfoState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('be quiet device is already open or opening.');OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);await this.io(()=>{this.opening=this.device.open();return this.opening;});}
    return this.readState();
  });}
  read():Promise<BequietInfoState>{return this.enqueue(()=>this.readState());}
  setDpi():Promise<never>{return Promise.reject(new Error('be quiet information adapter is read-only.'));}
  setPollingRate():Promise<never>{return Promise.reject(new Error('be quiet information adapter is read-only.'));}
  cancel():void{this.end(new Error('be quiet information session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createBequietInfoSession(device:HidDevice,options:MouseSessionOptions={}):BequietInfoSession {
  const output=device as OutputDevice;
  if(!matchBequietInfoAdapter(device)||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No reviewed direct be quiet information interface.');return new Session(output,{...options});
}
