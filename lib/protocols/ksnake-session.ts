import type {HidApi,HidCollection,HidDevice,HidReport} from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import {KSNAKE_CANDIDATES,KSNAKE_HARDWARE_SOURCE,KSNAKE_MODEL_SOURCE,KSNAKE_PANEL_SOURCE} from './ksnake-candidates';
import {KSNAKE_BUTTON_ACTIONS,KSNAKE_DPI,decodeKsnakeBattery,decodeKsnakeButtons,decodeKsnakeConfig,decodeKsnakeFirmware,encodeKsnakeButtons,encodeKsnakeConfig,encodeKsnakeRead,ksnakeActionId,ksnakeButtonEditKeepsLeftClick,ksnakeButtonsKey,ksnakeConfigurationKey,ksnakeScrollIsFixed,validKsnakeDpi,type KsnakeButtons,type KsnakeConfig,type KsnakeRead} from './ksnake-codec';

export interface KsnakeAdapterMatch extends RuntimeAdapterMatch {
  adapterId:'ksnake-x11-config';connection:'wired'|'receiver';writeMode:'experimental-device';
  inputBytes:number;pollingRates:readonly number[];
}
export interface KsnakeSessionOptions extends MouseSessionOptions {settleAfterWriteMs?:number}
interface OutputDevice extends HidDevice,EventTarget {opened:boolean;open():Promise<void>;close():Promise<void>;sendReport(id:number,data:BufferSource):Promise<void>}
function reportBytes(report:HidReport):number {
  if(!report || !Array.isArray(report.items) || !report.items.length || report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){if(!item || !Number.isInteger(item.reportSize)||!Number.isInteger(item.reportCount)||item.reportSize<1||item.reportSize>32||item.reportCount<1||item.reportCount>1024)return -1;bits+=item.reportSize*item.reportCount;}
  return bits%8?-1:bits/8;
}
export function matchKsnakeAdapter(device:HidDevice):KsnakeAdapterMatch|null {
  const candidate=device&&KSNAKE_CANDIDATES.find(row=>row.vendorId===device.vendorId&&row.productId===device.productId);
  if(!candidate || !Array.isArray(device.collections)||!device.collections.length||device.collections.length>64)return null;
  const queue:{node:HidCollection;depth:number}[]=device.collections.map(node=>({node,depth:0}));
  let visited=0,channels=0,inputBytes=0;
  while(queue.length){
    const {node,depth}=queue.shift()!;
    if(++visited>64||depth>8||!node||!Array.isArray(node.children)||!Array.isArray(node.inputReports)||!Array.isArray(node.outputReports))return null;
    if(node.usagePage===0xff01&&node.usage===0x10){
      const inputs=node.inputReports.filter(report=>report?.reportId===0),outputs=node.outputReports.filter(report=>report?.reportId===0);
      if(inputs.length!==1||outputs.length!==1||reportBytes(outputs[0])!==64)return null;
      const length=reportBytes(inputs[0]);if(length<56||length>64)return null;
      channels++;inputBytes=length;
    }
    queue.push(...node.children.map(node=>({node,depth:depth+1})));
  }
  if(channels!==1)return null;
  return {...candidate,adapterId:'ksnake-x11-config',writeMode:'experimental-device',hardwareVerified:false,inputBytes,evidence:[KSNAKE_PANEL_SOURCE,KSNAKE_MODEL_SOURCE,KSNAKE_HARDWARE_SOURCE]};
}

class ReadTimeout extends Error {}
class StaleSettings extends Error {}
const OWNERS=new WeakMap<object,symbol>();
const asError=(value:unknown):Error=>value instanceof Error?value:new Error(String(value));
interface Pending {operation:KsnakeRead;resolve(value:DataView):void;reject(error:Error):void;timer:ReturnType<typeof setTimeout>}
const validates:Record<KsnakeRead,(view:DataView)=>unknown>={config:decodeKsnakeConfig,battery:decodeKsnakeBattery,firmware:decodeKsnakeFirmware,buttons:decodeKsnakeButtons};
class Session extends EventTarget implements MouseSession {
  private readonly owner=Symbol('ksnake');private readonly aborter=new AbortController();
  private readonly timeout:number;private readonly settle:number;private readonly hidApi?:HidApi;private readonly consent:boolean;
  private tail:Promise<unknown>=Promise.resolve();private failure?:Error;private opening?:Promise<void>;private owned=false;private closer?:()=>Promise<void>;
  private pending?:Pending;private snapshot?:KsnakeConfig;private buttons?:KsnakeButtons;private firmware?:string;
  private battery?:{percent:number;charging:boolean};private refreshRequired=false;
  constructor(private readonly device:OutputDevice,private readonly match:KsnakeAdapterMatch,options:KsnakeSessionOptions){
    super();this.timeout=options.timeoutMs??1200;this.settle=options.settleAfterWriteMs??250;this.consent=options.confirmRead===true;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000||!Number.isInteger(this.settle)||this.settle<0||this.settle>1000)throw new Error('Invalid K-snake timing options.');
    this.hidApi=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.device.addEventListener('inputreport',this.onInput);this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event):void=>{if((event as Event&{device:HidDevice}).device===this.device)this.end(new Error('K-snake X11 disconnected.'));};
  private onInput=(event:Event):void=>{
    const input=event as Event&{device:HidDevice;reportId:number;data:DataView},pending=this.pending;
    if(!pending||input.device!==this.device||input.reportId!==0||!(input.data instanceof DataView)||input.data.byteLength!==this.match.inputBytes)return;
    // The vendor protocol supplies no confirmed nonce/echo contract. Reject known
    // notifications and invalid bodies; repeated GETs must agree before publication.
    try{validates[pending.operation](input.data);}catch{return;}
    const bytes=Uint8Array.from(new Uint8Array(input.data.buffer,input.data.byteOffset,input.data.byteLength));pending.resolve(new DataView(bytes.buffer));
  };
  private check():void {
    if(this.failure)throw this.failure;
    if(!this.consent)throw new Error('Explicit confirmation is required for K-snake reads.');
    const current=matchKsnakeAdapter(this.device);
    if(!current||current.vendorId!==this.match.vendorId||current.inputBytes!==this.match.inputBytes)throw new Error('K-snake identity or descriptor changed.');
    if(this.owned&&OWNERS.get(this.device)!==this.owner)throw new Error('K-snake session ownership changed.');
  }
  private connected():void {this.check();if(!this.owned||!this.device.opened)throw new Error('Connect K-snake X11 first.');}
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.snapshot=undefined;this.buttons=undefined;this.aborter.abort();
    const pending=this.pending;this.pending=undefined;if(pending){clearTimeout(pending.timer);pending.reject(error);}
    this.device.removeEventListener('inputreport',this.onInput);this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private close():Promise<void>{
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&OWNERS.get(this.device)===this.owner,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.owner)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'K-snake'});return this.closer();
  }
  private async bounded<T>(operation:()=>Promise<T>):Promise<T>{
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{return await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
      abort=()=>reject(this.failure??new Error('K-snake cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>{const error=new Error('K-snake operation timed out.');this.end(error);reject(error);},this.timeout);
    })]);}finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async open():Promise<void>{
    this.check();if(this.device.opened||OWNERS.has(this.device))throw new Error('K-snake device is already open or opening.');
    OWNERS.set(this.device,this.owner);this.owned=true;
    await this.bounded(()=>{this.opening=this.device.open();return this.opening;});this.connected();
  }
  private async delay():Promise<void>{
    this.check();await new Promise<void>((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('K-snake cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},this.settle);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });this.check();
  }
  private exchange(operation:KsnakeRead):Promise<DataView>{
    this.connected();if(this.pending)throw new Error('A K-snake read is already pending.');
    return new Promise((resolve,reject)=>{
      let sent=false,reply:DataView|undefined;
      const timer=setTimeout(()=>{
        if(!sent){this.end(new Error('K-snake report send timed out.'));return;}
        if(this.pending?.timer===timer)this.pending=undefined;
        reject(new ReadTimeout('K-snake did not return a valid settings reply.'));
      },this.timeout);
      const finish=()=>{if(!sent||!reply||this.failure||this.pending?.timer!==timer)return;clearTimeout(timer);this.pending=undefined;resolve(reply);};
      this.pending={operation,timer,reject,resolve:value=>{reply??=value;finish();}};
      Promise.resolve().then(()=>{this.connected();return this.device.sendReport(0,encodeKsnakeRead(operation));}).then(()=>{sent=true;finish();},error=>this.end(asError(error)));
    });
  }
  private async consistent<T>(operation:KsnakeRead,decode:(view:DataView)=>T,key:(value:T)=>string,attempts=4):Promise<T>{
    let previous:T|undefined;
    for(let attempt=0;attempt<attempts;attempt++){
      this.connected();let value:T;
      try{value=decode(await this.exchange(operation));}catch(error){if(!(error instanceof ReadTimeout))throw error;continue;}
      if(previous!==undefined&&key(previous)===key(value))return value;
      previous=value;
    }
    if(previous===undefined)throw new ReadTimeout('K-snake did not return readable settings. The mouse may be asleep or out of range.');
    throw new StaleSettings('K-snake settings changed during reading. Refresh and try again.');
  }
  private config():Promise<KsnakeConfig>{return this.consistent('config',decodeKsnakeConfig,ksnakeConfigurationKey);}
  private async optional<T>(operation:KsnakeRead,decode:(view:DataView)=>T,key:(value:T)=>string):Promise<T|undefined>{
    try{return await this.consistent(operation,decode,key,3);}catch(error){this.check();if(error instanceof ReadTimeout||error instanceof StaleSettings)return undefined;throw error;}
  }
  private async details():Promise<void>{
    this.battery=await this.optional('battery',decodeKsnakeBattery,JSON.stringify);
    if(!this.firmware)this.firmware=await this.optional('firmware',decodeKsnakeFirmware,value=>value);
    this.buttons=await this.optional('buttons',decodeKsnakeButtons,ksnakeButtonsKey);
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T>{
    const result=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const failure=asError(error);if(failure instanceof StaleSettings)this.refreshRequired=true;else this.end(failure);throw failure;}});
    this.tail=result.catch(()=>undefined);return result;
  }
  private publish(config:KsnakeConfig):DeviceRuntimeState {
    this.connected();this.snapshot=structuredClone(config);this.refreshRequired=false;
    const stages=config.stages.slice(0,config.stageCount),dpi=stages[config.activeStage-1];
    const state:DeviceRuntimeState={adapterId:'ksnake-x11-config',model:this.match.model,protocolVersion:'K-snake X11 55 output/input',connection:this.match.connection,hardwareVerified:false,writeMode:'experimental-device',
      dpi:{current:dpi,...KSNAKE_DPI,axes:'xy',editableStages:stages.map((_,index)=>index+1)},activeDpiStage:{current:config.activeStage,options:stages.map((_,index)=>index+1)},
      pollingRate:{current:config.rate,options:[...this.match.pollingRates]},
      ...([1,2].includes(config.lod)?{liftOffDistance:{current:config.lod,options:[1,2],levels:{1:'low' as const,2:'high' as const}}}:{}),
      telemetry:{dpiX:dpi,dpiY:dpi,dpiStages:stages.map(value=>({x:value,y:value})),activeStage:config.activeStage,pollingRateHz:config.rate,
        ...(this.battery?{batteryPercent:this.battery.percent,charging:this.battery.charging}:{}),...(this.firmware?{firmware:this.firmware}:{})}};
    if(this.buttons){
      const actions=KSNAKE_BUTTON_ACTIONS.map(({id,label,category})=>({id,label:{...label},category}));
      const editable=ksnakeScrollIsFixed(this.buttons);
      const buttons=this.buttons.bindings.slice(0,6).map((binding,index)=>{
        const current=ksnakeActionId(binding);
        if(current.startsWith('custom-'))actions.push({id:current,label:{zh:'自定义绑定',en:'Custom binding'},category:'mouse'});
        return {id:index+1,current,options:index>0&&editable?KSNAKE_BUTTON_ACTIONS.filter(action=>ksnakeButtonEditKeepsLeftClick(this.buttons!,index+1,action.bytes)).map(action=>action.id):[]};
      });
      state.buttonActions={actions:[...new Map(actions.map(action=>[action.id,action])).values()],buttons};
      state.telemetry!.buttonAssignments=this.buttons.bindings.map((binding,index)=>({id:index+1,type:binding[0],data:binding.slice(1)}));
    }
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return structuredClone(state);
  }
  private async refresh():Promise<DeviceRuntimeState>{
    const before=await this.config();await this.details();
    const after=await this.config();
    if(ksnakeConfigurationKey(before)!==ksnakeConfigurationKey(after))throw new StaleSettings('K-snake configuration changed while reading details. Refresh before editing.');
    return this.publish(after);
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{if(!this.owned)await this.open();return this.refresh();});}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.refresh());}
  private async preflight(displayed:string|undefined):Promise<KsnakeConfig>{
    this.connected();if(!displayed||!this.snapshot||this.refreshRequired||ksnakeConfigurationKey(this.snapshot)!==displayed)throw new StaleSettings('Refresh K-snake settings before applying this edit.');
    const current=await this.config();if(ksnakeConfigurationKey(current)!==displayed)throw new StaleSettings('K-snake settings changed since they were displayed. Refresh before editing.');return current;
  }
  private async sendWrite(frame:Uint8Array<ArrayBuffer>):Promise<void>{
    this.connected();await this.bounded(()=>this.device.sendReport(0,frame));
    // No ACK bytes are interpreted as confirmation. Give flash time to settle,
    // then issue new GET requests and compare the complete known configuration.
    await this.delay();
  }
  private setConfig(operation:'dpi'|'stage'|'polling'|'lod',value:number,consent?:{confirm:true},stage?:number):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required for K-snake writes.'));
    if(operation==='dpi'?!validKsnakeDpi(value):operation==='polling'?!this.match.pollingRates.includes(value):operation==='lod'?![1,2].includes(value):!Number.isInteger(value)||value<1||value>6)return Promise.reject(new Error('Unsupported K-snake setting value.'));
    if(stage!==undefined&&(!Number.isInteger(stage)||stage<1||stage>6))return Promise.reject(new Error('Invalid K-snake DPI stage.'));
    const displayed=this.snapshot?ksnakeConfigurationKey(this.snapshot):undefined;
    return this.enqueue(async()=>{
      const current=await this.preflight(displayed),expected=structuredClone(current);
      if(operation==='dpi'){const target=stage??current.activeStage;if(target>current.stageCount)throw new StaleSettings('The selected K-snake DPI stage is not enabled.');expected.stages[target-1]=value;}
      else if(operation==='stage'){if(value>current.stageCount)throw new StaleSettings('The selected K-snake DPI stage is not enabled.');expected.activeStage=value;}
      else if(operation==='polling')expected.rate=value;
      else{if(![1,2].includes(current.lod))throw new StaleSettings('The K-snake lift-off setting is unavailable.');expected.lod=value;}
      if(ksnakeConfigurationKey(expected)===ksnakeConfigurationKey(current))return this.publish(current);
      await this.sendWrite(encodeKsnakeConfig(expected));
      const after=await this.config();if(ksnakeConfigurationKey(after)!==ksnakeConfigurationKey(expected))throw new Error('K-snake settings readback mismatch. Reconnect to read the device.');return this.publish(after);
    });
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.setConfig('dpi',value,consent);}
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.setConfig('dpi',value,consent,stage);}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.setConfig('stage',stage,consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.setConfig('polling',value,consent);}
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<DeviceRuntimeState>{return this.setConfig('lod',value,consent);}
  setButtonAction(button:number,actionId:string,consent?:{confirm:true}):Promise<DeviceRuntimeState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Explicit confirmation is required for K-snake writes.'));
    const action=KSNAKE_BUTTON_ACTIONS.find(row=>row.id===actionId);
    if(!action||!Number.isInteger(button)||button<2||button>6)return Promise.reject(new Error('K-snake button action is not editable.'));
    if(this.buttons&&!ksnakeButtonEditKeepsLeftClick(this.buttons,button,action.bytes))return Promise.reject(new Error('Keep at least one K-snake left-click binding.'));
    const shown=this.buttons?ksnakeButtonsKey(this.buttons):undefined,displayed=this.snapshot?ksnakeConfigurationKey(this.snapshot):undefined;
    return this.enqueue(async()=>{
      const config=await this.preflight(displayed);
      if(!shown||!this.buttons||ksnakeButtonsKey(this.buttons)!==shown)throw new StaleSettings('Refresh the K-snake button map before editing.');
      const current=await this.consistent('buttons',decodeKsnakeButtons,ksnakeButtonsKey);
      if(ksnakeButtonsKey(current)!==shown)throw new StaleSettings('K-snake button mappings changed. Refresh before editing.');
      const expected=structuredClone(current);expected.bindings[button-1]=[...action.bytes];
      if(ksnakeButtonsKey(current)===ksnakeButtonsKey(expected))return this.publish(config);
      await this.sendWrite(encodeKsnakeButtons(current,button,action.bytes));
      const after=await this.consistent('buttons',decodeKsnakeButtons,ksnakeButtonsKey);
      if(ksnakeButtonsKey(after)!==ksnakeButtonsKey(expected))throw new Error('K-snake button readback mismatch. Reconnect to read the device.');
      const afterConfig=await this.config();if(ksnakeConfigurationKey(afterConfig)!==ksnakeConfigurationKey(config))throw new Error('K-snake configuration changed during button mapping.');
      this.buttons=after;return this.publish(afterConfig);
    });
  }
  cancel():void{this.end(new Error('K-snake session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createKsnakeSession(device:HidDevice,options:KsnakeSessionOptions={}):MouseSession {
  const match=matchKsnakeAdapter(device),output=device as OutputDevice;
  if(!match||!['open','close','sendReport','addEventListener','removeEventListener'].every(key=>typeof output[key as keyof OutputDevice]==='function'))throw new Error('No K-snake X11 configuration interface matches this device.');
  return new Session(output,match,{...options});
}
