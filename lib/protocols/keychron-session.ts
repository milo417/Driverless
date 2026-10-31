import { type KeychronM6Match, matchKeychronAdapter } from './keychron-match';
export { type KeychronM6Match, matchKeychronAdapter } from './keychron-match';
import type {DeviceKeyboardBinding} from './settings-types';
import type { HidApi, HidDevice } from '../hid';
import type {DeviceRuntimeState} from './runtime';
import {createHidCloser} from './hid-close';

import {encodeKeychronDpiTable,decodeKeychronMetadata,encodeKeychronMetadata,KeychronMetadataTargetError,keychronDpiWritable,keychronPollingWritable,keychronMetadataFlags,decodeKeychronReceiver,decodeKeychronSleep,decodeKeychronStatus,encodeKeychronReceiver,encodeKeychronSleepRead,encodeKeychronStatus,encodeKeychronWrite,keychronConfigurationKey,validKeychronDpi,KEYCHRON_M6_DPI,KEYCHRON_M6_RATES,KEYCHRON_M6_BUTTONS,KEYCHRON_M6_BUTTON_ACTIONS,decodeKeychronButton,encodeKeychronButtonRead,encodeKeychronButtonWrite,keychronButtonAction,keychronHasLeftClick,keychronButtonKeyboard,encodeKeychronKeyboardWrite,KEYCHRON_M6_KEYBOARD_ACTION,KEYCHRON_M6_KEYBOARD_USAGES,type KeychronButtonRecord,type KeychronM6Status,type KeychronM6Operation} from './keychron-codec';
export interface KeychronM6Options {confirmRead?:boolean;timeoutMs?:number;hidApi?:HidApi}
export interface KeychronM6Session extends EventTarget {
  connect():Promise<DeviceRuntimeState>;read():Promise<DeviceRuntimeState>;
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setSleepTimeout(minutes:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setButtonAction(button:number,actionId:string,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  setKeyboardBinding(button:number,binding:DeviceKeyboardBinding,consent?:{confirm:true}):Promise<DeviceRuntimeState>;
  cancel():void;disconnect():Promise<void>;
}
interface OutputDevice extends HidDevice,EventTarget {
  opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>;
}
const OWNERS=new WeakMap<object,symbol>();
class StaleSettings extends Error {}
class OptionalSleepRead extends Error {}
interface Pending {report:number;length:number;commands:number[];matcher?:(value:DataView)=>boolean;resolve(value:DataView):void;reject(error:Error):void;rejectOptional?:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}
class Session extends EventTarget implements KeychronM6Session {
  private readonly owner=Symbol('keychron');private readonly aborter=new AbortController();
  private readonly timeout:number;private readonly hidApi?:HidApi;private readonly consent:boolean;
  private tail:Promise<unknown>=Promise.resolve();private owned=false;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private failure?:Error;private pending?:Pending;private snapshot?:KeychronM6Status;private refreshRequired=false;
  private sleepReadIssue?:string;private buttonReadIssue?:string;private metadataReadIssue?:string;
  constructor(private readonly device:OutputDevice,private readonly match:KeychronM6Match,options:KeychronM6Options) {
    super();this.timeout=options.timeoutMs??1500;this.consent=options.confirmRead===true;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid Keychron timeout.');
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.device.addEventListener('inputreport',this.onInput);this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private checkOpen():void {
    this.check();
    if(!this.device.opened)throw new Error('Keychron device closed before publication.');
  }
  private check():void {
    if(this.failure)throw this.failure;
    if(!this.consent)throw new Error('Explicit confirmation is required for Keychron M6 reads.');
    const current=matchKeychronAdapter(this.device);
    if(!current || current.productId!==this.match.productId || current.settingsInputBytes!==this.match.settingsInputBytes || current.settingsOutputBytes!==this.match.settingsOutputBytes)throw new Error('Keychron M6 descriptor or identity changed.');
    if(this.owned && OWNERS.get(this.device)!==this.owner)throw new Error('Keychron ownership changed.');
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Keychron M6 disconnected.'));};
  private onInput=(event:Event):void=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView};const p=this.pending;
    if(!p || input.device!==this.device || input.reportId!==p.report)return;
    if(!(input.data instanceof DataView) || input.data.byteLength!==p.length){
      const error=new Error('Keychron reply length mismatch.');if(p.rejectOptional)p.rejectOptional(error);else this.end(error);return;
    }
    if(p.matcher ? !p.matcher(input.data) : !p.commands.includes(input.data.getUint8(0)))return;
    const bytes=Uint8Array.from(new Uint8Array(input.data.buffer,input.data.byteOffset,input.data.byteLength));
    p.resolve(new DataView(bytes.buffer));
  };
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.snapshot=undefined;this.aborter.abort();
    const p=this.pending;this.pending=undefined;if(p){clearTimeout(p.timer);p.reject(error);}
    this.device.removeEventListener('inputreport',this.onInput);this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.owner,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.owner)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Keychron'});
    return this.closer();
  }
  private async open():Promise<void> {
    if(this.device.opened || OWNERS.has(this.device))throw new Error('Keychron device is already open or opening.');
    OWNERS.set(this.device,this.owner);this.owned=true;
    let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{await Promise.race([Promise.resolve().then(()=>{this.check();this.opening=this.device.open();return this.opening;}),new Promise<never>((_,reject)=>{
      abort=()=>reject(this.failure??new Error('Keychron cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>{const error=new Error('Keychron open timed out.');this.end(error);reject(error);},this.timeout);
    })]);}finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}this.check();
  }
  private exchange(report:number,response:number,length:number,commands:number[],packet:Uint8Array<ArrayBuffer>,matcher?:(value:DataView)=>boolean,optionalSleep=false):Promise<DataView> {
    this.check();if(!this.device.opened || !this.owned || this.pending)throw new Error('Connect Keychron M6 first.');
    return new Promise((resolve,reject)=>{
      let sent=false;let reply:DataView|undefined;let optionalFailure:OptionalSleepRead|undefined;
      const finish=()=>{
        if(!sent||(!reply&&!optionalFailure)||this.failure)return;
        clearTimeout(timer);this.pending=undefined;if(optionalFailure)reject(optionalFailure);else resolve(reply!);
      };
      const rejectOptional=(error:Error)=>{optionalFailure=new OptionalSleepRead(error.message);finish();};
      const timer=setTimeout(()=>{
        const error=new Error('Keychron communication timed out.');
        if(optionalSleep&&sent)rejectOptional(error);else this.end(error);
      },this.timeout);
      this.pending={report:response,length,commands,matcher,timer,reject,resolve:value=>{reply??=value;finish();},...(optionalSleep?{rejectOptional}:{})};
      Promise.resolve().then(()=>{this.check();return this.device.sendReport(report,packet);}).then(()=>{sent=true;finish();},error=>this.end(error instanceof Error?error:new Error(String(error))));
    });
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const result=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const failure=error instanceof Error?error:new Error(String(error));if(failure instanceof StaleSettings)this.refreshRequired=true;else this.end(failure);throw failure;}});
    this.tail=result.catch(()=>undefined);return result;
  }
  private async receiverIdentity() {
    return decodeKeychronReceiver(await this.exchange(0xb5,0xb6,this.match.settingsInputBytes,[3],encodeKeychronReceiver()));
  }
  private async sleepTimeout():Promise<number> {
    return decodeKeychronSleep(await this.exchange(0xb5,0xb6,this.match.settingsInputBytes,[0x0a],encodeKeychronSleepRead(),undefined,true));
  }
  private async status():Promise<KeychronM6Status> {
    const receiver=this.match.connection==='receiver'?await this.receiverIdentity():undefined;
    const workMode=this.match.connection==='receiver'?1:0;
    let status=decodeKeychronStatus(await this.exchange(0xb3,0xb4,63,[6],encodeKeychronStatus()),workMode);
    if(!this.metadataReadIssue){
      try{
        if(this.match.settingsInputBytes<16)throw new OptionalSleepRead('Keychron control metadata does not fit the declared reply.');
        const reply=await this.exchange(0xb5,0xb6,this.match.settingsInputBytes,[2],encodeKeychronMetadata(workMode),undefined,true);
        try{const metadata=decodeKeychronMetadata(reply,workMode);status=decodeKeychronStatus(new DataView(status.raw.buffer),workMode,metadata);}
        catch(error){if(error instanceof KeychronMetadataTargetError)throw error;throw new OptionalSleepRead(error instanceof Error?error.message:String(error));}
      }catch(error){if(!(error instanceof OptionalSleepRead))throw error;this.metadataReadIssue=`Keychron control metadata unavailable. ${error.message}`;}
    }
    if(!this.sleepReadIssue){
      try{if(status.raw[18]!==await this.sleepTimeout())throw new OptionalSleepRead('Keychron sleep setting changed during reading. Refresh settings.');}
      catch(error){if(!(error instanceof OptionalSleepRead))throw error;this.sleepReadIssue=error.message;}
    }
    if(this.sleepReadIssue)delete status.sleepMinutes;
    if(!this.buttonReadIssue){
      try{
        const buttons:KeychronButtonRecord[]=[];
        for(const {index} of KEYCHRON_M6_BUTTONS)buttons.push(decodeKeychronButton(await this.exchange(0xb3,0xb4,63,[0x62],encodeKeychronButtonRead(index),view=>view.getUint8(0)===0x62&&view.getUint8(1)===index,true),index));
        status.buttons=buttons;
      }catch(error){if(!(error instanceof OptionalSleepRead))throw error;this.buttonReadIssue='Keychron M6 button readback is unavailable. Refresh to retry.';}
    }
    if(receiver) {
      const after=await this.receiverIdentity();
      if(receiver.raw.length!==after.raw.length || receiver.raw.some((byte,index)=>byte!==after.raw[index]))throw new StaleSettings('Keychron paired identity changed during reading. Refresh settings.');
      status.receiver=after;
    }
    return status;
  }
  private async consistentStatus():Promise<KeychronM6Status> {
    const first=await this.status(),second=await this.status();
    if(keychronConfigurationKey(first)!==keychronConfigurationKey(second))throw new StaleSettings('Keychron settings changed during reading. Refresh settings.');
    return second;
  }
  private publish(status:KeychronM6Status):DeviceRuntimeState {
    this.check();this.snapshot=structuredClone(status);this.refreshRequired=false;
    const dpi=status.stages[status.activeStage],dpiWritable=keychronDpiWritable(status),pollingWritable=keychronPollingWritable(status),metadata=!!status.metadata;
    const flags=keychronMetadataFlags(status),linked=flags!==undefined&&!(flags&1);
    const observedDpi=linked&&status.stageCount>=1&&status.stageCount<=5&&status.activeStage<status.stageCount&&dpi!==undefined;
    const state:DeviceRuntimeState & {identityVerified:false;evidenceLevel:string}={adapterId:'keychron-m6-config',model:this.match.model,protocolVersion:'Keychron M6 B3/B5',hardwareVerified:false,identityVerified:false,
      writeMode:'experimental-device',connection:this.match.connection,evidenceLevel:'source-reviewed-synthetic-tested',
      ...(!dpiWritable||dpi===undefined?{}:{dpiTable:{...KEYCHRON_M6_DPI,minStages:5,maxStages:5,axes:'linked' as const},dpi:{current:dpi,...KEYCHRON_M6_DPI,axes:'xy' as const,editableStages:status.stages.map((_value,index)=>index+1)},activeDpiStage:{current:status.activeStage+1,options:status.stages.map((_value,index)=>index+1)}}),
      ...(!pollingWritable||status.rate===undefined?{}:{pollingRate:{current:status.rate,options:[...new Set(status.pollingCodes.map(code=>KEYCHRON_M6_RATES[code]))]}}),
      ...(!metadata||status.lod===undefined?{}:{liftOffDistance:{current:status.lod,options:[1,2]},
        motionSync:{current:!!(status.raw[15]&0x10)},angleSnapping:{current:!!(status.raw[15]&0x08)},
        settingGroups:[{id:'keychron-ripple',label:{zh:'波纹抑制',en:'Ripple control'},section:'performance' as const,
          fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean' as const,current:Number(!!(status.raw[15]&0x04))}]}]}),
      ...(!metadata||status.sleepMinutes===undefined?{}:{sleepTimeout:{current:status.sleepMinutes,min:1,max:240,step:1}}),
      featureIssues:[...(this.metadataReadIssue?[{feature:'profile' as const,message:this.metadataReadIssue}]:[]),...(this.sleepReadIssue?[{feature:'power' as const,message:this.sleepReadIssue}]:[]),
        ...(!dpiWritable?[{feature:'dpi' as const,message:'Keychron linked DPI writes require validated metadata, five stages, a 50-DPI grid and equal mode selections.'}]:[]),
        ...(!pollingWritable?[{feature:'polling-rate' as const,message:'Keychron polling writes require validated metadata, a qualified nonseparate table and equal wired/receiver selections.'}]:[])],
      telemetry:{...(observedDpi?{activeStage:status.activeStage+1,dpiX:dpi,dpiY:dpi,dpiStages:status.stages.slice(0,status.stageCount).map(x=>({x,y:x}))}:{}),pollingRateHz:status.rate,
        ...(status.batteryPercent===undefined?{}:{batteryPercent:status.batteryPercent}),charging:status.charging}};
    if(status.buttons){
      const hasLeft=keychronHasLeftClick(status.buttons);
      const actions=KEYCHRON_M6_BUTTON_ACTIONS.map(row=>({id:row.id,label:{zh:row.zh,en:row.name},category:(row.type===5?'dpi':'mouse') as 'dpi'|'mouse'}));
      const opaque=status.buttons.filter(row=>keychronButtonAction(row).startsWith('opaque:')).map(row=>({id:`opaque:${row.index}`,label:{zh:'未识别的设备配置',en:'Unrecognized device assignment'},category:'mouse' as const}));
      state.buttonActions={actions:[...actions,{id:KEYCHRON_M6_KEYBOARD_ACTION,label:{zh:'单个键盘按键',en:'Single keyboard key'},category:'keyboard'},...opaque],keyboard:{actionId:KEYCHRON_M6_KEYBOARD_ACTION,usages:KEYCHRON_M6_KEYBOARD_USAGES.map(row=>({usage:row.usage,label:{...row.label}})),modifierMask:0},buttons:KEYCHRON_M6_BUTTONS.map(({index,name,zh})=>{
        const record=status.buttons!.find(row=>row.index===index)!,current=keychronButtonAction(record);
        const options=hasLeft?KEYCHRON_M6_BUTTON_ACTIONS.filter(action=>{
          try{encodeKeychronButtonWrite(status,index+1,action.id);return true;}catch{return false;}
        }).map(row=>row.id):['mouse.left'];
        try{encodeKeychronKeyboardWrite(status,index+1,{usage:4,modifiers:0});options.push(KEYCHRON_M6_KEYBOARD_ACTION);}catch{/* Keep the selected unknown record or last left click unavailable to this new action. */}
        const keyboard=keychronButtonKeyboard(record);
        return {id:index+1,label:{zh,en:name},current,options:[...new Set(current===KEYCHRON_M6_KEYBOARD_ACTION?options:[current,...options])],...(keyboard?{keyboard}:{})};
      })};
      state.telemetry!.buttonAssignments=status.buttons.map(row=>({id:row.index+1,type:row.raw[3],data:[...row.raw.slice(4)]}));
    }
    if(this.buttonReadIssue)(state.featureIssues??=[]).push({feature:'buttons',message:this.buttonReadIssue});
    if(!state.featureIssues?.length)delete state.featureIssues;
    this.checkOpen();this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.checkOpen();return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{if(!this.owned)await this.open();return this.publish(await this.consistentStatus());});}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{this.sleepReadIssue=undefined;this.buttonReadIssue=undefined;this.metadataReadIssue=undefined;return this.publish(await this.consistentStatus());});}
  private set(operation:KeychronM6Operation,value:number,consent?:{confirm:true},stage?:number):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required for Keychron writes.'));
    const invalid=operation==='active-stage'?!Number.isInteger(value)||value<1||value>5
      : operation==='polling-rate'?!KEYCHRON_M6_RATES.some(rate=>rate===value)
      : operation==='sleep-timeout'?!Number.isInteger(value)||value<1||value>240
      : operation==='lift-off-distance'?![1,2].includes(value)
      : ['motion-sync','angle-snapping','ripple-control'].includes(operation)?![0,1].includes(value)
      : !validKeychronDpi(value);
    if(invalid)return Promise.reject(new Error('Unsupported Keychron setting value.'));
    if(operation==='dpi-stage'&&(!Number.isInteger(stage)||stage!<1||stage!>5))return Promise.reject(new Error('Unsupported Keychron DPI stage.'));
    const shown=this.snapshot?keychronConfigurationKey(this.snapshot):undefined;
    const encodedValue=operation==='active-stage'?value-1:value,encodedStage=stage===undefined?undefined:stage-1;
    if(this.snapshot)try{encodeKeychronWrite(this.snapshot,operation,encodedValue,encodedStage);}catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.snapshot || !shown)throw new Error('Connect Keychron M6 first.');
      const stale=()=>{this.refreshRequired=true;return new StaleSettings('Keychron settings changed since display. Explicitly refresh before applying.');};
      if(this.refreshRequired || keychronConfigurationKey(this.snapshot)!==shown)throw stale();
      let before:KeychronM6Status;
      try{before=await this.consistentStatus();}catch(error){if(error instanceof StaleSettings)throw stale();throw error;}
      if(keychronConfigurationKey(before)!==shown)throw stale();
      if(operation==='sleep-timeout'&&before.sleepMinutes===undefined)throw new StaleSettings('Keychron sleep readback is unavailable. Refresh before editing sleep.');
      const {packet,expected}=encodeKeychronWrite(before,operation,encodedValue,encodedStage);
      if(keychronConfigurationKey(expected)===keychronConfigurationKey(before))return this.publish(before);
      // B6 is only an opaque notification; it cannot satisfy a B4 status query.
      const ackMatcher=operation==='sleep-timeout'?(view:DataView)=>view.getUint8(0)===0x0a || view.getUint8(0)===0xe4 && view.byteLength>2 && view.getUint8(2)===0x0a
        :packet[0]===0x42?(view:DataView)=>view.getUint8(0)===0xe4 && view.byteLength>2 && view.getUint8(2)===0x42:undefined;
      await this.exchange(0xb5,0xb6,this.match.settingsInputBytes,[packet[0],0xe4],packet,ackMatcher);
      const after=await this.consistentStatus().catch(error=>{throw new Error(`Keychron post-write status failed: ${error instanceof Error?error.message:String(error)}`);});
      if(keychronConfigurationKey(after)!==keychronConfigurationKey(expected))throw new Error('Keychron setting readback mismatch or another setting changed.');
      if(operation==='sleep-timeout'&&after.sleepMinutes===undefined)throw new StaleSettings('Keychron sleep write was sent but independent sleep readback failed. Refresh to inspect the result; the write was not repeated.');
      return this.publish(after);
    });
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('dpi',value,consent);}
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    // Private display and refresh state precede all caller-controlled accessors.
    const shown=this.snapshot?structuredClone(this.snapshot):undefined,blocked=this.refreshRequired;
    let edit:ReturnType<typeof encodeKeychronDpiTable>;
    try{
      if(consent?.confirm!==true)throw new Error('Explicit confirmation is required for Keychron table writes.');
      if(!shown||blocked)throw new Error('Refresh the Keychron M6 DPI table before editing.');
      edit=encodeKeychronDpiTable(shown,stages);
    }catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      const stale=()=>{this.refreshRequired=true;return new StaleSettings('Keychron settings changed since this table edit was requested. Refresh before editing.');};
      if(!this.snapshot||this.refreshRequired||keychronConfigurationKey(this.snapshot)!==keychronConfigurationKey(shown))throw stale();
      let before:KeychronM6Status;
      try{before=await this.consistentStatus();}catch(error){if(error instanceof StaleSettings)throw stale();throw error;}
      if(keychronConfigurationKey(before)!==keychronConfigurationKey(shown))throw stale();
      if(keychronConfigurationKey(edit.expected)===keychronConfigurationKey(before))return this.publish(before);
      await this.exchange(0xb5,0xb6,this.match.settingsInputBytes,[0x40,0xe4],edit.packet);
      const after=await this.consistentStatus().catch(error=>{throw new Error(`Keychron post-write table status failed: ${error instanceof Error?error.message:String(error)}`);});
      if(keychronConfigurationKey(after)!==keychronConfigurationKey(edit.expected))throw new Error('Keychron DPI table readback mismatch or another setting changed.');
      return this.publish(after);
    });
  }
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('dpi-stage',value,consent,stage);}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('active-stage',stage,consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('polling-rate',value,consent);}
  setSleepTimeout(minutes:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('sleep-timeout',minutes,consent);}
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.set('lift-off-distance',value,consent);}
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return typeof value==='boolean'?this.set('motion-sync',Number(value),consent):Promise.reject(new Error('Expected a Keychron boolean setting.'));}
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return typeof value==='boolean'?this.set('angle-snapping',Number(value),consent):Promise.reject(new Error('Expected a Keychron boolean setting.'));}
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(id!=='keychron-ripple'||!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==1||!Object.hasOwn(values,'enabled')||![0,1].includes(values.enabled))return Promise.reject(new Error('Invalid Keychron ripple setting.'));
    return this.set('ripple-control',values.enabled,consent);
  }
  private setButton(encode:(status:KeychronM6Status)=>ReturnType<typeof encodeKeychronButtonWrite>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required for Keychron button writes.'));
    if(!this.snapshot?.buttons||this.refreshRequired)return Promise.reject(new Error('Refresh Keychron M6 buttons before editing.'));
    const shown=structuredClone(this.snapshot);let edit:ReturnType<typeof encodeKeychronButtonWrite>;
    try{edit=encode(shown);}catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.snapshot||this.refreshRequired||keychronConfigurationKey(this.snapshot)!==keychronConfigurationKey(shown))throw new StaleSettings('Keychron settings changed since the button edit was requested. Refresh before editing.');
      const before=await this.consistentStatus();
      if(!before.buttons||keychronConfigurationKey(before)!==keychronConfigurationKey(shown))throw new StaleSettings('Keychron button settings changed since display. Refresh before editing.');
      if(keychronConfigurationKey(edit.expected)===keychronConfigurationKey(before))return this.publish(before);
      const ack=await this.exchange(0xb3,0xb4,63,[0xe4],edit.packet,view=>view.getUint8(0)===0xe4&&view.getUint8(2)===0x52);
      if(ack.getUint8(1)!==0)throw new Error('Keychron M6 rejected the button SET.');
      const after=await this.consistentStatus();
      if(!after.buttons||keychronConfigurationKey(after)!==keychronConfigurationKey(edit.expected))throw new StaleSettings('Keychron M6 button SET was sent but independent readback did not confirm it. Refresh to inspect it; no SET was repeated.');
      return this.publish(after);
    });
  }
  setButtonAction(button:number,actionId:string,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    return this.setButton(status=>encodeKeychronButtonWrite(status,button,actionId),consent);
  }
  setKeyboardBinding(button:number,binding:DeviceKeyboardBinding,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    return this.setButton(status=>encodeKeychronKeyboardWrite(status,button,binding),consent);
  }
  cancel():void{this.end(new Error('Keychron session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createKeychronSession(device:HidDevice,options:KeychronM6Options={}):KeychronM6Session {
  const match=matchKeychronAdapter(device),output=device as OutputDevice;
  if(!match || ['open','close','sendReport','addEventListener','removeEventListener'].some(name=>typeof (output as unknown as Record<string,unknown>)[name]!=='function'))throw new Error('No reviewed Keychron M6 control interface.');
  return new Session(output,match,options);
}
