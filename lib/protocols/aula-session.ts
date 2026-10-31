import { matchAulaAdapter } from './aula-match';
export { matchAulaAdapter } from './aula-match';
import type { HidApi, HidDevice } from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import {decodeEepromResponse,encodeEepromRead,encodeEepromSimple,updateEepromScalar} from './eeprom16-codec';
import { AULA_SLEEP_SECONDS, AULA_ADDRESSES, AULA_DPI_LIMITS, aulaPollingOptions, decodeAulaDpi, decodeAulaIdentity, decodeAulaSetting, encodeAulaActiveDpiStage, encodeAulaDpiStage, encodeAulaIdentityRead, encodeAulaSetting, validAulaSetting, type AulaDpiState, type AulaIdentity, type AulaSetting } from './aula-codec';

type Device=HidDevice&EventTarget&{opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>};
type Snapshot={identity:AulaIdentity;profile?:number;bytes:Uint8Array;known:Uint8Array;values:Partial<Record<AulaSetting,number>>;dpi?:AulaDpiState;dpiIssue?:string};
const owners=new WeakMap<object,symbol>();
const settings=Object.keys(AULA_ADDRESSES) as AulaSetting[];
class AulaConflict extends Error {}
class OptionalRead extends Error {}
function same(a:Snapshot,b:Snapshot):boolean{
  return JSON.stringify(a.identity)===JSON.stringify(b.identity)&&a.profile===b.profile&&a.known.every((known,i)=>known===b.known[i])&&a.bytes.every((byte,i)=>!a.known[i]||byte===b.bytes[i]);
}
class Session extends EventTarget implements MouseSession{
  private token=Symbol('aula');private owned=false;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private failure?:Error;private aborter=new AbortController();private tail:Promise<unknown>=Promise.resolve();
  private displayed?:Snapshot;private refreshRequired=false;private timeout:number;private hid?:HidApi;
  private pages=new Map<number,string>();private profileIssue?:string;private fieldIssues=new Map<AulaSetting,string>();
  private pending?:{request:Uint8Array;resolve:(data:Uint8Array)=>void;reject:(error:Error)=>void;optional:boolean};
  constructor(private device:Device,private match:RuntimeAdapterMatch,private options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid AULA timeout.');
    this.hid=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    device.addEventListener('inputreport',this.onInput);this.hid?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event)=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('AULA device disconnected.'));};
  private onInput=(event:Event)=>{
    const e=event as Event&{device:HidDevice;reportId:number;data:DataView},p=this.pending;
    if(!p||e.device!==this.device||e.reportId!==8||!(e.data instanceof DataView))return;
    if(e.data.byteLength&&e.data.getUint8(0)!==p.request[0])return;
    if(p.request[0]===8&&e.data.byteLength>=5&&(e.data.getUint8(2)!==p.request[2]||e.data.getUint8(3)!==p.request[3]))return;
    try{p.resolve(decodeEepromResponse(e.data,p.request));}
    catch(error){p.reject(p.optional?new OptionalRead(String(error)):error instanceof Error?error:new Error(String(error)));}
  };
  private checkOpen():void {
    this.check();
    if(!this.device.opened)throw new Error('AULA device closed before publication.');
  }
  private check():void{
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Confirm AULA reads before connecting.');
    const match=matchAulaAdapter(this.device);
    if(!match||match.productId!==this.match.productId)throw new Error('AULA endpoint or descriptor changed.');
    if(this.owned&&owners.get(this.device)!==this.token)throw new Error('AULA ownership changed.');
  }
  private close():Promise<void>{
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&owners.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(owners.get(this.device)===this.token)owners.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'AULA'});
    return this.closer();
  }
  private end(error:Error):void{
    if(this.failure)return;this.failure=error;this.displayed=undefined;this.aborter.abort();this.pending?.reject(error);this.pending=undefined;
    this.device.removeEventListener('inputreport',this.onInput);this.hid?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private async io<T>(operation:()=>Promise<T>,optionalTimeout?:()=>boolean):Promise<T>{
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{return await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
      abort=()=>reject(this.failure??new Error('AULA cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>{if(optionalTimeout?.()){reject(new OptionalRead('AULA optional read timed out.'));return;}
        const error=new Error('AULA transport timed out. Reconnect to inspect the result.');this.end(error);reject(error);},this.timeout);
    })]);}finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async command(request:Uint8Array<ArrayBuffer>,optional=false):Promise<Uint8Array>{
    this.check();if(!this.owned||!this.device.opened||this.pending)throw new Error('Connect AULA before exchanging commands.');
    let sent=false;const response=new Promise<Uint8Array>((resolve,reject)=>{this.pending={request,optional,resolve,reject};});
    void response.catch(()=>undefined);const pending=this.pending;
    try{return await this.io(async()=>{await this.device.sendReport(8,request);sent=true;return response;},optional?()=>sent:undefined);}
    finally{if(this.pending===pending)this.pending=undefined;}
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){
      const e=error instanceof Error?error:new Error(String(error));if(e instanceof AulaConflict)this.refreshRequired=true;else this.end(e);throw e;
    }});this.tail=task.catch(()=>undefined);return task;
  }
  private async profile():Promise<number|undefined>{
    if(this.profileIssue)return;
    try{const data=await this.command(encodeEepromSimple('profile'),true);if(data.length<1||data[0]>3)throw new OptionalRead('Unknown AULA profile.');return data[0];}
    catch(error){if(!(error instanceof OptionalRead))throw error;this.profileIssue=error.message;return;}
  }
  private async identity():Promise<AulaIdentity>{
    const identity=decodeAulaIdentity(await this.command(encodeAulaIdentityRead()));
    if(identity.connection==='receiver'){
      const online=await this.command(encodeEepromSimple('online'));
      if(online.length<1||online[0]!==1)throw new Error('AULA receiver has no online mouse.');
    }
    return identity;
  }
  private async sample():Promise<Snapshot>{
    const identity=await this.identity(),firstProfile=await this.profile(),bytes=new Uint8Array(260),known=new Uint8Array(260);
    for(let address=0;address<260;address+=10){
      if(this.pages.has(address))continue;
      try{const data=await this.command(encodeEepromRead(address,10),true);bytes.set(data,address);known.fill(1,address,address+10);}
      catch(error){if(!(error instanceof OptionalRead))throw error;this.pages.set(address,error.message);}
    }
    const profile=await this.profile(),after=await this.identity();
    if(JSON.stringify(identity)!==JSON.stringify(after)||firstProfile!==profile)throw new AulaConflict('AULA identity or profile changed during reading. Refresh settings.');
    const values:Snapshot['values']={};
    for(const setting of settings){const address=AULA_ADDRESSES[setting];
      try{if(!known[address]||!known[address+1])throw new Error(`AULA ${setting} page is unavailable.`);values[setting]=decodeAulaSetting(bytes,setting);}
      catch(error){this.fieldIssues.set(setting,String(error));}
    }
    if(values['polling-rate']!==undefined&&!aulaPollingOptions(this.match.productId,identity).includes(values['polling-rate'])){
      delete values['polling-rate'];this.fieldIssues.set('polling-rate','AULA current rate is outside the native endpoint and type options.');
    }
    let dpi:AulaDpiState|undefined,dpiIssue:string|undefined;
    try{dpi=decodeAulaDpi(bytes,known,this.match.productId,identity);}catch(error){dpiIssue=String(error);}
    return {identity,profile,bytes,known,values,dpi,dpiIssue};
  }
  private async snapshot():Promise<Snapshot>{
    const first=await this.sample(),last=await this.sample();
    if(!same(first,last))throw new AulaConflict('AULA configuration changed during reading. Refresh settings.');
    for(const setting of settings)if(this.fieldIssues.has(setting))delete last.values[setting];
    return last;
  }
  private publish(snapshot:Snapshot):DeviceRuntimeState{
    this.check();const v=snapshot.values;
    const state:DeviceRuntimeState={adapterId:this.match.adapterId,model:snapshot.identity.model,protocolVersion:'AULA native Output8 EEPROM',connection:snapshot.identity.connection,
      settingsTarget:`aula:${snapshot.identity.cid}:${snapshot.identity.mid}:${snapshot.identity.type}:${snapshot.profile??'unknown'}`,hardwareVerified:false,writeMode:snapshot.profile===undefined?'read-only':'experimental-device',
      telemetry:{...(snapshot.profile===undefined?{}:{activeProfile:snapshot.profile+1}),...(v.sleep===undefined?{}:{sleepTimeoutSeconds:v.sleep})}};
    if(v['motion-sync']!==undefined)state.motionSync={current:!!v['motion-sync']};
    if(v['angle-snapping']!==undefined)state.angleSnapping={current:!!v['angle-snapping']};
    if(v.lod!==undefined)state.liftOffDistance={current:v.lod,options:[1,2]};
    if(v.debounce!==undefined)state.debounce={current:v.debounce,min:0,max:15,step:1};
    if(v['polling-rate']!==undefined){state.telemetry!.pollingRateHz=v['polling-rate'];
      if(v['sensor-mode']!==undefined)state.pollingRate={current:v['polling-rate'],options:aulaPollingOptions(this.match.productId,snapshot.identity)};
    }
    if(snapshot.dpi){
      const {stages,active}=snapshot.dpi,stageIds=stages.map((_,index)=>index+1),current=stages[active];
      state.dpi={current,min:AULA_DPI_LIMITS.min,max:AULA_DPI_LIMITS.max,step:AULA_DPI_LIMITS.step,editableStages:stageIds};
      state.activeDpiStage={current:active+1,options:stageIds};
      Object.assign(state.telemetry!,{dpiX:current,dpiY:current,dpiStages:stages.map(value=>({x:value,y:value})),activeStage:active+1});
    }
    const groups:NonNullable<DeviceRuntimeState['settingGroups']>=[];
    if(v.ripple!==undefined)groups.push({id:'aula-ripple',label:{zh:'波纹抑制',en:'Ripple control'},section:'performance',fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean',current:v.ripple}]});
    if(v.sleep!==undefined)groups.push({id:'aula-sleep',label:{zh:'休眠时间',en:'Sleep timeout'},section:'power',replaces:'sleepTimeout',fields:[{key:'seconds',label:{zh:'闲置时间',en:'Idle time'},kind:'number',current:v.sleep,options:[...AULA_SLEEP_SECONDS],unit:'s'}]});
    if(groups.length)state.settingGroups=groups;
    const issues:NonNullable<DeviceRuntimeState['featureIssues']>=[...this.fieldIssues].map(([setting,message])=>({feature:setting==='sleep'?'power':['polling-rate','sensor-mode'].includes(setting)?'polling-rate':'sensor',message}));
    if(this.profileIssue)issues.push({feature:'profile',message:this.profileIssue});
    if(snapshot.dpiIssue)issues.push({feature:'dpi',message:snapshot.dpiIssue});if(issues.length)state.featureIssues=issues;
    this.displayed=structuredClone(snapshot);this.refreshRequired=false;this.checkOpen();this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.checkOpen();return state;
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(this.owned||this.device.opened||owners.has(this.device))throw new Error('AULA device is already open.');
    owners.set(this.device,this.token);this.owned=true;this.opening=Promise.resolve().then(()=>{this.check();return this.device.open();});await this.io(()=>this.opening!);
    return this.publish(await this.snapshot());
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{this.pages.clear();this.fieldIssues.clear();this.profileIssue=undefined;return this.publish(await this.snapshot());});}
  private set(setting:AulaSetting,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    return this.edit([{setting,value}],consent);
  }
  private edit(changes:{setting:AulaSetting;value:number}[],consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let shown:Snapshot;
    try{this.check();if(consent?.confirm!==true)throw new Error('Confirm AULA writes before applying.');
      if(changes.some(({setting,value})=>!validAulaSetting(setting,value)))throw new Error('Unsupported AULA setting value.');
      if(!this.displayed||this.displayed.profile===undefined||changes.some(({setting})=>this.displayed!.values[setting]===undefined)||this.refreshRequired)throw new Error('Refresh the required AULA setting and profile before editing.');
      shown=structuredClone(this.displayed);
    }catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.displayed||this.refreshRequired||!same(shown,this.displayed))throw new AulaConflict('AULA settings changed since the edit was requested. Refresh settings.');
      let before=await this.snapshot();if(!same(shown,before)||changes.some(({setting})=>before.values[setting]===undefined))throw new AulaConflict('AULA preflight changed or required readback is unavailable. Refresh settings.');
      for(const {setting,value} of changes){
        if(before.values[setting]===undefined)throw new AulaConflict('AULA required readback became unavailable after a partial change. No SET was repeated; refresh settings.');
        if(before.values[setting]===value)continue;
        const packet=encodeAulaSetting(setting,value),expected=structuredClone(before);
        expected.bytes=updateEepromScalar(before.bytes,AULA_ADDRESSES[setting],packet[5]);expected.values[setting]=value;
        await this.command(packet);
        const after=await this.snapshot();
        if(after.values[setting]!==value||!same(expected,after))throw new AulaConflict('AULA independent readback did not confirm the write. No SET was repeated; refresh to inspect the result.');
        before=after;
      }
      return this.publish(before);
    });
  }
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return typeof value==='boolean'?this.set('motion-sync',Number(value),consent):Promise.reject(new Error('Expected a boolean.'));}
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return typeof value==='boolean'?this.set('angle-snapping',Number(value),consent):Promise.reject(new Error('Expected a boolean.'));}
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('lod',value,consent);}
  setDebounce(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('debounce',value,consent);}
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    const field=id==='aula-ripple'?'enabled':id==='aula-sleep'?'seconds':undefined;
    if(!field||!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==1||!Object.hasOwn(values,field))return Promise.reject(new Error('Invalid AULA setting group.'));
    return this.set(id==='aula-ripple'?'ripple':'sleep',values[field],consent);
  }
  private editDpi(build:(dpi:AulaDpiState)=>Uint8Array<ArrayBuffer>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let shown:Snapshot;
    try{
      this.check();if(consent?.confirm!==true)throw new Error('Confirm AULA writes before applying.');
      if(!this.displayed?.dpi||this.displayed.profile===undefined||this.refreshRequired)throw new Error('Refresh the complete reviewed AULA DPI configuration and profile before editing.');
      build(this.displayed.dpi);shown=structuredClone(this.displayed);
    }catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.displayed||this.refreshRequired||!same(shown,this.displayed))throw new AulaConflict('AULA settings changed since the DPI edit was requested. Refresh settings.');
      const before=await this.snapshot();
      if(!before.dpi||!same(shown,before))throw new AulaConflict('AULA DPI preflight changed or complete readback is unavailable. Refresh settings.');
      const packet=build(before.dpi),expected=structuredClone(before),address=(packet[2]<<8)|packet[3];
      expected.bytes.set(packet.slice(5,5+packet[4]),address);
      if(same(before,expected))return this.publish(before);
      await this.command(packet);
      const after=await this.snapshot();
      if(!after.dpi||!same(expected,after))throw new AulaConflict('AULA independent DPI readback did not confirm the write and all preserved bytes. No SET was repeated; refresh to inspect the result.');
      return this.publish(after);
    });
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.editDpi(dpi=>encodeAulaDpiStage(dpi.active,value,dpi.count),consent);}
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.editDpi(dpi=>encodeAulaDpiStage(stage-1,value,dpi.count),consent);}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.editDpi(dpi=>encodeAulaActiveDpiStage(stage-1,dpi.count),consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(!this.displayed||!aulaPollingOptions(this.match.productId,this.displayed.identity).includes(value))return Promise.reject(new Error('Unsupported AULA endpoint polling rate.'));
    return this.edit([{setting:'sensor-mode',value:value>=1000?1:0},{setting:'polling-rate',value}],consent);
  }
  cancel():void{this.end(new Error('AULA session cancelled.'));}
  async disconnect():Promise<void>{this.end(new Error('AULA session disconnected.'));await this.close();}
}
export function createAulaSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession{
  const match=matchAulaAdapter(device),native=device as Device;
  if(!match||['open','close','sendReport','addEventListener','removeEventListener'].some(name=>typeof (native as unknown as Record<string,unknown>)[name]!=='function'))throw new Error('Unsupported AULA configuration interface.');
  return new Session(native,match,options);
}
