import { INZONE_INFO_CANDIDATE, matchInzoneInfoAdapter } from './inzone-info-match';
export { INZONE_INFO_SOURCE, INZONE_INFO_CANDIDATE, matchInzoneInfoAdapter } from './inzone-info-match';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {decodeDeviceInfo,decodeNotification,decodeProfileEnable,decodeSettings,expectReply,getRequest,inspectReport,type DeviceInfo,type SettingsImage} from './inzone-r01-codec';
import {createHidCloser} from './hid-close';
interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
const OWNERS=new WeakMap<object,symbol>();
function validateIdentity(info:DeviceInfo):void {
  const c=INZONE_INFO_CANDIDATE;
  if(info.vendorId!==c.vendorId||info.productId!==c.productId)throw new Error('INZONE returned identity does not match the admitted wired mouse.');
  if([info.firmware,info.usbDongleFirmware,info.rfDongleFirmware].every(bytes=>bytes.every(byte=>byte===0)))throw new Error('INZONE firmware identity is unavailable.');
}
const hex=(bytes:Uint8Array)=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('inzone-info');private readonly aborter=new AbortController();private readonly descriptor:string;private readonly timeout:number;private readonly hidApi?:HidApi;
  private tail:Promise<unknown>=Promise.resolve();private owned=false;private failure?:Error;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private pending?:{request:Uint8Array;length:number;resolve:(bytes:Uint8Array)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1000;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid INZONE information timeout.');
    this.descriptor=JSON.stringify(device.collections);this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('INZONE device disconnected.'));};
  private onInput=(event:Event):void=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView};
    if(input.device!==this.device||input.reportId!==0)return;
    try{
      if(!(input.data instanceof DataView))throw new Error('Invalid INZONE input view.');
      const report=inspectReport(input.data);
      if(report.command===0x99){const notice=decodeNotification(report.raw);if(notice.kind==='profile')this.end(new Error('INZONE profile changed; reconnect before reading.'));return;}
      const pending=this.pending;if(!pending)return;
      if(report.command!==pending.request[0]||report.index!==pending.request[1])return;
      const reply=expectReply(pending.request,report.raw,pending.length);this.pending=undefined;pending.resolve(reply.dataArea.slice(0,pending.length));
    }catch(error){this.end(error instanceof Error?error:new Error(String(error)));}
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for INZONE information reads.');
    if(!matchInzoneInfoAdapter(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('INZONE identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('INZONE information ownership changed.');
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.pending?.reject(error);this.pending=undefined;this.aborter.abort();
    this.device.removeEventListener('inputreport',this.onInput);this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'INZONE information'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('INZONE information session cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('INZONE information timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.end(error instanceof Error?error:new Error(String(error)));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private query(kind:'deviceInfo'|'profileEnable'|'settings',length:number,profile?:number):Promise<Uint8Array> {
    this.check();if(!this.owned||!this.device.opened||this.pending)throw new Error('Connect INZONE information first.');
    const request=getRequest(kind,profile);
    return this.io(async()=>{
      await new Promise<void>(resolve=>setTimeout(resolve,40));this.check();
      const reply=new Promise<Uint8Array>((resolve,reject)=>{this.pending={request,length,resolve,reject};});void reply.catch(()=>undefined);
      await this.device.sendReport(0,new Uint8Array(request));this.check();return reply;
    });
  }
  private async capture():Promise<DeviceInfo> {
    const info=decodeDeviceInfo(await this.query('deviceInfo',18));validateIdentity(info);return info;
  }
  private async readEnable(profile:number):Promise<Uint8Array> {
    const raw=await this.query('profileEnable',1),enabled=decodeProfileEnable(raw);
    if(!enabled[profile-1])throw new Error('INZONE active profile is not enabled.');return raw;
  }
  private async readSettings(profile:number):Promise<SettingsImage> {return decodeSettings(await this.query('settings',10,profile));}
  private async readState():Promise<DeviceRuntimeState> {
    // Mirror the second round so identity/enable bracket both independent settings GETs.
    const first=await this.capture(),enabledBefore=await this.readEnable(first.currentProfile),settingsBefore=await this.readSettings(first.currentProfile);
    const settingsAfter=await this.readSettings(first.currentProfile),enabledAfter=await this.readEnable(first.currentProfile),second=await this.capture();
    if(!first.raw.every((value,index)=>value===second.raw[index])||enabledBefore[0]!==enabledAfter[0]||!settingsBefore.raw.every((value,index)=>value===settingsAfter.raw[index]))throw new Error('INZONE identity, firmware, profile, enable mask or settings changed during read.');
    const settings=settingsAfter.value,highRate=settings.pollingHz>1000;
    this.check();const state:DeviceRuntimeState={adapterId:'sony-inzone-info',model:second.edition==='FNATIC'?'Sony INZONE Mouse-A FNATIC':INZONE_INFO_CANDIDATE.model,connection:'wired',protocolVersion:`Mouse-A ${second.sourceFamily}; current-profile GET`,writeMode:'read-only',hardwareVerified:false,
      telemetry:{firmware:`mouse-raw=${hex(second.firmware)}; USB-dongle-raw=${hex(second.usbDongleFirmware)}; RF-dongle-raw=${hex(second.rfDongleFirmware)}`,activeProfile:second.currentProfile,dpiX:settings.dpi,...(!highRate?{pollingRateHz:settings.pollingHz}:{})},featureIssues:[
        {feature:'sensor',kind:'limitation',message:`Current enabled profile configuration only. Full 10-byte settings image checked twice; raw=${hex(settingsAfter.raw)}. SensorSnap=${settings.sensorSnap}; MotionSync=${settings.motionSync}; LOD enum=${settings.lod}. No editing capability is exposed.`,label:{zh:'DPI 为当前已启用配置的读取值，未测量传感器输出；当前不支持编辑。其他传感器字段尚未单独展示。',en:'DPI is read from the current enabled profile, not measured sensor output. Editing and separate display of the other sensor fields are not implemented.'}},
        {feature:'polling-rate',kind:'limitation',message:highRate?`Selected profile rate=${settings.pollingHz} Hz; original source documents wired fallback to 1000 Hz. No measured throughput is published.`:'Polling rate is the selected profile configuration, not measured USB throughput.',label:highRate?{zh:`配置选择 ${settings.pollingHz} Hz；原厂说明此档有线会回落到 1000 Hz。未发布实测回报率。`,en:`The profile selects ${settings.pollingHz} Hz; Sony documents a wired fallback to 1000 Hz. No measured polling rate is published.`}:{zh:'回报率为读取到的配置值，未测量 USB 实际吞吐。',en:'Polling rate is the configuration read from the device, not measured USB throughput.'}},
      ]};
    state.featureMeta={telemetry:{dpiX:{schemaVersion:1,observation:'configuration-response',evidenceIds:['research/artifacts/inzone-profile-readonly-20261021.json']}}};
    if(!highRate)state.featureMeta.telemetry!.pollingRateHz={schemaVersion:1,observation:'configuration-response',evidenceIds:['research/artifacts/inzone-profile-readonly-20261021.json']};
    if(!this.device.opened)throw new Error('INZONE information device closed before publication.');this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.check();if(!this.device.opened)throw new Error('INZONE information device closed before publication.');return state;
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('INZONE device is already open or opening.');OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);await this.io(()=>{this.opening=this.device.open();return this.opening;});}
    return this.readState();
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.readState());}
  setDpi():Promise<never>{return Promise.reject(new Error('INZONE information adapter is read-only.'));}
  setPollingRate():Promise<never>{return Promise.reject(new Error('INZONE information adapter is read-only.'));}
  cancel():void{this.end(new Error('INZONE information session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createInzoneInfoSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const output=device as OutputDevice;
  if(!matchInzoneInfoAdapter(device)||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No reviewed INZONE information interface.');
  return new Session(output,{...options});
}
