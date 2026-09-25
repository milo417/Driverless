import type {HidApi,HidDevice} from '../../lib/hid';
import {createHidCloser} from '../../lib/protocols/hid-close';
import type {HidHost} from '../../lib/protocols/core/transport';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from '../../lib/protocols/runtime';
import {GLORIOUS_V2PRO_INFO_SOURCE,gloriousV2ProInfoCandidate,gloriousV2ProInfoTransport,encodeGloriousV2ProInfo,decodeGloriousV2ProFirmware,decodeGloriousV2ProBattery,type GloriousV2ProInfoCandidate} from './glorious-v2pro-info';

interface FeatureDevice extends HidDevice {
  opened:boolean;open():Promise<void>;close():Promise<void>;
  sendFeatureReport(id:number,data:BufferSource):Promise<void>;
  receiveFeatureReport(id:number):Promise<DataView>;
}
const OWNERS=new WeakMap<object,symbol>();
export function matchGloriousV2ProInfo(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=gloriousV2ProInfoCandidate(device);
  return candidate&&gloriousV2ProInfoTransport(device)?{...candidate,adapterId:'glorious-v2pro-info',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',evidence:[GLORIOUS_V2PRO_INFO_SOURCE]}:null;
}
class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('glorious-v2pro-info');
  private readonly aborter=new AbortController();
  private readonly timeout:number;
  private readonly descriptor:string;
  private readonly hidApi?:HidHost;
  private owned=false;
  private failure?:Error;
  private opening?:Promise<void>;
  private closer?:()=>Promise<void>;
  private tail:Promise<unknown>=Promise.resolve();
  constructor(private readonly device:FeatureDevice,private readonly candidate:GloriousV2ProInfoCandidate,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid Glorious information timeout.');
    this.descriptor=JSON.stringify(device.collections);
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Glorious device disconnected.'));};
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for Glorious information reads.');
    if(this.device.vendorId!==this.candidate.vendorId||this.device.productId!==this.candidate.productId||!gloriousV2ProInfoTransport(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('Glorious identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('Glorious information ownership changed.');
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.aborter.abort();this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Glorious information'});
    return this.closer();
  }
  private async io<T>(action:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{return await Promise.race([Promise.resolve().then(()=>{this.check();return action();}).then(result=>{this.check();return result;}),new Promise<never>((_,reject)=>{
      abort=()=>reject(this.failure??new Error('Glorious information cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>{const error=new Error('Glorious information read timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
    })]);}finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private delay(milliseconds:number):Promise<void> {
    this.check();return new Promise((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('Glorious information cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},milliseconds);this.aborter.signal.addEventListener('abort',abort,{once:true});});
  }
  private enqueue<T>(action:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await action();}catch(error){const failure=error instanceof Error?error:new Error(String(error));this.end(failure);throw failure;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private async query(kind:'firmware'|'battery'):Promise<DataView> {
    this.check();if(!this.owned||!this.device.opened)throw new Error('Connect Glorious information first.');
    await this.io(()=>this.device.sendFeatureReport(0,encodeGloriousV2ProInfo(kind)));
    await this.delay(kind==='firmware'?20:50);
    const response=await this.io(()=>this.device.receiveFeatureReport(0));
    await this.delay(kind==='firmware'?150:50);this.check();return response;
  }
  private async snapshot():Promise<DeviceRuntimeState> {
    const firmware=decodeGloriousV2ProFirmware(await this.query('firmware'));
    const response=await this.query('battery');let battery:ReturnType<typeof decodeGloriousV2ProBattery>|undefined,powerIssue=false;
    try{battery=decodeGloriousV2ProBattery(response);}catch{powerIssue=true;}
    const lastFirmware=decodeGloriousV2ProFirmware(await this.query('firmware'));
    if(firmware!==lastFirmware)throw new Error('Glorious firmware identity changed during information reads.');
    const state:DeviceRuntimeState={adapterId:'glorious-v2pro-info',model:this.candidate.model,connection:'wired',protocolVersion:'CORE V2Pro information only',writeMode:'read-only',hardwareVerified:false,
      telemetry:{firmware,...(battery?{batteryPercent:battery.percent,...(battery.charging===undefined?{}:{charging:battery.charging})}:{})},
      featureIssues:[{feature:'sensor',kind:'limitation',message:'Only firmware and battery information are implemented. Configuration GET and independent write verification remain unconfirmed.',label:{zh:'当前仅读取固件版本和电量。DPI、回报率及配置写入尚未接入。',en:'Firmware and battery information only. DPI, polling and configuration writes are not implemented.'}},...(powerIssue?[{feature:'power' as const,message:'Battery response was invalid; no default value was substituted.'}]:[])]};
    this.check();this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return state;
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('Glorious device is already open or opening.');OWNERS.set(this.device,this.token);this.owned=true;await this.io(()=>{this.opening=this.device.open();return this.opening;});}
    return this.snapshot();
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.snapshot());}
  setDpi():Promise<never>{return Promise.reject(new Error('This Glorious adapter is information-only.'));}
  setPollingRate():Promise<never>{return Promise.reject(new Error('This Glorious adapter is information-only.'));}
  cancel():void{this.end(new Error('Glorious information session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createGloriousV2ProInfoSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const candidate=gloriousV2ProInfoCandidate(device),endpoint=device as FeatureDevice;
  if(!candidate||!gloriousV2ProInfoTransport(device)||!['open','close','sendFeatureReport','receiveFeatureReport'].every(key=>typeof endpoint[key as keyof FeatureDevice]==='function'))throw new Error('No reviewed Glorious V2Pro information interface.');
  return new Session(endpoint,candidate,{...options});
}
