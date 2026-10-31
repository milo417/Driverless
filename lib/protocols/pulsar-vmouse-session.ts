import { type PulsarVAdapterMatch, matchPulsarVAdapter } from './pulsar-vmouse-match';
export { type PulsarVAdapterMatch, matchPulsarVAdapter } from './pulsar-vmouse-match';
import type { DeviceSettingGroup } from './settings-types';
import { createHidCloser } from './hid-close';
import type { DeviceRuntimeState } from './runtime';

import type { HidApi, HidDevice } from '../hid';
import {
  encodePulsarVDpiColorWrite, decodePulsarVBattery, decodePulsarVAngleTune, encodePulsarVAngleTuneWrite, encodePulsarVAngleSnapWrite,
  decodePulsarVBoolean,
  decodePulsarVDpi,
  decodePulsarVFirmware,
  decodePulsarVPid,
  decodePulsarVPolling,
  decodePulsarVProfile,
  decodePulsarVReply,
  decodePulsarVSelection,
  encodePulsarVRead,
  encodePulsarVDpiWrite, encodePulsarVSelectionWrite, encodePulsarVPollingWrite, PULSAR_V_POLLING_RATES,
  encodePulsarVLodWrite, encodePulsarVMotionSyncWrite, PULSAR_V_LOD,
  encodePulsarVMouseLedWrite, encodePulsarVDongleLedWrite,
  decodePulsarVDebounce, encodePulsarVDebounceWrite, PULSAR_V_DEBOUNCE,
  type PulsarVDpiStage,
  type PulsarVQuery,
} from './pulsar-vmouse-codec';
export interface PulsarVDeviceState {
  adapterId: 'pulsar-vmouse-config';
  model: string;
  protocolVersion: 'Pulsar vMouse report 14';
  connection: 'wired' | 'receiver';
  hardwareVerified: false;
  identityVerified: false;
  writeMode: 'experimental-device';
  dpi: NonNullable<DeviceRuntimeState['dpi']>;
  activeDpiStage: NonNullable<DeviceRuntimeState['activeDpiStage']>;
  pollingRate: NonNullable<DeviceRuntimeState['pollingRate']>;
  liftOffDistance?:{current:number;options:number[]};
  debounce?:NonNullable<DeviceRuntimeState['debounce']>;
  motionSync?:{current:boolean};
  angleSnapping?:{current:boolean};
  angleTuning?:{current:number;min:number;max:number;step:number};
  settingGroups?:DeviceSettingGroup[];
  dpiColors?:{colors:{r:number;g:number;b:number}[]};
  evidenceLevel: 'source-reviewed-synthetic-tested';
  telemetry: {
    sensorSettings?:number[];
    angleSnapRaw?:number;
    angleTuneRaw?:number[];
    mouseLed?:number[];
    dongleLed?:number;
    dpiStageColors:number[][];
    liftOffDistanceRaw?:number;
    debounceRaw?:number;
    firmware: string;
    activeProfile: number;
    dpiX: number;
    dpiY: number;
    dpiStages: PulsarVDpiStage[];
    activeStage: number;
    pollingRateHz: number;
    batteryPercent: number | null;
    charging: boolean;
    mouseProductId: number;
    wirelessConnected: boolean;
  };
}
export interface PulsarVSessionOptions {
  hidApi?: HidApi;
  timeoutMs?: number;
  confirmRead?: boolean;
  commandIntervalMs?: number;
}
export interface PulsarVReadSession extends EventTarget {
  connect(): Promise<PulsarVDeviceState>;
  read(): Promise<PulsarVDeviceState>;
  setDpi(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setPollingRate(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState>;
  setDebounce(value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState>;
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<PulsarVDeviceState>;
  setDpiColor(stage:number,color:{r:number;g:number;b:number},consent?:{confirm:true}):Promise<PulsarVDeviceState>;
  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<PulsarVDeviceState>;
  setAngleTuning(value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState>;
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<PulsarVDeviceState>;
  cancel(): void;
  disconnect(): Promise<void>;
}
interface FeatureDevice extends HidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(id: number, data: BufferSource): Promise<void>;
  receiveFeatureReport(id: number): Promise<DataView>;
}
const OWNERS = new WeakMap<object, symbol>();

class Session extends EventTarget implements PulsarVReadSession {
  private readonly token = Symbol('pulsar-session');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly interval: number;
  private readonly hidApi?: HidApi;
  private tail: Promise<unknown> = Promise.resolve();
  private failed?: Error;
  private owned = false;
  private opening?: Promise<void>;
  private closer?:()=>Promise<void>;
  private queried = false;
  private state?:PulsarVDeviceState;
  constructor(private readonly device: FeatureDevice, private readonly match: PulsarVAdapterMatch, private readonly options: PulsarVSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1800;
    this.interval = options.commandIntervalMs ?? 80;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000 || !Number.isInteger(this.interval) || this.interval < 0 || this.interval > 1000) {
      throw new Error('Invalid Pulsar communication timing.');
    }
    const browserHid = typeof navigator === 'undefined'
      ? undefined
      : (navigator as Navigator & { hid?: HidApi }).hid;
    this.hidApi = options.hidApi ?? browserHid;
    this.hidApi?.addEventListener('disconnect', this.unplugged);
  }
  private unplugged = (event: Event): void => {
    if ((event as Event & { device: HidDevice }).device === this.device) {
      this.fail(new Error('Pulsar device disconnected.'));
    }
  };
  private check(): void {
    if (this.failed) {
      throw this.failed;
    }
    if (this.options.confirmRead !== true) {
      throw new Error('Explicit confirmation is required for experimental Pulsar reads.');
    }
    const match = matchPulsarVAdapter(this.device);
    if (!match || match.productId !== this.match.productId) {
      throw new Error('Pulsar HID identity or descriptor changed.');
    }
  }
  private fail(error: Error): void {
    if (this.failed) {
      return;
    }
    this.failed = error;
    this.state = undefined;
    this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect', this.unplugged);
    this.dispatchEvent(new CustomEvent('disconnect', { detail: error }));
    void this.close().catch(()=>undefined);
  }
  private close():Promise<void> {
    this.closer ??= createHidCloser({device:this.device,
      ownsDevice:()=>this.owned && OWNERS.get(this.device)===this.token,
      opening:()=>this.opening,
      release:()=>{if(OWNERS.get(this.device)===this.token)OWNERS.delete(this.device);this.owned=false;},
      timeoutMs:this.timeout,label:'Pulsar'});
    return this.closer();
  }
  private async bounded<T>(operation: () => Promise<T>): Promise<T> {
    this.check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort: () => void = () => undefined;
    try {
      return await Promise.race([
        Promise.resolve().then(() => {
          this.check();
          return operation();
        }),
        new Promise<never>((_, reject) => {
          abort = () => reject(this.failed ?? new Error('Pulsar session cancelled.'));
          this.aborter.signal.addEventListener('abort', abort, { once: true });
          timer = setTimeout(() => {
            const error = new Error('Pulsar communication timed out. Reconnect to retry.');
            this.fail(error);
            reject(error);
          }, this.timeout);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      this.aborter.signal.removeEventListener('abort', abort);
    }
  }
  private pause(milliseconds: number): Promise<void> {
    this.check();
    if (milliseconds === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(this.failed ?? new Error('Pulsar session cancelled.'));
      };
      const timer = setTimeout(() => {
        this.aborter.signal.removeEventListener('abort', abort);
        resolve();
      }, milliseconds);
      this.aborter.signal.addEventListener('abort', abort, { once: true });
    });
  }
  private async query(operation: PulsarVQuery['operation'], stage?: number, optional=false): Promise<Uint8Array> {
    if (this.queried) {
      await this.pause(this.interval);
    }
    const query: PulsarVQuery = { operation, ...(stage === undefined ? {} : { stage }) };
    await this.bounded(() => this.device.sendFeatureReport(14, encodePulsarVRead(query)));
    this.queried = true;
    for (let attempt = 0; attempt < 8; attempt++) {
      const view=await this.bounded(() => this.device.receiveFeatureReport(14));
      let reply;
      try {reply=decodePulsarVReply(view,query);} catch(error) {
        // Only completed feature replies can mark an optional query unsupported.
        // A failed/hung send or receive remains terminal; never overlap it with
        // another request. Older firmware can reject an unimplemented command.
        if(optional)return new Uint8Array();
        throw error;
      }
      this.check();
      if (reply.status === 'data') {
        return reply.payload;
      }
      if (attempt < 7) {
        await this.pause(10);
      }
    }
    if(optional)return new Uint8Array();
    throw new Error('Pulsar device stayed pending. Reconnect before retrying.');
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.tail.then(async () => {
      try {
        this.check();
        return await operation();
      } catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error));
        this.fail(failure);
        throw failure;
      }
    });
    this.tail = task.catch(() => undefined);
    return task;
  }
  connect(): Promise<PulsarVDeviceState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        if (this.device.opened || OWNERS.has(this.device)) {
          throw new Error('Pulsar device is already open or opening in another session.');
        }
        OWNERS.set(this.device, this.token);
        this.owned = true;
        await this.bounded(() => {
          this.opening = this.device.open();
          return this.opening;
        });
      }
      return this.readState();
    });
  }
  private async identity(): Promise<{
    mouseProductId: number;
    wirelessConnected: boolean;
  }> {
    const mouseProductId = decodePulsarVPid(await this.query('mouse-pid'));
    if (mouseProductId !== this.match.expectedMousePid) {
      throw new Error('Pulsar attached mouse PID does not match the reviewed eS Xlite identity.');
    }
    const wirelessConnected = decodePulsarVBoolean(await this.query('wireless'));
    if (this.match.connection === 'receiver' && !wirelessConnected) {
      throw new Error('Pulsar receiver has no connected mouse.');
    }
    return { mouseProductId, wirelessConnected };
  }
  private async readState(publish=true): Promise<PulsarVDeviceState> {
    if (!this.owned || !this.device.opened || OWNERS.get(this.device) !== this.token) {
      throw new Error('Connect the Pulsar device first.');
    }
    const identity = await this.identity();
    const profile = decodePulsarVProfile(await this.query('profile'));
    const firmware = decodePulsarVFirmware(await this.query('firmware'));
    const selection = decodePulsarVSelection(await this.query('dpi-selection'));
    const stages: PulsarVDpiStage[] = [];
    const dpiStageColors:number[][]=[];
    for (let stage = 1; stage <= selection.count; stage++) {
      stages.push(decodePulsarVDpi(await this.query('dpi-value', stage), stage));
      dpiStageColors.push([...await this.query('dpi-color',stage,true)]);
    }
    const rate = decodePulsarVPolling(await this.query('polling-rate'));
    const sensorSettings=await this.query('sensor-settings',undefined,true);
    const lodReply=await this.query('lod',undefined,true);
    const debounceReply=await this.query('debounce',undefined,true);
    const snapReply=await this.query('angle-snap',undefined,true);
    const tuneReply=await this.query('angle-tune',undefined,true);
    const mouseLed=await this.query('mouse-led',undefined,true);
    // The reviewed receiver page gates this getter on a receiver connection.
    const dongleLed=this.match.connection==='receiver'?await this.query('dongle-led',undefined,true):new Uint8Array();
    const sensorAgain=await this.query('sensor-settings',undefined,true);
    const lodAgain=await this.query('lod',undefined,true);
    const snapAgain=await this.query('angle-snap',undefined,true);
    const tuneAgain=await this.query('angle-tune',undefined,true);
    if(JSON.stringify([...snapReply])!==JSON.stringify([...snapAgain])||JSON.stringify([...tuneReply])!==JSON.stringify([...tuneAgain]))throw new Error('Pulsar angle controls changed during the read.');
    for(let stage=1;stage<=selection.count;stage++){
      const repeated=[...await this.query('dpi-color',stage,true)];
      if(JSON.stringify(repeated)!==JSON.stringify(dpiStageColors[stage-1]))throw new Error('Pulsar DPI colors changed during the read.');
    }
    const mouseLedAgain=await this.query('mouse-led',undefined,true);
    const dongleLedAgain=this.match.connection==='receiver'?await this.query('dongle-led',undefined,true):new Uint8Array();
    if(JSON.stringify([...mouseLed])!==JSON.stringify([...mouseLedAgain])||JSON.stringify([...dongleLed])!==JSON.stringify([...dongleLedAgain]))throw new Error('Pulsar lighting changed during the read.');
    const debounceAgain=await this.query('debounce',undefined,true);
    if(JSON.stringify([...debounceReply])!==JSON.stringify([...debounceAgain]))throw new Error('Pulsar debounce changed during the read.');
    const debounce=decodePulsarVDebounce(debounceReply);
    const angle=decodePulsarVAngleTune(tuneReply);
    const sensorKnown=sensorSettings.length===2 && [...sensorSettings].every(byte=>[0,1].includes(byte));
    if(JSON.stringify([...sensorSettings])!==JSON.stringify([...sensorAgain]) || JSON.stringify([...lodReply])!==JSON.stringify([...lodAgain]))throw new Error('Pulsar advanced controls changed during the read.');
    const lod=lodReply.length===1?PULSAR_V_LOD.find(([,code])=>code===lodReply[0])?.[0]:undefined;
    const batteryPercent = decodePulsarVBattery(await this.query('battery'));
    const charging = decodePulsarVBoolean(await this.query('charging'));
    // Optional angle/color reads extend the snapshot. Recheck every DPI axis
    // and polling rate after them so a late change cannot pass preflight or
    // publish a successful write with settings that were only read earlier.
    for(let stage=1;stage<=selection.count;stage++){
      const repeated=decodePulsarVDpi(await this.query('dpi-value',stage),stage);
      if(JSON.stringify(repeated)!==JSON.stringify(stages[stage-1]))throw new Error('Pulsar DPI values changed during the read.');
    }
    if(decodePulsarVPolling(await this.query('polling-rate'))!==rate)throw new Error('Pulsar polling rate changed during the read.');
    if (decodePulsarVProfile(await this.query('profile')) !== profile) {
      throw new Error('Pulsar profile changed during the read.');
    }
    const finalSelection = decodePulsarVSelection(await this.query('dpi-selection'));
    if (finalSelection.count !== selection.count || finalSelection.active !== selection.active) {
      throw new Error('Pulsar DPI selection changed during the read.');
    }
    const finalIdentity = await this.identity();
    if (finalIdentity.wirelessConnected !== identity.wirelessConnected) {
      throw new Error('Pulsar connection changed during the read.');
    }
    if(decodePulsarVFirmware(await this.query('firmware'))!==firmware)throw new Error('Pulsar firmware changed during the read.');
    this.check();
    const active = stages[selection.active - 1];
    const settingGroups:DeviceSettingGroup[]=[];
    if(sensorKnown)settingGroups.push({id:'sensorMode',label:{zh:'传感器模式',en:'Sensor mode'},section:'performance',
      fields:[{key:'mode',label:{zh:'模式',en:'Mode'},kind:'number',current:sensorSettings[0],options:[0,1],
        optionLabels:{0:{zh:'标准',en:'Standard'},1:{zh:'游戏',en:'Gaming'}}}],
    });
    if(mouseLed.length===2&&[0,1].includes(mouseLed[0])&&mouseLed[1]>=1&&mouseLed[1]<=10)settingGroups.push({id:'mouseLed',label:{zh:'鼠标灯光',en:'Mouse lighting'},section:'lighting',fields:[
      {key:'enabled',label:{zh:'鼠标灯光开关',en:'Mouse lighting enabled'},kind:'boolean',current:mouseLed[0]},
      {key:'brightness',label:{zh:'灯光亮度',en:'Lighting brightness'},kind:'number',current:mouseLed[1],min:1,max:10,step:1},
    ]});
    if(dongleLed.length===1&&[0,1].includes(dongleLed[0]))settingGroups.push({id:'dongleLed',label:{zh:'接收器指示灯',en:'Receiver indicator'},section:'lighting',fields:[
      {key:'enabled',label:{zh:'接收器指示灯开关',en:'Receiver indicator enabled'},kind:'boolean',current:dongleLed[0]},
    ]});
    const colorsKnown=dpiStageColors.every((color,index)=>color.length===4&&color[0]===index+1);
    const state: PulsarVDeviceState = {
      adapterId: 'pulsar-vmouse-config',
      model: this.match.model,
      protocolVersion: 'Pulsar vMouse report 14',
      connection: this.match.connection,
      hardwareVerified: false,
      identityVerified: false,
      writeMode: 'experimental-device',
      dpi:{current:active.x,min:50,max:42000,step:1,axes:active.bound ? 'xy' : 'x',stageAxes:Object.fromEntries(stages.map((stage,index)=>[index+1,stage.bound ? 'xy' : 'x'])),editableStages:stages.map((_stage,index)=>index+1)},
      activeDpiStage:{current:selection.active,options:stages.map((_stage,index)=>index+1)},
      pollingRate:{current:rate,options:[...PULSAR_V_POLLING_RATES]},
      ...(lod===undefined?{}:{liftOffDistance:{current:lod,options:PULSAR_V_LOD.map(([mm])=>mm)}}),
      ...(debounce===undefined?{}:{debounce:{current:debounce,min:0,max:4,step:2,values:PULSAR_V_DEBOUNCE.map(([ms])=>ms)}}),
      ...(sensorKnown?{motionSync:{current:sensorSettings[1]===1}}:{}),
      ...(settingGroups.length?{settingGroups}:{}),
      ...(colorsKnown?{dpiColors:{colors:dpiStageColors.map(([,r,g,b])=>({r,g,b}))}}:{}),
      ...(snapReply.length===1&&[0,1].includes(snapReply[0])?{angleSnapping:{current:snapReply[0]===1}}:{}),
      ...(angle===undefined?{}:{angleTuning:{current:angle,min:-30,max:30,step:1}}),
      evidenceLevel: 'source-reviewed-synthetic-tested',
      telemetry: {
        dpiStageColors,
        ...(mouseLed.length===2?{mouseLed:[...mouseLed]}:{}),
        ...(dongleLed.length===1?{dongleLed:dongleLed[0]}:{}),
        ...(snapReply.length===1?{angleSnapRaw:snapReply[0]}:{}),
        ...(tuneReply.length===2?{angleTuneRaw:[...tuneReply]}:{}),
        ...(sensorSettings.length===2?{sensorSettings:[...sensorSettings]}:{}),
        ...(lodReply.length===1?{liftOffDistanceRaw:lodReply[0]}:{}),
        ...(debounceReply.length===1?{debounceRaw:debounceReply[0]}:{}),
        firmware,
        activeProfile: profile,
        dpiX: active.x,
        dpiY: active.y,
        dpiStages: stages,
        activeStage: selection.active,
        pollingRateHz: rate,
        batteryPercent,
        charging,
        ...identity,
      },
    };
    if(publish){
      this.state=structuredClone(state);
      this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) }));this.check();
    }
    return structuredClone(state);
  }
  read(): Promise<PulsarVDeviceState> {
    return this.enqueue(() => this.readState());
  }

  private async submit(frame:Uint8Array<ArrayBuffer>) {
    await this.pause(this.interval);
    await this.bounded(()=>this.device.sendFeatureReport(14,frame));
    this.queried=true;
    // The official SET returns transport completion, not a device ACK.
    await this.pause(this.interval);
  }
  private sameSettings(a:PulsarVDeviceState,b:PulsarVDeviceState):boolean {
    const pick=(s:PulsarVDeviceState)=>{const t=s.telemetry;return [t.firmware,t.activeProfile,t.mouseProductId,t.wirelessConnected,t.activeStage,t.dpiStages,t.pollingRateHz,t.sensorSettings,t.liftOffDistanceRaw,t.debounceRaw,t.angleSnapRaw,t.angleTuneRaw,t.dpiStageColors,t.mouseLed,t.dongleLed];};
    return JSON.stringify(pick(a))===JSON.stringify(pick(b));
  }
  private change(kind:'dpi'|'dpi-stage'|'active-stage'|'rate'|'lod'|'debounce'|'motion-sync'|'angle-snap'|'angle-tune'|'sensor-mode',value:number,consent?:{confirm:true},requestedStage?:number):Promise<PulsarVDeviceState> {
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this Pulsar write.'));
    const valid=kind==='lod'?PULSAR_V_LOD.some(([mm])=>mm===value):Number.isInteger(value)&&(
      kind==='rate'?(PULSAR_V_POLLING_RATES as readonly number[]).includes(value):
      kind==='debounce'?PULSAR_V_DEBOUNCE.some(([ms])=>ms===value):
      ['motion-sync','angle-snap','sensor-mode'].includes(kind)?[0,1].includes(value):
      kind==='angle-tune'?value>=-30&&value<=30:kind==='active-stage'||value>=50&&value<=42000);
    if(!valid)return Promise.reject(new Error('Invalid Pulsar setting value.'));
    if(!this.state)return Promise.reject(new Error('Read the Pulsar configuration before writing.'));
    if(kind==='lod'&&!this.state.liftOffDistance)return Promise.reject(new Error('Pulsar LOD is unavailable in the displayed configuration.'));
    if(kind==='debounce'&&!this.state.debounce)return Promise.reject(new Error('Pulsar debounce is unavailable in the displayed configuration.'));
    if(kind==='motion-sync'&&(!this.state.motionSync||![0,1].includes(value)))return Promise.reject(new Error('Pulsar MotionSync is unavailable in the displayed configuration.'));
    if(kind==='angle-snap'&&!this.state.angleSnapping)return Promise.reject(new Error('Pulsar angle snapping is unavailable.'));
    if(kind==='angle-tune'&&!this.state.angleTuning)return Promise.reject(new Error('Pulsar angle tuning is unavailable.'));
    if(kind==='sensor-mode'&&!this.state.settingGroups?.some(group=>group.id==='sensorMode'))return Promise.reject(new Error('Pulsar sensor mode is unavailable.'));
    const targetStage=kind==='dpi'?this.state.activeDpiStage.current:kind==='dpi-stage'?requestedStage:undefined;
    if(kind==='dpi-stage'&&(!Number.isInteger(targetStage)||!this.state.dpi.editableStages?.includes(targetStage!)))return Promise.reject(new Error('Pulsar DPI stage is not enabled.'));
    if(kind==='active-stage'&&!this.state.activeDpiStage.options.includes(value))return Promise.reject(new Error('Pulsar DPI stage is not enabled.'));
    // Bind consent to the published settings now, not when this queue entry runs.
    const displayed=structuredClone(this.state);
    return this.enqueue(async()=>{
      if(!this.state||!this.sameSettings(displayed,this.state))throw new Error('Pulsar settings changed since this edit was requested. Reconnect and read again before applying the change.');
      const before=await this.readState(false);
      if(!this.sameSettings(displayed,before))throw new Error('Pulsar settings changed. Read again before applying the change.');
      if(kind==='dpi-stage'&&!before.dpi.editableStages?.includes(targetStage!))throw new Error('Pulsar DPI stage is not enabled.');
      if(kind==='active-stage'&&!before.activeDpiStage.options.includes(value))throw new Error('Pulsar DPI stage is not enabled.');
      const current=kind==='debounce'?before.debounce!.current:kind==='angle-snap'?Number(before.angleSnapping!.current):kind==='angle-tune'?before.angleTuning!.current:kind==='sensor-mode'?before.telemetry.sensorSettings![0]:kind==='lod'?before.liftOffDistance!.current:kind==='motion-sync'?Number(before.motionSync!.current):kind==='rate'?before.pollingRate.current:kind==='active-stage'?before.activeDpiStage.current
        :before.telemetry.dpiStages[targetStage!-1].x;
      const targetDpiStage=kind==='dpi'||kind==='dpi-stage'?before.telemetry.dpiStages[targetStage!-1]:undefined;
      if(current===value&&(!targetDpiStage?.bound||targetDpiStage.y===value)){
        this.state=structuredClone(before);
        this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(before)}));this.check();
        return before;
      }
      const expected=structuredClone(before);
      if(kind==='dpi'||kind==='dpi-stage'){
        const active=expected.telemetry.activeStage,stage=expected.telemetry.dpiStages[targetStage!-1];
        stage.x=value;if(stage.bound)stage.y=value;
        await this.submit(encodePulsarVDpiWrite(targetStage!,stage.x,stage.y,stage.bound));
        // The official DPI setter re-submits the same count and active stage.
        // Check they are still current before this second command.
        const profile=decodePulsarVProfile(await this.query('profile'));
        const selection=decodePulsarVSelection(await this.query('dpi-selection'));
        const identity=await this.identity();
        if(profile!==before.telemetry.activeProfile||selection.count!==before.telemetry.dpiStages.length||selection.active!==active
          ||identity.wirelessConnected!==before.telemetry.wirelessConnected)throw new Error('Pulsar context changed after DPI submission. Reconnect to inspect the device.');
        await this.submit(encodePulsarVSelectionWrite(selection.count,active));
      }else if(kind==='lod'){
        expected.telemetry.liftOffDistanceRaw=PULSAR_V_LOD.find(([mm])=>mm===value)![1];
        await this.submit(encodePulsarVLodWrite(value));
      }else if(kind==='debounce'){
        expected.telemetry.debounceRaw=PULSAR_V_DEBOUNCE.find(([ms])=>ms===value)![1];
        await this.submit(encodePulsarVDebounceWrite(value));
      }else if(kind==='motion-sync'){
        expected.telemetry.sensorSettings![1]=value;
        await this.submit(encodePulsarVMotionSyncWrite(before.telemetry.sensorSettings![0],value===1));
      }else if(kind==='sensor-mode'){
        expected.telemetry.sensorSettings![0]=value;
        await this.submit(encodePulsarVMotionSyncWrite(value,before.telemetry.sensorSettings![1]===1));
      }else if(kind==='angle-snap'){
        expected.telemetry.angleSnapRaw=value;
        await this.submit(encodePulsarVAngleSnapWrite(value===1));
      }else if(kind==='angle-tune'){
        expected.telemetry.angleTuneRaw=[Number(value!==0),value&255];
        await this.submit(encodePulsarVAngleTuneWrite(value));
      }else if(kind==='active-stage'){
        expected.telemetry.activeStage=value;
        await this.submit(encodePulsarVSelectionWrite(expected.telemetry.dpiStages.length,value));
      }else{expected.telemetry.pollingRateHz=value;await this.submit(encodePulsarVPollingWrite(value));}
      const after=await this.readState(false);
      if(!this.sameSettings(expected,after))throw new Error('Pulsar write readback did not match. Reconnect to inspect the device.');
      this.state=structuredClone(after);
      this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(after)}));this.check();return after;
    });
  }
  setDpi(value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState> {return this.change('dpi',value,consent);}
  setDpiStage(stage:number,value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState> {return this.change('dpi-stage',value,consent,stage);}
  setActiveDpiStage(stage:number,consent?:{confirm:true}):Promise<PulsarVDeviceState> {return this.change('active-stage',stage,consent);}
  setPollingRate(value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState> {return this.change('rate',value,consent);}

  setLiftOffDistance(value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState>{return this.change('lod',value,consent);}
  setDebounce(value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState>{return this.change('debounce',value,consent);}
  setMotionSync(value:boolean,consent?:{confirm:true}):Promise<PulsarVDeviceState>{
    if(typeof value!=='boolean')return Promise.reject(new Error('Pulsar MotionSync requires a boolean.'));
    return this.change('motion-sync',Number(value),consent);
  }

  setAngleSnapping(value:boolean,consent?:{confirm:true}):Promise<PulsarVDeviceState>{
    if(typeof value!=='boolean')return Promise.reject(new Error('Pulsar angle snapping requires a boolean.'));
    return this.change('angle-snap',Number(value),consent);
  }
  setAngleTuning(value:number,consent?:{confirm:true}):Promise<PulsarVDeviceState>{return this.change('angle-tune',value,consent);}
  setSettingGroup(id:string,values:Record<string,number>,consent?:{confirm:true}):Promise<PulsarVDeviceState>{
    if(id==='mouseLed'||id==='dongleLed')return this.setLighting(id,values,consent);
    if(id==='sensorMode'){
      if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==1||!Object.hasOwn(values,'mode'))return Promise.reject(new Error('Unsupported Pulsar setting group.'));
      return this.change('sensor-mode',values.mode,consent);
    }
    return Promise.reject(new Error('Unsupported Pulsar setting group.'));
  }

  private setLighting(id:'mouseLed'|'dongleLed',values:Record<string,number>,consent?:{confirm:true}):Promise<PulsarVDeviceState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this Pulsar write.'));
    const keys=id==='mouseLed'?['enabled','brightness']:['enabled'];
    if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==keys.length
      ||!keys.every(key=>Object.hasOwn(values,key))||![0,1].includes(values.enabled))return Promise.reject(new Error('Invalid Pulsar lighting group.'));
    // Copy the complete requested group before enqueueing; caller drafts can change.
    const enabled=values.enabled,brightness=values.brightness;
    let frame:Uint8Array<ArrayBuffer>;
    try{frame=id==='mouseLed'?encodePulsarVMouseLedWrite(enabled===1,brightness):encodePulsarVDongleLedWrite(enabled===1);}catch(error){return Promise.reject(error);}
    if(!this.state?.settingGroups?.some(group=>group.id===id)||(id==='dongleLed'&&this.match.connection!=='receiver'))return Promise.reject(new Error('Pulsar lighting is unavailable in the displayed configuration.'));
    const displayed=structuredClone(this.state);
    return this.enqueue(async()=>{
      if(!this.state||!this.sameSettings(displayed,this.state))throw new Error('Pulsar settings changed since this lighting edit was requested.');
      const before=await this.readState(false);
      if(!this.sameSettings(displayed,before))throw new Error('Pulsar settings changed before the lighting edit.');
      const expected=structuredClone(before);
      if(id==='mouseLed')expected.telemetry.mouseLed=[enabled,brightness];else expected.telemetry.dongleLed=enabled;
      if(!this.sameSettings(expected,before)){
        await this.submit(frame);
        const after=await this.readState(false);
        if(!this.sameSettings(expected,after))throw new Error('Pulsar lighting write readback did not match. Reconnect to inspect the device.');
        this.state=structuredClone(after);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(after)}));this.check();return after;
      }
      this.state=structuredClone(before);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(before)}));this.check();return before;
    });
  }

  setDpiColor(stage:number,values:{r:number;g:number;b:number},consent?:{confirm:true}):Promise<PulsarVDeviceState>{
    if(consent?.confirm!==true)return Promise.reject(new Error('Confirm this Pulsar write.'));
    if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==3||!(['r','g','b'] as const).every(key=>Object.hasOwn(values,key)&&Number.isInteger(values[key])&&values[key]>=0&&values[key]<=255))return Promise.reject(new Error('Invalid Pulsar DPI color.'));
    if(!this.state?.dpiColors||!Number.isInteger(stage)||stage<1||stage>this.state.dpiColors.colors.length)return Promise.reject(new Error('Pulsar DPI stage color is unavailable.'));
    const displayed=structuredClone(this.state),color=[stage,values.r,values.g,values.b];
    return this.enqueue(async()=>{
      if(!this.state||!this.sameSettings(displayed,this.state))throw new Error('Pulsar settings changed since this color edit was requested.');
      const before=await this.readState(false);
      if(!this.sameSettings(displayed,before))throw new Error('Pulsar settings changed before the color edit.');
      if(JSON.stringify(before.telemetry.dpiStageColors[stage-1])===JSON.stringify(color)){
        this.state=structuredClone(before);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(before)}));this.check();return before;
      }
      const expected=structuredClone(before);expected.telemetry.dpiStageColors[stage-1]=color;
      await this.submit(encodePulsarVDpiColorWrite(stage,color[1],color[2],color[3]));
      const after=await this.readState(false);
      if(!this.sameSettings(expected,after))throw new Error('Pulsar color write readback did not match. Reconnect to inspect the device.');
      this.state=structuredClone(after);this.dispatchEvent(new CustomEvent('statechange',{detail:structuredClone(after)}));this.check();return after;
    });
  }

  cancel(): void {
    this.fail(new Error('Pulsar session cancelled.'));
  }

  async disconnect(): Promise<void> {
    this.cancel();
    await this.close();
  }
}

export function createPulsarVSession(device: HidDevice, options: PulsarVSessionOptions = {}): PulsarVReadSession {
  const match = matchPulsarVAdapter(device);
  const feature = device as FeatureDevice;
  if (!match || typeof feature.open !== 'function' || typeof feature.close !== 'function' || typeof feature.sendFeatureReport !== 'function' || typeof feature.receiveFeatureReport !== 'function') {
    throw new Error('No reviewed Pulsar vMouse configuration adapter matches this device.');
  }
  return new Session(feature, match, { ...options });
}
