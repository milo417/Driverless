export { matchValkyrieAdapter } from './valkyrie-match';
import type {HidApi,HidDevice} from '../hid';
import type {DeviceSettingGroup} from './settings-types';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';
import {createHidCloser} from './hid-close';
import { valkyrieCandidate, type ValkyrieCandidate } from './valkyrie-candidates';
import {VALKYRIE_RATES,copyValkyrieDpiTable,patchValkyrieDpiTable,valkyrieDpiTableWritable,decodeValkyrieDpi,decodeValkyrieIdentity,decodeValkyrieRate,patchValkyrieDpi,valkyrieDpiKey,valkyrieDpiPacket,valkyrieDpiWritable,valkyriePacket,valkyrieRatePacket,valkyrieReply,validValkyrieDpi,type ValkyrieDpi,type ValkyrieIdentity} from './valkyrie-codec';

interface FeatureDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendFeatureReport(id:number,data:BufferSource):Promise<void>;receiveFeatureReport(id:number):Promise<DataView>}
export interface ValkyrieSessionOptions extends MouseSessionOptions {commandDelayMs?:number;settleAfterWriteMs?:number}
interface Snapshot {identity:ValkyrieIdentity;profile:number;dpi:ValkyrieDpi;rate:number;lod?:number;angle?:boolean;motion?:boolean;ripple?:boolean}
class ValkyrieReadError extends Error {}
class ValkyrieStaleState extends Error {}
const OWNERS=new WeakMap<object,symbol>();
const errorOf=(value:unknown):Error=>value instanceof Error?value:new Error(String(value));
const identityKey=(identity:ValkyrieIdentity)=>`${identity.id}:${identity.firmware}`;
const snapshotKey=(value:Snapshot)=>JSON.stringify([identityKey(value.identity),value.profile,valkyrieDpiKey(value.dpi),value.rate,value.lod,value.angle,value.motion,value.ripple]);

class ValkyrieSession extends EventTarget implements MouseSession {
  private readonly owner=Symbol('valkyrie');private readonly aborter=new AbortController();private readonly timeout:number;private readonly commandDelay:number;private readonly settle:number;private readonly api?:HidApi;
  private owned=false;private opening?:Promise<void>;private closer?:()=>Promise<void>;private terminal?:Error;private tail:Promise<unknown>=Promise.resolve();private identity?:ValkyrieIdentity;private displayed?:Snapshot;private refreshRequired=false;
  constructor(private readonly device:FeatureDevice,private readonly candidate:ValkyrieCandidate,private readonly options:ValkyrieSessionOptions){
    super();this.timeout=options.timeoutMs??1500;this.commandDelay=options.commandDelayMs??10;this.settle=options.settleAfterWriteMs??100;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000||[this.commandDelay,this.settle].some(value=>!Number.isInteger(value)||value<0||value>3000))throw new Error('Invalid Valkyrie timing options.');
    this.api=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);this.api?.addEventListener('disconnect',this.onDisconnect);
  }
  private onDisconnect=(event:Event)=>{if((event as Event&{device:HidDevice}).device===this.device)this.stop(new Error('Valkyrie disconnected.'));};
  private check():void {
    if(this.terminal)throw this.terminal;if(this.options.confirmRead!==true)throw new Error('Confirm Valkyrie configuration reads first.');
    if(valkyrieCandidate(this.device)!==this.candidate)throw new Error('Valkyrie USB identity or configuration interface changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.owner)throw new Error('Valkyrie session ownership changed.');
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect the Valkyrie mouse first.');}
  private close():Promise<void>{this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.owner,opening:()=>this.opening,release:()=>{if(OWNERS.get(this.device)===this.owner)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Valkyrie'});return this.closer();}
  private stop(error:Error):void {if(this.terminal)return;this.terminal=error;this.displayed=undefined;this.aborter.abort();this.api?.removeEventListener('disconnect',this.onDisconnect);this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);}
  private async bounded<T>(operation:()=>Promise<T>):Promise<T>{
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
      abort=()=>reject(this.terminal??new Error('Valkyrie cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>{const error=new Error('Valkyrie operation timed out.');this.stop(error);reject(error);},this.timeout);
    })]);this.check();return result;}finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async delay(milliseconds:number):Promise<void>{
    this.check();if(milliseconds===0)return;
    await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(this.terminal??new Error('Valkyrie cancelled.'));};const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},milliseconds);this.aborter.signal.addEventListener('abort',abort,{once:true});});this.check();
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const failure=errorOf(error);if(failure instanceof ValkyrieStaleState)this.refreshRequired=true;else this.stop(failure);throw failure;}});this.tail=task.catch(()=>undefined);return task;
  }
  private async send(packet:Uint8Array<ArrayBuffer>):Promise<void>{this.connected();await this.delay(this.commandDelay);await this.bounded(()=>this.device.sendFeatureReport(0,packet));}
  /** Only GET is repeatable. No response checksum/profile echo is invented. */
  private async query<T>(command:number,args:readonly number[],decode:(raw:Uint8Array<ArrayBuffer>)=>T,key:(value:T)=>string):Promise<T>{
    let previous:string|undefined;
    for(let attempt=0;attempt<4;attempt++){
      await this.send(valkyriePacket(command,args));await this.delay(this.commandDelay);
      const raw=valkyrieReply(await this.bounded(()=>this.device.receiveFeatureReport(0)),command);
      if(!raw){previous=undefined;continue;}
      let value:T;try{value=decode(raw);}catch{previous=undefined;continue;}
      const current=key(value);if(current===previous)return value;previous=current;
    }
    throw new ValkyrieReadError(`Valkyrie GET ${command.toString(16)} did not return stable readable settings.`);
  }
  private async readIdentity():Promise<ValkyrieIdentity>{
    const current=await this.query(0x8f,[],raw=>decodeValkyrieIdentity(raw,this.candidate),identityKey);
    if(this.identity&&identityKey(current)!==identityKey(this.identity))throw new Error('Valkyrie runtime model or firmware changed. Reconnect before editing.');this.identity=current;return current;
  }
  private profile():Promise<number>{return this.query(0x82,[],raw=>{if(raw[1]>7)throw new Error('Invalid Valkyrie profile.');return raw[1];},String);}
  private async optional(command:number,valid:(value:number)=>boolean):Promise<number|undefined>{
    try{return await this.query(command,[],raw=>{if(!valid(raw[1]))throw new Error('Unsupported Valkyrie sensor value.');return raw[1];},String);}catch(error){if(error instanceof ValkyrieReadError)return undefined;throw error;}
  }
  private async snapshotOnce():Promise<Snapshot>{
    this.connected();const identity=await this.readIdentity(),profile=await this.profile();
    const dpi=await this.query(0x90,[profile],decodeValkyrieDpi,valkyrieDpiKey);
    const rate=await this.query(0x88,[],raw=>{const value=decodeValkyrieRate(raw[1]);if(value===undefined)throw new Error('Unknown Valkyrie rate.');return value;},String);
    let lod:number|undefined,angle:boolean|undefined,motion:boolean|undefined;
    if(this.candidate.lod.length){
      const code=await this.optional(0x91,value=>value<this.candidate.lod.length);if(code!==undefined)lod=this.candidate.lod[code];
      const a=await this.optional(0x92,value=>value<=1),m=await this.optional(0x94,value=>value<=1);if(a!==undefined)angle=!!a;if(m!==undefined)motion=!!m;
    }
    const rippleCode=await this.optional(0x93,value=>value<=1),ripple=rippleCode===undefined?undefined:rippleCode===1;
    if(await this.profile()!==profile)throw new ValkyrieStaleState('Valkyrie profile changed while reading. Refresh the configuration.');
    await this.readIdentity();return {identity,profile,dpi,rate,lod,angle,motion,ripple};
  }
  private async snapshot():Promise<Snapshot>{
    const first=await this.snapshotOnce(),second=await this.snapshotOnce();
    // A missing optional reading removes that control, not primary settings.
    for(const key of ['lod','angle','motion','ripple'] as const)if(first[key]===undefined||second[key]===undefined){first[key]=undefined;second[key]=undefined;}
    if(snapshotKey(first)!==snapshotKey(second))throw new ValkyrieStaleState('Valkyrie configuration changed during the full read. Refresh before editing.');
    return second;
  }
  private publish(snapshot:Snapshot):DeviceRuntimeState {
    this.connected();this.displayed=structuredClone(snapshot);this.refreshRequired=false;
    const {dpi}=snapshot,stages=dpi.stages,active=stages[dpi.active],rates=VALKYRIE_RATES.filter(rate=>rate<=this.candidate.pollingMax),writable=valkyrieDpiWritable(dpi,this.candidate),tableWritable=valkyrieDpiTableWritable(dpi,this.candidate);
    const state:DeviceRuntimeState={adapterId:'valkyrie-m5-config',model:this.candidate.model,connection:'wired',protocolVersion:`Valkyrie CH585 / model ${snapshot.identity.id}`,settingsTarget:`valkyrie:${snapshot.identity.id}:profile:${snapshot.profile}`,hardwareVerified:false,writeMode:'experimental-device',
      telemetry:{firmware:`0x${snapshot.identity.firmware.toString(16).padStart(4,'0')}`,activeProfile:snapshot.profile+1,activeStage:dpi.active+1,dpiX:active.x,dpiY:active.y,dpiStages:(tableWritable?stages.slice(0,6):stages).map(({x,y})=>({x,y})),pollingRateHz:snapshot.rate}};
    if(tableWritable)state.dpiTable={min:50,max:this.candidate.dpiMax,step:50,minStages:6,maxStages:6,axes:this.candidate.independentAxes?'independent':'linked'};
    if(rates.includes(snapshot.rate))state.pollingRate={current:snapshot.rate,options:rates};
    if(writable){
      const editable=stages.slice(0,6).flatMap((stage,index)=>validValkyrieDpi(stage.x,this.candidate)?[index+1]:[]),stageAxes=Object.fromEntries(editable.map(stage=>[stage,stages[stage-1].x===stages[stage-1].y?'xy':'x'])) as Record<number,'x'|'xy'>;
      state.dpi={current:active.x,min:50,max:this.candidate.dpiMax,step:50,axes:stageAxes[dpi.active+1],stageAxes,editableStages:editable};state.activeDpiStage={current:dpi.active+1,options:editable};
    }
    if(snapshot.lod!==undefined)state.liftOffDistance={current:snapshot.lod,options:[...this.candidate.lod]};
    if(snapshot.angle!==undefined)state.angleSnapping={current:snapshot.angle};if(snapshot.motion!==undefined)state.motionSync={current:snapshot.motion};
    const groups:DeviceSettingGroup[]=[];
    if(writable)for(const [index,stage] of stages.slice(0,6).entries()){
      if(!validValkyrieDpi(stage.x,this.candidate))continue;
      const number=index+1;
      groups.push({id:`valkyrie-color-${number}`,section:'performance',label:{zh:`DPI 档位 ${number} 颜色`,en:`DPI stage ${number} color`},color:{r:'r',g:'g',b:'b'},
        fields:([{key:'r',label:{zh:'红色',en:'Red'},current:stage.rgb>>>16},{key:'g',label:{zh:'绿色',en:'Green'},current:(stage.rgb>>>8)&255},{key:'b',label:{zh:'蓝色',en:'Blue'},current:stage.rgb&255}]).map(field=>({...field,kind:'number',min:0,max:255,step:1}))});
      if(this.candidate.independentAxes&&validValkyrieDpi(stage.y,this.candidate))groups.push({id:`valkyrie-axes-${number}`,section:'performance',label:{zh:`DPI 档位 ${number} 独立轴`,en:`DPI stage ${number} independent axes`},
        fields:([{key:'x',label:{zh:'X 轴',en:'X axis'},current:stage.x},{key:'y',label:{zh:'Y 轴',en:'Y axis'},current:stage.y}]).map(field=>({...field,kind:'number',min:50,max:this.candidate.dpiMax,step:50,unit:'DPI'}))});
    }
    if(snapshot.ripple!==undefined)groups.push({id:'valkyrie-ripple',section:'performance',label:{zh:'波纹修正',en:'Ripple correction'},
      description:{zh:'只修改已独立读取的波纹修正开关，并回读确认；保留当前配置的其他设置。',en:'Change the independently read ripple setting and verify it, preserving the rest of the current configuration.'},
      fields:[{key:'enabled',label:{zh:'启用波纹修正',en:'Enable ripple correction'},kind:'boolean',current:Number(snapshot.ripple)}]});
    if(groups.length)state.settingGroups=groups;
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.connected();return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('Valkyrie device is already open or opening.');OWNERS.set(this.device,this.owner);this.owned=true;await this.bounded(()=>{this.opening=this.device.open();return this.opening;});}
    return this.publish(await this.snapshot());
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>this.publish(await this.snapshot()));}
  private mutate(change:(expected:Snapshot)=>Uint8Array<ArrayBuffer>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm Valkyrie settings writes first.'));const displayed=this.displayed?snapshotKey(this.displayed):undefined;
    return this.enqueue(async()=>{
      this.connected();if(!displayed||!this.displayed||this.refreshRequired||snapshotKey(this.displayed)!==displayed)throw new ValkyrieStaleState('Refresh Valkyrie settings before applying this edit.');
      const before=await this.snapshot();if(snapshotKey(before)!==displayed)throw new ValkyrieStaleState('Valkyrie settings changed since they were displayed. Refresh before editing.');
      const expected=structuredClone(before),packet=change(expected);if(snapshotKey(before)===snapshotKey(expected))return this.publish(before);
      // SET is sent once. A successful HID promise is not a verified change.
      await this.send(packet);await this.delay(this.settle);
      let after:Snapshot;try{after=await this.snapshot();}catch{throw new Error('Valkyrie write could not be verified. Reconnect to inspect the mouse.');}
      if(snapshotKey(after)!==snapshotKey(expected))throw new Error('Valkyrie configuration readback mismatch. Reconnect to inspect the mouse.');return this.publish(after);
    });
  }
  private setDpiValue(value:number,stage:number|undefined,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(!validValkyrieDpi(value,this.candidate)||stage!==undefined&&(!Number.isInteger(stage)||stage<1||stage>6))return Promise.reject(new Error('Unsupported Valkyrie DPI value or stage.'));
    if(!this.displayed||!valkyrieDpiWritable(this.displayed.dpi,this.candidate)||stage!==undefined&&!validValkyrieDpi(this.displayed.dpi.stages[stage-1].x,this.candidate))return Promise.reject(new Error('Valkyrie DPI table or disabled stage is outside the confirmed write scope.'));
    return this.mutate(expected=>{expected.dpi=patchValkyrieDpi(expected.dpi,stage===undefined?expected.dpi.active:stage-1,value,this.candidate);return valkyrieDpiPacket(expected.dpi,expected.profile,this.candidate);},consent);
  }
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let copied:{x:number;y:number}[];
    try{
      copied=copyValkyrieDpiTable(stages,this.candidate);
      if(!this.displayed||!valkyrieDpiTableWritable(this.displayed.dpi,this.candidate))throw new Error('Valkyrie complete DPI table is outside the confirmed write scope.');
    }catch(error){return Promise.reject(error);}
    return this.mutate(expected=>{expected.dpi=patchValkyrieDpiTable(expected.dpi,copied,this.candidate);return valkyrieDpiPacket(expected.dpi,expected.profile,this.candidate);},consent);
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.setDpiValue(value,undefined,consent);}
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.setDpiValue(value,stage,consent);}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    const dpi=this.displayed?.dpi;
    if(!dpi||!valkyrieDpiWritable(dpi,this.candidate)||!Number.isInteger(stage)||stage<1||stage>6||!validValkyrieDpi(dpi.stages[stage-1].x,this.candidate))return Promise.reject(new Error('Unsupported or disabled Valkyrie DPI stage.'));
    return this.mutate(expected=>{expected.dpi.active=stage-1;expected.dpi.raw[2]=stage-1;return valkyrieDpiPacket(expected.dpi,expected.profile,this.candidate);},consent);
  }
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    let packet:Uint8Array<ArrayBuffer>;try{packet=valkyrieRatePacket(value,this.candidate);}catch(error){return Promise.reject(error);}
    return this.mutate(expected=>{expected.rate=value;return packet;},consent);
  }
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    const index=this.candidate.lod.indexOf(value);if(index<0||this.displayed?.lod===undefined)return Promise.reject(new Error('Unsupported Valkyrie lift-off setting.'));
    return this.mutate(expected=>{if(expected.lod===undefined)throw new ValkyrieStaleState('Valkyrie lift-off reading is unavailable.');expected.lod=value;return valkyriePacket(0x11,[index]);},consent);
  }
  private booleanSetting(key:'angle'|'motion',value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(typeof value!=='boolean'||this.displayed?.[key]===undefined)return Promise.reject(new Error('Unsupported Valkyrie sensor setting.'));
    return this.mutate(expected=>{if(expected[key]===undefined)throw new ValkyrieStaleState('Valkyrie sensor reading is unavailable.');expected[key]=value;return valkyriePacket(key==='angle'?0x12:0x14,[Number(value)]);},consent);
  }
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.booleanSetting('motion',value,consent);}
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.booleanSetting('angle',value,consent);}
  /** Patch only proven stage bytes; keep disabled entries and uninterpreted payload intact. */
  private stageGroupDpi(dpi:ValkyrieDpi,kind:'axes'|'color',stage:number,values:Record<string,number>):ValkyrieDpi {
    const current=dpi.stages[stage];
    if(!valkyrieDpiWritable(dpi,this.candidate)||!current||!validValkyrieDpi(current.x,this.candidate))throw new Error('Valkyrie DPI table or disabled stage is outside the confirmed write scope.');
    const raw=Uint8Array.from(dpi.raw);
    if(kind==='axes'){
      if(!this.candidate.independentAxes||!validValkyrieDpi(current.y,this.candidate)||!validValkyrieDpi(values.x,this.candidate)||!validValkyrieDpi(values.y,this.candidate))throw new Error('Unsupported Valkyrie independent axis values.');
      const view=new DataView(raw.buffer);view.setUint16(8+stage*2,values.x,true);view.setUint16(24+stage*2,values.y,true);
    }else{
      if([values.r,values.g,values.b].some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error('Unsupported Valkyrie stage color.');
      raw.set([values.r,values.g,values.b],40+stage*3);
    }
    const patched=decodeValkyrieDpi(raw);
    if(!valkyrieDpiWritable(patched,this.candidate))throw new Error('Valkyrie requires at least one nonzero stage color.');
    return patched;
  }
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(!values||Object.getPrototypeOf(values)!==Object.prototype)return Promise.reject(new Error('Unsupported Valkyrie setting group or value.'));
    const stageGroup=/^valkyrie-(axes|color)-([1-6])$/.exec(id);
    if(stageGroup){
      const kind=stageGroup[1] as 'axes'|'color',stage=Number(stageGroup[2])-1,keys=kind==='axes'?['x','y']:['r','g','b'];
      if(Reflect.ownKeys(values).length!==keys.length||keys.some(key=>!Object.hasOwn(values,key)))return Promise.reject(new Error('Unsupported Valkyrie stage fields.'));
      // Copy the request before queueing so later draft edits cannot alter a pending SET.
      const copied=Object.fromEntries(keys.map(key=>[key,values[key]]));
      try{if(!this.displayed)throw new Error('Read Valkyrie settings before editing.');this.stageGroupDpi(this.displayed.dpi,kind,stage,copied);}catch(error){return Promise.reject(error);}
      return this.mutate(expected=>{expected.dpi=this.stageGroupDpi(expected.dpi,kind,stage,copied);return valkyrieDpiPacket(expected.dpi,expected.profile,this.candidate);},consent);
    }
    if(id!=='valkyrie-ripple'||Reflect.ownKeys(values).length!==1||!Object.hasOwn(values,'enabled')||![0,1].includes(values.enabled))return Promise.reject(new Error('Unsupported Valkyrie setting group or value.'));
    if(this.displayed?.ripple===undefined)return Promise.reject(new Error('Valkyrie ripple reading is unavailable.'));
    const enabled=values.enabled===1;
    return this.mutate(expected=>{
      if(expected.ripple===undefined)throw new ValkyrieStaleState('Valkyrie ripple reading is unavailable.');
      expected.ripple=enabled;return valkyriePacket(0x13,[Number(enabled)]);
    },consent);
  }
  cancel():void{this.stop(new Error('Valkyrie session cancelled.'));}
  async disconnect():Promise<void>{this.stop(new Error('Valkyrie session closed.'));await this.close();}
}
export function createValkyrieSession(device:HidDevice,options:ValkyrieSessionOptions={}):MouseSession {
  const candidate=valkyrieCandidate(device),feature=device as FeatureDevice;
  if(!candidate||!['open','close','sendFeatureReport','receiveFeatureReport','addEventListener','removeEventListener'].every(key=>typeof feature[key as keyof FeatureDevice]==='function'))throw new Error('Unsupported Valkyrie wired configuration interface.');
  return new ValkyrieSession(feature,candidate,options);
}
