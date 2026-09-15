import type { HidApi, HidDevice } from '../hid';
import { createHidCloser } from './hid-close';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { getZaunkoenigCandidate, getZaunkoenigTransport, ZAUNKOENIG_SOURCE, type ZaunkoenigCandidate } from './zaunkoenig-candidates';
import { readZaunkoenigConfig, decodeZaunkoenigVersion, encodeZaunkoenigConfig, patchZaunkoenigConfig, zaunkoenigPollingOptions, type ZaunkoenigChange, type ZaunkoenigConfig } from './zaunkoenig-codec';

interface FeatureDevice extends HidDevice {
  opened:boolean;
  open():Promise<void>;
  close():Promise<void>;
  receiveFeatureReport(reportId:number):Promise<DataView>;
  sendFeatureReport(reportId:number,data:BufferSource):Promise<void>;
}
interface Snapshot {version:string;config:ZaunkoenigConfig}
const OWNERS=new WeakMap<object,symbol>();
const sameSnapshot=(left:Snapshot,right:Snapshot):boolean=>left.version===right.version&&left.config.word===right.config.word;
class StaleZaunkoenigSettings extends Error {}

export function matchZaunkoenigAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=device&&getZaunkoenigCandidate(device.vendorId,device.productId);
  return candidate&&getZaunkoenigTransport(device) ? {adapterId:'zaunkoenig-m2k-m3k-config',model:candidate.model,
    vendorId:candidate.vendorId,productId:candidate.productId,connection:'wired',discovery:'protocol-handshake',
    hardwareVerified:false,writeMode:'experimental-device',evidence:[ZAUNKOENIG_SOURCE]} : null;
}

class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('zaunkoenig-session');
  private readonly aborter=new AbortController();
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private readonly descriptor:string;
  private tail:Promise<unknown>=Promise.resolve();
  private opening?:Promise<void>;
  private closer?:()=>Promise<void>;
  private owned=false;
  private failure?:Error;
  private displayed?:Snapshot;

  constructor(private readonly device:FeatureDevice,private readonly candidate:ZaunkoenigCandidate,private readonly options:MouseSessionOptions) {
    super();this.timeout=options.timeoutMs??1800;
    if (!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000) throw new Error('Invalid Zaunkoenig timeout.');
    this.descriptor=JSON.stringify(getZaunkoenigTransport(device));
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{
    if ((event as Event&{device:HidDevice}).device===this.device) this.end(new Error('Zaunkoenig device disconnected.'));
  };
  private check():void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead!==true) throw new Error('Explicit confirmation is required for experimental Zaunkoenig reads.');
    if (this.device.vendorId!==this.candidate.vendorId||this.device.productId!==this.candidate.productId
      || !getZaunkoenigTransport(this.device)||JSON.stringify(getZaunkoenigTransport(this.device))!==this.descriptor) throw new Error('Zaunkoenig identity or descriptor changed.');
    if (this.owned&&OWNERS.get(this.device)!==this.token) throw new Error('Zaunkoenig session ownership changed.');
  }
  private connected():void {
    this.check();
    if (!this.owned||!this.device.opened) throw new Error('Connect the Zaunkoenig device first.');
  }
  private end(error:Error):void {
    if (this.failure) return;
    this.failure=error;this.displayed=undefined;this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));
    void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,
      opening:()=>this.opening,release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},
      timeoutMs:this.timeout,label:'Zaunkoenig'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try {
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Zaunkoenig session cancelled.'));
        this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Zaunkoenig communication timed out. Reconnect before trying again.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    } finally {clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{
      try {this.check();return await operation();}
      catch(error){const failure=error instanceof Error?error:new Error(String(error));if(!(failure instanceof StaleZaunkoenigSettings))this.end(failure);throw failure;}
    });
    this.tail=task.catch(()=>undefined);return task;
  }
  private async snapshot():Promise<Snapshot> {
    this.connected();
    const version=decodeZaunkoenigVersion(await this.io(()=>this.device.receiveFeatureReport(2)));
    const first=readZaunkoenigConfig(await this.io(()=>this.device.receiveFeatureReport(3)),this.candidate);
    const config=readZaunkoenigConfig(await this.io(()=>this.device.receiveFeatureReport(3)),this.candidate);
    if (first.word!==config.word) throw new Error('Zaunkoenig configuration changed during the read. Refresh before editing.');
    return {version,config};
  }
  private publish(snapshot:Snapshot):DeviceRuntimeState {
    this.connected();const {config}=snapshot;
    const state:DeviceRuntimeState={adapterId:'zaunkoenig-m2k-m3k-config',model:this.candidate.model,
      protocolVersion:snapshot.version,connection:'wired',hardwareVerified:false,
      // One word carries every setting, and every write re-emits the whole word, so one
      // undecoded field stops all of them.
      writeMode:config.issues.length ? 'read-only' : 'experimental-device',
      ...(config.issues.some(issue=>issue.field==='dpi') ? {} : {dpi:{current:config.dpi,min:this.candidate.dpiStep,max:this.candidate.dpiMax,step:this.candidate.dpiStep,axes:'xy'}}),
      pollingRate:{current:config.pollingRate,options:zaunkoenigPollingOptions(config)},
      ...(config.liftOffDistance===undefined ? {} : {liftOffDistance:{current:config.liftOffDistance,options:Object.values(this.candidate.lod)}}),
      angleSnapping:{current:config.angleSnapping},
      ...(config.issues.length ? {featureIssues:config.issues.map(issue=>({
        feature:issue.field==='dpi' ? 'dpi' as const : 'sensor' as const, kind:'limitation' as const,
        label:issue.field==='dpi' ? {zh:'DPI 暂不可读',en:'DPI unreadable'} : {zh:'抬升高度暂不可读',en:'Lift-off distance unreadable'},
        message:`Zaunkoenig ${issue.field} in word 0x${issue.word.toString(16).padStart(4,'0')}: ${issue.reason}`}))} : {}),
      settingGroups:[{id:'buttons',section:'buttons',label:{zh:'鼠标按键',en:'Mouse buttons'},fields:[{
        key:'swapButtons',label:{zh:'交换左右键',en:'Swap left and right buttons'},kind:'boolean',current:config.swapButtons?1:0,
      }]},{id:'usb-speed',section:'performance',label:{zh:'USB 速度配置',en:'USB speed configuration'},
        description:{zh:'保存后重新读取配置。若连接中断，请重新连接确认；不会自动重试写入。',en:'The configuration is read again after saving. If disconnected, reconnect to verify it. Writes are not retried.'},
        fields:[{key:'mode',label:{zh:'USB 模式',en:'USB mode'},kind:'number',current:Number(config.highSpeedUsb),options:[0,1],optionLabels:{
          0:{zh:'全速（1000 Hz）',en:'Full speed (1000 Hz)'},1:{zh:'高速',en:'High speed'},
        }}]}],
      telemetry:{firmware:snapshot.version,...(config.issues.some(issue=>issue.field==='dpi') ? {} : {dpiX:config.dpi,dpiY:config.dpi}),pollingRateHz:config.pollingRate}};
    this.displayed=structuredClone(snapshot);
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState> {return this.enqueue(async()=>{
    if (!this.owned) {
      if (this.device.opened||OWNERS.has(this.device)) throw new Error('Zaunkoenig device is already open or opening in another session.');
      OWNERS.set(this.device,this.token);this.owned=true;
      await this.io(()=>{this.opening=this.device.open();return this.opening;});
    }
    return this.publish(await this.snapshot());
  });}
  read():Promise<DeviceRuntimeState> {return this.enqueue(async()=>this.publish(await this.snapshot()));}
  private change(change:ZaunkoenigChange,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if (consent?.confirm!==true) return Promise.reject(new Error('Explicit confirmation is required for Zaunkoenig writes.'));
    if (!this.displayed) return Promise.reject(this.failure??new Error('Read Zaunkoenig settings before editing.'));
    if (this.displayed.config.issues.length) return Promise.reject(new Error(`Zaunkoenig is read-only because a value could not be decoded: ${this.displayed.config.issues.map(issue=>issue.reason).join('; ')}`));
    const shown=structuredClone(this.displayed);
    const requested={...change};
    try {patchZaunkoenigConfig(shown.config,this.candidate,requested);} catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if (!this.displayed||!sameSnapshot(shown,this.displayed)) throw new StaleZaunkoenigSettings('Zaunkoenig settings changed since this edit was requested. Refresh before editing.');
      const before=await this.snapshot();
      // Re-checked on the fresh read: the displayed snapshot is not trusted at the write boundary.
      if (before.config.issues.length) throw new Error(`Zaunkoenig is read-only because a value could not be decoded: ${before.config.issues.map(issue=>issue.reason).join('; ')}`);
      if (!sameSnapshot(shown,before)) throw new StaleZaunkoenigSettings('Zaunkoenig settings changed since they were displayed. Refresh before editing.');
      const config=patchZaunkoenigConfig(before.config,this.candidate,requested);
      if (config.word===before.config.word) return this.publish(before);
      await this.io(()=>this.device.sendFeatureReport(3,encodeZaunkoenigConfig(config.word,this.candidate)));
      const after=await this.snapshot();
      if (!sameSnapshot({version:before.version,config},after)) throw new Error('Zaunkoenig readback mismatch. The write may have applied; reconnect to inspect the current settings.');
      return this.publish(after);
    });
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'dpi',value},consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'polling',value},consent);}
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'lod',value},consent);}
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'angle-snapping',value},consent);}
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if (id==='usb-speed') {
      if (!values||Object.getPrototypeOf(values)!==Object.prototype||Object.keys(values).length!==1||!Object.hasOwn(values,'mode')||![0,1].includes(values.mode)) return Promise.reject(new Error('Invalid Zaunkoenig USB mode.'));
      return this.change({kind:'usb-speed',value:values.mode===1},consent);
    }
    if (id!=='buttons'||!values||Array.isArray(values)||Object.getPrototypeOf(values)!==Object.prototype
      ||Object.keys(values).length!==1||!Object.hasOwn(values,'swapButtons')||![0,1].includes(values.swapButtons)) return Promise.reject(new Error('Invalid Zaunkoenig button setting.'));
    return this.change({kind:'swap-buttons',value:values.swapButtons===1},consent);
  }
  cancel():void {this.end(new Error('Zaunkoenig session cancelled.'));}
  async disconnect():Promise<void> {this.cancel();await this.close();}
}
export function createZaunkoenigSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const candidate=device&&getZaunkoenigCandidate(device.vendorId,device.productId);
  const feature=device as FeatureDevice;
  if (!candidate||!getZaunkoenigTransport(device)||!['open','close','receiveFeatureReport','sendFeatureReport'].every(key=>typeof feature[key as keyof FeatureDevice]==='function')) throw new Error('No Zaunkoenig M2K/M3K configuration interface matches this device.');
  return new Session(feature,candidate,{...options});
}
