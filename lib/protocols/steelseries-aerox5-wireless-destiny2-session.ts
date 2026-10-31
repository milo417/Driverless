import { matchSteelSeriesAerox5WirelessDestiny2Adapter } from './steelseries-aerox5-wireless-destiny2-match';
export { matchSteelSeriesAerox5WirelessDestiny2Adapter } from './steelseries-aerox5-wireless-destiny2-match';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {createHidCloser} from './hid-close';
import {AEROX5_WIRELESS_DESTINY2,aerox5WirelessDestiny2Read,aerox5WirelessDestiny2Decode,aerox5WirelessDestiny2SameSnapshot,aerox5WirelessDestiny2NominalPolling,aerox5WirelessDestiny2NominalDpi,aerox5WirelessDestiny2CachedBattery,aerox5WirelessDestiny2Snapshot,AEROX5_WIRELESS_DESTINY2_SEQUENCE,type Aerox5WirelessDestiny2ReadKind,type Aerox5WirelessDestiny2Snapshot} from './steelseries-aerox5-wireless-destiny2-codec';

interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
export interface Aerox5WirelessDestiny2ReadOnlySession extends MouseSession {getRawSnapshot():Aerox5WirelessDestiny2Snapshot|null}
const OWNERS=new WeakMap<object,symbol>();
class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('steelseries-aerox5-wireless-destiny2');private readonly aborter=new AbortController();private readonly descriptor:string;private readonly timeout:number;private readonly hidApi?:HidApi;
  private snapshot?:Aerox5WirelessDestiny2Snapshot;private tail:Promise<unknown>=Promise.resolve();private owned=false;private failure?:Error;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private pending?:{kind:Aerox5WirelessDestiny2ReadKind;resolve:(bytes:Uint8Array)=>void;reject:(error:Error)=>void};
  constructor(private readonly device:OutputDevice,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid Aerox 5 Wireless Destiny 2 timeout.');
    this.descriptor=JSON.stringify(device.collections);this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Aerox 5 Wireless Destiny 2 device disconnected.'));};
  private onInput=(event:Event):void=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView};
    if(input.device!==this.device)return;
    try{
      if(input.reportId!==0||!this.pending||!(input.data instanceof DataView))throw new Error('Unexpected Aerox 5 Wireless Destiny 2 input report.');
      const bytes=aerox5WirelessDestiny2Decode(this.pending.kind,input.data),pending=this.pending;this.pending=undefined;pending.resolve(bytes);
    }catch(error){this.end(error instanceof Error?error:new Error(String(error)));}
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for Aerox 5 Wireless Destiny 2 reads.');
    if(!matchSteelSeriesAerox5WirelessDestiny2Adapter(this.device)||JSON.stringify(this.device.collections)!==this.descriptor)throw new Error('Aerox 5 Wireless Destiny 2 identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.token)throw new Error('Aerox 5 Wireless Destiny 2 ownership changed.');
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.snapshot=undefined;this.pending?.reject(error);this.pending=undefined;this.aborter.abort();
    this.device.removeEventListener('inputreport',this.onInput);this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Aerox5WirelessDestiny2'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Aerox 5 Wireless Destiny 2 session cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Aerox 5 Wireless Destiny 2 timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.end(error instanceof Error?error:new Error(String(error)));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect the Aerox 5 Wireless Destiny 2 first.');}
  private delay(milliseconds:number=AEROX5_WIRELESS_DESTINY2.spacingMs):Promise<void> {
    this.connected();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('Aerox 5 Wireless Destiny 2 cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},milliseconds);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private async query(kind:Aerox5WirelessDestiny2ReadKind):Promise<Uint8Array> {
    this.connected();await this.delay();
    return this.io(async()=>{
      this.connected();if(this.pending)throw new Error('Concurrent Aerox 5 Wireless Destiny 2 request.');
      const reply=new Promise<Uint8Array>((resolve,reject)=>{this.pending={kind,resolve,reject};});void reply.catch(()=>undefined);
      await this.device.sendReport(0,Uint8Array.from(aerox5WirelessDestiny2Read(kind)));this.connected();return reply;
    });
  }
  private async capture():Promise<Aerox5WirelessDestiny2Snapshot> {
    const frames:Uint8Array[]=[];for(const kind of AEROX5_WIRELESS_DESTINY2_SEQUENCE)frames.push(await this.query(kind));
    this.connected();return aerox5WirelessDestiny2Snapshot(frames);
  }
  private async readState():Promise<DeviceRuntimeState> {
    this.connected();const first=await this.capture(),second=await this.capture();
    if(!aerox5WirelessDestiny2SameSnapshot(first,second))throw new Error('Aerox 5 Wireless Destiny 2 settings changed during read. Reconnect before retrying.');
    this.connected();const polling=aerox5WirelessDestiny2NominalPolling(second.pollingRaw),countValid=second.countRaw>=1&&second.countRaw<=5;
    const battery=aerox5WirelessDestiny2CachedBattery(second.batteryRaw);
    const activeValid=countValid&&second.activeRaw<second.countRaw;
    const nominal=second.stageRaw.map(aerox5WirelessDestiny2NominalDpi);
    const telemetry:NonNullable<DeviceRuntimeState['telemetry']>={firmware:AEROX5_WIRELESS_DESTINY2.firmware};
    if(battery.percent!==null){telemetry.batteryPercent=battery.percent;telemetry.charging=battery.charging;}
    if(polling!==null)telemetry.pollingRateHz=polling;
    if(countValid&&nominal.slice(0,second.countRaw).every(v=>v!==null))telemetry.dpiStages=nominal.slice(0,second.countRaw).map(v=>({x:v!,y:v!}));
    if(activeValid){telemetry.activeStage=second.activeRaw+1;const current=nominal[second.activeRaw];if(current!==null){telemetry.dpiX=current;telemetry.dpiY=current;}}
    const state:DeviceRuntimeState={adapterId:'steelseries-aerox5-wireless-destiny2',model:AEROX5_WIRELESS_DESTINY2.model,connection:'wired',protocolVersion:'Aerox 5 Wireless Destiny 2 reported 1.11.4; read-only',writeMode:'read-only',hardwareVerified:false,telemetry,
      featureIssues:[{feature:'sensor',kind:'limitation',label:{zh:'仅提供只读标称值',en:'Read-only nominal values'},message:'These read-only values have not been verified on hardware. DPI and polling are nominal settings, not measurements.'}]};
    if(!countValid||!activeValid)state.featureIssues!.push({feature:'sensor',kind:'limitation',label:{zh:'档位读数尚未识别',en:'Unknown stage information'},message:'Some stage information is unavailable. Unknown values are retained without assuming defaults.'});
    if(countValid&&nominal.slice(0,second.countRaw).some(v=>v===null))state.featureIssues!.push({feature:'sensor',kind:'limitation',label:{zh:'部分 DPI 读数尚未识别',en:'Unknown DPI values'},message:'The full DPI table is unavailable because an enabled value is unknown. No default DPI is assumed.'});
    if(polling===null)state.featureIssues!.push({feature:'polling-rate',kind:'limitation',label:{zh:'回报率读数尚未识别',en:'Unknown polling value'},message:'The polling value has no reviewed nominal rate. No default rate is assumed.'});
    if(battery.percent===null)state.featureIssues!.push({feature:'power',kind:'limitation',label:{zh:'缓存电量编码未知',en:'Unknown cached battery level'},message:'The cached battery code is outside the source-qualified range. Its raw byte is retained without a guessed percentage or charging state.'});
    this.snapshot=structuredClone(second);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.connected();return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('Aerox 5 Wireless Destiny 2 device is already open or opening.');OWNERS.set(this.device,this.token);this.owned=true;this.device.addEventListener('inputreport',this.onInput);await this.io(()=>{this.opening=this.device.open();return this.opening;});await this.delay(AEROX5_WIRELESS_DESTINY2.initialSettleMs);}
    return this.readState();
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.readState());}
  getRawSnapshot():Aerox5WirelessDestiny2Snapshot|null {this.check();return this.snapshot?structuredClone(this.snapshot):null;}
  private async rejectWrite():Promise<never>{this.check();throw new Error('Aerox 5 Wireless Destiny 2 adapter is read-only; configuration writes are unavailable.');}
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
  cancel():void{this.end(new Error('Aerox 5 Wireless Destiny 2 session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createSteelSeriesAerox5WirelessDestiny2Session(device:HidDevice,options:MouseSessionOptions={}):Aerox5WirelessDestiny2ReadOnlySession {
  const output=device as OutputDevice;
  if(!matchSteelSeriesAerox5WirelessDestiny2Adapter(device)||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No reviewed Aerox 5 Wireless Destiny 2 control interface.');
  return new Session(output,{...options});
}
