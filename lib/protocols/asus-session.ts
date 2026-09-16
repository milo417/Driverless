import type {HidApi,HidDevice} from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import {ASUS_GHELPER_SOURCE,ASUS_KERIS_INTERFACE_SOURCE,ASUS_LIBRATBAG_SOURCE,asusWiredCandidate,type AsusCandidate} from './asus-candidates';
import {ASUS_DEBOUNCE_MS,ASUS_POLLING_RATES,asusActiveStagePacket,asusAngleSnappingPacket,asusDebouncePacket,asusDpiPacket,asusRatePacket,asusReadPacket,asusReply,asusSavePacket,readAsusProfile,readAsusSettings,validAsusDpi,type AsusProfileReading,type AsusSettingsReading} from './asus-codec';

interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
export interface AsusSessionOptions extends MouseSessionOptions {settleAfterSaveMs?:number}
export function matchAsusAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const row=asusWiredCandidate(device);
  return row?{adapterId:'asus-wired-config',vendorId:row.vendorId,productId:row.productId,model:row.model,connection:'wired',hardwareVerified:false,writeMode:'experimental-device',evidence:[ASUS_LIBRATBAG_SOURCE,ASUS_GHELPER_SOURCE,...(row.productId===0x195c?[ASUS_KERIS_INTERFACE_SOURCE]:[])]}:null;
}
interface Snapshot {profile:AsusProfileReading;settings:AsusSettingsReading}
/** Any unreadable value makes the whole session read-only: the write path re-reads and
 *  compares the entire snapshot, so it cannot verify a save against a withheld field. */
const issuesOf=(value:Snapshot)=>[...value.profile.issues,...value.settings.issues];
const unreadable=(value:Snapshot)=>issuesOf(value).length>0;
interface Pending {request:Uint8Array;resolve(bytes:Uint8Array<ArrayBuffer>):void;reject(error:Error):void;timer:ReturnType<typeof setTimeout>}
class AsusReadTimeout extends Error {}
class AsusStaleState extends Error {}
const OWNERS=new WeakMap<object,symbol>();
const profileKey=(value:AsusProfileReading)=>JSON.stringify(value);
const profileIdentityKey=(value:AsusProfileReading)=>JSON.stringify([value.profile,value.primary,value.secondary]);
const snapshotKey=(value:Snapshot)=>`${profileKey(value.profile)}:${Array.from(value.settings.raw).join(',')}`;
const errorOf=(value:unknown)=>value instanceof Error?value:new Error(String(value));

class AsusSession extends EventTarget implements MouseSession {
  private readonly owner=Symbol('asus');private readonly aborter=new AbortController();private readonly timeout:number;private readonly settle:number;private readonly api?:HidApi;
  private tail:Promise<unknown>=Promise.resolve();private opening?:Promise<void>;private owned=false;private closer?:()=>Promise<void>;private failure?:Error;
  private pending?:Pending;private displayed?:Snapshot;private refreshRequired=false;
  constructor(private readonly device:OutputDevice,private readonly candidate:AsusCandidate,private readonly options:AsusSessionOptions){
    super();this.timeout=options.timeoutMs??1200;this.settle=options.settleAfterSaveMs??20;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000||!Number.isInteger(this.settle)||this.settle<0||this.settle>1000)throw new Error('Invalid ASUS timing options.');
    this.api=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.device.addEventListener('inputreport',this.onInput);this.api?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event)=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('ASUS mouse disconnected.'));};
  private onInput=(event:Event)=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView},pending=this.pending;
    if(!pending||input.device!==this.device||input.reportId!==0||!(input.data instanceof DataView)||input.data.byteLength!==64)return;
    if(input.data.getUint16(0,true)===0xaaff){this.end(new Error('ASUS rejected the command or became unavailable.'));return;}
    try{pending.resolve(asusReply(input.data,pending.request));}catch{/* Another command's notification or delayed response. */}
  };
  private check():void {
    if(this.failure)throw this.failure;if(this.options.confirmRead!==true)throw new Error('Confirm ASUS configuration reads first.');
    if(asusWiredCandidate(this.device)!==this.candidate)throw new Error('ASUS identity or configuration interface changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.owner)throw new Error('ASUS session ownership changed.');
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect the ASUS mouse first.');}
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.displayed=undefined;this.aborter.abort();
    const pending=this.pending;this.pending=undefined;if(pending){clearTimeout(pending.timer);pending.reject(error);}
    this.device.removeEventListener('inputreport',this.onInput);this.api?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void>{
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.owner,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.owner)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'ASUS'});return this.closer();
  }
  private async bounded<T>(operation:()=>Promise<T>):Promise<T>{
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const value=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('ASUS operation cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('ASUS operation timed out.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return value;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async delay():Promise<void>{
    this.check();await new Promise<void>((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('ASUS operation cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},this.settle);this.aborter.signal.addEventListener('abort',abort,{once:true});
    });this.check();
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const failure=errorOf(error);if(failure instanceof AsusStaleState)this.refreshRequired=true;else this.end(failure);throw failure;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private exchange(request:Uint8Array<ArrayBuffer>):Promise<Uint8Array<ArrayBuffer>> {
    this.connected();if(this.pending)throw new Error('An ASUS command is already pending.');
    return new Promise((resolve,reject)=>{
      let sent=false,reply:Uint8Array<ArrayBuffer>|undefined;
      const timer=setTimeout(()=>{
        if(!sent){this.end(new Error('ASUS report send timed out.'));return;}
        if(this.pending?.timer===timer)this.pending=undefined;
        if(request[0]===0x12)reject(new AsusReadTimeout('ASUS did not return the requested configuration.'));
        else{const error=new Error('ASUS write acknowledgement timed out. Reconnect before editing.');this.end(error);reject(error);}
      },this.timeout);
      const finish=()=>{if(!sent||!reply||this.failure||this.pending?.timer!==timer)return;clearTimeout(timer);this.pending=undefined;resolve(reply);};
      this.pending={request,timer,reject,resolve:bytes=>{reply??=bytes;finish();}};
      Promise.resolve().then(()=>{this.connected();return this.device.sendReport(0,request);}).then(()=>{sent=true;finish();},error=>this.end(errorOf(error)));
    });
  }
  private async query(kind:'profile'|'settings'):Promise<Uint8Array<ArrayBuffer>> {
    for(let attempt=0;attempt<3;attempt++){try{return await this.exchange(asusReadPacket(kind));}catch(error){if(!(error instanceof AsusReadTimeout))throw error;}}
    throw new AsusReadTimeout('ASUS did not return readable configuration after three GET requests.');
  }
  private async profile():Promise<AsusProfileReading>{return readAsusProfile(await this.query('profile'),this.candidate);}
  private async once():Promise<Snapshot>{
    const before=await this.profile(),settings=readAsusSettings(await this.query('settings'),this.candidate),after=await this.profile();
    if(profileKey(before)!==profileKey(after))throw new AsusStaleState('ASUS profile or DPI stage changed while reading. Refresh the configuration.');
    return {profile:after,settings};
  }
  private async snapshot():Promise<Snapshot>{
    const first=await this.once(),second=await this.once();
    if(snapshotKey(first)!==snapshotKey(second))throw new AsusStaleState('ASUS configuration changed while reading. Refresh before editing.');return second;
  }
  private publish(snapshot:Snapshot):DeviceRuntimeState {
    this.connected();this.displayed=structuredClone(snapshot);this.refreshRequired=false;
    const stages=snapshot.settings.stages,active=snapshot.profile.activeStage,limits={min:100,max:this.candidate.dpiMax,step:100,axes:'xy' as const};
    const rate=snapshot.settings.rate,degraded=unreadable(snapshot);
    // A bank byte this build cannot read is not published as a bank: drafts are scoped by
    // settingsTarget and the UI renders activeProfile, and both would name a bank that does not exist.
    const bank=snapshot.profile.issues.some(issue=>issue.field==='profile')?undefined:snapshot.profile.profile;
    const state:DeviceRuntimeState={adapterId:'asus-wired-config',model:this.candidate.model,protocolVersion:'ASUS wired 12/51 configuration',connection:'wired',settingsTarget:`asus:${this.candidate.productId}:${bank??'unknown'}`,hardwareVerified:false,writeMode:degraded?'read-only':'experimental-device',
      ...(rate===undefined?{}:{pollingRate:{current:rate,options:[...ASUS_POLLING_RATES]}}),
      telemetry:{...(bank===undefined?{}:{activeProfile:bank+1}),...(stages===null?{}:{dpiStages:stages.map(value=>({x:value,y:value}))}),...(rate===undefined?{}:{pollingRateHz:rate}),firmware:snapshot.profile.primary.join('.')}};
    // A withheld table cannot be indexed and cannot be offered for editing; a withheld
    // active stage is never used as an index. Both paths below need the table.
    if(stages!==null){
      if(active!==null){
        state.dpi={...limits,current:stages[active-1],editableStages:stages.map((_,index)=>index+1)};state.telemetry!.dpiX=stages[active-1];state.telemetry!.dpiY=stages[active-1];state.telemetry!.activeStage=active;
        if(this.candidate.canSelectStage)state.activeDpiStage={current:active,options:stages.map((_,index)=>index+1)};
      }else state.dpiStageControls={...limits,stages:stages.map((value,index)=>({stage:index+1,value}))};
    }
    if(snapshot.settings.angleSnapping!==undefined)state.angleSnapping={current:snapshot.settings.angleSnapping};
    if(snapshot.settings.debounceMs!==undefined)state.debounce={current:snapshot.settings.debounceMs,min:12,max:32,step:4,values:[...ASUS_DEBOUNCE_MS]};
    const issues=issuesOf(snapshot);
    if(issues.length)(state.featureIssues??=[]).push(...issues.map(issue=>({
      feature:issue.field==='polling-rate'?'polling-rate' as const:issue.field==='profile'?'profile' as const:'dpi' as const,
      kind:'limitation' as const,
      label:{zh:'部分设置暂不可读',en:'Some settings unreadable'},
      message:`ASUS ${issue.field} at byte ${issue.offset}: ${issue.reason}`})));
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){
      if(this.device.opened||OWNERS.has(this.device))throw new Error('ASUS device is already open or opening.');
      OWNERS.set(this.device,this.owner);this.owned=true;await this.bounded(()=>{this.opening=this.device.open();return this.opening;});
    }
    return this.publish(await this.snapshot());
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>this.publish(await this.snapshot()));}
  private mutate(change:(expected:Snapshot)=>Uint8Array<ArrayBuffer>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm ASUS settings writes first.'));
    // Every set* method routes through here. The readback below compares whole snapshots,
    // so a field this build could not read makes any save unverifiable. Rejected before the
    // queue is entered, because enqueue() treats a non-AsusStaleState throw as terminal and
    // a refused write must leave the session connected.
    if(this.displayed&&unreadable(this.displayed))return Promise.reject(new Error(`This ASUS device is read-only: ${issuesOf(this.displayed).map(issue=>issue.reason).join('; ')}`));
    const displayed=this.displayed?snapshotKey(this.displayed):undefined;
    return this.enqueue(async()=>{
      this.connected();if(!displayed||!this.displayed||this.refreshRequired||snapshotKey(this.displayed)!==displayed)throw new AsusStaleState('Refresh ASUS configuration before applying this edit.');
      // snapshotKey covers the readings' issues too, so a key-equal `before` is readable whenever `displayed` was.
      const before=await this.snapshot();if(snapshotKey(before)!==displayed)throw new AsusStaleState('ASUS settings changed since they were displayed. Refresh before editing.');
      const expected=structuredClone(before),packet=change(expected);if(snapshotKey(expected)===snapshotKey(before))return this.publish(before);
      // Native implementations require one field SET followed by one SAVE.
      // Each command is sent once. ACKs only synchronize; independent GETs below
      // verify the actual fields. A profile change prevents saving another bank.
      await this.exchange(packet);
      if(profileIdentityKey(await this.profile())!==profileIdentityKey(expected.profile))throw new Error('ASUS profile changed during the edit. The save was not sent. Reconnect to inspect the mouse.');
      await this.exchange(asusSavePacket());await this.delay();
      let after:Snapshot;
      try{after=await this.snapshot();}catch{throw new Error('ASUS configuration could not be verified after saving. Reconnect to inspect the mouse.');}
      if(snapshotKey(after)!==snapshotKey(expected))throw new Error('ASUS saved configuration readback mismatch. Reconnect to inspect the mouse.');return this.publish(after);
    });
  }
  private dpi(value:number,stage:number|undefined,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(!validAsusDpi(value,this.candidate)||stage!==undefined&&(!Number.isInteger(stage)||stage<1||stage>this.candidate.dpiCount))return Promise.reject(new Error('Unsupported ASUS DPI value or stage.'));
    return this.mutate(expected=>{
      const target=stage??expected.profile.activeStage;if(target===null)throw new AsusStaleState('ASUS did not identify the active DPI stage. Edit a stored stage instead.');
      // mutate() has already refused an unreadable snapshot, so the table is present here.
      const packet=asusDpiPacket(target,value,this.candidate),view=new DataView(expected.settings.raw.buffer);view.setUint16(4+(target-1)*2,value/100-1,true);expected.settings.stages![target-1]=value;return packet;
    },consent);
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.dpi(value,undefined,consent);}
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.dpi(value,stage,consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(!ASUS_POLLING_RATES.includes(value))return Promise.reject(new Error('Unsupported ASUS polling rate.'));
    return this.mutate(expected=>{const packet=asusRatePacket(value,this.candidate);new DataView(expected.settings.raw.buffer).setUint16(4+this.candidate.dpiCount*2,ASUS_POLLING_RATES.indexOf(value),true);expected.settings.rate=value;return packet;},consent);
  }
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let packet:Uint8Array<ArrayBuffer>;try{packet=asusActiveStagePacket(stage,this.candidate);}catch(error){return Promise.reject(error);}
    return this.mutate(expected=>{if(expected.profile.activeStage===null)throw new AsusStaleState('ASUS active DPI stage is unavailable.');expected.profile.activeStage=stage;return packet;},consent);
  }
  setAngleSnapping(enabled:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let packet:Uint8Array<ArrayBuffer>;try{packet=asusAngleSnappingPacket(enabled,this.candidate);}catch(error){return Promise.reject(error);}
    if(this.displayed?.settings.angleSnapping===undefined)return Promise.reject(new Error('ASUS angle snapping readback is unavailable.'));
    return this.mutate(expected=>{
      new DataView(expected.settings.raw.buffer).setUint16(8+this.candidate.dpiCount*2,Number(enabled),true);
      expected.settings.angleSnapping=enabled;return packet;
    },consent);
  }
  setDebounce(milliseconds:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let packet:Uint8Array<ArrayBuffer>;try{packet=asusDebouncePacket(milliseconds,this.candidate);}catch(error){return Promise.reject(error);}
    if(this.displayed?.settings.debounceMs===undefined)return Promise.reject(new Error('ASUS debounce readback is unavailable.'));
    return this.mutate(expected=>{
      new DataView(expected.settings.raw.buffer).setUint16(6+this.candidate.dpiCount*2,packet[4],true);
      expected.settings.debounceMs=milliseconds;return packet;
    },consent);
  }
  cancel():void{this.end(new Error('ASUS session cancelled.'));}
  async disconnect():Promise<void>{this.end(new Error('ASUS session closed.'));await this.close();}
}
export function createAsusSession(device:HidDevice,options:AsusSessionOptions={}):MouseSession {
  const candidate=asusWiredCandidate(device);if(!candidate)throw new Error('Unsupported ASUS wired configuration interface.');return new AsusSession(device as OutputDevice,candidate,options);
}
