import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { createHidCloser } from './hid-close';
import { getPulsarCCandidate, hasPulsarCChannel, PULSAR_C_CONFIG_SOURCE, PULSAR_C_SENSOR_SOURCE, PULSAR_C_SOURCE } from './pulsar-cmouse-candidates';
import {
  decodePulsarCColor, decodePulsarCDpi, decodePulsarCIdentity, decodePulsarCReply, decodePulsarCScalar,
  encodePulsarCColor, encodePulsarCDpi, encodePulsarCHandshake, encodePulsarCOnline, encodePulsarCQuery, encodePulsarCRate,
  encodePulsarCRead, encodePulsarCScalar, encodePulsarCWrite, pulsarCDpiValues, readPulsarCDpi, readPulsarCRate,
  PULSAR_C_RATES, type PulsarCDeviceIdentity,
} from './pulsar-cmouse-codec';

export function matchPulsarCAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const candidate=getPulsarCCandidate(device?.vendorId,device?.productId);
  if(!candidate||!hasPulsarCChannel(device))return null;
  return {adapterId:'pulsar-cmouse-config',model:device.productName?.trim()||candidate.model,vendorId:device.vendorId,productId:device.productId,
    connection:candidate.connection,discovery:'protocol-handshake',hardwareVerified:false,writeMode:'experimental-device',
    evidence:[PULSAR_C_SOURCE,PULSAR_C_CONFIG_SOURCE,PULSAR_C_SENSOR_SOURCE]};
}
interface Transport extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
export interface PulsarCState extends DeviceRuntimeState {
  adapterId:'pulsar-cmouse-config';hardwareVerified:false;evidenceLevel:'source-reviewed-synthetic-tested';identityVerified:false;
  telemetry:NonNullable<DeviceRuntimeState['telemetry']>&{cid:number;mid:number;sensor:string;connectionType:number;receiverAddress:number[];storedPollingRateHz?:number};
}
interface Snapshot {identity:PulsarCDeviceIdentity;profile:number|null;address:number[];core:number[];extended:number[];controls:number[]}
const owners=new WeakMap<object,symbol>();
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const errorOf=(error:unknown)=>error instanceof Error?error:new Error(String(error));
class Session extends EventTarget implements MouseSession {
  private readonly token=Symbol('pulsar-cmouse');
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private terminal?:Error;
  private tail:Promise<unknown>=Promise.resolve();
  private owned=false;
  private opening?:Promise<void>;
  private rejectOpen?:(error:Error)=>void;
  private closer?:()=>Promise<void>;
  private pending?:{request:Uint8Array;optional:boolean;resolve:(data:Uint8Array|null)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>};
  private snapshot?:Snapshot;
  private state?:PulsarCState;
  constructor(private readonly device:Transport,private readonly match:RuntimeAdapterMatch,private readonly options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<10||this.timeout>10000)throw new Error('Invalid Pulsar timeout.');
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    device.addEventListener('inputreport',this.input);this.hidApi?.addEventListener('disconnect',this.unplugged);
  }
  private input=(event:Event)=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView};const pending=this.pending;
    if(!pending||input.device!==this.device||input.reportId!==8||!(input.data instanceof DataView))return;
    if(input.data.byteLength&&input.data.getUint8(0)!==pending.request[0])return;
    try{pending.resolve(decodePulsarCReply(input.data,pending.request,pending.optional));}catch(error){this.stop(errorOf(error));}
  };
  private unplugged=(event:Event)=>{if((event as Event&{device:HidDevice}).device===this.device)this.stop(new Error('Pulsar device disconnected.'));};
  private check():void {
    if(this.terminal)throw this.terminal;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for Pulsar experimental reads.');
    if(this.device.vendorId!==this.match.vendorId||this.device.productId!==this.match.productId||!matchPulsarCAdapter(this.device))throw new Error('Pulsar HID identity or descriptor changed.');
  }
  private stop(error:Error):void {
    if(this.terminal)return;this.terminal=error;this.state=undefined;this.snapshot=undefined;
    this.rejectOpen?.(error);
    if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(error);this.pending=undefined;}
    this.device.removeEventListener('inputreport',this.input);this.hidApi?.removeEventListener('disconnect',this.unplugged);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void>{
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&owners.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(owners.get(this.device)===this.token)owners.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Pulsar cMouse'});
    return this.closer();
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){this.stop(errorOf(error));throw error;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private exchange(request:Uint8Array,optional=false):Promise<Uint8Array|null>{
    this.check();if(!this.device.opened||!this.owned||owners.get(this.device)!==this.token)throw new Error('Connect the Pulsar device first.');
    if(this.pending)throw new Error('Concurrent Pulsar command blocked.');
    return new Promise((resolve,reject)=>{
      let sent=false,received=false,response:Uint8Array|null=null;
      const timer=setTimeout(()=>this.stop(new Error('Pulsar communication timed out. Reconnect to retry.')),this.timeout);
      const finish=()=>{if(!sent||!received||this.terminal||this.pending?.timer!==timer)return;clearTimeout(timer);this.pending=undefined;resolve(response);};
      this.pending={request,optional,timer,reject,resolve:data=>{if(!received){response=data;received=true;}finish();}};
      // Input may arrive before sendReport settles. Do not authorize another
      // command or a success publication until both operations have completed.
      Promise.resolve().then(()=>{this.check();return this.device.sendReport(8,Uint8Array.from(request));}).then(()=>{sent=true;finish();}).catch(error=>this.stop(errorOf(error)));
    });
  }
  private async identity():Promise<PulsarCDeviceIdentity>{
    return decodePulsarCIdentity((await this.exchange(encodePulsarCHandshake(crypto.getRandomValues(new Uint8Array(4)))))!);
  }
  private async online(control:boolean):Promise<number[]>{
    for(let attempt=0;attempt<20;attempt++){
      const reply=(await this.exchange(encodePulsarCOnline(control)))!;
      if(reply[9]===1){await new Promise(resolve=>setTimeout(resolve,10));continue;}
      if(reply[5]!==1)throw new Error('Pulsar receiver has no online mouse.');return [...reply.slice(6,9)];
    }
    throw new Error('Pulsar mouse stayed busy. Reconnect to retry.');
  }
  private async controlled<T>(operation:(address:number[])=>Promise<T>):Promise<T>{
    const address=await this.online(true);
    try{return await operation(address);}finally{
      if(!this.terminal&&!same(address,await this.online(false)))throw new Error('Pulsar receiver changed while releasing device control. Reconnect to inspect.');
    }
  }
  private async profile():Promise<number|null>{
    const reply=await this.exchange(encodePulsarCQuery('profile'),true);return reply?reply[5]:null;
  }
  private async flash(address:number,length:number,optional=false):Promise<number[]>{
    const data:number[]=[];
    for(let offset=0;offset<length;offset+=10){
      const count=Math.min(10,length-offset),reply=await this.exchange(encodePulsarCRead(address+offset,count),optional);
      if(!reply)return [];data.push(...reply.slice(5,5+count));
    }return data;
  }
  private async sample(address:number[]):Promise<Snapshot>{
    const identity=await this.identity(),profile=await this.profile();
    const core=await this.flash(0,76),extended=identity.sensor==='3955'?await this.flash(6912,48):[];
    const controls=await this.flash(169,10,true);
    if(!same(identity,await this.identity())||profile!==await this.profile()||!same(address,await this.online(true)))throw new Error('Pulsar identity, profile or receiver changed during the read.');
    return {identity,profile,address:[...address],core,extended,controls};
  }
  private async stable(address:number[]):Promise<Snapshot>{
    const first=await this.sample(address),second=await this.sample(address);
    if(!same(first,second))throw new Error('Pulsar settings changed during the read. Reconnect before writing.');
    this.toState(second);return second;
  }
  private toState(snapshot:Snapshot):PulsarCState {
    const {identity,core,extended,controls}=snapshot;
    const pair=(start:number)=>decodePulsarCScalar(Uint8Array.from(core.slice(start,start+2)));
    // Stage count and active stage stay fatal. They are not values in a field this build
    // reads: count bounds the record loop below and active indexes into it.
    const count=pair(2),active=pair(4)+1;
    if(count<1||count>8||active<1||active>count)throw new Error('Invalid Pulsar DPI stage selection.');
    const issues:NonNullable<DeviceRuntimeState['featureIssues']>=[];
    const rateReading=readPulsarCRate(Uint8Array.from(core.slice(0,2)));
    if(rateReading.hz===null)issues.push({feature:'polling-rate',kind:'limitation',
      label:{zh:'回报率暂不可读',en:'Polling rate unreadable'},message:`Pulsar polling: ${rateReading.issue}`});
    const rate=rateReading.hz===null?undefined:Math.min(rateReading.hz,identity.maxRate);
    const recordLength=identity.sensor==='3955'?6:4,rows=identity.sensor==='3955'?extended:core.slice(12,44);
    const readings=Array.from({length:count},(_,index)=>readPulsarCDpi(Uint8Array.from(rows.slice(index*recordLength,(index+1)*recordLength)),identity));
    const unread=readings.flatMap((reading,index)=>reading.issues.map(issue=>`stage ${index+1} ${issue.axis}: ${issue.reason}`));
    // The table is withheld whole rather than shortened. A list missing stage 3 would be
    // read as if stage 4's value belonged to stage 3, and the stage numbers are what the
    // active-stage scalar and every write address are keyed on.
    const stages=unread.length?undefined:readings.map(reading=>({x:reading.x as number,y:reading.y as number}));
    if(unread.length)issues.push({feature:'dpi',kind:'limitation',
      label:{zh:'部分 DPI 档位暂不可读',en:'Some DPI stages unreadable'},message:`Pulsar DPI table: ${unread.join('; ')}`});
    const colors=Array.from({length:count},(_,index)=>decodePulsarCColor(Uint8Array.from(core.slice(44+index*4,48+index*4))));
    const optionalScalar=(address:number,max:number)=>{try{const value=decodePulsarCScalar(Uint8Array.from(controls.slice(address-169,address-167)));return value<=max?value:undefined;}catch{return undefined;}};
    const debounce=optionalScalar(169,identity.debounceMax),motion=optionalScalar(171,1),snap=optionalScalar(175,1);
    const values=identity.sensor==='3955'?undefined:pulsarCDpiValues(identity),stageOptions=Array.from({length:count},(_,index)=>index+1);
    return {adapterId:'pulsar-cmouse-config',model:this.match.model,protocolVersion:`Pulsar cMouse report 8 / ${identity.sensor}`,
      connection:identity.connection,settingsTarget:`${identity.cid}:${identity.mid}:${snapshot.address.join('-')}:${snapshot.profile??'fixed'}`,
      hardwareVerified:false,identityVerified:false,evidenceLevel:'source-reviewed-synthetic-tested',
      // A field this build cannot read is a field it cannot preserve across a write.
      writeMode:issues.length?'read-only':'experimental-device',
      ...(stages?{dpi:{current:stages[active-1].x,min:identity.sensor==='pulsar x1'?10:50,max:identity.dpiMax,step:identity.sensor==='3955'?1:identity.sensor==='pulsar x1'?10:50,
        ...(values?{values}:{}),editableStages:stageOptions,axes:stages[active-1].x===stages[active-1].y?'xy':'x',
        stageAxes:Object.fromEntries(stages.map((stage,index)=>[index+1,stage.x===stage.y?'xy':'x']))}}:{}),
      activeDpiStage:{current:active,options:stageOptions},
      ...(rate===undefined?{}:{pollingRate:{current:rate,options:PULSAR_C_RATES.filter(value=>value<=identity.maxRate)}}),
      ...(colors.every(Boolean)?{dpiColors:{colors:colors as {r:number;g:number;b:number}[]}}:{}),
      ...(debounce===undefined?{}:{debounce:{current:debounce,min:0,max:identity.debounceMax,step:1}}),
      ...(motion===undefined?{}:{motionSync:{current:motion===1}}),...(snap===undefined?{}:{angleSnapping:{current:snap===1}}),
      ...(issues.length?{featureIssues:issues}:{}),
      telemetry:{cid:identity.cid,mid:identity.mid,sensor:identity.sensor,connectionType:identity.type,receiverAddress:[...snapshot.address],
        ...(snapshot.profile===null?{}:{activeProfile:snapshot.profile+1}),
        ...(stages?{dpiX:stages[active-1].x,dpiY:stages[active-1].y,dpiStages:stages}:{}),activeStage:active,
        ...(rate===undefined?{}:{pollingRateHz:rate,storedPollingRateHz:rateReading.hz as number})},
    };
  }
  private publish(snapshot:Snapshot):PulsarCState {
    this.check();this.snapshot=structuredClone(snapshot);this.state=this.toState(snapshot);
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(this.state)}));return structuredClone(this.state);
  }
  connect():Promise<PulsarCState>{
    return this.enqueue(async()=>{
      if(!this.owned){
        if(this.device.opened||owners.has(this.device))throw new Error('Pulsar device is already open or opening in another session.');
        owners.set(this.device,this.token);this.owned=true;this.opening=this.device.open();
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{await Promise.race([this.opening,new Promise<never>((_,reject)=>{this.rejectOpen=reject;timer=setTimeout(()=>reject(new Error('Pulsar open timed out.')),this.timeout);})]);}
        finally{clearTimeout(timer);this.rejectOpen=undefined;}
      }
      const snapshot=await this.controlled(address=>this.stable(address));return this.publish(snapshot);
    });
  }
  read():Promise<PulsarCState>{return this.enqueue(async()=>this.publish(await this.controlled(address=>this.stable(address))));}
  private edit(consent:{confirm:true}|undefined,prepare:(snapshot:Snapshot,state:PulsarCState)=>{address:number;data:Uint8Array}):Promise<PulsarCState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Every Pulsar write requires explicit confirmation.'));
    if(!this.snapshot||!this.state)return Promise.reject(new Error('Read the Pulsar device before writing.'));
    // Every write is confirmed by a byte-exact readback of the whole snapshot, which means
    // it must restate fields this build could not read. dpiPatch additionally decides axis
    // coupling from the previous record's two values, so an unread Y cannot be re-encoded.
    if(this.state.writeMode==='read-only')return Promise.reject(new Error(`This Pulsar device is read-only: ${this.state.featureIssues?.map(issue=>issue.message).join('; ')}`));
    const displayed=structuredClone(this.snapshot),state=structuredClone(this.state);
    let patch:{address:number;data:Uint8Array};
    try{patch=prepare(displayed,state);encodePulsarCWrite(patch.address,patch.data);}catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!same(displayed,this.snapshot))throw new Error('Pulsar displayed settings are stale. Refresh before writing.');
      const after=await this.controlled(async address=>{
        const before=await this.stable(address);
        if(!same(before,displayed))throw new Error('Pulsar settings, identity or profile changed since display. Refresh before writing.');
        const expected=structuredClone(before);
        const target=patch.address>=6912?expected.extended:patch.address>=169?expected.controls:expected.core;
        const offset=patch.address-(patch.address>=6912?6912:patch.address>=169?169:0);
        if(same(target.slice(offset,offset+patch.data.length),[...patch.data]))return before;
        target.splice(offset,patch.data.length,...patch.data);
        await this.exchange(encodePulsarCWrite(patch.address,patch.data));
        const observed=await this.stable(address);
        if(!same(observed,expected))throw new Error('Pulsar write readback did not match the requested setting and preserved bytes. Reconnect to inspect.');
        return observed;
      });return this.publish(after);
    });
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<PulsarCState>{return this.edit(consent,(snapshot,state)=>this.dpiPatch(snapshot,state.activeDpiStage!.current,value));}
  private dpiPatch(snapshot:Snapshot,stage:number,value:number):{address:number;data:Uint8Array}{
    const count=decodePulsarCScalar(Uint8Array.from(snapshot.core.slice(2,4)));
    if(!Number.isInteger(stage)||stage<1||stage>count)throw new Error('DPI stage is not enabled in the displayed settings.');
    const extended=snapshot.identity.sensor==='3955',length=extended?6:4,offset=(stage-1)*length;
    const raw=extended?snapshot.extended.slice(offset,offset+length):snapshot.core.slice(12+offset,12+offset+length);
    // Strict on purpose, at the write boundary: the equality below and the re-encoded Y
    // are only meaningful if both axes of the previous record decoded.
    const previous=decodePulsarCDpi(Uint8Array.from(raw),snapshot.identity);
    // Scalar controls edit X while preserving an independently configured Y.
    // Equal axes stay coupled; the source supports both scalar and split-axis writes.
    return {address:(extended?6912:12)+offset,data:encodePulsarCDpi(value,previous.x===previous.y?value:previous.y,snapshot.identity)};
  }
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<PulsarCState>{return this.edit(consent,snapshot=>this.dpiPatch(snapshot,stage,value));}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<PulsarCState>{return this.edit(consent,(_snapshot,state)=>{
    if(!state.activeDpiStage!.options.includes(stage))throw new Error('DPI stage is not enabled in the displayed settings.');return {address:4,data:encodePulsarCScalar(stage-1)};
  });}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<PulsarCState>{return this.edit(consent,(_snapshot,state)=>{
    if(!state.pollingRate!.options.includes(value))throw new Error('Polling rate is not supported by the displayed connection.');return {address:0,data:encodePulsarCRate(value)};
  });}
  setDpiColor(stage:number,color:{r:number;g:number;b:number},consent?:{confirm:true}):Promise<PulsarCState>{
    const draft={...color};return this.edit(consent,(_snapshot,state)=>{
      if(!state.dpiColors||!Number.isInteger(stage)||stage<1||stage>state.dpiColors.colors.length)throw new Error('DPI color is unavailable in the displayed settings.');return {address:44+(stage-1)*4,data:encodePulsarCColor(draft)};
    });
  }
  setDebounce(value:number,consent?:{confirm:true}):Promise<PulsarCState>{return this.edit(consent,(_snapshot,state)=>{
    if(!state.debounce||!Number.isInteger(value)||value<0||value>state.debounce.max)throw new Error('Debounce is unavailable or outside the displayed range.');return {address:169,data:encodePulsarCScalar(value)};
  });}
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<PulsarCState>{return this.edit(consent,(_snapshot,state)=>{
    if(!state.motionSync||typeof value!=='boolean')throw new Error('Motion Sync is unavailable in the displayed settings.');return {address:171,data:encodePulsarCScalar(value?1:0)};
  });}
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<PulsarCState>{return this.edit(consent,(_snapshot,state)=>{
    if(!state.angleSnapping||typeof value!=='boolean')throw new Error('Angle snapping is unavailable in the displayed settings.');return {address:175,data:encodePulsarCScalar(value?1:0)};
  });}
  cancel():void{this.stop(new Error('Pulsar session cancelled. Reconnect to retry.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createPulsarCSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const match=matchPulsarCAdapter(device),transport=device as Transport;
  if(!match||typeof transport.open!=='function'||typeof transport.close!=='function'||typeof transport.sendReport!=='function'||typeof transport.addEventListener!=='function'||typeof transport.removeEventListener!=='function')throw new Error('No reviewed Pulsar cMouse output/input adapter matches this device.');
  return new Session(transport,match,{...options});
}
