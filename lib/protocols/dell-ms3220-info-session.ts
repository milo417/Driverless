import { matchDellMs3220InfoAdapter, DELL_MS3220_INFO_CANDIDATE } from './dell-ms3220-info-match';
export { DELL_MS3220_INFO_SOURCE, DELL_MS3220_INFO_CANDIDATE, matchDellMs3220InfoAdapter } from './dell-ms3220-info-match';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {createHidCloser} from './hid-close';
import {decodeDellDpemIdentity,dellDpemIdentityQuery,equalDellDpemReports,type DellDpemIdentity} from './dell-dpem-163-codec';
interface FeatureDevice extends HidDevice {opened:boolean;open():Promise<void>;close():Promise<void>;sendFeatureReport(id:number,data:BufferSource):Promise<void>;receiveFeatureReport(id:number):Promise<DataView>}
export interface DellMs3220InfoState extends DeviceRuntimeState {rawSnapshot:{firmwareWord:number;capabilityByte:number;identityReport:number[]}}
const OWNERS=new WeakMap<object,symbol>();
// The native identity response has no transaction nonce. A late Feature promise
// must never cross into a replacement session using the same browser HID object.
const QUARANTINED=new WeakSet<object>();

class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('dell-ms3220-info');private readonly aborter=new AbortController();private readonly descriptor:string;private readonly timeout:number;private readonly hidApi?:HidApi;
  private tail:Promise<unknown>=Promise.resolve();private owned=false;private uncertain=false;private failure?:Error;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  constructor(private readonly device:FeatureDevice,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<30||this.timeout>10000)throw new Error('Invalid Dell information timeout.');
    this.descriptor=JSON.stringify(device.collections);this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Dell information device disconnected.'));};
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for Dell information reads.');
    if(QUARANTINED.has(this.device))throw new Error('Dell information endpoint is quarantined after an uncertain query. Reconnect to obtain a fresh HID object.');
    if(!matchDellMs3220InfoAdapter(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('Dell identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('Dell information ownership changed.');
  }
  private checkOpen():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Dell information device is closed. Connect first.');}
  private end(error:Error):void {
    if(this.failure)return;if(this.uncertain)QUARANTINED.add(this.device);this.failure=error;this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect',this.onUnplug);this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Dell information'});return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Dell information session cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Dell information timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.end(error instanceof Error?error:new Error(String(error)));throw error;}});this.tail=task.catch(()=>undefined);return task;
  }
  private query():Promise<DellDpemIdentity> {
    this.checkOpen();
    return this.io(async()=>{
      this.checkOpen();this.uncertain=true;
      await this.device.sendFeatureReport(8,dellDpemIdentityQuery('wired').slice(1));this.checkOpen();
      // Original wired SET transport at 0x180003470 sleeps 10ms before returning.
      await new Promise<void>(resolve=>setTimeout(resolve,10));this.checkOpen();
      const view=await this.device.receiveFeatureReport(8);this.checkOpen();
      // WebHID allows the returned view to include its report ID. Admit only the
      // actual native 32-byte shape: never synthesize an ID for a 31-byte view.
      if(!(view instanceof DataView)||!(view.buffer instanceof ArrayBuffer)||view.byteLength!==32)throw new Error('Dell identity requires an actual 32-byte Feature report including report ID.');
      const identity=decodeDellDpemIdentity('wired',new Uint8Array(view.buffer,view.byteOffset,view.byteLength));
      this.uncertain=false;return identity;
    });
  }
  private async readState():Promise<DellMs3220InfoState> {
    const first=await this.query(),second=await this.query();
    if(!equalDellDpemReports(first.rawReport,second.rawReport))throw new Error('Dell identity or unknown report bytes changed between independent reads.');
    this.checkOpen();
    const state:DellMs3220InfoState={adapterId:'dell-ms3220-info',model:DELL_MS3220_INFO_CANDIDATE.model,connection:'wired',protocolVersion:'DPeM 1.6.3 wired Feature8 identity',writeMode:'read-only',hardwareVerified:false,
      telemetry:{firmware:`0x${second.firmwareWord.toString(16).padStart(4,'0')} (raw word)`},rawSnapshot:{firmwareWord:second.firmwareWord,capabilityByte:second.capabilityByte,identityReport:Array.from(second.rawReport)},
      featureIssues:[{feature:'sensor',kind:'limitation',message:'Source-derived identity query only; no device has been verified in a browser. The firmware word and capability byte retain their raw encoding.',label:{zh:'仅读取设备身份；固件值按原始编码显示，尚未实机验证。DPI、回报率及配置修改尚未接入。',en:'Identity reads only; firmware is shown in its raw encoding and hardware is unverified. DPI, polling and configuration changes are not implemented.'}}]};
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.checkOpen();return structuredClone(state);
  }
  connect():Promise<DellMs3220InfoState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('Dell device is already open or opening.');OWNERS.set(this.device,this.token);this.owned=true;await this.io(()=>{this.opening=this.device.open();return this.opening;});}
    return this.readState();
  });}
  read():Promise<DellMs3220InfoState>{return this.enqueue(()=>this.readState());}
  setDpi():Promise<never>{return Promise.reject(new Error('Dell information adapter is read-only.'));}
  setPollingRate():Promise<never>{return Promise.reject(new Error('Dell information adapter is read-only.'));}
  cancel():void{this.end(new Error('Dell information session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createDellMs3220InfoSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const feature=device as FeatureDevice;
  if(!matchDellMs3220InfoAdapter(device)||!['open','close','sendFeatureReport','receiveFeatureReport'].every(key=>typeof feature[key as keyof FeatureDevice]==='function'))throw new Error('No reviewed Dell MS3220 information interface.');
  return new Session(feature,{...options});
}
