import { matchHtmAdapter } from './gwolves-htm-match';
export { HTM_ENDPOINTS, matchHtmAdapter, groupHtmChooserSelection } from './gwolves-htm-match';
import type { HidApi, HidDevice } from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import { hidDeviceIncludes } from './hid-feature-group';
import {HTM_COMMAND_REPORT,HTM_DATA_REPORT,decodeHtmActiveProfile,decodeHtmProfile,encodeHtmActiveProfileRead,encodeHtmProfileRead,sameHtmProfile,type HtmProfile} from './gwolves-htm-codec';
type Device=HidDevice&{opened:boolean;open():Promise<void>;close():Promise<void>;sendFeatureReport(id:number,data:BufferSource):Promise<void>;receiveFeatureReport(id:number):Promise<DataView>};
const owners=new WeakMap<object,symbol>();

class Session extends EventTarget implements MouseSession {
  private token=Symbol('htm-readback');private owned=false;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private failure?:Error;private aborter=new AbortController();private tail:Promise<unknown>=Promise.resolve();
  private timeout:number;private hid?:HidApi;
  constructor(private device:Device,private match:RuntimeAdapterMatch,private options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid HTM timeout.');
    this.hid=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hid?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event)=>{if(hidDeviceIncludes(this.device,(event as Event&{device:HidDevice}).device))this.end(new Error('HTM configuration interface disconnected.'));};
  private checkOpen():void {
    this.check();
    if(!this.device.opened)throw new Error('HTM device closed before publication.');
  }
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for experimental HTM reads.');
    const match=matchHtmAdapter(this.device);
    if(!match||match.vendorId!==this.match.vendorId||match.productId!==this.match.productId)throw new Error('HTM identity or descriptor changed.');
    if(this.owned&&owners.get(this.device)!==this.token)throw new Error('HTM session ownership changed.');
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&owners.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(owners.get(this.device)===this.token)owners.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'HTM'});
    return this.closer();
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.aborter.abort();this.hid?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const value=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('HTM read cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('HTM read timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return value;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private delay():Promise<void> {
    this.check();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('HTM read cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},20);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const cause=error instanceof Error?error:new Error(String(error));this.end(cause);throw cause;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private async query(command:Uint8Array<ArrayBuffer>,reportId:number):Promise<DataView> {
    this.check();if(!this.owned||!this.device.opened)throw new Error('Connect HTM before reading settings.');
    await this.io(()=>this.device.sendFeatureReport(HTM_COMMAND_REPORT,command));await this.delay();
    const result=await this.io(()=>this.device.receiveFeatureReport(reportId));await this.delay();return result;
  }
  private async sample():Promise<{activeProfile:number;record:HtmProfile}> {
    const activeProfile=decodeHtmActiveProfile(await this.query(encodeHtmActiveProfileRead(),HTM_COMMAND_REPORT));
    const record=decodeHtmProfile(await this.query(encodeHtmProfileRead(activeProfile),HTM_DATA_REPORT));
    if(decodeHtmActiveProfile(await this.query(encodeHtmActiveProfileRead(),HTM_COMMAND_REPORT))!==activeProfile)throw new Error('HTM active profile changed during the read. Reconnect to refresh.');
    return {activeProfile,record};
  }
  private async readState():Promise<DeviceRuntimeState> {
    const first=await this.sample(),last=await this.sample();
    if(first.activeProfile!==last.activeProfile||!sameHtmProfile(first.record,last.record))throw new Error('HTM configuration changed during the read. Reconnect to refresh.');
    this.check();const {activeProfile,record}=last;
    const state:DeviceRuntimeState={adapterId:this.match.adapterId,model:this.match.model,connection:'wired',protocolVersion:'HTM MsFw4 / readback only',settingsTarget:`htm:active-profile:${activeProfile}`,hardwareVerified:false,writeMode:'read-only',telemetry:{activeProfile},featureIssues:[...record.issues,
      {feature:'profile',kind:'limitation',label:{zh:'仅提供配置读取；写入目标关联尚未验证。',en:'Readback only; write-target association remains unverified.'},message:'HTM settings writes, buttons and macros are not implemented.'}]};
    if(record.pollingRate!==undefined)state.telemetry!.pollingRateHz=record.pollingRate;
    if(record.dpi){
      const {stages,activeStage}=record.dpi,current=stages[activeStage-1];
      state.telemetry!.activeStage=activeStage;state.telemetry!.dpiX=current.x;
      if(current.y!==undefined){state.telemetry!.dpiY=current.y;state.telemetry!.dpiStages=stages.map(stage=>({x:stage.x,y:stage.y!}));}
    }
    this.checkOpen();this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.checkOpen();return state;
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){
      if(this.device.opened||owners.has(this.device))throw new Error('HTM configuration interfaces are already open or opening.');
      owners.set(this.device,this.token);this.owned=true;await this.io(()=>{this.opening=this.device.open();return this.opening;});
    }
    return this.readState();
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.readState());}
  setDpi():Promise<never>{return Promise.reject(new Error('HTM DPI writes are not implemented; this adapter is read-only.'));}
  setPollingRate():Promise<never>{return Promise.reject(new Error('HTM polling writes are not implemented; this adapter is read-only.'));}
  cancel():void{this.end(new Error('HTM session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createHtmSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const match=matchHtmAdapter(device),feature=device as Device;
  if(!match||!['open','close','sendFeatureReport','receiveFeatureReport'].every(key=>typeof feature[key as keyof Device]==='function'))throw new Error('No reviewed HTM readback interface matches this device.');
  return new Session(feature,match,{...options});
}
