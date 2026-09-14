import type {HidApi,HidCollection,HidDevice} from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import {applyCorsairDpiEdit,corsairDpiSettingGroups,parseCorsairDpiEdit} from './corsair-dpi-settings';
import {CORSAIR_NXP_CANDIDATES,CORSAIR_NXP_SOURCE,CorsairReplyMismatch,corsairIdentity,corsairPacket,corsairReply,corsairStage,corsairStageWrite,validCorsairDpi,type CorsairIdentity,type CorsairStage} from './corsair-codec';
interface FeatureDevice extends HidDevice {opened:boolean;open():Promise<void>;close():Promise<void>;sendFeatureReport(id:number,data:BufferSource):Promise<void>;receiveFeatureReport(id:number):Promise<DataView>}
export interface CorsairSessionOptions extends MouseSessionOptions {settleMs?:number}
export function matchCorsairAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const row=device&&CORSAIR_NXP_CANDIDATES.find(item=>item.vendorId===device.vendorId&&item.productId===device.productId);
  if(!row||!Array.isArray(device.collections))return null;
  const seen=new Set<HidCollection>(),queue=[...device.collections];let count=0;
  while(queue.length){
    const item=queue.shift()!;if(!item||seen.has(item)||seen.size>=64||!Array.isArray(item.children)||!Array.isArray(item.featureReports))return null;seen.add(item);
    const reports=item.featureReports.filter(report=>report?.reportId===0);
    if(reports.length){
      if(item.usagePage!==0xffc2||item.usage!==4||reports.length!==1)return null;
      const parts=reports[0].items;
      if(!Array.isArray(parts)||parts.length>64)return null;
      if(parts.length){let bits=0;for(const part of parts){if(!part||!Number.isInteger(part.reportSize)||!Number.isInteger(part.reportCount)||part.reportSize<1||part.reportSize>32||part.reportCount<1||part.reportCount>512)return null;bits+=part.reportSize*part.reportCount;}if(bits!==512)return null;}
      count++;
    }
    queue.push(...item.children);
  }
  return count===1?{adapterId:'corsair-nxp-config',vendorId:row.vendorId,productId:row.productId,model:row.model,connection:row.connection,writeMode:'experimental-volatile',hardwareVerified:false,evidence:[CORSAIR_NXP_SOURCE]}:null;
}
interface Snapshot {identity:CorsairIdentity;mask:number;active:number;current:{x:number;y:number};stages:CorsairStage[];lift?:number;snap?:number}
const key=(value:Snapshot)=>JSON.stringify(value);
const OWNERS=new WeakMap<object,symbol>();
class StaleCorsairState extends Error {}
class CorsairSession extends EventTarget implements MouseSession {
  private readonly owner=Symbol('corsair');private readonly aborter=new AbortController();private readonly timeout:number;private readonly settle:number;private readonly api?:HidApi;
  private owned=false;private opening?:Promise<void>;private closer?:()=>Promise<void>;private failure?:Error;private displayed?:Snapshot;private refreshRequired=false;
  private tail:Promise<unknown>=Promise.resolve();private liftAvailable?:boolean;private snapAvailable?:boolean;
  constructor(private readonly device:FeatureDevice,private readonly options:CorsairSessionOptions){
    super();this.timeout=options.timeoutMs??1500;this.settle=options.settleMs??20;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000||!Number.isInteger(this.settle)||this.settle<0||this.settle>1000)throw new Error('Invalid Corsair timing.');
    this.api=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);this.api?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event)=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('Corsair mouse disconnected.'));};
  private check():void {
    if(this.failure)throw this.failure;if(this.options.confirmRead!==true)throw new Error('Confirm Corsair reads first.');
    if(!matchCorsairAdapter(this.device))throw new Error('Corsair identity or interface changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.owner)throw new Error('Corsair ownership changed.');
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect the Corsair mouse first.');}
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.displayed=undefined;this.aborter.abort();this.api?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.owner,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.owner)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Corsair'});return this.closer();
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const result=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('Corsair cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('Corsair communication timed out.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return result;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async delay():Promise<void> {
    this.check();await new Promise<void>((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('Corsair cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},this.settle);this.aborter.signal.addEventListener('abort',abort,{once:true});
    });this.check();
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const failure=error instanceof Error?error:new Error(String(error));if(failure instanceof StaleCorsairState)this.refreshRequired=true;else this.end(failure);throw failure;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private async query(field:number,subcommand=0):Promise<Uint8Array<ArrayBuffer>> {
    this.connected();const request=corsairPacket(false,field,subcommand);
    for(let attempt=0;attempt<3;attempt++){
      await this.io(()=>this.device.sendFeatureReport(0,request));await this.delay();const view=await this.io(()=>this.device.receiveFeatureReport(0));
      try{return corsairReply(view,request);}catch(error){if(!(error instanceof CorsairReplyMismatch))throw error;}
    }
    throw new CorsairReplyMismatch('Corsair did not return the requested configuration field.');
  }
  private async optional(subcommand:3|4):Promise<number|undefined> {
    const available=subcommand===3?this.liftAvailable:this.snapAvailable;if(available===false)return undefined;
    try{const value=(await this.query(0x13,subcommand))[4];if(subcommand===3)this.liftAvailable=true;else this.snapAvailable=true;return value;}
    catch(error){if(this.failure||available===true||!(error instanceof CorsairReplyMismatch))throw error;if(subcommand===3)this.liftAvailable=false;else this.snapAvailable=false;return undefined;}
  }
  private async once():Promise<Snapshot> {
    const identity=corsairIdentity(await this.query(1));
    if(identity.vendorId!==this.device.vendorId||identity.productId!==this.device.productId||![1,2,4,8].includes(identity.interval))throw new Error('Corsair identity or polling reply is invalid.');
    const mask=(await this.query(0x13,5))[4],rawCurrent=await this.query(0x13,2),currentStage=corsairStage(rawCurrent),active=rawCurrent[4];
    if(mask<1||mask>63||active>5||!(mask&(1<<active))||!validCorsairDpi(currentStage.x)||!validCorsairDpi(currentStage.y))throw new Error('Corsair current DPI is invalid.');
    const stages:CorsairStage[]=[];
    for(let slot=0;slot<6;slot++){
      const stage=corsairStage(await this.query(0x13,0xd0|slot));
      if(mask&(1<<slot)&&(!validCorsairDpi(stage.x)||!validCorsairDpi(stage.y)))throw new Error('Corsair enabled DPI stage is invalid.');stages.push(stage);
    }
    if(stages[active].x!==currentStage.x||stages[active].y!==currentStage.y)throw new StaleCorsairState('Corsair current DPI and stored stage changed during reading.');
    return {identity,mask,active,current:{x:currentStage.x,y:currentStage.y},stages,lift:await this.optional(3),snap:await this.optional(4)};
  }
  private async snapshot():Promise<Snapshot> {
    const first=await this.once(),second=await this.once();if(key(first)!==key(second))throw new StaleCorsairState('Corsair settings changed during reading. Refresh before editing.');return second;
  }
  private publish(snapshot:Snapshot):DeviceRuntimeState {
    this.connected();this.displayed=structuredClone(snapshot);this.refreshRequired=false;
    const enabled=[1,2,3,4,5].filter(slot=>snapshot.mask&(1<<slot));
    const dpi={min:100,max:18000,step:1,axes:snapshot.current.x===snapshot.current.y?'xy' as const:'x' as const};
    const state:DeviceRuntimeState={adapterId:'corsair-nxp-config',model:'Corsair NIGHTSWORD RGB',protocolVersion:'Corsair NXP live configuration',settingsTarget:'corsair-live',connection:'wired',writeMode:'experimental-volatile',hardwareVerified:false,
      telemetry:{dpiX:snapshot.current.x,dpiY:snapshot.current.y,dpiStages:snapshot.stages.slice(1).map(({x,y})=>({x,y})),pollingRateHz:1000/snapshot.identity.interval,firmware:`${snapshot.identity.firmware>>>8}.${(snapshot.identity.firmware&255).toString(16).padStart(2,'0')}`}};
    if(snapshot.active>0){
      state.dpi={...dpi,current:snapshot.current.x,editableStages:enabled,stageAxes:Object.fromEntries(enabled.map(slot=>[slot,snapshot.stages[slot].x===snapshot.stages[slot].y?'xy':'x']))};
      state.activeDpiStage={current:snapshot.active,options:enabled};state.telemetry!.activeStage=snapshot.active;
    }else state.dpiStageControls={...dpi,axes:enabled.some(slot=>snapshot.stages[slot].x!==snapshot.stages[slot].y)?'x':'xy',stageAxes:Object.fromEntries(enabled.map(slot=>[slot,snapshot.stages[slot].x===snapshot.stages[slot].y?'xy':'x'])),stages:enabled.map(slot=>({stage:slot,value:snapshot.stages[slot].x}))};
    if(snapshot.snap===0||snapshot.snap===1)state.angleSnapping={current:snapshot.snap===1};
    if(snapshot.lift!==undefined&&snapshot.lift>=1&&snapshot.lift<=5)state.settingGroups=[{id:'corsairLiftHeight',section:'performance',label:{zh:'抬升等级',en:'Lift-off level'},description:{zh:'设备提供 1–5 级；这些数值不代表毫米。修改只作用于当前运行配置。',en:'The device uses levels 1–5, not millimeters. Changes apply to the current live configuration.'},fields:[{key:'level',kind:'number',label:{zh:'等级',en:'Level'},current:snapshot.lift,options:[1,2,3,4,5]}]}];
    if(enabled.length)state.settingGroups=[...(state.settingGroups??[]),...enabled.map(slot=>({
      id:`corsair-dpi-${slot}-color`,section:'lighting' as const,label:{zh:`档位 ${slot} 指示灯`,en:`Stage ${slot} indicator`},
      description:{zh:'只修改当前运行配置的指示颜色，不写入板载配置。',en:'Change the live stage indicator color only. Onboard profiles are unchanged.'},
      color:{r:'r',g:'g',b:'b'},
      fields:(['r','g','b'] as const).map((key,index)=>({key,kind:'number' as const,label:{zh:key.toUpperCase(),en:key.toUpperCase()},current:snapshot.stages[slot].rgb[index],min:0,max:255,step:1})),
    }))];
    state.settingGroups=[...(state.settingGroups??[]),...corsairDpiSettingGroups(snapshot)];
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState> {return this.enqueue(async()=>{
    if(!this.owned){if(this.device.opened||OWNERS.has(this.device))throw new Error('Corsair device is already open or opening.');OWNERS.set(this.device,this.owner);this.owned=true;await this.io(()=>{this.opening=this.device.open();return this.opening;});}
    return this.publish(await this.snapshot());
  });}
  read():Promise<DeviceRuntimeState> {return this.enqueue(async()=>this.publish(await this.snapshot()));}
  private mutate(change:(expected:Snapshot)=>Uint8Array<ArrayBuffer>,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm Corsair settings writes first.'));
    const displayed=this.displayed?key(this.displayed):undefined;
    return this.enqueue(async()=>{
      this.connected();if(!displayed||!this.displayed||this.refreshRequired||key(this.displayed)!==displayed)throw new StaleCorsairState('Read Corsair settings before applying this edit.');
      const before=await this.snapshot();if(key(before)!==displayed)throw new StaleCorsairState('Corsair settings changed since they were displayed.');
      const expected=structuredClone(before),packet=change(expected);if(key(expected)===key(before))return this.publish(before);
      await this.io(()=>this.device.sendFeatureReport(0,packet));await this.delay();
      const after=await this.snapshot();if(key(after)!==key(expected))throw new Error('Corsair settings readback mismatch. Reconnect to inspect the device.');return this.publish(after);
    });
  }
  private dpi(value:number,slot:number|undefined,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(!validCorsairDpi(value)||slot!==undefined&&(!Number.isInteger(slot)||slot<1||slot>5))return Promise.reject(new Error('Unsupported Corsair DPI value or stage.'));
    return this.mutate(expected=>{
      const target=slot??expected.active;if(target===0||!(expected.mask&(1<<target)))throw new StaleCorsairState('Choose an enabled numbered Corsair stage; the held Sniper stage is unchanged.');
      const old=expected.stages[target],next={...old,x:value,y:old.x===old.y?value:old.y};expected.stages[target]=next;
      if(target===expected.active)expected.current={x:next.x,y:next.y};return corsairStageWrite(target,next);
    },consent);
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.dpi(value,undefined,consent);}
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.dpi(value,stage,consent);}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(!Number.isInteger(stage)||stage<1||stage>5)return Promise.reject(new Error('Invalid Corsair numbered stage.'));
    return this.mutate(expected=>{if(!(expected.mask&(1<<stage)))throw new StaleCorsairState('The Corsair DPI stage is disabled.');expected.active=stage;expected.current={x:expected.stages[stage].x,y:expected.stages[stage].y};return corsairPacket(true,0x13,2,[stage]);},consent);
  }
  setAngleSnapping(enabled:boolean,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(typeof enabled!=='boolean')return Promise.reject(new Error('Invalid Corsair angle snapping value.'));
    return this.mutate(expected=>{if(expected.snap!==0&&expected.snap!==1)throw new StaleCorsairState('Corsair angle snapping is unavailable.');expected.snap=Number(enabled);return corsairPacket(true,0x13,4,[Number(enabled),5]);},consent);
  }
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    try{
      const edit=parseCorsairDpiEdit(id,values);
      if(edit){
        if(!this.displayed)throw new Error('Read Corsair settings before editing DPI.');
        applyCorsairDpiEdit(structuredClone(this.displayed),edit);
        return this.mutate(expected=>applyCorsairDpiEdit(expected,edit),consent);
      }
    }catch(error){return Promise.reject(error);}
    const colorStage=/^corsair-dpi-([1-5])-color$/.exec(id);
    if(colorStage){
      if(!values||Object.getPrototypeOf(values)!==Object.prototype||Object.keys(values).length!==3||!['r','g','b'].every(key=>Object.hasOwn(values,key)&&Number.isInteger(values[key])&&values[key]>=0&&values[key]<=255))return Promise.reject(new Error('Invalid Corsair stage color.'));
      const slot=Number(colorStage[1]),rgb:[number,number,number]=[values.r,values.g,values.b];
      if(!this.displayed||!(this.displayed.mask&(1<<slot)))return Promise.reject(new Error('Read an enabled numbered Corsair stage before editing its color.'));
      return this.mutate(expected=>{
        if(!(expected.mask&(1<<slot)))throw new StaleCorsairState('The Corsair color stage is disabled.');
        expected.stages[slot]={...expected.stages[slot],rgb:[...rgb]};
        return corsairStageWrite(slot,expected.stages[slot]);
      },consent);
    }
    if(id!=='corsairLiftHeight'||!values||Array.isArray(values)||Object.keys(values).length!==1||!Object.hasOwn(values,'level')||!Number.isInteger(values.level)||values.level<1||values.level>5)return Promise.reject(new Error('Invalid Corsair lift-off level.'));
    const level=values.level;return this.mutate(expected=>{if(expected.lift===undefined||expected.lift<1||expected.lift>5)throw new StaleCorsairState('Corsair lift-off level is unavailable.');expected.lift=level;return corsairPacket(true,0x13,3,[level]);},consent);
  }
  setPollingRate():Promise<never>{return Promise.reject(new Error('Corsair polling writes re-enumerate the device. The current polling rate is available as telemetry.'));}
  cancel():void{this.end(new Error('Corsair session cancelled.'));}
  async disconnect():Promise<void>{this.end(new Error('Corsair session closed.'));await this.close();}
}
export function createCorsairSession(device:HidDevice,options:CorsairSessionOptions={}):MouseSession {
  if(!matchCorsairAdapter(device))throw new Error('Unsupported Corsair configuration interface.');return new CorsairSession(device as FeatureDevice,options);
}
