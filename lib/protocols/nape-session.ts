import type {HidApi, HidCollection, HidDevice, HidReport} from '../hid';
import type {DeviceRuntimeState} from './runtime';
import {createHidCloser} from './hid-close';
import {NAPE_BINDING_COMMAND, decodeNapeEncoder, decodeNapeGestures, decodeNapeKeys, encodeNapeEncoderRead, encodeNapeGesturesRead, encodeNapeKeysRead} from './nape-bindings-codec';
import {napeBindingGroups, napeBindingPlan} from './nape-binding-settings';
import {NAPE_CANDIDATES, NAPE_DEFINITION_SOURCE, NAPE_LAUNCHER_SOURCE, NAPE_PRODUCT_API_SOURCE, NAPE_PRODUCT_SOURCE, NAPE_RECEIVER_API_SOURCE, napeCandidate, type NapeConnection} from './nape-candidates';
import {NAPE_COMMAND, NAPE_DPI, NAPE_REPORT_BYTES, decodeNapeActiveDpiStage, decodeNapeCurrentLayer, decodeNapeDpiGearCount, decodeNapeDpiValue, decodeNapeFirmware, decodeNapeLayerCount, decodeNapeOrientation, decodeNapePolling, decodeNapeReceiver, encodeNapeActiveDpiStage, encodeNapeCommand, encodeNapeDpiStageValue, encodeNapeLayer, encodeNapeOrientation, encodeNapePolling, napePollingExponent, napeSnapshotKey, validNapeDpi, type NapeSnapshot} from './nape-codec';

export interface NapeAdapterMatch {
  adapterId:'keychron-nape-pro'; model:string; vendorId:0x3434; productId:number;
  connection:NapeConnection; hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}
export interface NapeDeviceState extends DeviceRuntimeState {
  adapterId:'keychron-nape-pro'; identityVerified:false; evidenceLevel:'source-reviewed-synthetic-tested';
  orientation:{current:number; options:number[]; layers:{layer:number; degrees:number}[]};
  pollingTransport:'usb' | 'receiver';
}
export interface NapeSessionOptions {confirmRead?:boolean; timeoutMs?:number; hidApi?:HidApi}
export interface NapeSession extends EventTarget {
  connect():Promise<NapeDeviceState>; read():Promise<NapeDeviceState>;
  setDpi(value:number, consent?:{confirm:true}):Promise<NapeDeviceState>;
  setDpiStage(stage:number, value:number, consent?:{confirm:true}):Promise<NapeDeviceState>;
  setActiveDpiStage(stage:number, consent?:{confirm:true}):Promise<NapeDeviceState>;
  setPollingRate(value:number, consent?:{confirm:true}):Promise<NapeDeviceState>;
  setSettingGroup(id:string, values:Record<string,number>, consent?:{confirm:true}):Promise<NapeDeviceState>;
  cancel():void; disconnect():Promise<void>;
}
interface NapeHidDevice extends HidDevice, EventTarget {
  opened:boolean; open():Promise<void>; close():Promise<void>; sendReport(reportId:number, data:BufferSource):Promise<void>;
}

function reportBytes(report:HidReport):number {
  if (!report || !Number.isInteger(report.reportId) || report.reportId < 0 || report.reportId > 0xff || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchNapeAdapter(device:HidDevice):NapeAdapterMatch | null {
  if (!device || device.vendorId !== 0x3434 || !Number.isInteger(device.productId) || !Array.isArray(device.collections) || !device.collections.length || device.collections.length > 64) return null;
  const candidate = napeCandidate(device.productId);
  if (!candidate) return null;
  const queue:{collection:HidCollection; depth:number; protectedParent:boolean}[] = device.collections.map(collection => ({collection, depth:0, protectedParent:false}));
  let visited = 0; let channelCount = 0; let inputZeroCount = 0; let outputZeroCount = 0; let featureZeroCount = 0;
  while (queue.length) {
    const {collection, depth, protectedParent} = queue.shift()!;
    if (++visited > 64 || depth > 8 || !collection || !Number.isInteger(collection.usagePage) || collection.usagePage < 0 || collection.usagePage > 0xffff
      || !Number.isInteger(collection.usage) || collection.usage < 0 || collection.usage > 0xffff || !Array.isArray(collection.children)
      || !Array.isArray(collection.inputReports) || !Array.isArray(collection.outputReports) || !Array.isArray(collection.featureReports)) return null;
    const protectedNode = protectedParent || collection.usagePage < 0xff00;
    for (const report of collection.inputReports) {if (reportBytes(report) < 0) return null; if (report.reportId === 0) inputZeroCount++;}
    for (const report of collection.outputReports) {if (reportBytes(report) < 0) return null; if (report.reportId === 0) outputZeroCount++;}
    for (const report of collection.featureReports) {if (reportBytes(report) < 0) return null; if (report.reportId === 0) featureZeroCount++;}
    if (collection.usagePage === 0xff60 && collection.usage === 0x61) {
      if (protectedNode || collection.inputReports.length !== 1 || collection.outputReports.length !== 1 || collection.featureReports.length !== 0
        || collection.inputReports[0].reportId !== 0 || collection.outputReports[0].reportId !== 0
        || reportBytes(collection.inputReports[0]) !== NAPE_REPORT_BYTES || reportBytes(collection.outputReports[0]) !== NAPE_REPORT_BYTES) return null;
      channelCount++;
    }
    queue.push(...collection.children.map(child => ({collection:child, depth:depth + 1, protectedParent:protectedNode})));
  }
  if (channelCount !== 1 || inputZeroCount !== 1 || outputZeroCount !== 1 || featureZeroCount !== 0) return null;
  return {adapterId:'keychron-nape-pro', model:candidate.model, vendorId:0x3434, productId:candidate.productId,
    connection:candidate.connection, hardwareVerified:false, writeMode:'experimental-device',
    evidence:[NAPE_PRODUCT_SOURCE, NAPE_PRODUCT_API_SOURCE, NAPE_DEFINITION_SOURCE, NAPE_LAUNCHER_SOURCE, ...(candidate.connection === 'receiver' ? [NAPE_RECEIVER_API_SOURCE] : [])]};
}

const OWNERS = new WeakMap<object, symbol>();
class StaleNapeSettings extends Error {}
type BindingDomain = 'buttonKeymaps' | 'encoderKeymaps' | 'gestures';
interface PendingReply {
  command:number; subcommand?:number; resolve:(reply:DataView)=>void; reject:(error:Error)=>void; timer:ReturnType<typeof setTimeout>;
  matches?:(data:Uint8Array)=>boolean; rejectOptional?:(error:Error)=>void;
}

class Session extends EventTarget implements NapeSession {
  private readonly owner = Symbol('nape-session');
  private readonly aborter = new AbortController();
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private readonly confirmRead:boolean;
  private tail:Promise<unknown> = Promise.resolve();
  private opening?:Promise<void>;
  private closer?:()=>Promise<void>;
  private owned = false;
  private terminal?:Error;
  private pending?:PendingReply;
  private snapshot?:NapeSnapshot;
  private refreshRequired = false;
  private readonly bindingIssues = new Map<BindingDomain,string>();

  constructor(private readonly device:NapeHidDevice, private readonly match:NapeAdapterMatch, options:NapeSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Nape timeout.');
    this.confirmRead = options.confirmRead === true;
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?:HidApi}).hid);
    this.device.addEventListener('inputreport', this.onInput);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }

  private check():void {
    if (this.terminal) throw this.terminal;
    if (!this.confirmRead) throw new Error('Explicit confirmation is required for experimental Nape reads.');
    const current = matchNapeAdapter(this.device);
    if (!current || current.productId !== this.match.productId || current.connection !== this.match.connection) throw new Error('Nape identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.owner) throw new Error('Nape session ownership changed.');
  }

  private onUnplug = (event:Event):void => {
    if ((event as Event & {device:HidDevice}).device === this.device) this.end(new Error('Nape device disconnected.'));
  };

  private onInput = (event:Event):void => {
    const input = event as Event & {device:HidDevice; reportId:number; data:DataView};
    const pending = this.pending;
    if (!pending || input.device !== this.device || input.reportId !== 0) return;
    if (!(input.data instanceof DataView) || input.data.byteLength !== NAPE_REPORT_BYTES) {
      const error = new Error('Nape reply length mismatch.');
      if (pending.rejectOptional) pending.rejectOptional(error); else this.end(error);
      return;
    }
    const data = new Uint8Array(input.data.buffer, input.data.byteOffset, input.data.byteLength);
    if (data[0] !== pending.command || (pending.subcommand !== undefined && data[1] !== pending.subcommand)) return;
    if (pending.matches && !pending.matches(data)) return;
    const copy = Uint8Array.from(data);
    pending.resolve(new DataView(copy.buffer));
  };

  private end(error:Error):void {
    if (this.terminal) return;
    this.terminal = error; this.snapshot = undefined; this.aborter.abort();
    const pending = this.pending; this.pending = undefined;
    if (pending) {clearTimeout(pending.timer); pending.reject(error);}
    this.device.removeEventListener('inputreport', this.onInput);
    this.hidApi?.removeEventListener('disconnect', this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect', {detail:error}));
    void this.close().catch(() => undefined);
  }

  private close():Promise<void> {
    this.closer ??= createHidCloser({device:this.device,ownsDevice:()=>this.owned && OWNERS.get(this.device)===this.owner,opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.owner)OWNERS.delete(this.device);this.owned=false;},timeoutMs:this.timeout,label:'Nape'});
    return this.closer();
  }

  private async bounded<T>(operation:()=>Promise<T>, timeoutMessage:string):Promise<T> {
    this.check();
    let timer:ReturnType<typeof setTimeout> | undefined;
    let abort:()=>void = () => undefined;
    try {
      const value = await Promise.race([Promise.resolve().then(() => {this.check(); return operation();}), new Promise<never>((_resolve, reject) => {
        abort = () => reject(this.terminal ?? new Error('Nape session cancelled.'));
        this.aborter.signal.addEventListener('abort', abort, {once:true});
        timer = setTimeout(() => {const error = new Error(timeoutMessage); this.end(error); reject(error);}, this.timeout);
      })]);
      this.check(); return value;
    } finally {clearTimeout(timer); this.aborter.signal.removeEventListener('abort', abort);}
  }

  private async open():Promise<void> {
    if (this.device.opened || OWNERS.has(this.device)) throw new Error('Nape device is already open or opening.');
    OWNERS.set(this.device, this.owner); this.owned = true;
    await this.bounded(() => {this.opening = this.device.open(); return this.opening;}, 'Nape open timed out.');
    this.check();
  }

  private exchange(packet:Uint8Array<ArrayBuffer>, command:number, subcommand?:number, optional=false, matches?:(data:Uint8Array)=>boolean):Promise<DataView> {
    this.check();
    if (!this.device.opened || !this.owned || OWNERS.get(this.device) !== this.owner || this.pending) throw new Error('Connect the Nape device before protocol I/O.');
    return new Promise((resolve, reject) => {
      let sent = false; let response:DataView | undefined; let optionalError:Error | undefined;
      const finish = () => {
        if (!sent || this.terminal || (!response && !optionalError)) return;
        clearTimeout(timer); this.pending = undefined;
        if (optionalError) reject(optionalError); else resolve(response!);
      };
      const timer = setTimeout(() => {
        if (optional && sent) {optionalError = new Error('Nape optional mapping read timed out.'); finish();}
        else this.end(new Error('Nape communication timed out. Reconnect before retrying.'));
      }, this.timeout);
      this.pending = {command, subcommand, timer, reject, matches,
        ...(optional ? {rejectOptional:(error:Error) => {optionalError ??= error; finish();}} : {}),
        resolve:reply => {response ??= reply; finish();}};
      Promise.resolve().then(() => {this.check(); return this.device.sendReport(0, packet);}).then(() => {sent = true; finish();}, error => this.end(error instanceof Error ? error : new Error(String(error))));
    });
  }

  private query(command:number, subcommand?:number, values:readonly number[] = []):Promise<DataView> {
    return this.exchange(encodeNapeCommand(command, subcommand, values), command, subcommand);
  }

  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task = this.tail.then(async () => {
      try {this.check(); return await operation();}
      catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error));
        if (failure instanceof StaleNapeSettings) this.refreshRequired = true; else this.end(failure);
        throw failure;
      }
    });
    this.tail = task.catch(() => undefined); return task;
  }

  private async optionalBinding<T>(domain:BindingDomain, read:()=>Promise<T>):Promise<T | undefined> {
    if (this.bindingIssues.has(domain)) return undefined;
    try {return await read();}
    catch (error) {
      this.check();
      this.bindingIssues.set(domain,error instanceof Error ? error.message : String(error));
      return undefined;
    }
  }

  private omitUnavailable(snapshot:NapeSnapshot):void {
    for (const domain of this.bindingIssues.keys()) delete snapshot[domain];
  }

  private async readSnapshot():Promise<NapeSnapshot> {
    this.check();
    const receiver = this.match.connection === 'receiver' ? decodeNapeReceiver(await this.query(NAPE_COMMAND.receiver)) : undefined;
    const firmware = decodeNapeFirmware(await this.query(NAPE_COMMAND.firmware));
    const layerCount = decodeNapeLayerCount(await this.query(NAPE_COMMAND.layerCount));
    const currentLayer = decodeNapeCurrentLayer(await this.query(NAPE_COMMAND.currentLayer));
    if (currentLayer >= layerCount) throw new Error('Nape current layer exceeds the reported layer count.');
    const currentOrientation = decodeNapeOrientation(await this.query(NAPE_COMMAND.user, NAPE_COMMAND.orientationGet), NAPE_COMMAND.orientationGet);
    const layerOrientations:number[] = [];
    for (let layer = 0; layer < layerCount; layer++) layerOrientations.push(decodeNapeOrientation(await this.query(NAPE_COMMAND.user, NAPE_COMMAND.layerOrientationGet, [layer]), NAPE_COMMAND.layerOrientationGet));
    if (currentOrientation !== layerOrientations[currentLayer]) throw new Error('Nape current orientation does not match the active layer.');
    const dpiGearCount = decodeNapeDpiGearCount(await this.query(NAPE_COMMAND.user, NAPE_COMMAND.dpiGearCountGet));
    const activeDpiStage = decodeNapeActiveDpiStage(await this.query(NAPE_COMMAND.user, NAPE_COMMAND.dpiStageGet));
    if (activeDpiStage >= dpiGearCount) throw new Error('Nape active DPI stage exceeds the reported gear count.');
    const dpiStages:number[] = [];
    for (let stage = 0; stage < dpiGearCount; stage++) dpiStages.push(decodeNapeDpiValue(await this.query(NAPE_COMMAND.user, NAPE_COMMAND.dpiValueGet, [stage])));
    const polling = decodeNapePolling(await this.query(NAPE_COMMAND.user, NAPE_COMMAND.pollingGet));
    const buttonKeymaps = await this.optionalBinding('buttonKeymaps',async () => {
      const rows:number[][] = [];
      for (let layer = 0; layer < layerCount; layer++) rows.push(decodeNapeKeys(await this.exchange(encodeNapeKeysRead(layer),NAPE_BINDING_COMMAND.keysGet,undefined,true,
        data => (data[1] << 8 | data[2]) === layer * 14),layer));
      return rows;
    });
    const encoderKeymaps = await this.optionalBinding('encoderKeymaps',async () => {
      const rows:number[][] = [];
      for (let layer = 0; layer < layerCount; layer++) {
        const row:number[] = [];
        for (let direction = 0; direction < 2; direction++) row.push(decodeNapeEncoder(await this.exchange(encodeNapeEncoderRead(layer,direction),NAPE_BINDING_COMMAND.encoderGet,undefined,true,
          data => data[1] === layer && data[2] === 0 && data[3] === direction),layer,direction));
        rows.push(row);
      }
      return rows;
    });
    const gestures = await this.optionalBinding('gestures',async () => decodeNapeGestures(await this.exchange(encodeNapeGesturesRead(),0xa7,NAPE_BINDING_COMMAND.gestureGet,true)));
    if (receiver && JSON.stringify(receiver) !== JSON.stringify(decodeNapeReceiver(await this.query(NAPE_COMMAND.receiver)))) throw new StaleNapeSettings('Nape receiver identity changed during reading. Refresh settings.');
    return {connection:this.match.connection, firmware, layerCount, currentLayer, currentOrientation, layerOrientations,
      dpiGearCount, activeDpiStage, dpiStages, polling, ...(receiver ? {receiver} : {}),
      ...(buttonKeymaps ? {buttonKeymaps} : {}), ...(encoderKeymaps ? {encoderKeymaps} : {}), ...(gestures ? {gestures} : {})};
  }

  private async stableSnapshot():Promise<NapeSnapshot> {
    const before = await this.readSnapshot();
    const after = await this.readSnapshot();
    this.omitUnavailable(before); this.omitUnavailable(after);
    if (napeSnapshotKey(before) !== napeSnapshotKey(after)) throw new StaleNapeSettings('Nape settings changed during reading. Refresh settings.');
    return after;
  }

  private publish(snapshot:NapeSnapshot):NapeDeviceState {
    this.check();
    this.snapshot = structuredClone(snapshot); this.refreshRequired = false;
    const receiver = snapshot.connection === 'receiver';
    const dpi = snapshot.dpiStages[snapshot.activeDpiStage];
    const rate = receiver ? snapshot.polling.receiverRate : snapshot.polling.usbRate;
    const options = receiver ? snapshot.polling.receiverOptions : snapshot.polling.usbOptions;
    const state:NapeDeviceState = {
      adapterId:'keychron-nape-pro', model:'Keychron Nape Pro', protocolVersion:'Keychron Nape A7', connection:snapshot.connection,
      hardwareVerified:false, identityVerified:false, writeMode:'experimental-device', evidenceLevel:'source-reviewed-synthetic-tested',
      settingsTarget:`nape-layer:${snapshot.currentLayer}`,
      dpi:{current:dpi, ...NAPE_DPI, editableStages:snapshot.dpiStages.map((_value, index) => index + 1)},
      activeDpiStage:{current:snapshot.activeDpiStage+1,options:snapshot.dpiStages.map((_value,index)=>index+1)},
      pollingRate:{current:rate, options:[...options]}, pollingTransport:receiver ? 'receiver' : 'usb',
      orientation:{current:snapshot.currentOrientation, options:[0,45,90,135,180,225,270,315], layers:snapshot.layerOrientations.map((degrees, index) => ({layer:index + 1, degrees}))},
      settingGroups:[{id:'trackballOrientation',label:{zh:`轨迹球方向（第 ${snapshot.currentLayer + 1} 层）`,en:`Trackball orientation (layer ${snapshot.currentLayer + 1})`},section:'performance',
        fields:[{key:'degrees',label:{zh:'方向',en:'Orientation'},kind:'number',current:snapshot.currentOrientation,options:[0,45,90,135,180,225,270,315],
          optionLabels:Object.fromEntries([0,45,90,135,180,225,270,315].map(degrees => [degrees,{zh:`${degrees}°`,en:`${degrees}°`}]))}]},
        {id:'activeLayer',label:{zh:'活动层',en:'Active layer'},section:'performance',draftScope:'device',fields:[{key:'layer',label:{zh:'层',en:'Layer'},kind:'number',current:snapshot.currentLayer+1,
          options:snapshot.layerOrientations.map((_degrees,index)=>index+1)}]}, ...napeBindingGroups(snapshot)],
      telemetry:{firmware:snapshot.firmware, dpiX:dpi, dpiY:dpi, dpiStages:snapshot.dpiStages.map(value => ({x:value, y:value})), activeStage:snapshot.activeDpiStage + 1, pollingRateHz:rate},
    };
    if (this.bindingIssues.size) state.featureIssues = [...this.bindingIssues].map(([domain,message]) => ({feature:'buttons',kind:'read',message:`${domain}: ${message}`}));
    this.dispatchEvent(new CustomEvent('statechange', {detail:structuredClone(state)}));
    return structuredClone(state);
  }

  connect():Promise<NapeDeviceState> {
    return this.enqueue(async () => {if (!this.owned) await this.open(); return this.publish(await this.stableSnapshot());});
  }

  read():Promise<NapeDeviceState> {
    return this.enqueue(async () => {this.bindingIssues.clear(); return this.publish(await this.stableSnapshot());});
  }

  private write(shown:string, build:(snapshot:NapeSnapshot)=>{packet:Uint8Array<ArrayBuffer>; expected:NapeSnapshot}, ack?:{command:number;subcommand?:number;matches?:(data:Uint8Array)=>boolean}):Promise<NapeDeviceState> {
    return this.enqueue(async () => {
      const stale = () => {this.refreshRequired = true; return new StaleNapeSettings('Nape settings changed since display. Explicitly refresh before applying.');};
      if (!this.snapshot || this.refreshRequired || napeSnapshotKey(this.snapshot) !== shown) throw stale();
      let before:NapeSnapshot;
      try {before = await this.stableSnapshot();} catch (error) {if (error instanceof StaleNapeSettings) throw stale(); throw error;}
      if (napeSnapshotKey(before) !== shown) {this.publish(before); throw stale();}
      const {packet, expected} = build(before);
      if (napeSnapshotKey(before) === napeSnapshotKey(expected)) return this.publish(before);
      // ACKs never replace independent GET verification.
      if (ack) await this.exchange(packet, ack.command, ack.subcommand, false, ack.matches);
      else await this.bounded(() => this.device.sendReport(0, packet), 'Nape write timed out. Reconnect before retrying.');
      const after = await this.stableSnapshot().catch(error => {throw new Error(`Nape post-write snapshot failed: ${error instanceof Error ? error.message : String(error)}`);});
      const missing = (['buttonKeymaps','encoderKeymaps','gestures'] as const).filter(domain => expected[domain] && !after[domain]);
      if (missing.length) {
        this.omitUnavailable(expected);
        if (napeSnapshotKey(after) !== napeSnapshotKey(expected)) throw new Error('Nape readback mismatch outside the unavailable mapping.');
        this.publish(after); this.refreshRequired = true;
        throw new StaleNapeSettings(`Nape write was sent, but ${missing.join(', ')} readback is unavailable. Refresh before applying again; the write was not retried.`);
      }
      if (napeSnapshotKey(after) !== napeSnapshotKey(expected)) throw new Error('Nape setting readback mismatch or another setting changed.');
      return this.publish(after);
    });
  }

  setDpi(value:number, consent?:{confirm:true}):Promise<NapeDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Nape writes.'));
    if (!validNapeDpi(value)) return Promise.reject(new Error('Nape DPI must be 400–4000 in steps of 50.'));
    if (!this.snapshot) return Promise.reject(this.terminal ?? new Error('Connect the Nape device first.'));
    const stage = this.snapshot.activeDpiStage;
    return this.setDpiAt(stage, value);
  }

  setDpiStage(stage:number, value:number, consent?:{confirm:true}):Promise<NapeDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Nape writes.'));
    if (!this.snapshot) return Promise.reject(this.terminal ?? new Error('Connect the Nape device first.'));
    if (!Number.isInteger(stage) || stage < 1 || stage > this.snapshot.dpiGearCount || !validNapeDpi(value)) return Promise.reject(new Error('Unsupported Nape DPI stage or value.'));
    return this.setDpiAt(stage - 1, value);
  }

  private setDpiAt(stage:number, value:number):Promise<NapeDeviceState> {
    const shown = napeSnapshotKey(this.snapshot!);
    encodeNapeDpiStageValue(stage, value);
    return this.write(shown, snapshot => {
      if (stage >= snapshot.dpiGearCount) throw new StaleNapeSettings('Nape DPI stage is no longer available. Refresh settings.');
      const expected = structuredClone(snapshot); expected.dpiStages[stage] = value;
      return {packet:encodeNapeDpiStageValue(stage, value), expected};
    });
  }

  setActiveDpiStage(stage:number, consent?:{confirm:true}):Promise<NapeDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Nape writes.'));
    if (!this.snapshot) return Promise.reject(this.terminal ?? new Error('Connect the Nape device first.'));
    if (!Number.isInteger(stage) || stage < 1 || stage > this.snapshot.dpiGearCount) return Promise.reject(new Error('Unsupported Nape active DPI stage.'));
    const target = stage - 1, shown = napeSnapshotKey(this.snapshot);
    encodeNapeActiveDpiStage(target);
    return this.write(shown, snapshot => {
      if (target >= snapshot.dpiGearCount) throw new StaleNapeSettings('Nape DPI stage is no longer available. Refresh settings.');
      const expected = structuredClone(snapshot); expected.activeDpiStage = target;
      return {packet:encodeNapeActiveDpiStage(target), expected};
    });
  }

  setPollingRate(value:number, consent?:{confirm:true}):Promise<NapeDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Nape writes.'));
    let exponent:number;
    try {exponent = napePollingExponent(value);} catch (error) {return Promise.reject(error);}
    if (!this.snapshot) return Promise.reject(this.terminal ?? new Error('Connect the Nape device first.'));
    const displayedMask = this.snapshot.connection === 'receiver' ? this.snapshot.polling.receiverMask : this.snapshot.polling.usbMask;
    if (!(displayedMask & (1 << exponent))) return Promise.reject(new Error('Polling rate is not present in the Nape transport table.'));
    const shown = napeSnapshotKey(this.snapshot);
    return this.write(shown, snapshot => {
      const receiver = snapshot.connection === 'receiver';
      const mask = receiver ? snapshot.polling.receiverMask : snapshot.polling.usbMask;
      if (!(mask & (1 << exponent))) throw new Error('Polling rate is not present in the Nape transport table.');
      const expected = structuredClone(snapshot);
      if (receiver) {expected.polling.receiverExponent = exponent; expected.polling.receiverRate = value;}
      else {expected.polling.usbExponent = exponent; expected.polling.usbRate = value;}
      return {packet:encodeNapePolling(receiver ? snapshot.polling.usbExponent : exponent, receiver ? exponent : snapshot.polling.receiverExponent),
        expected};
    });
  }

  setSettingGroup(id:string, values:Record<string,number>, consent?:{confirm:true}):Promise<NapeDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Nape writes.'));
    if (typeof id === 'string' && id.startsWith('nape-')) {
      if (!this.snapshot) return Promise.reject(this.terminal ?? new Error('Connect the Nape device first.'));
      try {
        const plan = napeBindingPlan(this.snapshot,id,values);
        const selected = {...values};
        return this.write(napeSnapshotKey(this.snapshot),snapshot => napeBindingPlan(snapshot,id,selected),plan.ack);
      } catch (error) {return Promise.reject(error);}
    }
    const field = id === 'trackballOrientation' ? 'degrees' : id === 'activeLayer' ? 'layer' : undefined;
    if (!field || !values || Array.isArray(values) || Object.keys(values).length !== 1 || !Object.prototype.hasOwnProperty.call(values, field)) {
      return Promise.reject(new Error('Unsupported Nape setting group.'));
    }
    if (!this.snapshot) return Promise.reject(this.terminal ?? new Error('Connect the Nape device first.'));
    if (id === 'activeLayer') {
      const requested = values.layer;
      if (!Number.isInteger(requested) || requested < 1 || requested > this.snapshot.layerCount) return Promise.reject(new Error('Unsupported Nape active layer.'));
      const target = requested - 1, shown = napeSnapshotKey(this.snapshot);
      return this.write(shown, snapshot => {
        if (target >= snapshot.layerCount || snapshot.layerOrientations.length !== snapshot.layerCount) throw new StaleNapeSettings('Nape layer table changed. Refresh settings.');
        const expected = structuredClone(snapshot);
        expected.currentLayer = target;
        expected.currentOrientation = expected.layerOrientations[target];
        return {packet:encodeNapeLayer(target), expected};
      }, {command:NAPE_COMMAND.user, subcommand:NAPE_COMMAND.layerSet});
    }
    const degrees = values.degrees;
    try {encodeNapeOrientation(this.snapshot.currentLayer, degrees);} catch (error) {return Promise.reject(error);}
    const layer = this.snapshot.currentLayer, shown = napeSnapshotKey(this.snapshot);
    return this.write(shown, snapshot => {
      if (snapshot.currentLayer !== layer || snapshot.currentOrientation !== snapshot.layerOrientations[layer]) {
        throw new StaleNapeSettings('Nape active layer or orientation changed. Refresh settings.');
      }
      const expected = structuredClone(snapshot);
      expected.currentOrientation = degrees;
      expected.layerOrientations[layer] = degrees;
      return {packet:encodeNapeOrientation(layer, degrees), expected};
    });
  }

  cancel():void {this.end(new Error('Nape session cancelled.'));}
  async disconnect():Promise<void> {this.cancel(); await this.close();}
}

export function createNapeSession(device:HidDevice, options:NapeSessionOptions = {}):NapeSession {
  const match = matchNapeAdapter(device); const hid = device as NapeHidDevice;
  if (!match || !['open','close','sendReport','addEventListener','removeEventListener'].every(key => typeof (hid as unknown as Record<string,unknown>)[key] === 'function')) {
    throw new Error('No reviewed Keychron Nape Pro control interface.');
  }
  return new Session(hid, match, options);
}

export {NAPE_CANDIDATES};
