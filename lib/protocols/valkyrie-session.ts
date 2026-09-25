import type {HidApi,HidDevice} from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import {VALKYRIE_DPI_UI_SOURCE,VALKYRIE_MODEL_SOURCE,VALKYRIE_PROTOCOL_SOURCE,valkyrieCandidate,type ValkyrieCandidate} from './valkyrie-candidates';
import {VALKYRIE_RATES,decodeValkyrieIdentity,decodeValkyrieRate,patchValkyrieDpi,patchValkyrieDpiGroup,valkyrieIndependentAxes,valkyrieDpiKey,valkyrieDpiPacket,valkyrieDpiWritable,valkyriePacket,valkyrieRatePacket,valkyrieReply,validValkyrieDpi,type ValkyrieDpi,type ValkyrieIdentity, readValkyrieDpi, type ValkyrieReadIssue} from './valkyrie-codec';

interface FeatureDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendFeatureReport(id:number,data:BufferSource):Promise<void>;receiveFeatureReport(id:number):Promise<DataView>}
export interface ValkyrieSessionOptions extends MouseSessionOptions {commandDelayMs?:number;settleAfterWriteMs?:number}
export function matchValkyrieAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=valkyrieCandidate(device);return candidate?{adapterId:'valkyrie-m5-config',model:candidate.model,vendorId:candidate.vendorId,productId:candidate.productId,connection:'wired',hardwareVerified:false,writeMode:'read-only',discovery:'protocol-handshake',evidence:[VALKYRIE_MODEL_SOURCE,VALKYRIE_PROTOCOL_SOURCE,VALKYRIE_DPI_UI_SOURCE]}:null;
}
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
  /** The vendor's getProfile is `if(t!==void 0)return t[1]` — raw, no bound. Ours is a
   *  value check, so it degrades rather than losing the device. */
  private profile():Promise<number>{return this.query(0x82,[],raw=>raw[1],String);}
  private async optional(command:number,valid:(value:number)=>boolean):Promise<number|undefined>{
    try{return await this.query(command,[],raw=>{if(!valid(raw[1]))throw new Error('Unsupported Valkyrie sensor value.');return raw[1];},String);}catch(error){if(error instanceof ValkyrieReadError)return undefined;throw error;}
  }
  private async snapshotOnce():Promise<Snapshot>{
    this.connected();const identity=await this.readIdentity(),profile=await this.profile();
    // Tolerant: the 64-byte length and the 0x90 echo stay fatal inside readValkyrieDpi,
    // the two value conditions come back as issues. The key still uses the raw bytes, so
    // the two-read stability check is unaffected by which fields decoded.
    const reading=await this.query(0x90,[profile],readValkyrieDpi,r=>valkyrieDpiKey(r.dpi));
    const dpi=reading.dpi;
    this.readIssues=[...reading.issues,
      ...(profile>7?[{field:'profile' as const,offset:1,raw:[profile],
        reason:`active profile ${profile} is outside the eight this build reads; the raw byte is preserved and no profile is assumed`}]:[])];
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
  private readIssues:ValkyrieReadIssue[]=[];
  private publish(snapshot:Snapshot):DeviceRuntimeState {
    this.connected();this.displayed=structuredClone(snapshot);this.refreshRequired=false;
    const {dpi}=snapshot,stages=dpi.stages,active=stages[dpi.active],rates=VALKYRIE_RATES.filter(rate=>rate<=this.candidate.pollingMax);
    // A field this build could not read is a field it cannot preserve across a write.
    const usable=this.readIssues.length===0,writable=usable&&valkyrieDpiWritable(dpi,this.candidate);
    const state:DeviceRuntimeState={adapterId:'valkyrie-m5-config',model:this.candidate.model,connection:'wired',protocolVersion:`Valkyrie CH585 / model ${snapshot.identity.id}`,settingsTarget:`valkyrie:${snapshot.identity.id}:profile:${snapshot.profile}`,hardwareVerified:false,writeMode:usable?'experimental-device':'read-only',
      telemetry:{firmware:`0x${snapshot.identity.firmware.toString(16).padStart(4,'0')}`,...(usable?{activeProfile:snapshot.profile+1,activeStage:dpi.active+1,dpiX:active.x,dpiY:active.y,dpiStages:stages.map(({x,y})=>({x,y}))}:{}),pollingRateHz:snapshot.rate}};
    if(rates.includes(snapshot.rate))state.pollingRate={current:snapshot.rate,options:rates};
    if(writable){
      const editable=stages.slice(0,6).flatMap((stage,index)=>validValkyrieDpi(stage.x,this.candidate)?[index+1]:[]),stageAxes=Object.fromEntries(editable.map(stage=>[stage,stages[stage-1].x===stages[stage-1].y?'xy':'x'])) as Record<number,'x'|'xy'>;
      state.dpi={current:active.x,min:50,max:this.candidate.dpiMax,step:50,axes:stageAxes[dpi.active+1],stageAxes,editableStages:editable};state.activeDpiStage={current:dpi.active+1,options:editable};
      const groups=state.settingGroups??=[];
      for(const stage of editable){
        const stored=stages[stage-1];
        groups.push({id:`valkyrie-color-${stage}`,section:'lighting',label:{zh:`DPI 档位 ${stage} 颜色`,en:`DPI stage ${stage} color`},color:{r:'r',g:'g',b:'b'},
          fields:([{key:'r',value:stored.rgb>>>16},{key:'g',value:stored.rgb>>>8&255},{key:'b',value:stored.rgb&255}]).map(({key,value})=>({key,label:{zh:key.toUpperCase(),en:key.toUpperCase()},kind:'number',current:value,min:0,max:255,step:1}))});
        if(valkyrieIndependentAxes(snapshot.identity,this.candidate)&&validValkyrieDpi(stored.y,this.candidate))groups.push({id:`valkyrie-axes-${stage}`,section:'performance',label:{zh:`DPI 档位 ${stage} 独立轴`,en:`DPI stage ${stage} axes`},
          fields:(['x','y'] as const).map(key=>({key,label:{zh:`${key.toUpperCase()} 轴`,en:`${key.toUpperCase()} axis`},kind:'number',current:stored[key],min:50,max:this.candidate.dpiMax,step:50}))});
      }
    }
    if(this.readIssues.length)(state.featureIssues??=[]).push(...this.readIssues.map(issue=>({
      feature:issue.field==='profile'?'profile' as const:'dpi' as const,
      kind:'limitation' as const,
      label:{zh:'部分设置暂不可读',en:'Some settings unreadable'},
      message:`Valkyrie ${issue.field} at byte ${issue.offset}: ${issue.reason}`})));
    if(snapshot.lod!==undefined)state.liftOffDistance={current:snapshot.lod,options:[...this.candidate.lod]};
    if(snapshot.angle!==undefined)state.angleSnapping={current:snapshot.angle};if(snapshot.motion!==undefined)state.motionSync={current:snapshot.motion};
    if(snapshot.ripple!==undefined)(state.settingGroups??=[]).push({id:'valkyrie-ripple',section:'performance',label:{zh:'波纹修正',en:'Ripple correction'},
      description:{zh:'只修改已独立读取的波纹修正开关，并回读确认；保留当前配置的其他设置。',en:'Change the independently read ripple setting and verify it, preserving the rest of the current configuration.'},
      fields:[{key:'enabled',label:{zh:'启用波纹修正',en:'Enable ripple correction'},kind:'boolean',current:Number(snapshot.ripple)}]});
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('Valkyrie device is already open or opening.');OWNERS.set(this.device,this.owner);this.owned=true;await this.bounded(()=>{this.opening=this.device.open();return this.opening;});}
    return this.publish(await this.snapshot());
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(async()=>this.publish(await this.snapshot()));}
  private mutate(change:(expected:Snapshot)=>Uint8Array<ArrayBuffer>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm Valkyrie settings writes first.'));
    // Every setter funnels through here. A field this build could not read is a field it
    // cannot preserve across a write, so nothing is sent while any issue stands.
    if(this.readIssues.length)return Promise.reject(new Error(`This Valkyrie mouse is read-only: ${this.readIssues.map(issue=>issue.reason).join('; ')}`));
    const displayed=this.displayed?snapshotKey(this.displayed):undefined;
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
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    const group=/^valkyrie-(axes|color)-([1-6])$/.exec(id);
    if(group){
      if(!this.displayed)return Promise.reject(new Error('Read Valkyrie settings before editing.'));
      const kind=group[1] as 'axes'|'color',stage=Number(group[2])-1;
      const draft=values&&Object.getPrototypeOf(values)===Object.prototype?{...values}:values;
      try{patchValkyrieDpiGroup(this.displayed.dpi,stage,kind,draft,this.candidate,this.displayed.identity);}catch(error){return Promise.reject(error);}
      return this.mutate(expected=>{
        expected.dpi=patchValkyrieDpiGroup(expected.dpi,stage,kind,draft,this.candidate,expected.identity);
        return valkyrieDpiPacket(expected.dpi,expected.profile,this.candidate);
      },consent);
    }
    if(id!=='valkyrie-ripple'||!values||Object.getPrototypeOf(values)!==Object.prototype||Object.keys(values).length!==1||!Object.hasOwn(values,'enabled')||![0,1].includes(values.enabled))return Promise.reject(new Error('Unsupported Valkyrie setting group or value.'));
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
