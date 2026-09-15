import type {HidApi,HidDevice,HidReport} from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import {groupSelectedFeatureInterfaces,hidDeviceIncludes} from './hid-feature-group';
import {HTM_COMMAND_REPORT,HTM_DATA_REPORT,readHtmActiveProfile,decodeHtmProfile,encodeHtmActiveProfileRead,encodeHtmProfileRead,sameHtmProfile,type HtmProfile} from './gwolves-htm-codec';

export const HTM_ENDPOINTS = [
  {vendorId:0x258a,productId:0x0027,model:'Legacy HTM-compatible endpoint'},
  {vendorId:0x33e4,productId:0x6101,model:'G-Wolves legacy HTM endpoint'},
  {vendorId:0x33e4,productId:0x6102,model:'G-Wolves legacy HTM endpoint'},
] as const;
const SOURCE='https://cdn.shopifycdn.net/s/files/1/0540/7981/5877/files/G-Wolves_HTM_Setup_V1.0.5_20240528.exe?v=1719320390';
type Device=HidDevice&{opened:boolean;open():Promise<void>;close():Promise<void>;sendFeatureReport(id:number,data:BufferSource):Promise<void>;receiveFeatureReport(id:number):Promise<DataView>};
const owners=new WeakMap<object,symbol>();
const endpoint=(device:HidDevice)=>device&&HTM_ENDPOINTS.find(row=>row.vendorId===device.vendorId&&row.productId===device.productId);
function bytes(report:HidReport):number {
  if(!Array.isArray(report.items)||!report.items.length||report.items.length>64)return -1;
  let bits=0;
  for(const item of report.items){
    if(!item||!Number.isInteger(item.reportSize)||!Number.isInteger(item.reportCount)||item.reportSize<1||item.reportSize>32||item.reportCount<1||item.reportCount>4096)return -1;
    bits+=item.reportSize*item.reportCount;
  }
  return bits%8?-1:bits/8;
}
export function matchHtmAdapter(device:HidDevice):RuntimeAdapterMatch|null {
  const row=endpoint(device);
  if(!row||!Array.isArray(device.collections)||!device.collections.length||device.collections.length>32)return null;
  const queue=device.collections.map(node=>({node,depth:0}));let count=0,command=0,data=0;
  while(queue.length){
    const {node,depth}=queue.shift()!;
    if(++count>64||depth>8||!node||!Array.isArray(node.children)||!Array.isArray(node.featureReports))return null;
    let controls=0;
    for(const report of node.featureReports){
      if(report?.reportId!==HTM_COMMAND_REPORT&&report?.reportId!==HTM_DATA_REPORT)continue;
      if(++controls>1)return null;
      if(depth!==0||node.usagePage!==0xff00||node.usage!==1||bytes(report)!==(report.reportId===HTM_COMMAND_REPORT?5:519))return null;
      if(report.reportId===HTM_COMMAND_REPORT)command++;else data++;
    }
    queue.push(...node.children.map(child=>({node:child,depth:depth+1})));
  }
  if(command!==1||data!==1)return null;
  return {adapterId:'gwolves-htm-readback',...row,connection:'wired',discovery:'protocol-handshake',hardwareVerified:false,writeMode:'read-only',evidence:[SOURCE]};
}
export function groupHtmChooserSelection(devices:readonly HidDevice[]):HidDevice|null {
  if(devices.length<2||!endpoint(devices[0])||devices.some(device=>device.vendorId!==devices[0].vendorId||device.productId!==devices[0].productId||!Array.isArray(device.collections)))return null;
  const carrying=(id:number)=>devices.filter(device=>device.collections.some(collection=>collection?.featureReports?.some(report=>report?.reportId===id)));
  const command=carrying(HTM_COMMAND_REPORT),data=carrying(HTM_DATA_REPORT);
  if(command.length!==1||data.length!==1||command[0]===data[0])return null;
  const group=groupSelectedFeatureInterfaces(devices,new Map([[HTM_COMMAND_REPORT,command[0]],[HTM_DATA_REPORT,data[0]]]));
  return matchHtmAdapter(group)?group:null;
}

class Session extends EventTarget implements MouseSession {
  private token=Symbol('htm-readback');private owned=false;private opening?:Promise<void>;private closer?:()=>Promise<void>;
  private failure?:Error;private aborter=new AbortController();private tail:Promise<unknown>=Promise.resolve();
  private timeout:number;private hid?:HidApi;
  constructor(private device:Device,private match:RuntimeAdapterMatch,private options:MouseSessionOptions){
    super();this.timeout=options.timeoutMs??1800;
    if(!Number.isInteger(this.timeout)||this.timeout<20||this.timeout>10000)throw new Error('Invalid HTM timeout.');
    this.hid=options.hidApi??(typeof navigator==='undefined'?undefined:(navigator as Navigator&{hid?:HidApi}).hid);
    this.hid?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug=(event:Event)=>{if(hidDeviceIncludes(this.device,(event as Event&{device:HidDevice}).device))this.end(new Error('HTM configuration interface disconnected.'));};
  private check():void {
    if(this.failure)throw this.failure;
    if(this.options.confirmRead!==true)throw new Error('Explicit confirmation is required for experimental HTM reads.');
    const match=matchHtmAdapter(this.device);
    if(!match||match.vendorId!==this.match.vendorId||match.productId!==this.match.productId)throw new Error('HTM identity or descriptor changed.');
    if(this.owned&&owners.get(this.device)!==this.token)throw new Error('HTM session ownership changed.');
  }
  private close():Promise<void> {
    this.closer??=createHidCloser({device:this.device,ownsDevice:()=>this.owned&&owners.get(this.device)===this.token,opening:()=>this.opening,
      release:()=>{if(owners.get(this.device)===this.token)owners.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'HTM'});
    return this.closer();
  }
  private end(error:Error):void {
    if(this.failure)return;this.failure=error;this.aborter.abort();this.hid?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:error}));void this.close().catch(()=>undefined);
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
    try{
      const value=await Promise.race([Promise.resolve().then(()=>{this.check();return operation();}),new Promise<never>((_,reject)=>{
        abort=()=>reject(this.failure??new Error('HTM read cancelled.'));this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer=setTimeout(()=>{const error=new Error('HTM read timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);this.check();return value;
    }finally{clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private delay():Promise<void> {
    this.check();return new Promise((resolve,reject)=>{
      const abort=()=>{clearTimeout(timer);reject(this.failure??new Error('HTM read cancelled.'));};
      const timer=setTimeout(()=>{this.aborter.signal.removeEventListener('abort',abort);resolve();},20);
      this.aborter.signal.addEventListener('abort',abort,{once:true});
    });
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task=this.tail.then(async()=>{try{this.check();return await operation();}catch(error){const cause=error instanceof Error?error:new Error(String(error));this.end(cause);throw cause;}});
    this.tail=task.catch(()=>undefined);return task;
  }
  private async query(command:Uint8Array<ArrayBuffer>,reportId:number):Promise<DataView> {
    this.check();if(!this.owned||!this.device.opened)throw new Error('Connect HTM before reading settings.');
    await this.io(()=>this.device.sendFeatureReport(HTM_COMMAND_REPORT,command));await this.delay();
    const result=await this.io(()=>this.device.receiveFeatureReport(reportId));await this.delay();return result;
  }
  private async sample():Promise<{activeProfile:number|null;record?:HtmProfile;issue?:{feature:'profile';message:string}}> {
    const reading=readHtmActiveProfile(await this.query(encodeHtmActiveProfileRead(),HTM_COMMAND_REPORT));
    // Without a profile number there is no stored profile to ask for, so none is requested.
    const record=reading.profile===null?undefined:decodeHtmProfile(await this.query(encodeHtmProfileRead(reading.profile),HTM_DATA_REPORT));
    if(readHtmActiveProfile(await this.query(encodeHtmActiveProfileRead(),HTM_COMMAND_REPORT)).profile!==reading.profile)throw new Error('HTM active profile changed during the read. Reconnect to refresh.');
    return {activeProfile:reading.profile,...(record?{record}:{}),...(reading.issue?{issue:reading.issue}:{})};
  }
  private async readState():Promise<DeviceRuntimeState> {
    const first=await this.sample(),last=await this.sample();
    if(first.activeProfile!==last.activeProfile||(first.record?!last.record||!sameHtmProfile(first.record,last.record):!!last.record))throw new Error('HTM configuration changed during the read. Reconnect to refresh.');
    this.check();const {activeProfile,record}=last;
    const state:DeviceRuntimeState={adapterId:this.match.adapterId,model:this.match.model,connection:'wired',protocolVersion:'HTM MsFw4 / readback only',
      settingsTarget:activeProfile===null?'htm:active-profile:unreadable':`htm:active-profile:${activeProfile}`,
      hardwareVerified:false,writeMode:'read-only',telemetry:activeProfile===null?{}:{activeProfile},
      featureIssues:[...(record?record.issues:[]),...(last.issue?[{...last.issue,kind:'limitation' as const,label:{zh:'当前 profile 暂不可读',en:'Active profile unreadable'}}]:[]),
      {feature:'profile',kind:'limitation',label:{zh:'仅提供配置读取；写入目标关联尚未验证。',en:'Readback only; write-target association remains unverified.'},message:'HTM settings writes, buttons and macros are not implemented.'}]};
    if(record?.pollingRate!==undefined)state.telemetry!.pollingRateHz=record.pollingRate;
    if(record?.dpi){
      const {stages,activeStage}=record.dpi,current=stages[activeStage-1];
      state.telemetry!.activeStage=activeStage;state.telemetry!.dpiX=current.x;
      if(current.y!==undefined){state.telemetry!.dpiY=current.y;state.telemetry!.dpiStages=stages.map(stage=>({x:stage.x,y:stage.y!}));}
    }
    this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));return state;
  }
  connect():Promise<DeviceRuntimeState>{return this.enqueue(async()=>{
    if(!this.owned){
      if(this.device.opened||owners.has(this.device))throw new Error('HTM configuration interfaces are already open or opening.');
      owners.set(this.device,this.token);this.owned=true;await this.io(()=>{this.opening=this.device.open();return this.opening;});
    }
    return this.readState();
  });}
  read():Promise<DeviceRuntimeState>{return this.enqueue(()=>this.readState());}
  setDpi():Promise<never>{return Promise.reject(new Error('HTM DPI writes are not implemented; this adapter is read-only.'));}
  setPollingRate():Promise<never>{return Promise.reject(new Error('HTM polling writes are not implemented; this adapter is read-only.'));}
  cancel():void{this.end(new Error('HTM session cancelled.'));}
  async disconnect():Promise<void>{this.cancel();await this.close();}
}
export function createHtmSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession {
  const match=matchHtmAdapter(device),feature=device as Device;
  if(!match||!['open','close','sendFeatureReport','receiveFeatureReport'].every(key=>typeof feature[key as keyof Device]==='function'))throw new Error('No reviewed HTM readback interface matches this device.');
  return new Session(feature,match,{...options});
}
