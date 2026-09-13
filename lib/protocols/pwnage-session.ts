import type {HidApi,HidDevice} from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import {pwnageModel} from './pwnage-models';
import {encodePwnagePowerRead,decodePwnagePowerValue,validatePwnagePowerDraft,planPwnagePower,samePwnagePower,PWNAGE_LIGHT_MAX,PWNAGE_DEEP_MAX,PWNAGE_DEEP_DISABLED,type PwnagePower,type PwnagePowerDraft} from './pwnage-power-codec';
import {decodePwnageReply,decodePwnageValue,encodePwnageRead,encodePwnageWrite,PwnageReadUnavailable,validPwnageValue,PWNAGE_RATES,PWNAGE_LODS,type PwnageSetting} from './pwnage-codec';
import {decodePwnageDpiReply,decodePwnageDpiTable,decodePwnageDpiColors,decodePwnageDpiActive,decodePwnageDpiMaximum,encodePwnageDpiRead,validPwnageDpiSnapshot,samePwnageDpi,planPwnageDpi,type PwnageDpiSnapshot,type PwnageDpiChange} from './pwnage-dpi-codec';
import {decodePwnageButtonReply,decodePwnageButtonRecord,encodePwnageButtonRead,encodePwnageButtonWrite,pwnageButtonActionValue,pwnageKeyboardValue,pwnageKeepsLeft,pwnageButtonState,samePwnageButtons,type PwnageButtonRecord} from './pwnage-button-codec';
import type {DeviceKeyboardBinding} from './settings-types';

type Device=HidDevice&{opened:boolean;open():Promise<void>;close():Promise<void>;sendFeatureReport(id:number,bytes:BufferSource):Promise<void>;receiveFeatureReport(id:number):Promise<DataView>};
type Snapshot={profile:number;dpi?:PwnageDpiSnapshot;buttons?:PwnageButtonRecord[];power?:PwnagePower}&Partial<Record<PwnageSetting,number>>;
const settings:PwnageSetting[]=['motion-sync','sleep','polling-rate','lod','angle-snapping','ripple-control'];
const owners=new WeakMap<object,symbol>();
class PwnageConflict extends Error {}

export function matchPwnageAdapter(device:HidDevice):RuntimeAdapterMatch|null{
  const model=device&&pwnageModel(device.productId);
  if(!device||device.vendorId!==0x3662||!model||!Array.isArray(device.collections))return null;
  if(device.collections.some(c=>!c||!Array.isArray(c.featureReports)))return null;
  const reports=device.collections.flatMap(c=>c.featureReports.filter(r=>r?.reportId===0).map(report=>({collection:c,report})));
  if(reports.length!==1)return null;
  const {collection,report}=reports[0];
  if(!Number.isInteger(collection.usagePage)||collection.usagePage<0xff00||collection.usagePage>0xffff||!Array.isArray(report.items)||!report.items.length||report.items.some(i=>!i||!Number.isInteger(i.reportSize)||!Number.isInteger(i.reportCount)||i.reportSize<1||i.reportCount<1))return null;
  if(report.items.reduce((sum,i)=>sum+i.reportSize*i.reportCount,0)!==512)return null;
  return {adapterId:'pwnage-stormbreaker-v2',model:model.model,vendorId:device.vendorId,productId:device.productId,
    connection:device.productId===model.wired?'wired':'receiver',discovery:'protocol-handshake',hardwareVerified:false,writeMode:'experimental-device',
    evidence:['Pwnage native Hub apps/hub/index.js SHA256 e3b659bbb05f197fde39421aabc692bd1dc3913e7772e2e44f813af27d30ca8e',
      'Original rust_app_bg.wasm SHA256 66d3e468d724e1a7bbe1bab2c84786c5afbf07757703b59f7d6244a9c100d913']};
}
function same(a:Snapshot,b:Snapshot,required?:PwnageSetting):boolean{
  return a.profile===b.profile&&(!required||(a[required]!==undefined&&b[required]!==undefined))
    &&settings.every(key=>a[key]===undefined||b[key]===undefined||a[key]===b[key])&&(!a.dpi||!b.dpi||samePwnageDpi(a.dpi,b.dpi))
    &&(!a.buttons||!b.buttons||samePwnageButtons(a.buttons,b.buttons))&&(!a.power||!b.power||samePwnagePower(a.power,b.power));
}
class Session extends EventTarget implements MouseSession{
  private token=Symbol('pwnage');private owned=false;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private failure?:Error;private aborter=new AbortController();private tail:Promise<unknown>=Promise.resolve();
  private displayed?:Snapshot;private refreshRequired=false;private issues=new Map<PwnageSetting,string>();
  private dpiIssue?:string;private dpiRangeIssue?:string;
  private buttonIssue?:string;
  private powerDetected=false;private powerUnavailable=false;private powerIssue?:string;
  private powerDraftSeconds=new Map<number,number>();
  private timeout:number;private hid?:HidApi;
  constructor(private device:Device,private match:RuntimeAdapterMatch,private options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid Pwnage timeout.');
    this.hid=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hid?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event)=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Pwnage disconnected.'));};
  private check():void{
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for Pwnage reads.');
    const match=matchPwnageAdapter(this.device);
    if(!match||match.productId!==this.match.productId)throw new Error('Pwnage descriptor or identity changed.');
    if(this.owned&&owners.get(this.device)!==this.token)throw new Error('Pwnage session ownership changed.');
  }
  private close():Promise<void>{
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&owners.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(owners.get(this.device)===this.token)owners.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Pwnage'});
    return this.closer();
  }
  private end(error:Error):void{
    if(this.failure)return;this.failure=error;this.displayed=undefined;this.aborter.abort();this.hid?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T>{
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{return await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
      abort=()=>reject(this.failure??new Error('Pwnage cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>{const error=new Error('Pwnage transport timed out. Reconnect to inspect the result.');this.end(error);reject(error);},this.timeout);
    })]);}finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async command(packet:Uint8Array<ArrayBuffer>,decode=decodePwnageReply):Promise<Uint8Array>{
    this.check();if(!this.owned||!this.device.opened)throw new Error('Connect Pwnage first.');
    await this.io(()=>this.device.sendFeatureReport(0,packet));
    for(let attempt=0;attempt<3;attempt++){
      await this.io(()=>new Promise(resolve=>setTimeout(resolve,10)));
      const reply=await this.io(()=>this.device.receiveFeatureReport(0));
      if(reply.byteLength===64&&(reply.getUint8(4)!==packet[4]||reply.getUint8(5)!==packet[5]))continue;
      return decode(reply,packet);
    }
    throw new PwnageReadUnavailable('No matching Pwnage reply.');
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){
      const failure=error instanceof Error?error:new Error(String(error));if(failure instanceof PwnageConflict)this.refreshRequired=true;else this.end(failure);throw failure;
    }});this.tail=task.catch(()=>undefined);return task;
  }
  private async profile():Promise<number>{return decodePwnageValue('profile',await this.command(encodePwnageRead('profile')));}
  private async readDpi(profile:number):Promise<PwnageDpiSnapshot|undefined>{
    if(this.dpiIssue)return;
    try{
      const stages=decodePwnageDpiTable(await this.command(encodePwnageDpiRead('table',profile),decodePwnageDpiReply));
      const colors=decodePwnageDpiColors(await this.command(encodePwnageDpiRead('colors',profile),decodePwnageDpiReply));
      const active=decodePwnageDpiActive(await this.command(encodePwnageDpiRead('active',profile),decodePwnageDpiReply));
      const dpi:PwnageDpiSnapshot={stages,colors,active};
      if(!validPwnageDpiSnapshot(dpi))throw new PwnageReadUnavailable('Pwnage DPI table, active stage or colors are inconsistent.');
      if(!this.dpiRangeIssue)try{dpi.maximum=decodePwnageDpiMaximum(await this.command(encodePwnageDpiRead('maximum'),decodePwnageDpiReply));}
      catch(error){if(this.failure||!(error instanceof PwnageReadUnavailable)&&!(error instanceof Error&&error.name==='NotSupportedError'))throw error;this.dpiRangeIssue=String(error);}
      return dpi;
    }catch(error){
      if(this.failure||!(error instanceof PwnageReadUnavailable)&&!(error instanceof Error&&error.name==='NotSupportedError'))throw error;
      this.dpiIssue=String(error);return;
    }
  }
  private async readButtons(profile:number):Promise<PwnageButtonRecord[]|undefined>{
    if(this.buttonIssue)return;
    try{const rows:PwnageButtonRecord[]=[];for(const button of [1,3,2,5,4])rows.push(decodePwnageButtonRecord(await this.command(encodePwnageButtonRead(profile,button),decodePwnageButtonReply)));
      return rows.sort((a,b)=>a.id-b.id);
    }catch(error){if(this.failure||!(error instanceof PwnageReadUnavailable)&&!(error instanceof Error&&error.name==='NotSupportedError'))throw error;this.buttonIssue=String(error);return;}
  }
  private async snapshot():Promise<Snapshot>{
    const profile=await this.profile(),result:Snapshot={profile};
    result.power=await this.readPower(profile);
    for(const kind of settings){
      if(kind==='sleep'&&(this.powerDetected||!pwnageModel(this.match.productId)?.legacySleep))continue;
      if(this.issues.has(kind))continue;
      try{result[kind]=decodePwnageValue(kind,await this.command(encodePwnageRead(kind,profile)));}
      catch(error){
        if(!(error instanceof PwnageReadUnavailable)&&!(error instanceof Error&&error.name==='NotSupportedError'))throw error;
        this.issues.set(kind,String(error));
      }
    }
    result.dpi=await this.readDpi(profile);
    result.buttons=await this.readButtons(profile);
    if(profile!==await this.profile())throw new PwnageConflict('Pwnage profile changed during reading. Refresh before editing.');
    return result;
  }
  private async stable():Promise<Snapshot>{
    const first=await this.snapshot(),second=await this.snapshot();
    if(first.profile!==second.profile)throw new PwnageConflict('Pwnage profile changed. Refresh before editing.');
    for(const kind of settings){
      if(first[kind]!==undefined&&second[kind]!==undefined&&first[kind]!==second[kind])this.issues.set(kind,'Pwnage setting changed during reading.');
      if(this.issues.has(kind))delete second[kind];
    }
    if(first.dpi&&second.dpi){
      if(!samePwnageDpi({...first.dpi,maximum:undefined},{...second.dpi,maximum:undefined}))this.dpiIssue='Pwnage DPI configuration changed during reading.';
      if(first.dpi.maximum!==undefined&&second.dpi.maximum!==undefined&&first.dpi.maximum!==second.dpi.maximum)this.dpiRangeIssue='Pwnage DPI range changed during reading.';
    }
    if(this.dpiIssue)delete second.dpi;else if(second.dpi&&this.dpiRangeIssue)delete second.dpi.maximum;
    if(first.buttons&&second.buttons&&!samePwnageButtons(first.buttons,second.buttons))this.buttonIssue='Pwnage button assignments changed during reading.';
    if(this.buttonIssue)delete second.buttons;
    if(first.power&&second.power&&!samePwnagePower(first.power,second.power))this.powerIssue='Pwnage sleep configuration changed during reading.';
    if(this.powerIssue&&second.power)delete second.power.deep;
    return second;
  }
  private publish(snapshot:Snapshot):DeviceRuntimeState{
    this.check();this.displayed=structuredClone(snapshot);this.refreshRequired=false;
    const state:DeviceRuntimeState={adapterId:this.match.adapterId,model:this.match.model,connection:this.match.connection,
      settingsTarget:`pwnage-v2:${snapshot.profile}`,protocolVersion:'Pwnage native stormbreaker_1 / Feature 0',hardwareVerified:false,writeMode:'experimental-device',
      telemetry:{activeProfile:snapshot.profile+1,...(snapshot.sleep===undefined?{}:{sleepTimeoutSeconds:snapshot.sleep}),...(snapshot['polling-rate']===undefined?{}:{pollingRateHz:snapshot['polling-rate']})},
      ...(snapshot['motion-sync']===undefined?{}:{motionSync:{current:snapshot['motion-sync']===1}}),
      ...(snapshot['polling-rate']===undefined?{}:{pollingRate:{current:snapshot['polling-rate'],options:[...PWNAGE_RATES]}}),
      ...(snapshot.lod===undefined?{}:{liftOffDistance:{current:snapshot.lod,options:[...PWNAGE_LODS]}}),
      ...(snapshot.sleep===undefined?{}:{settingGroups:[{id:'pwnage-sleep',replaces:'sleepTimeout',label:{zh:'休眠时间',en:'Sleep timeout'},section:'power',fields:[
        {key:'seconds',label:{zh:'等待时间',en:'Timeout'},kind:'number',current:snapshot.sleep,min:1,max:65025,step:1,unit:'s'}]}]}),
      ...(this.issues.size?{featureIssues:[...this.issues].map(([kind,message])=>({feature:kind==='sleep'?'power' as const:kind==='polling-rate'?'polling-rate' as const:'sensor' as const,message}))}:{})};
    if(snapshot.dpi){
      const {stages,colors,active,maximum}=snapshot.dpi,stage=stages[active],numbers=stages.map((_,i)=>i+1);
      Object.assign(state.telemetry!,{dpiStages:structuredClone(stages),activeStage:active+1,dpiX:stage.x,dpiY:stage.y});
      state.activeDpiStage={current:active+1,options:numbers};state.dpiColors={colors:structuredClone(colors.slice(0,stages.length))};
      if(maximum!==undefined&&stages.every(s=>s.x<=maximum&&s.y<=maximum)){
        state.dpi={current:stage.x,min:50,max:maximum,step:1,axes:'xy',editableStages:numbers};
        state.dpiTable={min:50,max:maximum,step:1,minStages:stages.length,maxStages:stages.length,axes:'independent'};
      }
    }
    if(snapshot['angle-snapping']!==undefined)state.angleSnapping={current:snapshot['angle-snapping']===1};
    if(snapshot['ripple-control']!==undefined)(state.settingGroups??=[]).push({id:'pwnage-ripple',label:{zh:'波纹抑制',en:'Ripple control'},section:'performance',fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean',current:snapshot['ripple-control'],options:[0,1]}]});
    if(snapshot.power?.deep!==undefined){
      const {light,deep}=snapshot.power,enabled=deep!==PWNAGE_DEEP_DISABLED;
      if(enabled)this.powerDraftSeconds.set(snapshot.profile,deep);
      state.telemetry!.sleepTimeoutSeconds=enabled?deep:null;
      (state.settingGroups??=[]).push({id:'pwnage-power',replaces:'sleepTimeout',label:{zh:'休眠配置',en:'Sleep configuration'},section:'power',
        description:{zh:'深度休眠须晚于浅度休眠。关闭时，深度时间输入仅供下次开启使用。',en:'Deep sleep must follow light sleep. While disabled, its timeout is a draft for enabling it.'},fields:[
          {key:'lightSeconds',label:{zh:'浅度休眠等待',en:'Light sleep after'},kind:'number',current:light,min:1,max:PWNAGE_LIGHT_MAX,step:1,unit:'s'},
          {key:'deepEnabled',label:{zh:'启用深度休眠',en:'Enable deep sleep'},kind:'boolean',current:Number(enabled),options:[0,1]},
          {key:'deepSeconds',label:{zh:'深度休眠等待',en:'Deep sleep after'},kind:'number',current:enabled?deep:this.powerDraftSeconds.get(snapshot.profile)??Math.max(1800,light+1),min:2,max:PWNAGE_DEEP_MAX,step:1,unit:'s'}]});
    }else if(this.powerIssue&&(this.powerDetected||!pwnageModel(this.match.productId)?.legacySleep)){
      state.featureIssues??=[];
      if(this.powerDetected)state.featureIssues.push({feature:'power',message:this.powerIssue});
      else state.featureIssues.push({feature:'power',kind:'limitation',message:this.powerIssue,label:{zh:'设备未返回浅度与深度休眠联动设置。',en:'The device did not return coupled light/deep sleep settings.'}});
    }
    if(this.dpiIssue||this.dpiRangeIssue)(state.featureIssues??=[]).push({feature:'dpi',message:this.dpiIssue??this.dpiRangeIssue!});
    if(snapshot.buttons){state.buttonActions=pwnageButtonState(snapshot.buttons);state.telemetry!.buttonAssignments=snapshot.buttons.map(row=>({id:row.id,type:row.kind,data:[...row.data]}));}
    if(this.buttonIssue)(state.featureIssues??=[]).push({feature:'buttons',message:this.buttonIssue});
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return state;
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){
      if(this.device.opened||owners.has(this.device))throw new Error('Pwnage device is already open.');
      owners.set(this.device,this.token);this.owned=true;
      this.opening=Promise.resolve().then(()=>{this.check();return this.device.open();});await this.io(()=>this.opening!);
    }
    return this.publish(await this.stable());
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{this.issues.clear();this.dpiIssue=undefined;this.dpiRangeIssue=undefined;this.buttonIssue=undefined;this.powerUnavailable=false;this.powerIssue=undefined;return this.publish(await this.stable());});}
  private set(kind:PwnageSetting,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required for Pwnage writes.'));
    if(!validPwnageValue(kind,value))return Promise.reject(new Error('Invalid Pwnage setting.'));
    const shown=this.displayed?{...this.displayed}:undefined;
    if(!shown||shown[kind]===undefined||this.refreshRequired)return Promise.reject(new Error('Read this Pwnage setting before editing.'));
    return this.enqueue(async()=>{
      if(!this.displayed||this.refreshRequired||!same(shown,this.displayed,kind))throw new PwnageConflict('Pwnage settings changed since this edit was requested.');
      const before=await this.stable();
      if(!same(shown,before,kind))throw new PwnageConflict('Pwnage target or setting changed. Refresh before editing.');
      if(before[kind]===value)return this.publish(before);
      try{await this.command(encodePwnageWrite(kind,before.profile,value));}
      catch(error){if(this.failure)throw error;throw new PwnageConflict(`Pwnage write was sent; completion is uncertain. Refresh to inspect it. ${String(error)}`);}
      const after=await this.stable(),expected={...before,[kind]:value};
      if(!same(expected,after,kind))throw new PwnageConflict('Pwnage independent readback did not confirm the write. No write was repeated; refresh to inspect the result.');
      return this.publish(after);
    });
  }
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    return typeof value==='boolean'?this.set('motion-sync',Number(value),consent):Promise.reject(new Error('Expected a Pwnage boolean.'));
  }
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(id==='pwnage-power')return this.setPower(values,consent);
    const field=id==='pwnage-sleep'?'seconds':id==='pwnage-ripple'?'enabled':undefined;
    if(!field||!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==1||!Object.hasOwn(values,field))return Promise.reject(new Error('Invalid Pwnage setting group.'));
    return this.set(id==='pwnage-sleep'?'sleep':'ripple-control',values[field],consent);
  }
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return typeof value==='boolean'?this.set('angle-snapping',Number(value),consent):Promise.reject(new Error('Expected a Pwnage boolean.'));}
  private async readPower(profile:number):Promise<PwnagePower|undefined>{
    if(this.powerUnavailable)return;
    let light:number;
    try{light=decodePwnagePowerValue('light',await this.command(encodePwnagePowerRead('light',profile)));}
    catch(error){if(this.failure||!(error instanceof PwnageReadUnavailable)&&!(error instanceof Error&&error.name==='NotSupportedError'))throw error;this.powerUnavailable=true;this.powerIssue=String(error);return;}
    this.powerDetected=true;
    const power:PwnagePower={light};
    try{power.deep=decodePwnagePowerValue('deep',await this.command(encodePwnagePowerRead('deep',profile)));}
    catch(error){if(this.failure||!(error instanceof PwnageReadUnavailable)&&!(error instanceof Error&&error.name==='NotSupportedError'))throw error;this.powerIssue=String(error);}
    return power;
  }
  private setPower(values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let shown:Snapshot,draft:PwnagePowerDraft;
    try{
      this.check();if(consent?.confirm!==true)throw new Error('Explicit confirmation is required for Pwnage writes.');
      draft=validatePwnagePowerDraft(values);
      if(this.displayed?.power?.deep===undefined||this.refreshRequired||this.powerIssue)throw new Error('Read both Pwnage sleep settings before applying.');
      shown=structuredClone(this.displayed);
    }catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.displayed||this.refreshRequired||!same(shown,this.displayed))throw new PwnageConflict('Pwnage settings changed since the sleep edit was requested.');
      const before=await this.stable();
      if(before.power?.deep===undefined||!same(shown,before))throw new PwnageConflict('Pwnage sleep preflight changed or could not be read.');
      const {expected,packets}=planPwnagePower(before.profile,{...draft});
      if(samePwnagePower(before.power,expected)){
        if(!draft.deepEnabled)this.powerDraftSeconds.set(before.profile,draft.deepSeconds);
        return this.publish(before);
      }
      for(const [index,packet] of packets.entries()){
        if(before.profile!==await this.profile())throw new PwnageConflict('Pwnage profile changed during sleep configuration. A partial change may have applied.');
        const field=index===0?'light':'deep';
        try{
          await this.command(packet);
          const value=decodePwnagePowerValue(field,await this.command(encodePwnagePowerRead(field,before.profile)));
          if(value!==expected[field])throw new Error('Independent sleep readback differs.');
        }catch(error){if(this.failure)throw error;throw new PwnageConflict(`Pwnage sleep step ${index+1}/2 was not confirmed. No SET was repeated; refresh to inspect the partial result. ${String(error)}`);}
      }
      const after=await this.stable();
      if(after.power?.deep===undefined||!same({...before,power:expected},after))throw new PwnageConflict('Pwnage sleep readback did not confirm the complete configuration.');
      if(!draft.deepEnabled)this.powerDraftSeconds.set(before.profile,draft.deepSeconds);
      return this.publish(after);
    });
  }
  private editButton(button:number,value:{kind:number;data:number[]},consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let shown:Snapshot,packet:Uint8Array<ArrayBuffer>;
    try{this.check();if(consent?.confirm!==true)throw new Error('Explicit confirmation is required for Pwnage writes.');
      if(!this.displayed?.buttons||this.refreshRequired)throw new Error('Read Pwnage button assignments before editing.');
      shown=structuredClone(this.displayed);packet=encodePwnageButtonWrite(shown.profile,button,value);
      if(!pwnageKeepsLeft(shown.buttons!,button,value))throw new Error('Keep at least one Pwnage left-click assignment.');
    }catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.displayed?.buttons||this.refreshRequired||!same(shown,this.displayed))throw new PwnageConflict('Pwnage settings changed since the button edit was requested.');
      const before=await this.stable();
      if(!before.buttons||!same(shown,before))throw new PwnageConflict('Pwnage button preflight changed or is unavailable. Refresh settings.');
      const expected=structuredClone(before),replacement=decodePwnageButtonRecord(packet);
      expected.buttons=before.buttons.map(row=>row.id===button?replacement:structuredClone(row));
      if(samePwnageButtons(before.buttons,expected.buttons))return this.publish(before);
      try{await this.command(packet,decodePwnageButtonReply);}catch(error){if(this.failure)throw error;throw new PwnageConflict('Pwnage button SET was sent but not confirmed. No SET was repeated; refresh to inspect it. '+String(error));}
      const after=await this.stable();
      if(!after.buttons||!same(expected,after))throw new PwnageConflict('Pwnage independent button readback did not confirm the edit. No SET was repeated; refresh to inspect the result.');
      return this.publish(after);
    });
  }
  setButtonAction(button:number,id:string,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    try{return this.editButton(button,pwnageButtonActionValue(id),consent);}catch(error){return Promise.reject(error);}
  }
  setKeyboardBinding(button:number,binding:DeviceKeyboardBinding,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    try{return this.editButton(button,pwnageKeyboardValue(binding),consent);}catch(error){return Promise.reject(error);}
  }
  private editDpi(change:PwnageDpiChange,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let shown:Snapshot,request:PwnageDpiChange;
    try{
      this.check();if(consent?.confirm!==true)throw new Error('Explicit confirmation is required for Pwnage writes.');
      if(!this.displayed?.dpi||this.refreshRequired)throw new Error('Read Pwnage DPI before editing.');
      shown=structuredClone(this.displayed);request=structuredClone(change);planPwnageDpi(shown.profile,shown.dpi!,request);
    }catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.displayed?.dpi||this.refreshRequired||!same(shown,this.displayed))throw new PwnageConflict('Pwnage settings changed since the DPI edit was requested.');
      const before=await this.stable();
      if(!before.dpi||!same(shown,before))throw new PwnageConflict('Pwnage DPI preflight changed or is unavailable. Refresh before editing.');
      if((request.kind==='value'||request.kind==='table')&&before.dpi.maximum===undefined)throw new PwnageConflict('Pwnage DPI range became unavailable. Refresh before changing DPI values.');
      const {expected,packets}=planPwnageDpi(before.profile,before.dpi,request);
      if(!packets.length)return this.publish(before);
      for(const [index,packet] of packets.entries()){
        if(before.profile!==await this.profile())throw new PwnageConflict('Pwnage active profile changed during the DPI operation. A partial change may have applied.');
        try{await this.command(packet,decodePwnageDpiReply);}
        catch(error){if(this.failure)throw error;throw new PwnageConflict(`Pwnage DPI step ${index+1}/${packets.length} was sent but not confirmed. No SET was repeated; refresh to inspect the partial result. ${String(error)}`);}
      }
      const after=await this.stable();
      if(!after.dpi||!same({...before,dpi:expected},after))throw new PwnageConflict('Pwnage DPI independent readback did not confirm the complete edit. No SET was repeated; refresh to inspect the result.');
      return this.publish(after);
    });
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.editDpi({kind:'value',stage:(this.displayed?.dpi?.active??-1)+1,value},consent);}
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.editDpi({kind:'value',stage,value},consent);}
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.editDpi({kind:'table',stages},consent);}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.editDpi({kind:'active',stage},consent);}
  setDpiColor(stage:number,color:{r:number;g:number;b:number},consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.editDpi({kind:'color',stage,color},consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('polling-rate',value,consent);}
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('lod',value,consent);}
  cancel():void{this.end(new Error('Pwnage session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createPwnageSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession{
  const match=matchPwnageAdapter(device),feature=device as Device;
  if(!match||['open','close','sendFeatureReport','receiveFeatureReport'].some(name=>typeof (feature as unknown as Record<string,unknown>)[name]!=='function'))throw new Error('Unsupported Pwnage configuration interface.');
  return new Session(feature,match,options);
}
