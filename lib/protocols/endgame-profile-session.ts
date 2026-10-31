import { matchEndgameProfileAdapter } from './endgame-profile-match';
export { matchEndgameProfileAdapter } from './endgame-profile-match';
import type { HidApi, HidDevice } from '../hid';
import type {DeviceRuntimeState,MouseSession,MouseSessionOptions,RuntimeAdapterMatch} from './runtime';
import type {DeviceKeyboardBinding} from './settings-types';
import {createHidCloser} from './hid-close';
import {canApplyHardwareCommand} from './hardware-commands';
import { endgameProfileCandidate, type EndgameProfileCandidate } from './endgame-profile-candidates';
import {ENDGAME_PROFILE_PAGE_SIZES,ENDGAME_PROFILE_READ_ORDER,EndgameProfileResponseError,changeEndgameProfileLinkedTable,changeEndgameProfile,decodeEndgameProfileFeature,decodeEndgameProfilePages,encodeEndgameProfileCommand,encodeEndgameProfileHandshake,encodeEndgameProfileQuery,encodeEndgameProfileSave,sameEndgameProfilePages,type EndgameProfileChange,type EndgameProfilePage,type EndgameProfilePages,type EndgameProfileSnapshot} from './endgame-profile-codec';
import {endgameProfileAction,endgameProfileState} from './endgame-profile-state';

interface FeatureDevice extends HidDevice {
  opened:boolean;
  open():Promise<void>;
  close():Promise<void>;
  sendFeatureReport(id:number,data:BufferSource):Promise<void>;
  receiveFeatureReport(id:number):Promise<DataView>;
}
const owners = new WeakMap<HidDevice,object>();
const errorOf = (error:unknown) => error instanceof Error ? error : new Error(String(error));

class Session extends EventTarget implements MouseSession {
  private readonly token = {};
  private readonly aborter = new AbortController();
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private readonly candidate:EndgameProfileCandidate;
  private queue:Promise<unknown> = Promise.resolve();
  private opening?:Promise<void>;
  private owned = false;
  private failure?:Error;
  private closer?:()=>Promise<void>;
  private snapshot?:EndgameProfileSnapshot;
  private state?:DeviceRuntimeState;
  private firmware?:string;
  private firmwareIssue?:string;

  constructor(private readonly device:FeatureDevice,private readonly match:RuntimeAdapterMatch,private readonly options:MouseSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Endgame profile timeout.');
    this.candidate = endgameProfileCandidate(match.productId)!;
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect',this.onUnplug);
  }
  private onUnplug = (event:Event):void => {
    if ((event as Event & {device:HidDevice}).device === this.device) this.end(new Error('Endgame device disconnected.'));
  };
  private checkOpen():void {
    this.check();
    if(!this.device.opened)throw new Error('Endgame profile device closed before publication.');
  }
  private check():void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for Endgame profile reads.');
    if (this.device.productId !== this.match.productId || !matchEndgameProfileAdapter(this.device)) throw new Error('Endgame identity or descriptor changed.');
    if (this.owned && owners.get(this.device) !== this.token) throw new Error('Endgame session ownership changed.');
  }
  private end(error:Error):void {
    if (this.failure) return;
    this.failure = error; this.snapshot = undefined; this.state = undefined;
    this.aborter.abort(); this.hidApi?.removeEventListener('disconnect',this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect',{detail:{reason:error.message,error}}));
    void this.close().catch(() => undefined);
  }
  private close():Promise<void> {
    this.closer ??= createHidCloser({device:this.device,ownsDevice:() => this.owned && owners.get(this.device) === this.token,opening:() => this.opening,
      release:() => {if (owners.get(this.device) === this.token) owners.delete(this.device); this.owned = false;},timeoutMs:this.timeout,label:'Endgame profile'});
    return this.closer();
  }
  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const result = this.queue.then(async () => {
      try {this.check(); return await operation();}
      catch (error) {this.end(errorOf(error)); throw error;}
    });
    this.queue = result.catch(() => undefined);
    return result;
  }
  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();
    let timer:ReturnType<typeof setTimeout> | undefined;
    let abort:()=>void = () => undefined;
    try {
      const value = await Promise.race([Promise.resolve().then(() => {this.check(); return operation();}),new Promise<never>((_,reject) => {
        abort = () => reject(this.failure ?? new Error('Endgame session cancelled.'));
        this.aborter.signal.addEventListener('abort',abort,{once:true});
        timer = setTimeout(() => {const error = new Error('Endgame communication timed out. Reconnect before retrying.');this.end(error);reject(error);},this.timeout);
      })]);
      this.check(); return value;
    } finally {clearTimeout(timer);this.aborter.signal.removeEventListener('abort',abort);}
  }
  private async exchange(packet:Uint8Array<ArrayBuffer>,accept:(reply:ReturnType<typeof decodeEndgameProfileFeature>)=>boolean):Promise<Uint8Array> {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the Endgame device first.');
    await this.io(() => this.device.sendFeatureReport(0,packet));
    for (let attempt = 0; attempt < 10; attempt++) {
      const reply = decodeEndgameProfileFeature(await this.io(() => this.device.receiveFeatureReport(0)));
      if (reply.status !== 0 && accept(reply)) return reply.data;
    }
    throw new EndgameProfileResponseError('Endgame did not return a matching completed response.');
  }
  private async page(page:EndgameProfilePage,profile:number):Promise<Uint8Array> {
    const data = await this.exchange(encodeEndgameProfileQuery(page,profile),reply => {
      const bytes = reply.data;
      if (bytes[0] !== page || bytes[1] !== profile) return false;
      if (reply.status === 20 && bytes[3] === 0) return false;
      if (bytes[3] < 1 || bytes[3] > 5 || bytes[1] >= bytes[3] || bytes[2] >= bytes[3]) throw new Error('Invalid Endgame profile response metadata.');
      return true;
    });
    return data.slice(0,ENDGAME_PROFILE_PAGE_SIZES[page]);
  }
  private async readSnapshot():Promise<EndgameProfileSnapshot> {
    let base = await this.page(0,0);
    if (base[2] !== 0) base = await this.page(0,base[2]);
    if (base[1] !== base[2]) throw new Error('Endgame active profile changed during the read.');
    const pages = {0:base} as EndgameProfilePages;
    for (const page of ENDGAME_PROFILE_READ_ORDER) if (page !== 0) pages[page] = await this.page(page,base[1]);
    return decodeEndgameProfilePages(pages,this.candidate);
  }
  private async stableSnapshot():Promise<EndgameProfileSnapshot> {
    const before = await this.readSnapshot(),after = await this.readSnapshot();
    if (!sameEndgameProfilePages(before.pages,after.pages)) throw new Error('Endgame profile changed during the read. Refresh before editing.');
    return after;
  }
  private publish(snapshot:EndgameProfileSnapshot):DeviceRuntimeState {
    this.check();
    const state = endgameProfileState(snapshot,this.candidate,this.firmware);
    if (this.firmwareIssue) state.featureIssues = [...(state.featureIssues ?? []),{feature:'profile',message:this.firmwareIssue}];
    this.snapshot = structuredClone(snapshot);this.state = structuredClone(state);
    this.checkOpen();this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(state)}));this.checkOpen();
    return structuredClone(state);
  }
  connect():Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.snapshot) {
        if (owners.has(this.device) || this.device.opened) throw new Error('Endgame device is already open or opening in another session.');
        owners.set(this.device,this.token);this.owned = true;
        await this.io(() => {this.opening = this.device.open();return this.opening;});
        await this.exchange(encodeEndgameProfileHandshake(),() => true);
        try {
          const firmware = await this.exchange(encodeEndgameProfileCommand(17),reply => reply.status === 21);
          this.firmware = Array.from(firmware.slice(0,3)).join('.');
        } catch (error) {
          if (!(error instanceof EndgameProfileResponseError)) throw error;
          this.firmwareIssue = `Firmware metadata unavailable: ${error.message}`;
        }
      }
      return this.publish(await this.stableSnapshot());
    });
  }
  read():Promise<DeviceRuntimeState> {return this.enqueue(async () => this.publish(await this.stableSnapshot()));}

  private change(change:EndgameProfileChange,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Endgame writes.'));
    if (!this.snapshot) return Promise.reject(this.failure ?? new Error('Read the Endgame profile before writing.'));
    const displayed = structuredClone(this.snapshot),request = structuredClone(change);
    try {changeEndgameProfile(displayed,this.candidate,request);} catch (error) {return Promise.reject(error);}
    return this.enqueue(async () => {
      if (!this.snapshot || !sameEndgameProfilePages(displayed.pages,this.snapshot.pages)) throw new Error('Endgame profile changed since this edit was requested. Refresh before editing.');
      const before = await this.stableSnapshot();
      if (!sameEndgameProfilePages(before.pages,displayed.pages)) throw new Error('Endgame profile changed since it was displayed. Refresh before editing.');
      const expected = changeEndgameProfile(before,this.candidate,request);
      if (sameEndgameProfilePages(before.pages,expected)) return this.publish(before);
      try {
        for (const packet of encodeEndgameProfileSave(expected)) await this.exchange(packet,() => true);
        const after = await this.stableSnapshot();
        if (!sameEndgameProfilePages(after.pages,expected)) throw new Error('Endgame full-profile readback mismatch.');
        return this.publish(after);
      } catch (error) {throw new Error(`Endgame write may have partially applied. Reconnect to read the device. ${errorOf(error).message}`);}
    });
  }
  setDpi(value:number,consent:{confirm:true}):Promise<DeviceRuntimeState> {
    if (!this.state?.dpi || !this.snapshot) return Promise.reject(new Error('The active Endgame DPI is not editable.'));
    return this.change({kind:'dpi',stage:this.snapshot.activeStage+1,value},consent);
  }
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    // Capture private display state before consent or any table accessor can reenter.
    const displayed=this.snapshot?structuredClone(this.snapshot):undefined;
    let expected:EndgameProfilePages;
    try{
      if(consent?.confirm!==true)throw new Error('Explicit confirmation is required for Endgame table writes.');
      if(!displayed)throw this.failure??new Error('Read the Endgame profile before writing its table.');
      expected=changeEndgameProfileLinkedTable(displayed,this.candidate,stages);
    }catch(error){return Promise.reject(error);}
    return this.enqueue(async()=>{
      if(!this.snapshot||!sameEndgameProfilePages(displayed.pages,this.snapshot.pages))throw new Error('Endgame profile changed since this table edit was requested. Refresh before editing.');
      const before=await this.stableSnapshot();
      if(!sameEndgameProfilePages(before.pages,displayed.pages))throw new Error('Endgame profile changed since this table was displayed. Refresh before editing.');
      if(sameEndgameProfilePages(before.pages,expected))return this.publish(before);
      try{
        for(const packet of encodeEndgameProfileSave(expected))await this.exchange(packet,()=>true);
        const after=await this.stableSnapshot();
        if(!sameEndgameProfilePages(after.pages,expected))throw new Error('Endgame full-profile table readback mismatch.');
        return this.publish(after);
      }catch(error){throw new Error(`Endgame table write may have partially applied. Reconnect to read the device. ${errorOf(error).message}`);}
    });
  }
  setDpiStage(stage:number,value:number,consent:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'dpi',stage,value},consent);}
  setPollingRate(value:number,consent:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'rate',value},consent);}
  setLiftOffDistance(value:number,consent:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'lod',value},consent);}
  setActiveDpiStage(stage:number,consent:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'stage',stage},consent);}
  setAngleSnapping(enabled:boolean,consent:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'flag',mask:8,enabled},consent);}
  setDpiColor(stage:number,color:{r:number;g:number;b:number},consent:{confirm:true}):Promise<DeviceRuntimeState> {return this.change({kind:'color',stage,r:color?.r,g:color?.g,b:color?.b},consent);}
  setButtonAction(button:number,actionId:string,consent:{confirm:true}):Promise<DeviceRuntimeState> {
    const action = endgameProfileAction(actionId);
    if (action === undefined || action === 7) return Promise.reject(new Error('Select a supported Endgame action or an explicit keyboard binding.'));
    return this.change({kind:'button',button,action},consent);
  }
  setKeyboardBinding(button:number,binding:DeviceKeyboardBinding,consent:{confirm:true}):Promise<DeviceRuntimeState> {
    return this.change({kind:'button',button,action:7,usage:binding?.usage,modifiers:binding?.modifiers},consent);
  }
  setSettingGroup(id:string,values:Record<string,number>,consent:{confirm:true}):Promise<DeviceRuntimeState> {
    if (!canApplyHardwareCommand(this.state ?? null,{kind:'settingGroup',groupId:id,values})) return Promise.reject(new Error('Invalid or unavailable Endgame setting group.'));
    const stage = /^endgame-stage-([1-4])-(axes|mode)$/.exec(id);
    if (stage) return this.change(stage[2] === 'axes' ? {kind:'axes',stage:Number(stage[1]),x:values.x,y:values.y} : {kind:'stageMode',stage:Number(stage[1]),enabled:values.enabled === 1,independent:values.independent === 1},consent);
    const masks:Record<string,32|64|32768> = {'endgame-motion-smooth':32,'endgame-ripple':64,'endgame-slam':32768};
    if (Object.hasOwn(masks,id)) return this.change({kind:'flag',mask:masks[id],enabled:values.enabled === 1},consent);
    if (id === 'endgame-rgb') return this.change({kind:'lighting',enabled:values.enabled === 1,mode:values.mode,r:values.r,g:values.g,b:values.b,brightness:values.brightness,speed:values.speed},consent);
    return Promise.reject(new Error('Unknown Endgame setting group.'));
  }
  cancel():void {this.end(new Error('Endgame session cancelled.'));}
  async disconnect():Promise<void> {this.cancel();await this.close();}
}

export function createEndgameProfileSession(device:HidDevice,options:MouseSessionOptions = {}):MouseSession {
  const match = matchEndgameProfileAdapter(device),feature = device as FeatureDevice;
  if (!match || !['open','close','sendFeatureReport','receiveFeatureReport'].every(key => typeof feature[key as keyof FeatureDevice] === 'function')) throw new Error('No reviewed Endgame profile adapter matches this device.');
  return new Session(feature,match,{...options});
}
