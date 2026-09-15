import type { HidApi, HidDevice } from '../hid';
import { createHidCloser } from './hid-close';
import { groupSelectedFeatureInterfaces, hidDeviceIncludes } from './hid-feature-group';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { GLORIOUS_ETERNAL_CANDIDATE as C, gloriousRuntimeEligible } from './glorious-candidates';
import { GLORIOUS_ETERNAL_DPI_VALUES, GLORIOUS_ETERNAL_PROFILES, decodeGloriousEternalReport, readGloriousEternalResearchBlock, type GloriousReadIssue, encodeGloriousEternalQuery, encodeGloriousEternalWrite, sameGloriousEternalSnapshot, type GloriousEternalResearchChange, type GloriousEternalSnapshot } from './glorious-codec';

interface FeatureDevice extends HidDevice {
  opened:boolean; open():Promise<void>; close():Promise<void>;
  sendFeatureReport(id:number,data:BufferSource):Promise<void>;
  receiveFeatureReport(id:number):Promise<DataView>;
}
const OWNERS=new WeakMap<object,symbol>();

export function matchGloriousAdapter(device:HidDevice):RuntimeAdapterMatch | null {
  return gloriousRuntimeEligible(device) ? {adapterId:'glorious-eternal-config',model:C.model,vendorId:C.vendorId,productId:C.productId,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[C.sourceUrl]} : null;
}

/** One chooser result is one physical device, including its separate interfaces. */
export function groupGloriousChooserSelection(devices:readonly HidDevice[]):HidDevice|null {
  if(devices.length<2 || devices.some(device=>device.vendorId!==C.vendorId || device.productId!==C.productId))return null;
  const owners=(id:number)=>devices.filter(device=>device.collections.some(collection=>collection.featureReports.some(report=>report.reportId===id)));
  const data=owners(4),query=owners(5);
  if(data.length!==1 || query.length!==1 || data[0]===query[0])return null;
  const combined=groupSelectedFeatureInterfaces(devices,new Map([[4,data[0]],[5,query[0]]]));
  return gloriousRuntimeEligible(combined)?combined:null;
}

class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('glorious-session');
  private readonly aborter=new AbortController();
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private tail:Promise<unknown>=Promise.resolve();
  private opening?:Promise<void>;
  private closer?:()=>Promise<void>;
  private owned=false;
  private failure?:Error;
  private displayed?:GloriousEternalSnapshot;
  private profile=1;

  constructor(private readonly device:FeatureDevice,private readonly options:MouseSessionOptions) {
    super();this.timeout=options.timeoutMs??1800;
    if (!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000) throw new Error('Invalid Glorious timeout.');
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator & {hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{
    if (hidDeviceIncludes(this.device,(event as Event & {device:HidDevice}).device)) this.end(new Error('Glorious device disconnected.'));
  };
  private check():void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead!==true) throw new Error('Explicit confirmation is required for experimental Glorious reads.');
    if (!matchGloriousAdapter(this.device)) throw new Error('Glorious identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device)!==this.token) throw new Error('Glorious session ownership changed.');
  }
  private connected():void {
    this.check();if (!this.owned||!this.device.opened) throw new Error('Connect the Glorious device first.');
  }
  private end(error:Error):void {
    if (this.failure) return;
    this.failure=error;this.displayed=undefined;this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));
    void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Glorious'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try {
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Glorious session cancelled.'));
        this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Glorious communication timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    } finally {clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private delay(milliseconds:number):Promise<void> {
    this.check();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('Glorious session cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},milliseconds);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const failure=error instanceof Error?error:new Error(String(error));this.end(failure);throw failure;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private async readProfile(profile:number):Promise<GloriousEternalSnapshot> {
    this.connected();
    await this.io(()=>this.device.sendFeatureReport(5,encodeGloriousEternalQuery(profile)));
    await this.delay(30);
    const result=decodeGloriousEternalReport(await this.io(()=>this.device.receiveFeatureReport(4)),profile);
    await this.delay(20);return result;
  }
  private async stableProfile(profile:number):Promise<GloriousEternalSnapshot> {
    const first=await this.readProfile(profile),second=await this.readProfile(profile);
    if (!sameGloriousEternalSnapshot(first,second)) throw new Error('Glorious stored profile changed during the read.');
    return second;
  }
  private readIssues:GloriousReadIssue[]=[];
  private publish(snapshot:GloriousEternalSnapshot):DeviceRuntimeState {
    this.connected();const parsed=readGloriousEternalResearchBlock(snapshot.block);
    this.readIssues=parsed.issues;
    const usable=parsed.issues.length===0;
    const state:DeviceRuntimeState={adapterId:'glorious-eternal-config',model:C.model,protocolVersion:`Glorious Eternal / stored profile ${snapshot.profile}`,connection:'wired',settingsTarget:`stored-profile:${snapshot.profile}`,hardwareVerified:false,
      // A field this build could not read is a field it cannot preserve across a write.
      writeMode:usable?'experimental-device':'read-only',
      // Withheld whole, never shortened: the stage numbers key every write address.
      ...(usable?{dpiStageControls:{min:50,max:12000,step:50,values:[...GLORIOUS_ETERNAL_DPI_VALUES],axes:'xy' as const,stages:parsed.stages.map(row=>({stage:row.stage,value:row.dpi}))}}:{}),
      ...(parsed.pollingHz===undefined?{}:{pollingRate:{current:parsed.pollingHz,options:[125,250,500,1000]}}),
      settingGroups:[{id:'gloriousStoredProfile',label:{zh:'正在编辑的已存配置',en:'Stored profile to edit'},section:'performance',draftScope:'device',
        description:{zh:'DPI 和回报率属于这里选择的已存配置；选择配置只读取其设置，不切换鼠标的活动配置。',en:'DPI and polling belong to this stored profile. Selecting a profile reads its settings without activating it on the mouse.'},
        fields:[{key:'profile',label:{zh:'配置编号',en:'Profile number'},kind:'number',current:snapshot.profile,options:[...GLORIOUS_ETERNAL_PROFILES]}]}]};
    if(parsed.issues.length)(state.featureIssues??=[]).push(...parsed.issues.map(issue=>({
      feature:issue.field==='polling-code'?'polling-rate' as const:'dpi' as const,
      kind:'limitation' as const,
      label:{zh:'部分设置暂不可读',en:'Some settings unreadable'},
      message:`Glorious ${issue.field}${issue.stage?` stage ${issue.stage}`:''} at byte ${issue.offset}: ${issue.reason}`})));
    this.profile=snapshot.profile;this.displayed=structuredClone(snapshot);
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState> {return this.enqueue(async()=>{
    if(!this.owned){
      if(this.device.opened||OWNERS.has(this.device))throw new Error('Glorious device is already open or opening in another session.');
      OWNERS.set(this.device,this.token);this.owned=true;
      await this.io(()=>{this.opening=this.device.open();return this.opening;});
    }
    return this.publish(await this.stableProfile(this.profile));
  });}
  read():Promise<DeviceRuntimeState> {return this.enqueue(async()=>this.publish(await this.stableProfile(this.profile)));}
  setDpi():Promise<never> {return Promise.reject(new Error('The active Glorious hardware profile is not queried. Select a stored DPI stage to edit.'));}
  private change(change:GloriousEternalResearchChange,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required for Glorious writes.'));
    if(!this.displayed)return Promise.reject(this.failure??new Error('Read a Glorious stored profile before editing.'));
    if(this.readIssues.length)return Promise.reject(new Error(`This Glorious stored profile is read-only: ${this.readIssues.map(issue=>issue.reason).join('; ')}`));
    const shown=structuredClone(this.displayed);
    try{encodeGloriousEternalWrite(shown,change);}catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.displayed||!sameGloriousEternalSnapshot(shown,this.displayed))throw new Error('Glorious stored profile changed since this edit was requested.');
      const before=await this.stableProfile(shown.profile);
      if(!sameGloriousEternalSnapshot(shown,before))throw new Error('Glorious stored profile changed since it was displayed.');
      const {frame,expected}=encodeGloriousEternalWrite(before,change);
      if(sameGloriousEternalSnapshot(before,expected))return this.publish(before);
      await this.io(()=>this.device.sendFeatureReport(4,frame));await this.delay(100);
      const after=await this.stableProfile(shown.profile);
      if(!sameGloriousEternalSnapshot(after,expected))throw new Error('Glorious profile readback mismatch. The write may have applied; reconnect and inspect the stored profile.');
      return this.publish(after);
    });
  }
  setDpiStage(stage:number,dpi:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'dpi-stage',stage,dpi},consent);}
  setPollingRate(hz:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'polling',hz},consent);}
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required to select a stored Glorious profile.'));
    if(!this.displayed)return Promise.reject(this.failure??new Error('Connect the Glorious device first.'));
    if(id!=='gloriousStoredProfile'||!values||Array.isArray(values)||Object.getPrototypeOf(values)!==Object.prototype||Object.keys(values).length!==1||!Object.hasOwn(values,'profile'))return Promise.reject(new Error('Invalid Glorious stored profile selection.'));
    const profile=values.profile;try{encodeGloriousEternalQuery(profile);}catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>this.publish(await this.stableProfile(profile)));
  }
  cancel():void {this.end(new Error('Glorious session cancelled.'));}
  async disconnect():Promise<void> {this.cancel();await this.close();}
}

export function createGloriousSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const feature=device as FeatureDevice;
  if(!matchGloriousAdapter(device)||!['open','close','sendFeatureReport','receiveFeatureReport'].every(key=>typeof feature[key as keyof FeatureDevice]==='function'))throw new Error('No reviewed Glorious configuration adapter matches this HID device.');
  return new Session(feature,{...options});
}
