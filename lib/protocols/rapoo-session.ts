import type { HidApi, HidDevice } from '../hid';
import { createHidCloser } from './hid-close';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import {
  getRapooCandidate, getRapooTransport, RAPOO_DECLARATIONS_SOURCE, RAPOO_DPI_SOURCE,
  RAPOO_POLLING_SOURCE, RAPOO_SOURCE, type RapooCandidate,
} from './rapoo-candidates';
import {
  applyRapooPatch, decodeRapooAck, decodeRapooRead, readRapooSettings,
  encodeRapooRead, encodeRapooWrite, planRapooChange, RAPOO_FEATURE_REPORT_ID,
  RAPOO_OUTPUT_REPORT_ID, RAPOO_POLLING_RATES, RAPOO_PROFILE_ADDRESS,
  rapooProfileBase, rapooReplyStatus, sameRapooSnapshot, type RapooChange, type RapooSnapshot,
} from './rapoo-codec';

interface RapooDevice extends HidDevice {
  opened:boolean;
  open():Promise<void>;
  close():Promise<void>;
  sendReport(reportId:number,data:BufferSource):Promise<void>;
  receiveFeatureReport(reportId:number):Promise<DataView>;
}
const OWNERS=new WeakMap<object,symbol>();
class StaleRapooSettings extends Error {}

export function matchRapooAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=device&&getRapooCandidate(device.vendorId,device.productId);
  return candidate&&getRapooTransport(device)?{
    adapterId:'rapoo-vt-config',model:candidate.model,vendorId:candidate.vendorId,productId:candidate.productId,
    connection:'wired',discovery:'protocol-handshake',hardwareVerified:false,writeMode:'experimental-device',
    evidence:[RAPOO_SOURCE,RAPOO_DECLARATIONS_SOURCE,RAPOO_DPI_SOURCE,RAPOO_POLLING_SOURCE],
  }:null;
}

class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('rapoo-session');
  private readonly aborter=new AbortController();
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private readonly descriptor:string;
  private tail:Promise<unknown>=Promise.resolve();
  private opening?:Promise<void>;
  private closer?:()=>Promise<void>;
  private owned=false;
  private failure?:Error;
  private displayed?:RapooSnapshot;

  constructor(private readonly device:RapooDevice,private readonly candidate:RapooCandidate,private readonly options:MouseSessionOptions) {
    super();this.timeout=options.timeoutMs??1800;
    if (!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000) throw new Error('Invalid Rapoo timeout.');
    this.descriptor=JSON.stringify(getRapooTransport(device));
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{
    if ((event as Event&{device:HidDevice}).device===this.device) this.end(new Error('Rapoo device disconnected.'));
  };
  private check():void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead!==true) throw new Error('Explicit confirmation is required for experimental Rapoo reads.');
    if (this.device.vendorId!==this.candidate.vendorId||this.device.productId!==this.candidate.productId
      ||!getRapooTransport(this.device)||JSON.stringify(getRapooTransport(this.device))!==this.descriptor) throw new Error('Rapoo identity or descriptor changed.');
    if (this.owned&&OWNERS.get(this.device)!==this.token) throw new Error('Rapoo session ownership changed.');
  }
  private connected():void {
    this.check();
    if (!this.owned||!this.device.opened) throw new Error('Connect the Rapoo device first.');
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
      timeoutMs:this.timeout,label:'Rapoo'});
    return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try {
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Rapoo session cancelled.'));
        this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Rapoo communication timed out. Reconnect before trying again.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    } finally {clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async pause(milliseconds:number):Promise<void> {
    // Keep the vendor's response settling interval, while cancellation can
    // reject immediately and prevents any subsequent HID operation.
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try {
      await new Promise<void>((resolve,reject)=>{
        abort=()=>reject(this.failure??new Error('Rapoo session cancelled.'));
        this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(resolve,milliseconds);
      });this.check();
    } finally {clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{
      try {this.check();return await operation();}
      catch(error) {
        const failure=error instanceof Error?error:new Error(String(error));
        if (!(failure instanceof StaleRapooSettings)) this.end(failure);
        throw failure;
      }
    });
    this.tail=task.catch(()=>undefined);return task;
  }
  private async command(payload:Uint8Array):Promise<DataView> {
    this.connected();
    await this.io(()=>this.device.sendReport(RAPOO_OUTPUT_REPORT_ID,payload as Uint8Array<ArrayBuffer>));
    for (let attempt=0;attempt<5;attempt++) {
      await this.pause(10);
      const reply=await this.io(()=>this.device.receiveFeatureReport(RAPOO_FEATURE_REPORT_ID));
      const status=rapooReplyStatus(reply);
      if (status===2) {if(attempt<4)await this.pause(100);continue;}
      decodeRapooAck(reply);return reply;
    }
    throw new Error('Rapoo remained busy after five feature replies.');
  }
  private async readBytes(address:number,length:number):Promise<Uint8Array> {
    return decodeRapooRead(await this.command(encodeRapooRead(address,length)),length);
  }
  private async readOnce():Promise<RapooSnapshot> {
    const profileBytes=await this.readBytes(RAPOO_PROFILE_ADDRESS,4);
    const profile=profileBytes[0],base=rapooProfileBase(profile),settings=new Uint8Array(25);
    settings.set(await this.readBytes(base+640,24));
    settings.set(await this.readBytes(base+664,1),24);
    const y=await this.readBytes(base+712,14);
    const lastProfile=await this.readBytes(RAPOO_PROFILE_ADDRESS,4);
    if (!profileBytes.every((value,index)=>value===lastProfile[index])) throw new Error('Rapoo profile changed during the read.');
    const snapshot={profile,profileBytes,settings,y};
    // Reads the whole snapshot without throwing on a value; framing and the profile echo still do.
    readRapooSettings(snapshot,this.candidate);return snapshot;
  }
  private async snapshot():Promise<RapooSnapshot> {
    this.connected();const first=await this.readOnce(),second=await this.readOnce();
    if (!sameRapooSnapshot(first,second)) throw new Error('Rapoo configuration changed during the read.');
    return second;
  }
  private publish(snapshot:RapooSnapshot):DeviceRuntimeState {
    this.connected();const config=readRapooSettings(snapshot,this.candidate);
    const current=config.stagesUsable?config.stages[config.activeStage]:undefined;
    const stages=config.stagesUsable?config.stages.slice(0,config.stageCount):[],stageNumbers=stages.map((_,index)=>index+1);
    const stageAxes=Object.fromEntries(stages.map((stage,index)=>[index+1,stage.x===stage.y?'xy':'x'])) as Record<number,'x'|'xy'>;
    const state:DeviceRuntimeState={
      adapterId:'rapoo-vt-config',model:this.candidate.model,protocolVersion:'Rapoo VT_nrf54L EEPROM',
      connection:'wired',settingsTarget:`profile:${config.profile}`,hardwareVerified:false,
      // Every write is bound to a snapshot that is re-read and compared, so one undecoded
      // field stops all of them.
      writeMode:config.issues.length?'read-only':'experimental-device',
      // Withheld whole rather than shortened: a partial list would read as if a later
      // stage's value belonged to an earlier stage number.
      ...(current?{dpi:{current:current.x,min:this.candidate.dpiMin,max:this.candidate.dpiMax,step:this.candidate.dpiStep,
        axes:current.x===current.y?'xy':'x',stageAxes,editableStages:stageNumbers},
      activeDpiStage:{current:config.activeStage+1,options:stageNumbers},
      dpiTable:{min:this.candidate.dpiMin,max:this.candidate.dpiMax,step:this.candidate.dpiStep,minStages:1,maxStages:7,axes:'independent'}}:{}),
      ...(config.pollingRate===null?{}:{pollingRate:{current:config.pollingRate,options:[...RAPOO_POLLING_RATES]}}),
      ...(config.issues.length?{featureIssues:config.issues.map(issue=>({
        feature:issue.field==='polling-code'?'polling-rate' as const:'dpi' as const, kind:'limitation' as const,
        label:issue.field==='polling-code'?{zh:'回报率暂不可读',en:'Polling rate unreadable'}:{zh:'DPI 档位暂不可读',en:'DPI stages unreadable'},
        message:`Rapoo ${issue.field}${issue.stage===undefined?'':` (stage ${issue.stage})`}: ${issue.reason}`}))}:{}),
      telemetry:{activeProfile:config.profile+1,
        ...(current?{activeStage:config.activeStage+1,dpiX:current.x,dpiY:current.y,dpiStages:stages}:{}),
        ...(config.pollingRate===null?{}:{pollingRateHz:config.pollingRate})},
    };
    this.displayed=structuredClone(snapshot);
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState> {return this.enqueue(async()=>{
    if (!this.owned) {
      if (this.device.opened||OWNERS.has(this.device)) throw new Error('Rapoo device is already open or opening in another session.');
      OWNERS.set(this.device,this.token);this.owned=true;
      await this.io(()=>{this.opening=this.device.open();return this.opening;});
    }
    return this.publish(await this.snapshot());
  });}
  read():Promise<DeviceRuntimeState> {return this.enqueue(async()=>this.publish(await this.snapshot()));}
  private change(change:RapooChange,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if (consent?.confirm!==true) return Promise.reject(new Error('Explicit confirmation is required for Rapoo writes.'));
    if (!this.displayed) return Promise.reject(this.failure??new Error('Read Rapoo settings before editing.'));
    // Every setter funnels through here, so one gate covers all of them.
    const displayedIssues=readRapooSettings(this.displayed,this.candidate).issues;
    if (displayedIssues.length) return Promise.reject(new Error(`Rapoo is read-only because a value could not be decoded: ${displayedIssues.map(issue=>issue.reason).join('; ')}`));
    const shown=structuredClone(this.displayed);let requested:RapooChange;
    try {requested=structuredClone(change);planRapooChange(shown,this.candidate,requested);} catch(error) {return Promise.reject(error);}
    return this.enqueue(async()=>{
      if (!this.displayed||!sameRapooSnapshot(shown,this.displayed)) throw new StaleRapooSettings('Rapoo settings changed since this edit was requested. Refresh before editing.');
      const before=await this.snapshot();
      // Re-checked on the fresh read: the displayed snapshot is not trusted at the write boundary.
      const issues=readRapooSettings(before,this.candidate).issues;
      if (issues.length) throw new Error(`Rapoo is read-only because a value could not be decoded: ${issues.map(issue=>issue.reason).join('; ')}`);
      if (!sameRapooSnapshot(shown,before)) throw new StaleRapooSettings('Rapoo settings changed since they were displayed. Refresh before editing.');
      const patches=planRapooChange(before,this.candidate,requested);
      let expected=before;
      for (const patch of patches) {
        // DPI table fields are separate EEPROM writes. Verify the complete
        // scoped state and current profile after each before issuing the next.
        await this.command(encodeRapooWrite(patch.address,patch.data));
        expected=applyRapooPatch(expected,patch);
        const after=await this.snapshot();
        if (!sameRapooSnapshot(expected,after)) throw new Error('Rapoo readback mismatch. A partial change may have applied; reconnect to inspect settings.');
        expected=after;
      }
      return this.publish(expected);
    });
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'dpi',value},consent);}
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'dpi',stage,value},consent);}
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'table',stages},consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'polling',value},consent);}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'stage',value:stage},consent);}
  cancel():void {this.end(new Error('Rapoo session cancelled.'));}
  async disconnect():Promise<void> {this.cancel();await this.close();}
}

export function createRapooSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const candidate=device&&getRapooCandidate(device.vendorId,device.productId),endpoint=device as RapooDevice;
  if (!candidate||!getRapooTransport(device)||!['open','close','sendReport','receiveFeatureReport'].every(key=>typeof endpoint[key as keyof RapooDevice]==='function')) throw new Error('No supported Rapoo VT wired configuration interface matches this device.');
  return new Session(endpoint,candidate,{...options});
}
