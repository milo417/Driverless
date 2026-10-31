import { type KooneAdapterMatch, matchKooneAdapter } from './koone-match';
export { matchKooneAdapter } from './koone-match';
import { emitWritePhase } from './write-progress';
import { createHidCloser } from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions } from './runtime';

import { decodeCompxReply, decodeCompxFirmware, decodeCompxProfile, decodeCompxDpiStages, decodeCompxActiveStage, decodeCompxPolling, decodeCompxBattery, encodeCompxRead, type CompxQuery } from './compx-codec';
import type { DeviceKeyboardBinding, DeviceMacroBinding, DeviceMacroEvent } from './settings-types';
import { KOONE_BUTTON_ACTIONS, KOONE_KEYBOARD_MODIFIERS, KOONE_KEYBOARD_USAGES, encodeKooneButtonAction, encodeKooneKeyboardBinding, kooneButtonActionId, kooneKeyboardBinding, kooneDpiLock, encodeKooneDpiLock } from './koone-button-codec';

import { KOONE_MACRO_MAX_BYTES, KOONE_MACRO_MAX_EVENTS, KOONE_MACRO_MODIFIERS, encodeKooneMacroEvents, decodeKooneMacroEvents, encodeKooneMacroOperation, encodeKooneMacroBinding, kooneMacroBinding, validKooneMacroBinding } from './koone-macro-codec';
// Original SET01 clamps the saved count to five but iterates the supplied
// count. A sixth pair overlaps polling/motion/angle/ripple storage.
const KOONE_MAX_DPI_STAGES = 5;
const RATES:Record<number, number> = {125:8, 250:4, 500:2, 1000:1, 2000:32, 4000:64, 8000:128};
const SETTING_READS = {
  debounce:{page:0,command:0x88,length:2},liftOffDistance:{page:1,command:0x88,length:2},
  motionSync:{page:1,command:0x89,length:2},angleSnapping:{page:1,command:0x84,length:2},
  angleTuning:{page:1,command:0x94,length:2},sleepTimeout:{page:0,command:0x87,length:3},
} as const;
type Setting = keyof typeof SETTING_READS;
type KooneRgb = {r:number;g:number;b:number};
type KooneOptionalRead = {status:number;declaredLength:number;payload:number[]};
type KooneBasicSettings = {
  dpiColors:KooneOptionalRead;
  rippleControl:KooneOptionalRead;
  competitiveMode:KooneOptionalRead;
  wheelScroll:KooneOptionalRead;
  hyperMode:KooneOptionalRead;
  dpiAxes:KooneOptionalRead;
};
type KooneAssignment = {id:number;type:number;data:number[]};
type KooneMacroSnapshot = {slots:{id:number;read:KooneOptionalRead;size?:number;data?:number[];unavailable?:KooneOptionalRead}[];bindings:{profile:number;id:number;read:KooneOptionalRead;assignment?:KooneAssignment}[]};
type KooneState = DeviceRuntimeState & {
  telemetry?:NonNullable<DeviceRuntimeState['telemetry']> & {kooneSensorModel?:number;kooneSettings?:KooneBasicSettings;koonePerformanceReads?:Partial<Record<Setting,KooneOptionalRead>>;kooneReceiverReads?:{performance:Partial<Record<Setting,KooneOptionalRead>>;buttons:KooneOptionalRead[]};kooneMacroStore?:KooneMacroSnapshot};
};
const owners = new WeakSet<object>();
interface Device extends HidDevice {
  opened:boolean; open():Promise<void>; close():Promise<void>;
  sendFeatureReport(id:number, data:BufferSource):Promise<void>;
  receiveFeatureReport(id:number):Promise<DataView>;
}

/**
 * Trailing bytes of the six-byte firmware reply. Bytes 0-3 are the version
 * (decodeCompxFirmware renders them as 1.7.1.14); these two are constant
 * across both the wired and the receiver captures, so they identify the
 * model. Writes are gated on them, never on the version bytes.
 */
const KOONE_MODEL_ID = [0, 106] as const;

export function encodeKooneDpiTable(stages:{x:number; y:number}[]):Uint8Array<ArrayBuffer> {
  if (stages.length < 1 || stages.length > KOONE_MAX_DPI_STAGES) throw new Error('Invalid KO-ONE DPI table.');
  const frame = new Uint8Array(64);
  frame.set([0, 0, 2, 26, 1, 1, 1, stages.length]);
  const view = new DataView(frame.buffer);
  stages.forEach((stage, i) => {
    for (const value of [stage.x, stage.y]) if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error('Invalid KO-ONE DPI value.');
    view.setUint16(8+i*4, stage.x); view.setUint16(10+i*4, stage.y);
  });
  return frame;
}

function sameSettings(a:DeviceRuntimeState, b:DeviceRuntimeState):boolean {
  const pick = (s:DeviceRuntimeState) => { const t=s.telemetry!; return [t.firmware,(s as KooneState).telemetry?.kooneSensorModel,t.activeProfile,t.activeStage,t.dpiStages,t.pollingRateHz,s.liftOffDistance?.current,s.debounce?.current,s.motionSync?.current,s.angleSnapping?.current,s.angleTuning?.current,t.sleepTimeoutSeconds,t.buttonAssignments,(s as KooneState).telemetry?.kooneSettings,(s as KooneState).telemetry?.kooneReceiverReads,(s as KooneState).telemetry?.koonePerformanceReads,(s as KooneState).telemetry?.kooneMacroStore]; };
  return JSON.stringify(pick(a)) === JSON.stringify(pick(b));
}

function kooneSettings(state:DeviceRuntimeState):KooneBasicSettings | undefined {
  return (state as KooneState).telemetry?.kooneSettings;
}

function enabledStockFlag(state:DeviceRuntimeState,kind:'hyperMode'|'dpiAxes'):boolean {
  const raw=kooneSettings(state)?.[kind];
  return raw?.status===0xa1&&raw.payload.length===2&&raw.payload[0]===1&&raw.payload[1]===1;
}

function safeDpiStageCount(state:DeviceRuntimeState):boolean {
  const count=state.telemetry?.dpiStages?.length;
  return count!==undefined&&count>=1&&count<=KOONE_MAX_DPI_STAGES;
}

function validRgb(color:KooneRgb):boolean {
  return !!color && [color.r,color.g,color.b].every(value=>Number.isInteger(value)&&value>=0&&value<=255);
}

class KooneSession extends EventTarget implements MouseSession {
  private closer?:()=>Promise<void>;
  private state?:DeviceRuntimeState;
  private tail:Promise<unknown> = Promise.resolve();
  private failure?:Error;
  private aborter = new AbortController();
  private owned = false;
  private opening?:Promise<void>;

  private hid?:HidApi;
  private timeout:number;
  constructor(private device:Device, private match:KooneAdapterMatch, private options:MouseSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid KO-ONE timeout.');
    this.hid = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?:HidApi}).hid);
    this.hid?.addEventListener('disconnect', this.unplugged);
  }
  private unplugged = (event:Event) => { if ((event as Event & {device:HidDevice}).device === this.device) this.stop(new Error('KO-ONE USB device disconnected.')); };
  private check() {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Confirm the KO-ONE connection before reading.');
    const current = matchKooneAdapter(this.device);
    if (!current || current.vendorId !== this.match.vendorId || current.productId !== this.match.productId || current.connection !== this.match.connection || current.target !== this.match.target) throw new Error('KO-ONE interface or connection identity changed.');
  }
  private close():Promise<void> {
    this.closer ??= createHidCloser({
      device:this.device, ownsDevice:() => this.owned && owners.has(this.device),
      opening:() => this.opening,
      release:() => { owners.delete(this.device); this.owned = false; },
      timeoutMs:this.timeout, label:'KO-ONE',
    });
    return this.closer();
  }

  private stop(error:Error) {
    if (this.failure) return;
    this.failure = error; this.state = undefined; this.aborter.abort();
    this.hid?.removeEventListener('disconnect', this.unplugged);
    this.dispatchEvent(new CustomEvent('disconnect', {detail:error}));
    void this.close().catch(() => undefined);
  }
  private async io<T>(fn:()=>Promise<T>):Promise<T> {
    this.check();
    let timer:ReturnType<typeof setTimeout> | undefined;
    let abort = () => {};
    try {
      return await Promise.race([Promise.resolve().then(() => { this.check(); return fn(); }), new Promise<never>((_, reject) => {
        abort = () => reject(this.failure ?? new Error('KO-ONE session cancelled.'));
        this.aborter.signal.addEventListener('abort', abort, {once:true});
        timer = setTimeout(() => { const error = new Error('KO-ONE communication timed out. Reconnect and read again.'); this.stop(error); reject(error); }, this.timeout);
      })]);
    } finally { clearTimeout(timer); this.aborter.signal.removeEventListener('abort', abort); }
  }
  private async pause(ms:number) {
    this.check();
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(this.failure ?? new Error('KO-ONE session cancelled.')); };
      const timer = setTimeout(() => { this.aborter.signal.removeEventListener('abort', abort); resolve(); }, ms);
      this.aborter.signal.addEventListener('abort', abort, {once:true});
    });
    this.check();
  }
  private enqueue<T>(fn:()=>Promise<T>):Promise<T> {
    const task = this.tail.then(async () => { try { this.check(); return await fn(); } catch (error) { this.stop(error instanceof Error ? error : new Error(String(error))); throw error; } });
    this.tail = task.catch(() => undefined); return task;
  }
  private async query(operation:CompxQuery['operation'], profile?:number):Promise<Uint8Array> {
    const query:CompxQuery = {target:this.match.target, dialect:'koone-r11', operation, ...(profile === undefined ? {} : {profile})};
    await this.io(() => this.device.sendFeatureReport(0, encodeCompxRead(query)));
    await this.pause(['firmware','battery','dpi-stages'].includes(operation) ? 100 : 20);
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = decodeCompxReply(await this.io(() => this.device.receiveFeatureReport(0)), query);
      if (response.status === 'ready') { if (['dpi-stage','dpi-stages'].includes(operation)) await this.pause(20); return response.payload; }
      if (attempt < 7) await this.pause(20);
    }
    throw new Error('KO-ONE did not return a ready response.');
  }
  private async readSetting(kind:Setting):Promise<KooneOptionalRead> {
    // Closed operation list from the selected official sv driver. Each layout
    // has independent wired read/write/restoration evidence in research/artifacts.
    const {page,command,length}=SETTING_READS[kind];
    const frame = new Uint8Array(64); frame.set([0,0,this.match.target,length,page,command,1]);
    await this.io(() => this.device.sendFeatureReport(0,frame));
    await this.pause(20);
    for(let attempt=0;attempt<8;attempt++) {
      const view = await this.io(() => this.device.receiveFeatureReport(0));
      if(view.byteLength!==64) throw new Error('Invalid KO-ONE performance response size.');
      const bytes = new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
      if(bytes[1]!==0||bytes[2]!==this.match.target||bytes[3]!==length||bytes[4]!==page||bytes[5]!==command||bytes[6]!==1) throw new Error('KO-ONE performance response did not match the request.');
      // Keep transport validation strict; interpret unfamiliar values in the
      // same non-throwing path used by the receiver below.
      if(bytes[0]===0xa1)return {status:bytes[0],declaredLength:length,payload:[...bytes.slice(6,6+length)]};
      if(bytes[0]!==0xa0) throw new Error('KO-ONE performance response status is unsupported.');
      if(attempt<7) await this.pause(20);
    }
    throw new Error('KO-ONE performance read timed out.');
  }
  private async readOptional(page:0|1|2,command:number,length:number,settleMs:number):Promise<KooneOptionalRead> {
    const frame=new Uint8Array(64);frame.set([0,0,this.match.target,length,page,command,1]);
    await this.io(()=>this.device.sendFeatureReport(0,frame));await this.pause(settleMs);
    let latest:KooneOptionalRead={status:0,declaredLength:length,payload:[]};
    for(let attempt=0;attempt<8;attempt++) {
      const view=await this.io(()=>this.device.receiveFeatureReport(0));
      if(view.byteLength!==64)throw new Error('Invalid KO-ONE optional-setting response size.');
      const bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
      if(bytes[1]!==0||bytes[2]!==this.match.target||bytes[4]!==page||bytes[5]!==command)throw new Error('KO-ONE optional-setting response did not match the request.');
      latest={status:bytes[0],declaredLength:bytes[3],payload:[...bytes.slice(6,6+Math.min(bytes[3],58))]};
      if(bytes[0]===0xa1) {
        if(bytes[3]!==length||bytes[6]!==1)throw new Error('KO-ONE optional-setting response has an invalid length or profile.');
        return latest;
      }
      // A2/A3 are the vendor's unsupported/unserviced replies. Keep the raw
      // record and omit only this capability so older firmware retains its
      // already verified DPI and polling support.
      if(bytes[0]!==0xa0)return latest;
      if(attempt<7)await this.pause(20);
    }
    return latest;
  }
  private async readButton(id:number,profile=1,optional=false,records?:KooneOptionalRead[]):Promise<KooneAssignment|undefined> {
    const frame=new Uint8Array(64);frame.set([0,0,this.match.target,15,3,0x80,profile,id,0,0xff,10]);
    await this.io(()=>this.device.sendFeatureReport(0,frame));await this.pause(20);
    let raw:KooneOptionalRead={status:0,declaredLength:15,payload:[]};
    for(let attempt=0;attempt<8;attempt++) {
      const view=await this.io(()=>this.device.receiveFeatureReport(0));
      if(view.byteLength!==64)throw new Error('Invalid KO-ONE button response size.');
      const bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
      if(bytes[1]!==0||bytes[2]!==this.match.target||bytes[4]!==3||bytes[5]!==0x80)throw new Error('KO-ONE button response did not match the request.');
      raw={status:bytes[0],declaredLength:bytes[3],payload:[...bytes.slice(6,6+Math.min(bytes[3],58))]};
      if(bytes[0]===0xa1) {
        if(bytes[3]!==15||bytes[6]!==profile||bytes[7]!==id||bytes[8]!==0){if(optional){records?.push(raw);return undefined;}throw new Error('KO-ONE button response did not match the request.');}
        const length=bytes[10];
        if(length>10||!bytes.slice(11+length).every(value=>value===0))throw new Error('Invalid KO-ONE button action layout.');
        records?.push(raw);return {id,type:bytes[9],data:[...bytes.slice(11,11+length)]};
      }
      if(bytes[0]!==0xa0) {
        if(optional){records?.push(raw);return undefined;}
        throw new Error('Unsupported KO-ONE button response status.');
      }
      if(attempt<7)await this.pause(20);
    }
    if(optional){records?.push(raw);return undefined;}
    throw new Error('KO-ONE button read timed out.');
  }
  private async readMacroOperation(operation:{operation:'size';slot:number}|{operation:'read';slot:number;offset:number;count:number}):Promise<KooneOptionalRead> {
    const frame=encodeKooneMacroOperation(operation);
    await this.io(()=>this.device.sendFeatureReport(0,frame));await this.pause(operation.operation==='size'?50:30);
    let raw:KooneOptionalRead={status:0,declaredLength:frame[3],payload:[]};
    for(let attempt=0;attempt<8;attempt++) {
      const view=await this.io(()=>this.device.receiveFeatureReport(0));
      if(view.byteLength!==64)throw new Error('Invalid KO-ONE macro response size.');
      const bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength);
      // A reply whose header does not match the request is not our answer: it is a
      // frame left in the stream by an earlier operation. Drain it and keep waiting
      // within the same bounded loop, exactly as the 0xa0 pending case does. Raising
      // here aborted the whole snapshot, and because snapshot() also runs as the
      // post-write readback, a write that had already landed was reported to the
      // user as unfinished with the device possibly changed. Reconnecting "fixed"
      // it only because that clears the stream.
      if(bytes[1]!==0||bytes[2]!==this.match.target||bytes[4]!==4||bytes[5]!==frame[5]||bytes[3]>58) {
        // Transient: drain and keep waiting. Persistent: still a fault. A reply that
        // never matches across every attempt means the transport is desynchronised
        // or the device is answering something else entirely, and that must stay
        // loud. Only the stale-frame case is downgraded here.
        if(attempt<7){await this.pause(30);continue;}
        throw new Error('KO-ONE macro response identity mismatch.');
      }
      raw={status:bytes[0],declaredLength:bytes[3],payload:[...bytes.slice(6,6+bytes[3])]};
      if(bytes[0]===0xa1) {
        const echoEnd=operation.operation==='size'?8:13;
        if(bytes[3]!==frame[3]||bytes.slice(6,echoEnd).some((value,index)=>value!==frame[6+index])||bytes.slice(6+bytes[3]).some(Boolean))throw new Error('KO-ONE macro response length or request echo mismatch.');
        return raw;
      }
      if(bytes[0]!==0xa0)return raw;
      if(attempt<7)await this.pause(30);
    }
    return raw;
  }
  private async readMacroStore(assignments:KooneAssignment[]):Promise<KooneMacroSnapshot> {
    const store:KooneMacroSnapshot={slots:[],bindings:[]};
    for(let id=1;id<=3;id++) {
      const read=await this.readMacroOperation({operation:'size',slot:id}),slot:KooneMacroSnapshot['slots'][number]={id,read};
      store.slots.push(slot);if(read.status!==0xa1)continue;
      slot.size=read.payload.slice(2).reduce((sum,byte)=>sum*256+byte,0);
      if(slot.size>KOONE_MACRO_MAX_BYTES)continue;
      slot.data=[];
      for(let offset=0;offset<slot.size;offset+=50) {
        const chunk=await this.readMacroOperation({operation:'read',slot:id,offset,count:Math.min(50,slot.size-offset)});
        if(chunk.status!==0xa1){delete slot.data;slot.unavailable=chunk;break;}
        slot.data.push(...chunk.payload.slice(7));
      }
      const again=await this.readMacroOperation({operation:'size',slot:id});
      if(JSON.stringify(again)!==JSON.stringify(read))throw new Error('KO-ONE macro size changed while reading.');
    }
    // Macros have no profile field. Read all three official profiles before
    // exposing storage edits, so a hidden profile cannot keep a dangling binding.
    if(store.slots.every(slot=>slot.data!==undefined))for(let profile=1;profile<=3;profile++)for(let id=1;id<=5;id++) {
      const records:KooneOptionalRead[]=[],assignment=await this.readButton(id,profile,true,records);
      store.bindings.push({profile,id,read:records[0],...(assignment?{assignment}:{})});
      if(profile===1&&JSON.stringify(assignment)!==JSON.stringify(assignments.find(row=>row.id===id)))throw new Error('KO-ONE macro references changed during reading.');
    }
    return store;
  }
  private macroCapabilities(state:DeviceRuntimeState,store:KooneMacroSnapshot):void {
    const complete=store.slots.every(slot=>slot.data!==undefined)&&store.bindings.length===15&&store.bindings.every(row=>row.assignment!==undefined&&(kooneButtonActionId(row.assignment)!==undefined||kooneDpiLock(row.assignment)!==undefined||kooneMacroBinding(row.assignment)!==undefined));
    const slots=store.slots.flatMap(slot=>{
      if(slot.size===undefined)return [];
      const events=slot.data===undefined?undefined:decodeKooneMacroEvents(slot.data);
      const references=store.bindings.filter(row=>row.assignment&&kooneMacroBinding(row.assignment)?.slot===slot.id).length,editable=complete&&events!==undefined;
      return [{id:slot.id,byteLength:slot.size,editable,deletable:editable&&!references,...(events?{events}:{}),references}];
    });
    if(slots.length)state.macros={slots,maxBytes:KOONE_MACRO_MAX_BYTES,maxEvents:KOONE_MACRO_MAX_EVENTS,keyboardUsages:structuredClone([...KOONE_KEYBOARD_USAGES]),modifierMasks:[...KOONE_MACRO_MODIFIERS],mouseButtons:[0,1,2,4,8,16],delay:{min:0,max:0xffffffff},repeat:{min:1,max:255},storageCost:{key:2,modifier:2,mouse:2,wheel:2,delay:[{max:255,bytes:2},{max:65535,bytes:3},{max:16777215,bytes:4},{max:4294967295,bytes:5}]}};
    const actions=state.buttonActions;if(!actions)return;
    const defined=complete&&slots.some(slot=>slot.events!==undefined&&slot.byteLength>0);
    const assignments=state.telemetry!.buttonAssignments!,leftCount=assignments.filter(row=>kooneButtonActionId(row)==='mouse.left').length;
    if(defined||assignments.some(row=>kooneMacroBinding(row))){actions.actions.push({id:'macro.binding',label:{zh:'设备宏',en:'Device macro'},category:'macro'});actions.macro={actionId:'macro.binding',modes:['repeat','hold','toggle']};}
    for(const row of assignments) {
      const binding=kooneMacroBinding(row),existing=actions.buttons.find(button=>button.id===row.id);
      if(binding)actions.buttons.push({id:row.id,current:'macro.binding',macro:binding,options:leftCount===0?['macro.binding','mouse.left']:actions.actions.map(action=>action.id)});
      else if(existing&&defined&&leftCount>0&&!(existing.current==='mouse.left'&&leftCount===1))existing.options.push('macro.binding');
    }
    actions.buttons.sort((a,b)=>a.id-b.id);
  }
  private async snapshot():Promise<DeviceRuntimeState> {
    if (!this.owned || !this.device.opened) throw new Error('Connect KO-ONE first.');
    const version = await this.query('firmware');
    const firmware = decodeCompxFirmware(version, 'koone-r11');
    const profile = decodeCompxProfile(await this.query('profile'), 'koone-r11');
    if (profile !== 0 && profile !== 1) throw new Error(`KO-ONE profile ${profile} is outside the validated scope (0 / 1).`);
    const stages = decodeCompxDpiStages(await this.query('dpi-stages', 1), 1);
    // Current hardware and official UI agree: raw 3 selects the third, 1600-DPI stage.
    const activeStage = decodeCompxActiveStage(await this.query('dpi-stage', 1), 1, stages.length, profile === 0 ? 'koone-r11' : 'lamzu');
    const rate = decodeCompxPolling(await this.query('polling-rate', 1), 1);
    const battery = decodeCompxBattery(await this.query('battery'));
    // Official getSensorModel: 0a01ddd146dc.js, search "getSensorModel".
    // Current no-report-ID replies use hidIndex=1, so o[7-hidIndex] is payload[0].
    const sensorReply=await this.query('sensor-model');
    if(sensorReply.length!==1)throw new Error('Invalid KO-ONE sensor response length.');
    const sensorModel=sensorReply[0];
    // f635560f42de.js: "T==0||(T==1?". Codes identify capability branches;
    // chip names are not established. Zero/unknown codes keep the model defaults.
    const dpiMax=sensorModel===1?26000:30000,lodOptions=sensorModel===1?[1,2]:[0.7,1,2];
    // Gate on model identity, not firmware version. The official configurator
    // has no firmware gate at all: the firmware reply only selects hidIndex,
    // and every capability is switched by a model-table field (MacroEnable,
    // HyperModeEnable, DPIXYEnable, ...). The six-byte reply is four version
    // bytes followed by KOONE_MODEL_ID, which is identical across the wired
    // and receiver captures, so it identifies the model rather than the build.
    // Pinning all six locked writes to one exact build and sent every other
    // firmware, newer ones included, down the read-only path.
    const writable = [0x006a,0x006b].includes(this.match.productId) && profile === 1 && version.length === 6
      && KOONE_MODEL_ID.every((byte,index) => version[4 + index] === byte)
      // An anomalous sixth pair may itself contain adjacent setting bytes.
      // Disable the DPI family below without losing unrelated model capabilities.
      && (stages.length>KOONE_MAX_DPI_STAGES||stages.every(stage=>[stage.x,stage.y].every(value=>value>=50&&value<=dpiMax&&value%50===0)));
    const active = stages[activeStage-1];
    const result:DeviceRuntimeState = {adapterId:this.match.adapterId, model:this.match.connection === 'receiver' ? 'CRDRAKO KO-ONE 8K' : 'CRDRAKO KO-ONE', protocolVersion:'CompX / KO-ONE', hardwareVerified:writable,
      writeMode:writable ? 'experimental-device' : 'read-only',
      telemetry:{firmware, activeProfile:profile, activeStage, dpiX:active.x, dpiY:active.y, dpiStages:stages, pollingRateHz:rate, batteryPercent:battery.percent, charging:battery.charging},
      // Both routes share the source-defined table SET (01/01) and independent
      // active-stage SET (01/02). Editing a stored value never selects its slot.
      ...(writable ? {dpi:{current:active.x, min:50, max:dpiMax, step:50, axes:'xy', editableStages:stages.map((_,i)=>i+1)}, activeDpiStage:{current:activeStage,options:stages.map((_,i)=>i+1)}, pollingRate:{current:rate, options:Object.keys(RATES).map(Number)}} : {})};
    (result as KooneState).telemetry!.kooneSensorModel=sensorModel;
    if(writable) {
      const receiver=this.match.connection==='receiver';
      const receiverReads:NonNullable<NonNullable<KooneState['telemetry']>['kooneReceiverReads']>={performance:{},buttons:[]};
      if(receiver)(result as KooneState).telemetry!.kooneReceiverReads=receiverReads;
      const performanceReads=receiverReads.performance;
      if(!receiver)(result as KooneState).telemetry!.koonePerformanceReads=performanceReads;
      for(const kind of Object.keys(SETTING_READS) as Setting[]) {
        const spec=SETTING_READS[kind],raw=receiver?await this.readOptional(spec.page,spec.command,spec.length,20):await this.readSetting(kind);performanceReads[kind]=raw;
        if(raw.status!==0xa1)continue;const value=raw.payload[1];
        if(kind==='debounce'&&value<=8)result.debounce={current:value,min:0,max:8,step:1};
        else if(kind==='liftOffDistance'&&[0x87,1,2].includes(value))result.liftOffDistance={current:value===0x87?0.7:value,options:[...lodOptions]};
        else if((kind==='motionSync'||kind==='angleSnapping')&&[0,1].includes(value))result[kind]={current:value===1};
        else if(kind==='angleTuning'){const signed=value<128?value:value-256;if(signed>=-30&&signed<=30)result.angleTuning={current:signed,min:-30,max:30,step:1};}
        else if(kind==='sleepTimeout'){
          const seconds=value*256+raw.payload[2];result.telemetry!.sleepTimeoutSeconds=[0,0xff00,0xffff].includes(seconds)?null:seconds;
          if(seconds>=60&&seconds<=1800&&seconds%60===0)result.sleepTimeout={current:seconds/60,min:1,max:30,step:1};
        }
      }
      // Both transports use the same profile-1 button query. Wired layout verified by
      // koone-wired-buttons-verified-20260908.json. Unknown actions stay read-only.
      const assignments=[];
      for(let id=1;id<=5;id++){const row=await this.readButton(id,1,receiver,receiver?receiverReads.buttons:undefined);if(row)assignments.push(row);}
      result.telemetry!.buttonAssignments=assignments;
      const basic=assignments.filter(row=>row.type===1&&row.data.length===1&&row.data[0]>=1&&row.data[0]<=5);
      const leftCount=basic.filter(row=>row.data[0]===1).length;
      result.buttonMappings={buttons:basic.map(row=>({id:row.id,current:row.data[0],options:leftCount===0?[...new Set([row.data[0],1])]:row.data[0]===1&&leftCount===1?[1]:[1,2,3,4,5]}))};
      // Source-backed extensions share the exact firmware/profile
      // gate. Unknown assignments remain raw and cannot be overwritten.
      const known=assignments.flatMap(row=>{
        const parameters=kooneDpiLock(row),current=parameters?'dpi.lock':kooneButtonActionId(row),keyboard=kooneKeyboardBinding(row);
        return current?[{id:row.id,current,...(keyboard?{keyboard}:{}),...(parameters?{parameters}:{})}]:[];
      });
      const actions=[...KOONE_BUTTON_ACTIONS.map(({id,label,category})=>({id,label:{...label},category})),{id:'keyboard.combo',label:{zh:'键盘按键 / 组合键',en:'Keyboard key / shortcut'},category:'keyboard' as const},{id:'dpi.lock',label:{zh:'DPI 锁定',en:'DPI lock'},category:'dpi' as const}];
      result.buttonActions={actions,parameters:[{actionId:'dpi.lock',fields:[{key:'dpi',label:{zh:'DPI',en:'DPI'},kind:'number',min:50,max:dpiMax,step:50}]}],keyboard:{actionId:'keyboard.combo',usages:structuredClone([...KOONE_KEYBOARD_USAGES]),modifierMask:15,modifierOptions:[...KOONE_KEYBOARD_MODIFIERS]},buttons:known.map(row=>({...row,options:leftCount===0?[...new Set([row.current,'mouse.left'])]:row.current==='mouse.left'&&leftCount===1?['mouse.left']:actions.map(action=>action.id)}))};

      if(assignments.length===0){delete result.buttonMappings;delete result.buttonActions;}
      const basicSettings:KooneBasicSettings={
        dpiColors:await this.readOptional(2,0x81,19,100),
        rippleControl:await this.readOptional(1,0x8a,2,20),
        competitiveMode:await this.readOptional(1,0x93,2,20),
        wheelScroll:await this.readOptional(0,0x99,4,20),
        hyperMode:await this.readOptional(1,0x8b,2,20),
        dpiAxes:await this.readOptional(1,0x8d,2,20),
      };
      (result as KooneState).telemetry!.kooneSettings=basicSettings;
      const colorPayload=basicSettings.dpiColors.payload;
      if(basicSettings.dpiColors.status===0xa1&&colorPayload.length===19&&colorPayload[0]===1) {
        result.dpiColors={colors:Array.from({length:6},(_,index)=>({r:colorPayload[1+index*3],g:colorPayload[2+index*3],b:colorPayload[3+index*3]}))};
      }
      const competitive=basicSettings.competitiveMode.payload;
      const ripple=basicSettings.rippleControl.payload;
      const wheel=basicSettings.wheelScroll.payload;
      const groups=[];
      // Original sv get/setHyperMode and get/setDPIXYOnOff. Keep optional
      // records in the same complete preflight/readback as all sibling settings.
      const hyper=basicSettings.hyperMode,axes=basicSettings.dpiAxes;
      if(hyper.status===0xa1&&hyper.payload.length===2&&[0,1].includes(hyper.payload[1])&&rate<=1000)groups.push({
        id:'hyperMode',label:{zh:'Hyper 模式',en:'Hyper mode'},section:'performance' as const,
        fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean' as const,current:hyper.payload[1]}],
      });
      if(axes.status===0xa1&&axes.payload.length===2&&[0,1].includes(axes.payload[1])) {
        const independent=axes.payload[1]===1,locked=independent&&stages.some(stage=>stage.x!==stage.y);
        groups.push({id:'dpiAxes',label:{zh:'独立 X/Y DPI',en:'Independent X/Y DPI'},section:'performance' as const,
          ...(locked?{description:{zh:'请先将每个 DPI 档的 X 和 Y 设为相同数值并应用，再关闭独立 X/Y。',en:'Set X and Y to the same value in every DPI stage and apply the table before disabling independent axes.'}}:{}),
          fields:[{key:'independent',label:{zh:'启用',en:'Enabled'},kind:'boolean' as const,current:axes.payload[1],options:locked?[1]:[0,1]}]});
        if(independent) {
          result.dpi!.axes='x';
          // Keep the validated active slot and stage count; no implicit stage
          // selection or reduction accompanies an axis edit.
          result.dpiTable={min:50,max:dpiMax,step:50,minStages:stages.length,maxStages:stages.length,axes:'independent',modeGroupId:'dpiAxes'};
        }
      } else if(stages.some(stage=>stage.x!==stage.y)) {
        // An unknown mode cannot tell us whether linking the axes would discard
        // an independently configured Y. Preserve every stored pair until the
        // device reports a known mode; equal legacy pairs remain editable.
        delete result.dpi;
      }
      if(basicSettings.rippleControl.status===0xa1&&ripple.length===2&&ripple[0]===1&&[0,1].includes(ripple[1]))groups.push({
        id:'rippleControl',label:{zh:'涟漪控制',en:'Ripple control'},section:'performance' as const,
        fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean' as const,current:ripple[1]}],
      });
      if(basicSettings.competitiveMode.status===0xa1&&competitive.length===2&&competitive[0]===1&&[0,1].includes(competitive[1]))groups.push({
        id:'competitiveMode',label:{zh:'竞技模式',en:'Competitive mode'},section:'performance' as const,
        fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean' as const,current:competitive[1]}],
      });
      const windowTime=wheel[2]*256+wheel[3];
      if(basicSettings.wheelScroll.status===0xa1&&wheel.length===4&&wheel[0]===1&&[0,2,3,1].includes(wheel[1])&&[100,200,300,400,500,1000].includes(windowTime))groups.push({
        id:'wheelScroll',label:{zh:'滚轮高精度',en:'Wheel scroll'},section:'buttons' as const,
        fields:[
          {key:'roller',label:{zh:'方向',en:'Direction'},kind:'number' as const,current:wheel[1],options:[0,2,3,1],optionLabels:{0:{zh:'关闭',en:'Off'},2:{zh:'向上滚动',en:'Scroll up'},3:{zh:'向下滚动',en:'Scroll down'},1:{zh:'双向',en:'Both'}}},
          {key:'windowTime',label:{zh:'窗口时间',en:'Window time'},kind:'number' as const,current:windowTime,options:[100,200,300,400,500,1000],unit:'ms' as const},
        ],
      });
      if(groups.length)result.settingGroups=groups;
      if(!safeDpiStageCount(result)){delete result.dpi;delete result.dpiTable;delete result.activeDpiStage;}
      const macroStore=await this.readMacroStore(assignments);
      if(macroStore.slots.every(slot=>slot.data!==undefined)&&JSON.stringify(await this.readMacroStore(assignments))!==JSON.stringify(macroStore))throw new Error('KO-ONE macro contents or references changed during reading.');
      (result as KooneState).telemetry!.kooneMacroStore=macroStore;
      this.macroCapabilities(result,macroStore);
      const issues:NonNullable<DeviceRuntimeState['featureIssues']>=[];
      if(!safeDpiStageCount(result))issues.push({feature:'dpi',message:'KO-ONE returned more than five DPI stages. The stored table is preserved, but DPI value, table, and stage selection writes are hidden to protect adjacent settings.'});
      if(assignments.length!==5||assignments.some(row=>kooneButtonActionId(row)===undefined&&kooneDpiLock(row)===undefined&&kooneMacroBinding(row)===undefined))issues.push({feature:'buttons',message:'Some KO-ONE button records could not be read or decoded. Raw replies are preserved.'});
      if(macroStore.slots.some(slot=>slot.data===undefined||decodeKooneMacroEvents(slot.data)===undefined)||macroStore.bindings.length!==15||macroStore.bindings.some(row=>!row.assignment||(kooneButtonActionId(row.assignment)===undefined&&kooneDpiLock(row.assignment)===undefined&&kooneMacroBinding(row.assignment)===undefined)))issues.push({feature:'macros',message:'Complete KO-ONE macro contents or all-profile button references could not be read. No empty slots or defaults were inferred.'});
      for(const kind of Object.keys(SETTING_READS) as Setting[]) {
        if(kind==='sleepTimeout'||result[kind])continue;
        const raw=performanceReads[kind]!,spec=SETTING_READS[kind];
        issues.push({feature:'sensor',message:`KO-ONE ${kind} (page ${spec.page}, command 0x${spec.command.toString(16)}) is unknown: status ${raw.status}, raw [${raw.payload.join(',')}]. The control is hidden; its raw reply is preserved.`});
      }
      const sleepRead=performanceReads.sleepTimeout;
      if(sleepRead&&(sleepRead.status!==0xa1||(!result.sleepTimeout&&result.telemetry!.sleepTimeoutSeconds!==null)))issues.push({feature:'power',message:`KO-ONE sleepTimeout (page 0, command 0x87) could not be read as an editable minute value: status ${sleepRead.status}, raw [${sleepRead.payload.join(',')}]. Its raw reply is preserved.`});
      if(issues.length)result.featureIssues=issues;
    }
    if(writable && JSON.stringify(decodeCompxDpiStages(await this.query('dpi-stages',1),1))!==JSON.stringify(stages)) throw new Error('KO-ONE DPI table changed during reading.');
    if (decodeCompxActiveStage(await this.query('dpi-stage',1),1,stages.length,profile===0?'koone-r11':'lamzu') !== activeStage) throw new Error('KO-ONE active stage changed during reading.');
    if (decodeCompxProfile(await this.query('profile'), 'koone-r11') !== profile) throw new Error('KO-ONE profile changed during reading.');
    this.check(); this.state = structuredClone(result); return result;
  }
  connect():Promise<DeviceRuntimeState> { return this.enqueue(async () => {
    if (!this.owned) {
      if (this.device.opened || owners.has(this.device)) throw new Error('KO-ONE is already open in another session.');
      owners.add(this.device); this.owned = true;
      await this.io(() => { this.opening = this.device.open(); return this.opening; });
    }
    return this.snapshot();
  }); }
  read():Promise<DeviceRuntimeState> { return this.enqueue(() => this.snapshot()); }
  private async write(frame:Uint8Array<ArrayBuffer>, polling:boolean, opaqueAck=false) {
    emitWritePhase(this,'sending');
    await this.io(() => this.device.sendFeatureReport(0, frame));
    await this.pause(100);
    const view = await this.io(() => this.device.receiveFeatureReport(0));
    if (view.byteLength !== 64) throw new Error('Invalid KO-ONE write response size.');
    const reply = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    // Observed polling reconfiguration notification is not proof of success.
    // The snapshot below must independently confirm the requested rate.
    const notification = polling && this.match.connection === 'receiver' && reply.slice(0,8).join(',') === '161,0,2,2,0,127,1,1' && reply.slice(8).every(x => x === 0);
    const ack = reply[0] === 0xa1 && (opaqueAck || reply.slice(1).every((x,i) => x === frame[i+1]));
    if (!ack && !notification) throw new Error('Unverified KO-ONE write response. Reconnect to check the actual settings.');
  }
  private change(kind:'dpi'|'rate'|'stage'|'lod'|'debounce'|'dpi-stage'|'motionSync'|'angleSnapping'|'angleTuning'|'sleepTimeout', value:number, consent?:{confirm:true}, stage?:number):Promise<DeviceRuntimeState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Confirm this KO-ONE write.'));
    const valid = kind==='lod' ? [0.7,1,2].includes(value) : Number.isInteger(value) && (()=>{
      switch(kind) {
        case 'rate':return Object.hasOwn(RATES,value);
        case 'stage':return value>=1&&value<=KOONE_MAX_DPI_STAGES;
        case 'debounce':return value>=0&&value<=8;
        case 'motionSync':case 'angleSnapping':return value===0||value===1;
        case 'angleTuning':return value>=-30&&value<=30;
        case 'sleepTimeout':return value>=1&&value<=30;
        default:return value>=50&&value<=(this.state?.dpi?.max??30000)&&value%50===0;
      }
    })();
    if (!valid || (kind==='dpi-stage'&&(!Number.isInteger(stage)||stage!<1||stage!>KOONE_MAX_DPI_STAGES))) return Promise.reject(new Error('Invalid KO-ONE setting value.'));
    if (!this.state || this.state.writeMode !== 'experimental-device') return Promise.reject(new Error('Read a supported KO-ONE configuration before writing.'));
    if(['dpi','dpi-stage','stage'].includes(kind)&&!safeDpiStageCount(this.state))return Promise.reject(new Error('KO-ONE DPI writes require a table of at most five stages.'));
    if((kind==='dpi'||kind==='dpi-stage')&&!this.state.dpi)return Promise.reject(new Error('Read a known KO-ONE axis mode before editing unequal DPI axes.'));
    if (kind==='dpi-stage'&&!this.state.dpi?.editableStages?.includes(stage!)) return Promise.reject(new Error('This KO-ONE DPI stage cannot be edited.'));
    if (kind==='stage'&&!this.state.activeDpiStage?.options.includes(value)) return Promise.reject(new Error('KO-ONE stage selection is unavailable.'));
    if(kind==='rate'&&value>1000&&enabledStockFlag(this.state,'hyperMode'))return Promise.reject(new Error('Disable KO-ONE Hyper mode before selecting a rate above 1000 Hz.'));
    if (kind==='lod'&&!this.state.liftOffDistance?.options.includes(value)) return Promise.reject(new Error('KO-ONE lift-off adjustment is unavailable.'));
    if (kind==='debounce'&&!this.state.debounce) return Promise.reject(new Error('KO-ONE debounce adjustment is unavailable.'));
    if (['motionSync','angleSnapping','angleTuning','sleepTimeout'].includes(kind)&&!this.state[kind as 'motionSync'|'angleSnapping'|'angleTuning'|'sleepTimeout']) return Promise.reject(new Error('This KO-ONE performance adjustment is unavailable.'));
    const shown=structuredClone(this.state);
    return this.enqueue(async () => {
      emitWritePhase(this,'checking');
      if(!this.state||!sameSettings(shown,this.state))throw new Error('KO-ONE settings changed since this edit was requested. Read again before writing.');
      if (!this.state || this.state.writeMode !== 'experimental-device') throw new Error('Read a supported KO-ONE configuration before writing.');
      const before = await this.snapshot();
      if(['dpi','dpi-stage','stage'].includes(kind)&&!safeDpiStageCount(before))throw new Error('KO-ONE DPI writes require a table of at most five stages.');
      if (before.writeMode !== 'experimental-device' || !sameSettings(shown,before)) throw new Error('KO-ONE settings changed. Read again before applying the change.');
      if((kind==='dpi'||kind==='dpi-stage')&&!before.dpi)throw new Error('Read a known KO-ONE axis mode before editing unequal DPI axes.');
      const expected = structuredClone(before);
      const telemetry = expected.telemetry!;
      let frame:Uint8Array<ArrayBuffer>;
      if (kind === 'dpi' || kind==='dpi-stage') {
        const index=kind==='dpi-stage'?stage!:telemetry.activeStage!;
        if(kind==='dpi-stage'&&!before.dpi?.editableStages?.includes(index)) throw new Error('This KO-ONE DPI stage cannot be edited.');
        telemetry.dpiStages![index-1] = {x:value,y:enabledStockFlag(before,'dpiAxes')?telemetry.dpiStages![index-1].y:value};
        frame = encodeKooneDpiTable(telemetry.dpiStages!);
      } else if(kind==='rate') { telemetry.pollingRateHz = value; frame = new Uint8Array(64); frame.set([0,0,2,2,1,0,1,RATES[value]]); }
      else if(kind==='stage') {
        if(!before.activeDpiStage?.options.includes(value)) throw new Error('KO-ONE stage selection is unavailable.');
        telemetry.activeStage=value;expected.activeDpiStage!.current=value;
        frame=new Uint8Array(64);frame.set([0,0,2,2,1,2,1,value]);
      } else if(kind==='lod') {
        if(!before.liftOffDistance?.options.includes(value)) throw new Error('KO-ONE lift-off adjustment is unavailable.');
        expected.liftOffDistance!.current=value;
        frame=new Uint8Array(64);frame.set([0,0,2,2,1,8,1,value===0.7?0x87:value]);
      } else if(kind==='debounce') {
        if(!before.debounce) throw new Error('KO-ONE debounce adjustment is unavailable.');
        expected.debounce!.current=value;
        frame=new Uint8Array(64);frame.set([0,0,2,2,0,8,1,value]);
      } else {
        if(!before[kind])throw new Error('This KO-ONE performance adjustment is unavailable.');
        const {page,command,length}=SETTING_READS[kind];
        frame=new Uint8Array(64);frame.set([0,0,2,length,page,command-0x80,1]);
        if(kind==='motionSync'||kind==='angleSnapping'){expected[kind]!.current=value===1;frame[7]=value;}
        else if(kind==='angleTuning'){expected.angleTuning!.current=value;frame[7]=value&255;}
        else {expected.sleepTimeout!.current=value;telemetry.sleepTimeoutSeconds=value*60;frame[7]=(value*60)>>8;frame[8]=(value*60)&255;}
      }
      if(sameSettings(before,expected))return before;
      this.updateExpectedRaw(expected,frame);
      await this.write(frame, kind === 'rate');
      emitWritePhase(this,'verifying');
      const after = await this.snapshot();
      if (after.writeMode !== 'experimental-device' || !sameSettings(expected,after)) throw new Error('KO-ONE write readback did not match. Reconnect to inspect the device.');
      return after;
    });
  }
  private updateExpectedRaw(state:DeviceRuntimeState,frame:Uint8Array):void {
    const reads=(state as KooneState).telemetry?.kooneReceiverReads,store=(state as KooneState).telemetry?.kooneMacroStore;
    if(frame[4]===3&&frame[5]===0) {
      const assignment=state.telemetry!.buttonAssignments!.find(row=>row.id===frame[7])!;
      const payload=[1,frame[7],0,assignment.type,assignment.data.length,...assignment.data,...Array(10-assignment.data.length).fill(0)];
      if(reads)reads.buttons[frame[7]-1]={status:0xa1,declaredLength:15,payload};
      const reference=store?.bindings.find(row=>row.profile===1&&row.id===frame[7]);
      if(reference){reference.assignment=structuredClone(assignment);reference.read={status:0xa1,declaredLength:15,payload:[...payload]};}
    } else {
      const performance=(state as KooneState).telemetry?.koonePerformanceReads??reads?.performance;
      const kind=(Object.keys(SETTING_READS) as Setting[]).find(kind=>SETTING_READS[kind].page===frame[4]&&SETTING_READS[kind].command===frame[5]+128);
      if(kind&&performance)performance[kind]={status:0xa1,declaredLength:frame[3],payload:[...frame.slice(6,6+frame[3])]};
    }
  }
  private macroChange(slot:number,data:number[]|undefined):Promise<DeviceRuntimeState> {
    const shown=structuredClone(this.state!);
    return this.enqueue(async()=>{
      emitWritePhase(this,'checking');
      if(!this.state||!sameSettings(shown,this.state))throw new Error('KO-ONE settings changed since this macro edit was requested.');
      const before=await this.snapshot();
      const beforeSlot=before.macros?.slots.find(row=>row.id===slot);
      if(before.writeMode!=='experimental-device'||!sameSettings(shown,before)||!beforeSlot?.editable||data===undefined&&!beforeSlot.deletable)throw new Error('KO-ONE macro storage changed. Read again before applying the edit.');
      const old=(before as KooneState).telemetry!.kooneMacroStore!.slots.find(row=>row.id===slot)!;
      if(JSON.stringify(old.data)===JSON.stringify(data??[]))return before;
      const expected=structuredClone(before),expectedSlot=(expected as KooneState).telemetry!.kooneMacroStore!.slots.find(row=>row.id===slot)!;
      const bytes=data??[],size=bytes.length;
      expectedSlot.size=size;expectedSlot.data=[...bytes];
      expectedSlot.read={status:0xa1,declaredLength:6,payload:[0,slot,0,0,size>>8,size&255]};
      if(data) {
        await this.write(encodeKooneMacroOperation({operation:'allocate',slot,size}),false);
        emitWritePhase(this,'verifying');
        const allocated=await this.readMacroOperation({operation:'size',slot});
        if(JSON.stringify(allocated)!==JSON.stringify(expectedSlot.read))throw new Error('KO-ONE macro allocation readback mismatch. The operation may have partially applied.');
        for(let offset=0;offset<size;offset+=51) {
          const chunk=data.slice(offset,offset+51);
          await this.write(encodeKooneMacroOperation({operation:'write',slot,offset,data:chunk}),false);
          emitWritePhase(this,'verifying');
          for(let start=0;start<chunk.length;start+=50) {
            const count=Math.min(50,chunk.length-start),read=await this.readMacroOperation({operation:'read',slot,offset:offset+start,count});
            if(read.status!==0xa1||JSON.stringify(read.payload.slice(7))!==JSON.stringify(chunk.slice(start,start+count)))throw new Error('KO-ONE macro chunk readback mismatch. The operation may have partially applied.');
          }
        }
      } else await this.write(encodeKooneMacroOperation({operation:'delete',slot}),false);
      emitWritePhase(this,'verifying');
      const after=await this.snapshot();
      if(after.writeMode!=='experimental-device'||!sameSettings(expected,after))throw new Error('KO-ONE macro readback did not match. Reconnect to inspect the device.');
      return after;
    });
  }
  setMacro(slot:number,events:DeviceMacroEvent[],consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this KO-ONE macro write.'));
    if(this.state?.writeMode!=='experimental-device'||!Number.isInteger(slot)||!this.state.macros?.slots.find(row=>row.id===slot)?.editable)return Promise.reject(new Error('Read this KO-ONE macro completely with every profile reference before editing.'));
    let data:number[];try{data=encodeKooneMacroEvents(events);}catch(error){return Promise.reject(error);}
    return this.macroChange(slot,data);
  }
  deleteMacro(slot:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this KO-ONE macro deletion.'));
    if(this.state?.writeMode!=='experimental-device'||!Number.isInteger(slot)||!this.state.macros?.slots.find(row=>row.id===slot)?.deletable)return Promise.reject(new Error('Read this KO-ONE macro completely and remove its button bindings before deleting.'));
    return this.macroChange(slot,undefined);
  }
  setMacroBinding(button:number,binding:DeviceMacroBinding,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(!validKooneMacroBinding(binding)||!this.state?.macros?.slots.some(slot=>slot.id===binding.slot&&slot.byteLength>0&&slot.events!==undefined))return Promise.reject(new Error('Read a nonempty KO-ONE macro before binding it.'));
    let frame:Uint8Array<ArrayBuffer>;try{frame=encodeKooneMacroBinding(button,binding);}catch(error){return Promise.reject(error);}
    return this.changeButton(button,'macro.binding',frame,consent);
  }
  setButtonMapping(button:number,action:number,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this KO-ONE write.'));
    if(!Number.isInteger(button)||button<1||button>5||!Number.isInteger(action)||action<1||action>5)return Promise.reject(new Error('Invalid KO-ONE button mapping.'));
    if(this.state?.writeMode!=='experimental-device'||!this.state.buttonMappings?.buttons.find(row=>row.id===button)?.options.includes(action))return Promise.reject(new Error('This KO-ONE button mapping is unavailable.'));
    const shown=structuredClone(this.state);
    return this.enqueue(async()=>{
      emitWritePhase(this,'checking');
      if(!this.state||!sameSettings(shown,this.state))throw new Error('KO-ONE settings changed since this edit was requested. Read again before writing.');
      const before=await this.snapshot();
      if(before.writeMode!=='experimental-device'||!sameSettings(shown,before))throw new Error('KO-ONE settings changed. Read again before applying the change.');
      const row=before.buttonMappings?.buttons.find(row=>row.id===button);
      if(!row?.options.includes(action))throw new Error('This KO-ONE button mapping is unavailable.');
      if(row.current===action)return before;
      const expected=structuredClone(before);
      expected.telemetry!.buttonAssignments!.find(row=>row.id===button)!.data=[action];
      const frame=new Uint8Array(64);frame.set([0,0,this.match.target,6,3,0,1,button,0,1,1,action]);
      this.updateExpectedRaw(expected,frame);
      await this.write(frame,false);
      emitWritePhase(this,'verifying');
      const after=await this.snapshot();
      if(after.writeMode!=='experimental-device'||!sameSettings(expected,after))throw new Error('KO-ONE write readback did not match. Reconnect to inspect the device.');
      return after;
    });
  }
  private changeButton(button:number,actionId:string,frame:Uint8Array<ArrayBuffer>,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this KO-ONE write.'));
    if(this.state?.writeMode!=='experimental-device'||!this.state.buttonActions?.buttons.find(row=>row.id===button)?.options.includes(actionId))return Promise.reject(new Error('This KO-ONE button action is unavailable. Keep at least one left-click binding.'));
    const shown=structuredClone(this.state);
    return this.enqueue(async()=>{
      emitWritePhase(this,'checking');
      if(!this.state||!sameSettings(shown,this.state))throw new Error('KO-ONE settings changed since this edit was requested. Read again before writing.');
      const before=await this.snapshot();
      if(before.writeMode!=='experimental-device'||!sameSettings(shown,before))throw new Error('KO-ONE settings changed. Read again before applying the change.');
      if(!before.buttonActions?.buttons.find(row=>row.id===button)?.options.includes(actionId))throw new Error('This KO-ONE button action is no longer available.');
      const expected=structuredClone(before),assignment=expected.telemetry!.buttonAssignments!.find(row=>row.id===button)!;
      assignment.type=frame[9];assignment.data=[...frame.slice(11,11+frame[10])];
      if(sameSettings(before,expected))return before;
      // A parameterized action's unchanged ID is not necessarily a no-op.
      // With no known left click, permit only an exact no-op or its repair.
      if(!expected.telemetry!.buttonAssignments!.some(row=>kooneButtonActionId(row)==='mouse.left'))throw new Error('Keep at least one KO-ONE left-click binding.');
      this.updateExpectedRaw(expected,frame);
      await this.write(frame,false);
      emitWritePhase(this,'verifying');
      const after=await this.snapshot();
      if(after.writeMode!=='experimental-device'||!sameSettings(expected,after))throw new Error('KO-ONE write readback did not match. Reconnect to inspect the device.');
      return after;
    });
  }
  setButtonAction(button:number,actionId:string,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    let frame:Uint8Array<ArrayBuffer>;
    try{frame=encodeKooneButtonAction(button,actionId);}catch(error){return Promise.reject(error);}
    return this.changeButton(button,actionId,frame,consent);
  }
  setButtonParameters(button:number,actionId:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(actionId!=='dpi.lock')return Promise.reject(new Error('Invalid KO-ONE parameterized action.'));
    let frame:Uint8Array<ArrayBuffer>;
    try{frame=encodeKooneDpiLock(button,values);}catch(error){return Promise.reject(error);}
    if(values.dpi>(this.state?.dpi?.max??30000))return Promise.reject(new Error('KO-ONE DPI Lock exceeds the current sensor limit.'));
    return this.changeButton(button,actionId,frame,consent);
  }
  setKeyboardBinding(button:number,binding:DeviceKeyboardBinding,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    let frame:Uint8Array<ArrayBuffer>;
    try{frame=encodeKooneKeyboardBinding(button,binding);}catch(error){return Promise.reject(error);}
    return this.changeButton(button,'keyboard.combo',frame,consent);
  }
  setDpiColor(stage:number,color:KooneRgb,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this KO-ONE write.'));
    if(this.state?.writeMode!=='experimental-device'||!this.state.dpiColors||!Number.isInteger(stage)||stage<1||stage>6||!validRgb(color))return Promise.reject(new Error('This KO-ONE DPI color is unavailable.'));
    const captured={r:color.r,g:color.g,b:color.b};
    const shown=structuredClone(this.state);
    return this.enqueue(async()=>{
      emitWritePhase(this,'checking');
      if(!this.state||!sameSettings(shown,this.state))throw new Error('KO-ONE settings changed since this edit was requested. Read again before writing.');
      const before=await this.snapshot();
      if(before.writeMode!=='experimental-device'||!sameSettings(shown,before))throw new Error('KO-ONE settings changed. Read again before applying the change.');
      const settings=kooneSettings(before),raw=settings?.dpiColors;
      if(!before.dpiColors||!raw||raw.status!==0xa1||raw.payload.length!==19)throw new Error('This KO-ONE DPI color is no longer available.');
      if(before.dpiColors.colors[stage-1].r===captured.r&&before.dpiColors.colors[stage-1].g===captured.g&&before.dpiColors.colors[stage-1].b===captured.b)return before;
      const expected=structuredClone(before),expectedRaw=kooneSettings(expected)!.dpiColors.payload;
      expectedRaw.splice(1+(stage-1)*3,3,captured.r,captured.g,captured.b);
      expected.dpiColors!.colors[stage-1]=captured;
      const frame=new Uint8Array(64);frame.set([0,0,this.match.target,19,2,0x01,...expectedRaw]);
      await this.write(frame,false,true);
      emitWritePhase(this,'verifying');
      const after=await this.snapshot();
      if(after.writeMode!=='experimental-device'||!sameSettings(expected,after))throw new Error('KO-ONE write readback did not match. Reconnect to inspect the device.');
      return after;
    });
  }
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this KO-ONE write.'));
    const group=this.state?.settingGroups?.find(candidate=>candidate.id===id);
    if(this.state?.writeMode!=='experimental-device'||!group||!['rippleControl','competitiveMode','wheelScroll','hyperMode','dpiAxes'].includes(id))return Promise.reject(new Error('This KO-ONE setting group is unavailable.'));
    if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==group.fields.length||group.fields.some(field=>!Object.hasOwn(values,field.key)||!Number.isInteger(values[field.key])||(field.kind==='boolean'?![0,1].includes(values[field.key]):!field.options?.includes(values[field.key]))||(field.options&&!field.options.includes(values[field.key]))))return Promise.reject(new Error('Invalid KO-ONE setting group. Supply exactly its complete fields.'));
    const captured=Object.fromEntries(group.fields.map(field=>[field.key,values[field.key]]));
    const shown=structuredClone(this.state);
    return this.enqueue(async()=>{
      emitWritePhase(this,'checking');
      if(!this.state||!sameSettings(shown,this.state))throw new Error('KO-ONE settings changed since this edit was requested. Read again before writing.');
      const before=await this.snapshot();
      if(before.writeMode!=='experimental-device'||!sameSettings(shown,before))throw new Error('KO-ONE settings changed. Read again before applying the change.');
      const current=before.settingGroups?.find(candidate=>candidate.id===id);
      if(!current)throw new Error('This KO-ONE setting group is no longer available.');
      if(id==='hyperMode'&&before.telemetry!.pollingRateHz!>1000)throw new Error('KO-ONE Hyper mode is unavailable above 1000 Hz.');
      if(id==='dpiAxes'&&captured.independent===0&&before.telemetry!.dpiStages!.some(stage=>stage.x!==stage.y))throw new Error('Synchronize X and Y before disabling independent axes.');
      if(current.fields.every(field=>field.current===captured[field.key]))return before;
      const expected=structuredClone(before),raw=kooneSettings(expected)!;
      const frame=new Uint8Array(64);
      if(id==='rippleControl') {
        raw.rippleControl.payload=[1,captured.enabled];
        frame.set([0,0,this.match.target,2,1,0x0a,1,captured.enabled]);
      } else if(id==='competitiveMode') {
        raw.competitiveMode.payload=[1,captured.enabled];
        frame.set([0,0,this.match.target,2,1,0x13,1,captured.enabled]);
      } else if(id==='hyperMode'||id==='dpiAxes') {
        const value=id==='hyperMode'?captured.enabled:captured.independent;
        raw[id].payload=[1,value];
        frame.set([0,0,this.match.target,2,1,id==='hyperMode'?0x0b:0x0d,1,value]);
      } else {
        raw.wheelScroll.payload=[1,captured.roller,captured.windowTime>>8,captured.windowTime&255];
        frame.set([0,0,this.match.target,4,0,0x19,1,captured.roller,captured.windowTime>>8,captured.windowTime&255]);
      }
      const expectedGroup=expected.settingGroups!.find(candidate=>candidate.id===id)!;
      for(const field of expectedGroup.fields)field.current=captured[field.key];
      await this.write(frame,false,true);
      emitWritePhase(this,'verifying');
      const after=await this.snapshot();
      if(after.writeMode!=='experimental-device'||!sameSettings(expected,after))throw new Error('KO-ONE write readback did not match. Reconnect to inspect the device.');
      return after;
    });
  }
  setDpiTable(stages:{x:number;y:number}[],consent?:{confirm:true}):Promise<DeviceRuntimeState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this KO-ONE write.'));
    if(this.state&&!safeDpiStageCount(this.state))return Promise.reject(new Error('KO-ONE DPI writes require a table of at most five stages.'));
    const limits=this.state?.dpiTable;
    if(this.state?.writeMode!=='experimental-device'||!limits)return Promise.reject(new Error('Enable and read KO-ONE independent axes before editing the table.'));
    let captured:{x:number;y:number}[];
    try{
      if(!Array.isArray(stages)||stages.length!==limits.minStages)throw new Error('Invalid KO-ONE DPI table.');
      captured=Array.from(stages,stage=>{
        if(!stage||Object.keys(stage).length!==2||!Object.hasOwn(stage,'x')||!Object.hasOwn(stage,'y'))throw new Error('Invalid KO-ONE DPI table.');
        const {x,y}=stage;return {x,y};
      });
      if(captured.length!==limits.minStages||captured.some(stage=>[stage.x,stage.y].some(value=>!Number.isInteger(value)||value<limits.min||value>limits.max||value%limits.step!==0)))throw new Error('Invalid KO-ONE DPI table.');
    }catch(error){return Promise.reject(error);}
    const shown=structuredClone(this.state);
    return this.enqueue(async()=>{
      emitWritePhase(this,'checking');
      if(!this.state||!sameSettings(shown,this.state))throw new Error('KO-ONE settings changed since this table edit was requested.');
      const before=await this.snapshot();
      if(!safeDpiStageCount(before))throw new Error('KO-ONE DPI writes require a table of at most five stages.');
      if(before.writeMode!=='experimental-device'||!before.dpiTable||!sameSettings(shown,before))throw new Error('KO-ONE settings changed. Read again before applying the table.');
      const expected=structuredClone(before);expected.telemetry!.dpiStages=captured;
      if(sameSettings(before,expected))return before;
      await this.write(encodeKooneDpiTable(captured),false);
      emitWritePhase(this,'verifying');
      const after=await this.snapshot();
      if(after.writeMode!=='experimental-device'||!sameSettings(expected,after))throw new Error('KO-ONE write readback did not match. Reconnect to inspect the device.');
      return after;
    });
  }
  setDpi(value:number, consent?:{confirm:true}) { return this.change('dpi',value,consent); }
  setPollingRate(value:number, consent?:{confirm:true}) { return this.change('rate',value,consent); }
  setDpiStage(stage:number,value:number,consent?:{confirm:true}) { return this.change('dpi-stage',value,consent,stage); }
  setActiveDpiStage(stage:number,consent?:{confirm:true}) { return this.change('stage',stage,consent); }
  setLiftOffDistance(value:number,consent?:{confirm:true}) { return this.change('lod',value,consent); }
  setDebounce(value:number,consent?:{confirm:true}) { return this.change('debounce',value,consent); }
  setMotionSync(value:boolean,consent?:{confirm:true}) { return typeof value==='boolean'?this.change('motionSync',value?1:0,consent):Promise.reject(new Error('Invalid KO-ONE boolean.')); }
  setAngleSnapping(value:boolean,consent?:{confirm:true}) { return typeof value==='boolean'?this.change('angleSnapping',value?1:0,consent):Promise.reject(new Error('Invalid KO-ONE boolean.')); }
  setAngleTuning(value:number,consent?:{confirm:true}) { return this.change('angleTuning',value,consent); }
  setSleepTimeout(value:number,consent?:{confirm:true}) { return this.change('sleepTimeout',value,consent); }
  cancel():void { this.stop(new Error('KO-ONE configuration session closed.')); }
  async disconnect():Promise<void> { this.cancel(); await this.close(); }
}

export function createKooneSession(device:HidDevice, options:MouseSessionOptions = {}):MouseSession {
  const feature = device as Device;
  const match = matchKooneAdapter(device);
  if (!match || !['open','close','sendFeatureReport','receiveFeatureReport'].every(key => typeof feature[key as keyof Device] === 'function')) throw new Error('No KO-ONE configuration channel.');
  return new KooneSession(feature, match, {...options});
}
