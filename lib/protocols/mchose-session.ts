import type {HidApi,HidCollection,HidDevice,HidReport} from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import type {DeviceKeyboardBinding} from './settings-types';
import {createHidCloser} from './hid-close';
import {createDpiOperationRegistry,dpiRequestValue,dpiSlotForOffer,dpiSlotOffer,makeDpiSlotRequest,type DpiBankObservation,type DpiEditSlotOffer,type DpiOperationRequest,type DpiOperationResult} from './dpi-operations';
import {MCHOSE_MODEL_SOURCE,MCHOSE_PROTOCOL_SOURCE,MCHOSE_VENDOR_IDS,findMchoseModel,mchosePollingRates,type MchoseModel} from './mchose-candidates';
import {MCHOSE_ADVANCED_SOURCE,MCHOSE_COMMAND,decodeMchoseAngle,decodeIdentity,decodeSettings,decodeMchoseReply,encodeMchoseFrame,encodeMchosePerformance,mchoseSettingsKey,patchMchoseSettings,type MchoseIdentityBody,type MchoseSettingsBody, mchoseIdentityIssues, mchoseSettingsIssues, type MchoseReadIssue} from './mchose-codec';
import {MCHOSE_BUTTON_ACTIONS,MCHOSE_BUTTON_WIRE_INDEX,MCHOSE_KEYBOARD_USAGES,encodeMchoseButton,mchoseButtonActionId,mchoseButtonEditKeepsLeftClick,mchoseButtonsHaveKnownLayout,mchoseKeyboardBinding,patchMchoseButton,validMchoseKeyboardBinding} from './mchose-codec';

export interface MchoseAdapterMatch extends RuntimeAdapterMatch {adapterId:'mchose-mhub-config';shortBytes:number;longBytes:64}
export interface MchoseSessionOptions extends MouseSessionOptions {pollDelayMs?:number;settleAfterWriteMs?:number;sleepSettleMs?:number}
interface FeatureDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendFeatureReport(id:number,data:BufferSource):Promise<void>;receiveFeatureReport(id:number):Promise<DataView>}

function reportBytes(report:HidReport):number {
  if(!report||!Array.isArray(report.items)||!report.items.length||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){if(!item||!Number.isInteger(item.reportSize)||!Number.isInteger(item.reportCount)||item.reportSize<1||item.reportSize>32||item.reportCount<1||item.reportCount>1024)return -1;bits+=item.reportSize*item.reportCount;}
  return bits%8?-1:bits/8;
}
/** Admit the real feature channel by capacity. The FF0B firmware interface and
 * FF00 MagDock are different protocols; neither is used for configuration. */
export function matchMchoseAdapter(device:HidDevice):MchoseAdapterMatch|null {
  if(!device||!MCHOSE_VENDOR_IDS.some(vid=>vid===device.vendorId)||device.vendorId===0x3837&&device.productId===0x1012||!Array.isArray(device.collections)||device.collections.length>64)return null;
  const queue:{node:HidCollection;depth:number}[]=device.collections.map(node=>({node,depth:0}));
  let count=0,channels=0,shortBytes=0;
  while(queue.length){
    const {node,depth}=queue.shift()!;
    if(++count>64||depth>8||!node||!Array.isArray(node.children)||!Array.isArray(node.featureReports))return null;
    if(node.usagePage===0xff01&&node.usage===1){
      const short=node.featureReports.filter(report=>report?.reportId===0x11),long=node.featureReports.filter(report=>report?.reportId===0x12);
      if(short.length===1&&long.length===1){const size=reportBytes(short[0]);if(size>=20&&size<=64&&reportBytes(long[0])===64){channels++;shortBytes=size;}}
    }
    queue.push(...node.children.map(child=>({node:child,depth:depth+1})));
  }
  if(channels!==1)return null;
  const known=findMchoseModel(device.productId);
  return {adapterId:'mchose-mhub-config',model:known?.model??'MCHOSE M HUB endpoint',vendorId:device.vendorId,productId:device.productId,connection:known?'wired':'unknown',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',shortBytes,longBytes:64,evidence:[MCHOSE_MODEL_SOURCE,MCHOSE_PROTOCOL_SOURCE,MCHOSE_ADVANCED_SOURCE]};
}

const OWNERS=new WeakMap<object,symbol>();
const errorOf=(error:unknown):Error=>error instanceof Error?error:new Error(String(error));
class StaleSettings extends Error {}
interface DpiTransactionProgress { revalidate:()=>DpiEditSlotOffer; phase:'preflight'|'write'|'readback' }

class Session extends EventTarget implements MouseSession {
  private readonly owner=Symbol('mchose');private readonly aborter=new AbortController();
  private readonly timeout:number;private readonly pollDelay:number;private readonly settle:number;private readonly sleepSettle:number;private readonly consent:boolean;private readonly hidApi?:HidApi;
  private owned=false;private opening?:Promise<void>;private closer?:()=>Promise<void>;private terminal?:Error;private tail:Promise<unknown>=Promise.resolve();
  private identity?:MchoseIdentityBody;private model?:MchoseModel;private snapshot?:MchoseSettingsBody;private refreshRequired=false;
  private readonly dpiSessionId=crypto.randomUUID();private dpiConfigRevision=0;
  readonly dpiOperations=createDpiOperationRegistry({
    snapshot:()=>{
      const settings=this.snapshot,identity=this.identity,model=this.model;
      // No offers while any value is unread: an offer is an edit affordance, and this
      // build only edits a link and a table it has actually read.
      if(!settings||!identity||this.terminal||!this.owned||this.issues.length)return null;
      const slots=settings.xDpi.slice(0,settings.enabledDpiCount).map((x,index)=>({id:String(index+1),stage:index+1,x,y:settings.yDpi[index]}));
      const active=this.currentStage(settings),linkId=this.wired()?'usb':'receiver';
      const observed:DpiBankObservation={target:{kind:'stored-bank',sessionId:this.dpiSessionId,deviceId:`${this.device.vendorId}:${this.device.productId}/${identity.vid}:${identity.pid}`,linkId,profileId:String(settings.profileIndex),bankId:'dpi'},enabledSlots:slots,activeSlotId:active>=0&&active<slots.length?String(active+1):undefined};
      const rules=model?slots.filter(slot=>this.validDpi(slot.x)).map(slot=>({slotId:slot.id,axes:'x-only' as const,domain:{kind:'grid' as const,min:50,max:model.dpiMax,origin:50,step:50}})):[];
      return {observed,rules,revision:{config:String(this.dpiConfigRevision),capability:JSON.stringify([identity.vid,identity.pid,linkId,rules])},blockedReason:this.refreshRequired?'Read MCHOSE settings again before editing.':undefined};
    },
    write:(request,revalidate)=>this.writeDpiOperation(request,revalidate),
  });
  constructor(private readonly device:FeatureDevice,private readonly match:MchoseAdapterMatch,options:MchoseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;this.pollDelay=options.pollDelayMs??90;this.settle=options.settleAfterWriteMs??400;this.sleepSettle=options.sleepSettleMs??1100;this.consent=options.confirmRead===true;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000||[this.pollDelay,this.settle,this.sleepSettle].some(value=>!Number.isInteger(value)||value<0||value>3000))throw new Error('Invalid MCHOSE timing options.');
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);this.hidApi?.addEventListener('disconnect',this.onDisconnect);
  }
  private onDisconnect=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.stop(new Error('MCHOSE disconnected.'));};
  private check():void {
    if(this.terminal)throw this.terminal;
    if(!this.consent)throw new Error('Explicit confirmation is required for MCHOSE reads.');
    const current=matchMchoseAdapter(this.device);
    if(!current||current.vendorId!==this.match.vendorId||current.productId!==this.match.productId||current.shortBytes!==this.match.shortBytes)throw new Error('MCHOSE identity or configuration channel changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.owner)throw new Error('MCHOSE session ownership changed.');
  }
  private connected():void{this.check();if(!this.owned||!this.device.opened)throw new Error('Connect MCHOSE first.');}
  private close():Promise<void>{
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.owner,opening:()=>this.opening,release:()=>{if(OWNERS.get(this.device)===this.owner)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'MCHOSE'});return this.closer();
  }
  private stop(error:Error):void {
    if(this.terminal)return;this.terminal=error;this.snapshot=undefined;this.aborter.abort();this.hidApi?.removeEventListener('disconnect',this.onDisconnect);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private async bounded<T>(operation:()=>Promise<T>):Promise<T>{
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{return await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
      abort=()=>reject(this.terminal??new Error('MCHOSE cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>{const error=new Error('MCHOSE operation timed out.');this.stop(error);reject(error);},this.timeout);
    })]);}finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async delay(milliseconds:number):Promise<void>{
    this.check();await new Promise<void>((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.terminal??new Error('MCHOSE cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},milliseconds);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });this.check();
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const next=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const failure=errorOf(error);if(failure instanceof StaleSettings)this.refreshRequired=true;else this.stop(failure);throw failure;}});this.tail=next.catch(()=>undefined);return next;
  }
  private async open():Promise<void>{
    this.check();if(this.device.opened||OWNERS.has(this.device))throw new Error('MCHOSE endpoint is already open or opening.');
    OWNERS.set(this.device,this.owner);this.owned=true;await this.bounded(()=>{this.opening=this.device.open();return this.opening;});this.connected();
  }
  /** GET buffers may contain the prior command or a partially filled reply.
   * Compare consecutive meaningful bodies; scratch padding is not state. */
  private async request(command:number,bodyBytes:number,valid:(raw:Uint8Array<ArrayBuffer>)=>boolean,key:(raw:Uint8Array<ArrayBuffer>)=>string=raw=>Array.from(raw).join(',')):Promise<Uint8Array<ArrayBuffer>>{
    this.connected();const reportId=command===MCHOSE_COMMAND.settings?0x12:0x11,size=reportId===0x12?64:this.match.shortBytes;
    const packet=encodeMchoseFrame(command,new Uint8Array(),size,true);let previous:Uint8Array<ArrayBuffer>|undefined;
    for(let attempt=0;attempt<12;attempt++){
      await this.bounded(()=>this.device.sendFeatureReport(reportId,packet));await this.delay(this.pollDelay);
      const view=await this.bounded(()=>this.device.receiveFeatureReport(reportId));
      const raw=decodeMchoseReply(view,reportId,size,command,bodyBytes);
      if(!raw||!valid(raw)){previous=undefined;continue;}
      if(previous&&key(raw)===key(previous))return raw;
      previous=raw;
    }
    throw new Error('MCHOSE did not return stable settings. Wake the mouse and reconnect.');
  }
  private async readIdentity():Promise<MchoseIdentityBody>{
    const raw=await this.request(MCHOSE_COMMAND.identity,11,bytes=>{const data=decodeIdentity(new DataView(bytes.buffer));// Identity only. The link mode and status moved out: the audit graded both as values
      // that select no offset, so they degrade in publish() instead of costing the device.
      return MCHOSE_VENDOR_IDS.some(vid=>vid===data.vid)&&data.pid!==0&&data.pid!==0xffff;},bytes=>`${bytes[0]},${bytes[1]},${bytes[2]},${bytes[3]},${bytes[8]&0xf0}`);
    return decodeIdentity(new DataView(raw.buffer));
  }
  private async readSettings():Promise<MchoseSettingsBody>{
    const raw=await this.request(MCHOSE_COMMAND.settings,63,bytes=>{
      // The stage count and a zero enabled X moved out for the same reason. What stays is
      // a framing guard: an all-zero or all-0xff body is a scratch buffer, not a reply.
      // The command echo and the 63-byte length are already enforced by decodeMchoseReply,
      // and two consecutive equal bodies are still required by request() itself.
      return !(bytes.every(byte=>byte===0)||bytes.every(byte=>byte===0xff));
    });return decodeSettings(new DataView(raw.buffer));
  }
  private async refreshIdentity():Promise<void>{
    const next=await this.readIdentity();
    if(this.identity&&(next.vid!==this.identity.vid||next.pid!==this.identity.pid||next.connectionMode!==this.identity.connectionMode))throw new Error('MCHOSE mouse or connection changed. Reconnect to select it.');
    this.identity=next;this.model=findMchoseModel(next.pid);
  }
  private issues:MchoseReadIssue[]=[];
  private linkOf(identity:MchoseIdentityBody):'wired'|'receiver'|undefined{
    return identity.connectionMode===0?'wired':identity.connectionMode===1?'receiver':undefined;
  }
  private async readSnapshot():Promise<MchoseSettingsBody>{
    // GET67 carries no model ID. Verify GET06 on both sides so a receiver
    // handoff cannot attach another mouse's settings to the established model.
    // Battery, firmware and reserved identity bytes remain live telemetry.
    await this.refreshIdentity();const settings=await this.readSettings();await this.refreshIdentity();
    // Recomputed from scratch every read: an issue set is never carried over or self-cleared.
    this.issues=[...mchoseIdentityIssues(this.identity!),...mchoseSettingsIssues(settings)];
    return settings;
  }
  /** True only when the mode is the recorded wired value; an unrecorded mode is neither. */
  private wired():boolean{return this.identity?.connectionMode===0;}
  private linkUsable():boolean{return !this.issues.some(issue=>issue.field==='link-mode'||issue.field==='link-status');}
  private tableUsable():boolean{return !this.issues.some(issue=>issue.field==='dpi-count'||issue.field==='dpi-stage');}
  private rates():number[]{return this.model?mchosePollingRates(this.model,this.device.productId,this.wired(),this.device.vendorId):[];}
  private currentStage(settings:MchoseSettingsBody):number{return this.wired()?settings.usbDpiIndex:settings.wirelessDpiIndex;}
  private publish(settings:MchoseSettingsBody):DeviceRuntimeState {
    this.connected();if(!this.snapshot||mchoseSettingsKey(this.snapshot)!==mchoseSettingsKey(settings))this.dpiConfigRevision++;
    this.snapshot=structuredClone(settings);this.refreshRequired=false;
    const link=this.linkOf(this.identity!),linkUsable=this.linkUsable(),tableUsable=this.tableUsable();
    // Every link-selected field is withheld while the link is not established: which nibble
    // is current and which rate table applies are both chosen by it, and the vendor's
    // "any non-zero mode is wireless" fallback is not copied.
    const stage=this.currentStage(settings),rateIndex=this.wired()?settings.usbRateIndex:settings.wirelessRateIndex,rates=this.rates(),rate=linkUsable?rates[rateIndex]:undefined,model=this.model,identity=this.identity!;
    // Withheld whole, never shortened: a short list renumbers the stages that the active
    // index and every write address are keyed on.
    const stages=tableUsable?settings.xDpi.slice(0,settings.enabledDpiCount):[];
    const validStage=tableUsable&&linkUsable&&stage>=0&&stage<stages.length;
    const writable=!!model&&this.issues.length===0;
    const state:DeviceRuntimeState={adapterId:this.match.adapterId,model:model?.model??'MCHOSE M HUB mouse',connection:link??'unknown',settingsTarget:`profile:${settings.profileIndex};link:${link===undefined?'unknown':link==='wired'?'usb':'receiver'}`,protocolVersion:'M HUB inverted feature 11/12',hardwareVerified:false,writeMode:writable?'experimental-device':'read-only',telemetry:{
      activeProfile:settings.profileIndex+1,dpiX:validStage?stages[stage]:undefined,dpiY:validStage?settings.yDpi[stage]:undefined,
      ...(tableUsable?{dpiStages:stages.map((x,index)=>({x,y:settings.yDpi[index]}))}:{}),activeStage:validStage?stage+1:undefined,pollingRateHz:rate,
      ...(identity.batteryLevel<=100?{batteryPercent:identity.batteryLevel,charging:identity.chargeStatus!==0}:{}),firmware:`0x${identity.firmwareVersion.toString(16).padStart(8,'0')}`,sleepTimeoutSeconds:settings.sleep===0?null:settings.sleep*60,
      buttonAssignments:MCHOSE_BUTTON_WIRE_INDEX.map((wireIndex,index)=>{const button=settings.buttonRecords[wireIndex];return {id:index+1,type:button.type,data:[...button.value]};}),
    }};
    state.dpiControl=this.dpiOperations.describe();
    if(model){
      const offers=state.dpiControl.operations.filter(offer=>offer.availability.kind==='ready');
      const editable=offers.flatMap(offer=>{const slot=dpiSlotForOffer(state.dpiControl!,offer);return slot?[{stage:slot.stage,value:slot.x}]:[];});
      // Stored-slot writes do not depend on an editable current DPI or a known
      // active index; keep those confirmed slots accessible without guessing it.
      if(validStage&&this.validDpi(stages[stage]))state.dpi={current:stages[stage],min:50,max:model.dpiMax,step:50,axes:'x',editableStages:editable.map(slot=>slot.stage)};
      else if(editable.length){
        const domain=offers[0].rule.domain;
        if(domain.kind==='grid')state.dpiStageControls={min:domain.min,max:domain.max,step:domain.step,axes:'x',stages:editable};
      }
      if(validStage)state.activeDpiStage={current:stage+1,options:stages.map((_,index)=>index+1)};
      if(linkUsable&&rate!==undefined)state.pollingRate={current:rate,options:rates};
      if(settings.keyDebounce<=20)state.debounce={current:settings.keyDebounce,min:0,max:20,step:1};
      state.sleepTimeout={current:settings.sleep,min:0,max:255,step:1};
      const lod=settings.sensorFlags&3;
      if(model.lod.includes(lod===0?0.7:lod)){
        state.liftOffDistance={current:lod===0?0.7:lod,options:[...model.lod]};
        state.motionSync={current:(settings.sensorFlags&0x10)!==0};state.angleSnapping={current:(settings.sensorFlags&0x08)!==0};
        state.settingGroups=[{id:'mchose-ripple',label:{zh:'波纹抑制',en:'Ripple control'},section:'performance',
          fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean',current:Number((settings.sensorFlags&4)!==0)}]}];
        const angle=decodeMchoseAngle(settings.rotationValue);
        if(angle!==undefined)state.angleTuning={current:angle,min:-30,max:30,step:1};
      }
      // Xat/Kat full-config writer; preserve the observed val=255 marker.
      for(let stage=1;stage<=settings.enabledDpiCount;stage++)if(this.yStageEditable(settings,stage)){
        (state.settingGroups??=[]).push({id:`mchose-dpi-${stage}-y`,section:'performance',
          label:{zh:`档位 ${stage} 的 Y DPI`,en:`Stage ${stage} Y DPI`},
          description:{zh:'仅修改存储档位的 Y 值，保留 X 和当前活动档位。',en:'Edit stored Y only, preserving X and the active stage.'},
          fields:[{key:'y',kind:'number',label:{zh:'Y DPI',en:'Y DPI'},current:settings.yDpi[stage-1],min:200,max:model.dpiMax,step:50}]});
      }
      if(mchoseButtonsHaveKnownLayout(settings)){
        state.buttonActions={
          actions:[...MCHOSE_BUTTON_ACTIONS.map(({id,label,category})=>({id,label:{...label},category})),{id:'keyboard.combo',label:{zh:'键盘按键 / 组合键',en:'Keyboard key / shortcut'},category:'keyboard'}],
          keyboard:{actionId:'keyboard.combo',usages:structuredClone([...MCHOSE_KEYBOARD_USAGES]),modifierMask:15},
          buttons:MCHOSE_BUTTON_WIRE_INDEX.map((wireIndex,index)=>{
            const record=settings.buttonRecords[wireIndex],id=index+1,keyboard=mchoseKeyboardBinding(record);
            const options=MCHOSE_BUTTON_ACTIONS.filter(action=>mchoseButtonEditKeepsLeftClick(settings,id,action.type,action.value)).map(action=>action.id);
            if(mchoseButtonEditKeepsLeftClick(settings,id,2,0x000400))options.push('keyboard.combo');
            return {id,current:mchoseButtonActionId(record),options,...(keyboard?{keyboard}:{})};
          }),
        };
      }
    }
    if(this.issues.length)state.featureIssues=this.issues.map(issue=>({
      feature:issue.field==='link-mode'?'profile' as const:issue.field==='link-status'?'sensor' as const:'dpi' as const,
      kind:'limitation' as const,
      label:issue.field.startsWith('link')?{zh:'连接方式暂不可读',en:'Link not established'}:{zh:'部分 DPI 档位暂不可读',en:'Some DPI stages unreadable'},
      message:`MCHOSE ${issue.field}${issue.stage?` stage ${issue.stage}`:''}: ${issue.reason}`}));
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  private validDpi(value:number):boolean{return !!this.model&&Number.isInteger(value)&&value>=50&&value<=this.model.dpiMax&&value%50===0;}
  private validY(value:number):boolean{return this.validDpi(value)&&value>=200;}
  private yStageEditable(settings:MchoseSettingsBody,stage:number):boolean{
    return this.issues.length===0&&settings.val===255&&Number.isInteger(stage)&&stage>=1&&stage<=6
      &&stage<=settings.enabledDpiCount&&this.validY(settings.yDpi[stage-1]);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{if(!this.owned)await this.open();return this.publish(await this.readSnapshot());});}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{this.connected();return this.publish(await this.readSnapshot());});}
  private async preflight(displayed:string|undefined):Promise<MchoseSettingsBody>{
    this.connected();if(!this.model||!displayed||!this.snapshot||this.refreshRequired||mchoseSettingsKey(this.snapshot)!==displayed)throw new StaleSettings('Refresh MCHOSE settings before applying this edit.');
    const current=await this.readSnapshot();
    // GET06 can revoke writes without changing the GET67 settings comparison key.
    if(this.issues.length)throw new StaleSettings(`This MCHOSE device is read-only: ${this.issues.map(issue=>issue.reason).join('; ')}`);
    if(mchoseSettingsKey(current)!==displayed)throw new StaleSettings('MCHOSE settings changed since they were displayed. Refresh before editing.');return current;
  }
  private async write(command:number,args:Uint8Array<ArrayBuffer>,sleep=false):Promise<void>{
    this.connected();const reportId=command===MCHOSE_COMMAND.writeSettings||command===MCHOSE_COMMAND.button?0x12:0x11,size=reportId===0x12?64:20;
    await this.bounded(()=>this.device.sendFeatureReport(reportId,encodeMchoseFrame(command,args,size)));await this.delay(sleep?this.sleepSettle:this.settle);
  }
  private set(operation:'dpi'|'dpi-y'|'stage'|'rate'|'debounce'|'lod'|'motion'|'angle'|'sleep'|'ripple'|'rotation',value:number,consent?:{confirm:true},requestedStage?:number,progress?:DpiTransactionProgress):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required for MCHOSE writes.'));
    if(!this.model)return Promise.reject(new Error('The MCHOSE model has no confirmed setting ranges.'));
    if(this.issues.length)return Promise.reject(new Error(`This MCHOSE device is read-only: ${this.issues.map(issue=>issue.reason).join('; ')}`));
    const valid=operation==='dpi'?this.validDpi(value):operation==='dpi-y'?this.validY(value):operation==='rate'?this.rates().includes(value):operation==='lod'?this.model.lod.includes(value):operation==='rotation'?Number.isInteger(value)&&value>=-30&&value<=30:operation==='motion'||operation==='angle'||operation==='ripple'?[0,1].includes(value):Number.isInteger(value)&&value>=0&&value<=(operation==='debounce'?20:operation==='sleep'?255:6);
    if(!valid||requestedStage!==undefined&&(!Number.isInteger(requestedStage)||requestedStage<1||requestedStage>6)||operation==='stage'&&value<1)return Promise.reject(new Error('Unsupported MCHOSE setting value.'));
    if(operation==='dpi-y'&&(!this.snapshot||!this.yStageEditable(this.snapshot,requestedStage!)))return Promise.reject(new Error('The MCHOSE stored Y stage is unavailable.'));
    if(operation==='rotation'&&(!this.snapshot||decodeMchoseAngle(this.snapshot.rotationValue)===undefined))return Promise.reject(new Error('The current MCHOSE angle cannot be decoded.'));
    const displayed=this.snapshot?mchoseSettingsKey(this.snapshot):undefined;
    return this.enqueue(async()=>{
      // Recheck the offer after queue acquisition, before the existing fresh
      // identity/settings preflight. No second lock and no duplicate SET path.
      if(progress){try{progress.revalidate();}catch(error){throw new StaleSettings(errorOf(error).message);}}
      const current=await this.preflight(displayed);let expected=current,command:number=MCHOSE_COMMAND.writeSettings,args:Uint8Array<ArrayBuffer>;
      if(operation==='dpi-y'){
        if(!this.yStageEditable(current,requestedStage!))throw new StaleSettings('The MCHOSE stored Y stage is unavailable.');
        const raw=Uint8Array.from(current.raw);
        new DataView(raw.buffer).setUint16(51+(requestedStage!-1)*2,value,true);
        expected=decodeSettings(new DataView(raw.buffer));
      }else if(operation==='dpi'){
        const stage=requestedStage===undefined?this.currentStage(current):requestedStage-1;
        if(stage<0||stage>=current.enabledDpiCount)throw new StaleSettings('The selected MCHOSE DPI stage is not enabled.');
        expected=patchMchoseSettings(current,{dpi:{stage,value}});
      }else if(operation==='stage'){
        if(value>current.enabledDpiCount)throw new StaleSettings('The selected MCHOSE DPI stage is not enabled.');expected=patchMchoseSettings(current,{activeStage:value-1,wired:this.wired()});
      }else if(operation==='rate')expected=patchMchoseSettings(current,{rateIndex:this.rates().indexOf(value),wired:this.wired()});
      else if(operation==='debounce')expected=patchMchoseSettings(current,{debounce:value});
      else {
        const raw=Uint8Array.from(current.raw);
        if(operation==='sleep'){command=MCHOSE_COMMAND.sleep;raw[19]=value;}
        else {
          const lod=current.sensorFlags&3;
          if(!this.model!.lod.includes(lod===0?0.7:lod))throw new StaleSettings('The current MCHOSE lift-off setting is unavailable.');
          command=MCHOSE_COMMAND.performance;
          if(operation==='lod')raw[17]=(raw[17]&0xfc)|(value===0.7?0:value);
          else if(operation==='rotation'){
            if(decodeMchoseAngle(current.rotationValue)===undefined)throw new StaleSettings('The current MCHOSE angle cannot be decoded. Other settings remain available.');
            raw[49]=value&255;
          }else {const mask=operation==='motion'?0x10:operation==='ripple'?4:0x08;raw[17]=(raw[17]&~mask)|(value?mask:0);}
        }
        expected=decodeSettings(new DataView(raw.buffer));
      }
      if(mchoseSettingsKey(current)===mchoseSettingsKey(expected))return this.publish(current);
      if(command===MCHOSE_COMMAND.writeSettings)args=Uint8Array.from(expected.raw);
      else if(command===MCHOSE_COMMAND.sleep)args=Uint8Array.from([value>0?1:0,value]);
      else args=encodeMchosePerformance(current.sensorFlags,operation==='lod'?{lodIndex:value===0.7?0:value}:operation==='motion'?{motionSync:!!value}:operation==='ripple'?{rippleControl:!!value}:operation==='rotation'?{angleTuning:value}:{angleSnapping:!!value});
      if(progress)progress.phase='write';
      await this.write(command,args,operation==='sleep');
      if(progress)progress.phase='readback';
      const after=await this.readSnapshot();if(mchoseSettingsKey(after)!==mchoseSettingsKey(expected))throw new Error('MCHOSE settings readback mismatch. Reconnect to read the actual configuration.');return this.publish(after);
    });
  }
  private async writeDpiOperation(request:DpiOperationRequest,revalidate:()=>DpiEditSlotOffer):Promise<DpiOperationResult>{
    const progress:DpiTransactionProgress={revalidate,phase:'preflight'};
    try{
      const offer=revalidate(),slot=dpiSlotForOffer(this.dpiOperations.describe(),offer);
      if(!slot)throw new StaleSettings('The selected MCHOSE DPI stage is unavailable.');
      const state=await this.set('dpi',dpiRequestValue(request),{confirm:true},slot.stage,progress);
      return {kind:'confirmed',state,mutation:progress.phase==='preflight'?'noop':'issued'};
    }catch(error){
      const reason=errorOf(error).message;
      return progress.phase==='preflight'?{kind:error instanceof StaleSettings?'conflict':'rejected',reason}
        :{kind:'uncertain',reason,phase:progress.phase};
    }
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('dpi',value,consent);}
  async setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    const offer=dpiSlotOffer(this.dpiOperations.describe(),stage);
    if(!offer||consent?.confirm!==true)throw new Error('The MCHOSE stage edit is unavailable or unconfirmed.');
    const result=await this.dpiOperations.execute(makeDpiSlotRequest(offer,value));
    if(result.kind!=='confirmed')throw new Error(result.reason);return result.state;
  }
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('stage',stage,consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('rate',value,consent);}
  setDebounce(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('debounce',value,consent);}
  setSleepTimeout(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('sleep',value,consent);}
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('lod',value,consent);}
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return typeof value==='boolean'?this.set('motion',Number(value),consent):Promise.reject(new Error('Expected a MCHOSE boolean setting.'));}
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return typeof value==='boolean'?this.set('angle',Number(value),consent):Promise.reject(new Error('Expected a MCHOSE boolean setting.'));}
  setAngleTuning(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('rotation',value,consent);}
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    const yStage=/^mchose-dpi-([1-6])-y$/.exec(id);
    if(yStage){
      if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==1||!Object.hasOwn(values,'y'))return Promise.reject(new Error('Invalid MCHOSE Y setting.'));
      return this.set('dpi-y',values.y,consent,Number(yStage[1]));
    }
    if(id!=='mchose-ripple'||!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==1||!Object.hasOwn(values,'enabled')||![0,1].includes(values.enabled))return Promise.reject(new Error('Invalid MCHOSE ripple setting.'));
    return this.set('ripple',values.enabled,consent);
  }
  private setButton(button:number,type:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required for MCHOSE writes.'));
    if(!this.model)return Promise.reject(new Error('The MCHOSE model has no confirmed button mapping.'));
    if(this.issues.length)return Promise.reject(new Error(`This MCHOSE device is read-only: ${this.issues.map(issue=>issue.reason).join('; ')}`));
    if(!Number.isInteger(button)||button<1||button>6)return Promise.reject(new Error('Invalid MCHOSE button.'));
    if(!this.snapshot||!mchoseButtonsHaveKnownLayout(this.snapshot))return Promise.reject(new Error('Refresh the MCHOSE button map before editing.'));
    if(!mchoseButtonEditKeepsLeftClick(this.snapshot,button,type,value))return Promise.reject(new Error('Keep at least one MCHOSE left-click binding.'));
    const displayed=mchoseSettingsKey(this.snapshot);
    return this.enqueue(async()=>{
      const current=await this.preflight(displayed);
      if(!mchoseButtonEditKeepsLeftClick(current,button,type,value))throw new StaleSettings('The MCHOSE left-click binding changed. Refresh before editing.');
      const expected=patchMchoseButton(current,button,type,value);
      if(mchoseSettingsKey(expected)===mchoseSettingsKey(current))return this.publish(current);
      await this.write(MCHOSE_COMMAND.button,encodeMchoseButton(button,type,value));
      const after=await this.readSnapshot();
      if(mchoseSettingsKey(after)!==mchoseSettingsKey(expected))throw new Error('MCHOSE button readback mismatch. Reconnect to read the actual configuration.');
      return this.publish(after);
    });
  }
  setButtonAction(button:number,actionId:string,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    const action=MCHOSE_BUTTON_ACTIONS.find(row=>row.id===actionId);
    if(!action)return Promise.reject(new Error('Unsupported MCHOSE button action.'));
    return this.setButton(button,action.type,action.value,consent);
  }
  setKeyboardBinding(button:number,binding:DeviceKeyboardBinding,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(!validMchoseKeyboardBinding(binding))return Promise.reject(new Error('Unsupported MCHOSE keyboard binding.'));
    return this.setButton(button,2,binding.modifiers*65536+binding.usage*256,consent);
  }
  cancel():void{this.stop(new Error('MCHOSE session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createMchoseSession(device:HidDevice,options:MchoseSessionOptions={}):MouseSession {
  const match=matchMchoseAdapter(device),feature=device as FeatureDevice;
  if(!match||!['open','close','sendFeatureReport','receiveFeatureReport','addEventListener','removeEventListener'].every(key=>typeof feature[key as keyof FeatureDevice]==='function'))throw new Error('No MCHOSE M HUB feature configuration interface matches this device.');
  return new Session(feature,match,options);
}
