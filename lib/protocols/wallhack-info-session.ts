import { WALLHACK_INFO_CANDIDATE, matchWallhackInfoAdapter } from './wallhack-info-match';
export { WALLHACK_INFO_SOURCE, WALLHACK_INFO_CANDIDATE, matchWallhackInfoAdapter } from './wallhack-info-match';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {createHidCloser} from './hid-close';
interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
const OWNERS=new WeakMap<object,symbol>();
interface Snapshot {basic:Uint8Array;version:Uint8Array}
const same=(a:Snapshot,b:Snapshot)=>a.basic.every((value,index)=>value===b.basic[index])&&a.version.every((value,index)=>value===b.version[index]);
function validateIdentity(snapshot:Snapshot):void {
  const {basic,version}=snapshot,c=WALLHACK_INFO_CANDIDATE;
  if(basic.length!==30||version.length!==6||basic[0]!==0xaa||basic[1]!==0x55||basic[5]!==8||(basic[21]|basic[22]<<8)!==c.vendorId||(basic[23]|basic[24]<<8)!==c.productId)throw new Error('WALLHACK basic identity or reviewed matrix does not match M-001.');
  if(c.firmware.some((value,index)=>value!==(version[index*2]<<8|version[index*2+1])))throw new Error('Unreviewed WALLHACK firmware tuple. Only mouse57/receiver40/NXP53 is admitted.');
}
class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('wallhack-info');private readonly aborter=new AbortController();private readonly descriptor:string;private readonly timeout:number;private readonly hidApi?:HidApi;
  private tail:Promise<unknown>=Promise.resolve();private owned=false;private failure?:Error;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private pending?:{command:number;resolve:(bytes:Uint8Array)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid WALLHACK information timeout.');
    this.descriptor=JSON.stringify(device.collections);this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('WALLHACK device disconnected.'));};
  private onInput=(event:Event):void=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView};
    // The original port also receives report3 motion/rank events. They cannot answer report4 queries.
    if(input.device!==this.device||input.reportId!==4)return;
    try{
      if(!this.pending||!(input.data instanceof DataView)||input.data.byteLength!==63)throw new Error('Unexpected WALLHACK information report.');
      const bytes=new Uint8Array(input.data.buffer,input.data.byteOffset,input.data.byteLength).slice();
      if(bytes[0]!==0||bytes[1]!==0||bytes[2]!==this.pending.command||bytes[6]!==0)throw new Error('WALLHACK information response command or status mismatch.');
      const pending=this.pending;this.pending=undefined;pending.resolve(bytes);
    }catch(error){this.end(error instanceof Error?error:new Error(String(error)));}
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for WALLHACK information reads.');
    if(!matchWallhackInfoAdapter(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('WALLHACK identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('WALLHACK information ownership changed.');
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.pending?.reject(error);this.pending=undefined;this.aborter.abort();
    this.device.removeEventListener('inputreport',this.onInput);this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'WALLHACK information'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('WALLHACK information session cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('WALLHACK information timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.end(error instanceof Error?error:new Error(String(error)));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private query(command:0xa3|0xbc):Promise<Uint8Array> {
    this.check();if(!this.owned||!this.device.opened||this.pending)throw new Error('Connect WALLHACK information first.');
    const request=new Uint8Array(63);request[2]=command;
    return this.io(async()=>{
      const reply=new Promise<Uint8Array>((resolve,reject)=>{this.pending={command,resolve,reject};});void reply.catch(()=>undefined);
      await this.device.sendReport(4,request);this.check();return reply;
    });
  }
  private async capture():Promise<Snapshot> {
    const basic=(await this.query(0xa3)).slice(7,37),version=(await this.query(0xbc)).slice(7,13);const snapshot={basic,version};validateIdentity(snapshot);return snapshot;
  }
  private async readState():Promise<DeviceRuntimeState> {
    const first=await this.capture(),second=await this.capture();if(!same(first,second))throw new Error('WALLHACK identity or firmware changed during information read.');
    this.check();const state:DeviceRuntimeState={adapterId:'wallhack-info',model:WALLHACK_INFO_CANDIDATE.model,connection:'unknown',protocolVersion:'Terminal report4; information only',writeMode:'read-only',hardwareVerified:false,
      telemetry:{firmware:`mouse=${second.version[0]<<8|second.version[1]}; receiver=${second.version[2]<<8|second.version[3]}; NXP=${second.version[4]<<8|second.version[5]}`},featureIssues:[{feature:'sensor',kind:'limitation',message:'Only live identity and the complete firmware tuple are admitted. Stored custom DPI/polling are not proven current settings; configuration transactions remain unconfirmed.',label:{zh:'当前仅读取设备身份和固件版本。DPI、回报率及配置写入尚未接入。',en:'Live identity and firmware information only. DPI, polling and configuration writes are not implemented.'}}]};
    if(!this.device.opened)throw new Error('WALLHACK information device closed before publication.');this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.check();if(!this.device.opened)throw new Error('WALLHACK information device closed before publication.');return state;
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('WALLHACK device is already open or opening.');OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);await this.io(()=>{this.opening=this.device.open();return this.opening;});}
    return this.readState();
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.readState());}
  setDpi():Promise<never>{return Promise.reject(new Error('WALLHACK information adapter is read-only.'));}
  setPollingRate():Promise<never>{return Promise.reject(new Error('WALLHACK information adapter is read-only.'));}
  cancel():void{this.end(new Error('WALLHACK information session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createWallhackInfoSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const output=device as OutputDevice;
  if(!matchWallhackInfoAdapter(device)||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No reviewed WALLHACK information interface.');
  return new Session(output,{...options});
}
