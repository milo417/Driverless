import { createHidCloser } from './hid-close';
import type { HidApi, HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceSettingGroup } from './settings-types';
import { endgameCandidate, endgameDpiValues, validEndgameDpi, type EndgameCandidate } from './endgame-candidates';
import { ENDGAME_REPORT, readEndgameConfig, decodeEndgameFeature, encodeEndgameConfigQuery, encodeEndgameDpiStage, encodeEndgameDpiAxes, encodeEndgamePolling, encodeEndgameLiftOffDistance, encodeEndgameMotionSync, encodeEndgameForceMaxSensorFps, encodeEndgameSensorTuning, sameEndgameConfig, type EndgameConfig } from './endgame-codec';
import type { DeviceRuntimeState } from './runtime';

export interface EndgameAdapterMatch {
  adapterId:'endgame-op1-config'; model:string; vendorId:number; productId:number;
  connection:'wired'; hardwareVerified:false; writeMode:'experimental-device'; evidence:string[];
}
export interface EndgameDeviceState {
  adapterId:'endgame-op1-config'; model:string; protocolVersion:string; connection:'wired';
  hardwareVerified:false; identityVerified:false;
  /** 'read-only' whenever a field in the reply could not be decoded. */
  writeMode:'experimental-device' | 'read-only';
  evidenceLevel:'source-reviewed-synthetic-tested';
  /** Withheld whole when the stage table cannot be trusted; never published short. */
  dpiStageControls?:{min:number; max:number; step:number; values?:number[]; stages:{stage:number; value:number}[]; axes:'xy'};
  pollingRate?:{current:number; options:number[]};
  liftOffDistance?:{current:number; options:number[]};
  motionSync?:{current:boolean};
  settingGroups?:DeviceSettingGroup[];
  /** Names the field that could not be read. Present only alongside writeMode 'read-only'. */
  featureIssues?:DeviceRuntimeState['featureIssues'];
  telemetry:{dpiStages?:{x:number; y:number}[]; pollingRateHz?:number};
}
export interface EndgameSessionOptions {hidApi?:HidApi; timeoutMs?:number; confirmRead?:boolean}
export interface EndgameSession extends EventTarget {
  connect():Promise<EndgameDeviceState>; read():Promise<EndgameDeviceState>;
  setDpi(value:number, consent?:{confirm:true}):Promise<never>;
  setDpiStage(stage:number, value:number, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setPollingRate(value:number, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setLiftOffDistance(value:number, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setMotionSync(value:boolean, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setSettingGroup(id:string, values:Record<string,number>, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  cancel():void; disconnect():Promise<void>;
}
interface FeatureDevice extends HidDevice {
  opened:boolean; open():Promise<void>; close():Promise<void>;
  sendFeatureReport(id:number, data:BufferSource):Promise<void>;
  receiveFeatureReport(id:number):Promise<DataView>;
}
const OWNERS = new WeakMap<object, symbol>();
class ReadOnlyWriteError extends Error {}

function reportBytes(report:HidReport):number {
  if (!report || !Array.isArray(report.items) || report.items.length < 1 || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount) || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 4096) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchEndgameAdapter(device:HidDevice):EndgameAdapterMatch | null {
  if (!device || device.vendorId !== 0x3367 || !Number.isInteger(device.productId) || !Array.isArray(device.collections) || !device.collections.length || device.collections.length > 32) return null;
  const candidate = endgameCandidate(device.productId);
  if (!candidate) return null;
  let channelCount = 0; let configCount = 0; let commandCount = 0;
  for (const collection of device.collections) {
    if (!collection || !Array.isArray(collection.featureReports) || !Array.isArray(collection.children) || !Number.isInteger(collection.usagePage) || !Number.isInteger(collection.usage)) return null;
    // WebHID top-level report lists already flatten their nested collections.
    const config = collection.featureReports.filter(report => report?.reportId === ENDGAME_REPORT.config);
    const command = collection.featureReports.filter(report => report?.reportId === ENDGAME_REPORT.command);
    configCount += config.length; commandCount += command.length;
    if (collection.usagePage === 0xff01 && collection.usage === 2 && config.length === 1 && command.length === 1 && reportBytes(config[0]) === 1040 && reportBytes(command[0]) === 63) channelCount++;
    const queue:{collection:HidCollection; depth:number}[] = collection.children.map(child => ({collection:child, depth:1}));
    let count = 0;
    while (queue.length) {
      const item = queue.shift()!;
      if (++count > 64 || item.depth > 8 || !item.collection || !Array.isArray(item.collection.children)) return null;
      queue.push(...item.collection.children.map(child => ({collection:child, depth:item.depth + 1})));
    }
  }
  if (channelCount !== 1 || configCount !== 1 || commandCount !== 1) return null;
  return {adapterId:'endgame-op1-config', model:candidate.model, vendorId:device.vendorId, productId:device.productId,
    connection:'wired', hardwareVerified:false, writeMode:'experimental-device', evidence:[candidate.sourceUrl]};
}

class Session extends EventTarget implements EndgameSession {
  private closer?:()=>Promise<void>;
  private readonly token = Symbol('endgame-session');
  private readonly aborter = new AbortController();
  private readonly timeout:number;
  private readonly hidApi?:HidApi;
  private readonly candidate:EndgameCandidate;
  private tail:Promise<unknown> = Promise.resolve();
  private opening?:Promise<void>;

  private owned = false;
  private failure?:Error;
  private state?:EndgameDeviceState;
  private publishedConfig?:EndgameConfig;

  constructor(private readonly device:FeatureDevice, private readonly match:EndgameAdapterMatch, private readonly options:EndgameSessionOptions) {
    super(); this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid Endgame timeout.');
    this.candidate = endgameCandidate(match.productId)!;
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?:HidApi}).hid);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }

  private onUnplug = (event:Event):void => {
    if ((event as Event & {device:HidDevice}).device === this.device) this.end(new Error('Endgame device disconnected.'));
  };

  private check():void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for experimental Endgame reads.');
    const current = matchEndgameAdapter(this.device);
    if (!current || current.productId !== this.match.productId) throw new Error('Endgame identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('Endgame session ownership changed.');
  }

  private connected():void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the Endgame device first.');
  }

  private end(error:Error):void {
    if (this.failure) return;
    this.failure = error; this.state = undefined; this.publishedConfig = undefined; this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect', this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect', {detail:error}));
    void this.close().catch(() => undefined);
  }

  private close():Promise<void> {
    this.closer ??= createHidCloser({
      device:this.device, ownsDevice:() => this.owned && OWNERS.get(this.device) === this.token,
      opening:() => this.opening,
      release:() => { if (OWNERS.get(this.device) === this.token) OWNERS.delete(this.device); this.owned = false; },
      timeoutMs:this.timeout, label:'Endgame',
    });
    return this.closer();
  }

  private async io<T>(operation:()=>Promise<T>):Promise<T> {
    this.check();
    let timer:ReturnType<typeof setTimeout> | undefined;
    let abort:()=>void = () => undefined;
    try {
      const value = await Promise.race([Promise.resolve().then(() => {this.check(); return operation();}), new Promise<never>((_, reject) => {
        abort = () => reject(this.failure ?? new Error('Endgame session cancelled.'));
        this.aborter.signal.addEventListener('abort', abort, {once:true});
        timer = setTimeout(() => {const error = new Error('Endgame communication timed out. Reconnect before retrying.'); this.end(error); reject(error);}, this.timeout);
      })]);
      this.check(); return value;
    } finally {clearTimeout(timer); this.aborter.signal.removeEventListener('abort', abort);}
  }

  private delay(milliseconds:number):Promise<void> {
    this.check();
    return new Promise((resolve, reject) => {
      const abort = () => {clearTimeout(timer); reject(this.failure ?? new Error('Endgame session cancelled.'));};
      const timer = setTimeout(() => {this.aborter.signal.removeEventListener('abort', abort); resolve();}, milliseconds);
      this.aborter.signal.addEventListener('abort', abort, {once:true});
    });
  }

  private enqueue<T>(operation:()=>Promise<T>):Promise<T> {
    const task = this.tail.then(async () => {
      try {this.check(); return await operation();}
      catch (error) {const failure = error instanceof Error ? error : new Error(String(error)); if (!(failure instanceof ReadOnlyWriteError)) this.end(failure); throw failure;}
    });
    this.tail = task.catch(() => undefined); return task;
  }

  private async receive(reportId:number):Promise<Uint8Array> {
    this.connected();
    for (let attempt = 0; attempt < 10; attempt++) {
      const reply = decodeEndgameFeature(await this.io(() => this.device.receiveFeatureReport(reportId)), reportId);
      if (reply.status === 'ready') return reply.payload;
      if (attempt < 9) await this.delay(100);
    }
    throw new Error('Endgame device stayed busy. Reconnect before retrying.');
  }

  private async readConfig():Promise<EndgameConfig> {
    this.connected();
    await this.io(() => this.device.sendFeatureReport(ENDGAME_REPORT.command, encodeEndgameConfigQuery()));
    await this.delay(80);
    return readEndgameConfig(await this.receive(ENDGAME_REPORT.config), this.candidate);
  }

  private async stableConfig():Promise<EndgameConfig> {
    const before = await this.readConfig(); const after = await this.readConfig();
    if (!sameEndgameConfig(before.bytes, after.bytes)) throw new Error('Endgame configuration changed during the read. Reconnect to refresh.');
    return after;
  }

  private publish(config:EndgameConfig):EndgameDeviceState {
    this.connected();
    const settingGroups:DeviceSettingGroup[]=[];
    const dpiValues = endgameDpiValues(this.candidate);
    for (const [index, pair] of (config.stagesUsable ? config.stages.slice(0, config.enabledStages) : []).entries()) {
      const stage = index + 1;
      settingGroups.push({id:`endgame-dpi-${stage}-axes`, label:{zh:`存储档位 ${stage} 独立轴`,en:`Stored stage ${stage} axes`},section:'performance',
        description:{zh:'分别保存 X、Y；两个值相等时同步双轴。当前运行档位尚未确认。',en:'Save X and Y separately; equal values link both axes. The running stage is not reported.'},
        fields:(['x','y'] as const).map(key=>({key,label:{zh:`档位 ${stage} ${key.toUpperCase()}`,en:`Stage ${stage} ${key.toUpperCase()}`},kind:'number',current:pair[key],
          min:this.candidate.dpiMin,max:this.candidate.dpiMax,step:this.candidate.dpiStep,unit:'DPI',...(dpiValues?{options:dpiValues}:{})}))});
    }
    if(config.forceMaxSensorFps!==undefined)settingGroups.push({id:'forceMaxSensorFps',label:{zh:'强制传感器最高帧率',en:'Force max Sensor FPS'},section:'performance',fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean',current:Number(config.forceMaxSensorFps)}]});
    if(config.cpiDownshift!==undefined)settingGroups.push({id:'cpiDownshift',label:{zh:'CPI 降档调节',en:'CPI Downshift Tuning'},section:'performance',fields:[{key:'mode',label:{zh:'模式',en:'Mode'},kind:'number',current:config.cpiDownshift,options:[2,3,1,0],optionLabels:{
      2:{zh:'强制关闭',en:'Force Off'},3:{zh:'仅轻度计时',en:'Light Timer Only'},1:{zh:'仅中度计时',en:'Medium Timer Only'},0:{zh:'默认',en:'Default'},
    }}]});
    if(config.smoothing!==undefined)settingGroups.push({id:'smoothing',label:{zh:'平滑调节',en:'Smoothing Tuning'},section:'performance',fields:[{key:'mode',label:{zh:'模式',en:'Mode'},kind:'number',current:config.smoothing,options:[2,0,1],optionLabels:{
      2:{zh:'强制关闭',en:'Force Off'},0:{zh:'关闭波纹抑制',en:'Ripple Control Off'},1:{zh:'开启波纹抑制',en:'Ripple Control On'},
    }}]});
    const rate = config.pollingRateHz;
    const state:EndgameDeviceState = {adapterId:'endgame-op1-config', model:this.match.model, protocolVersion:'Endgame Gear A0/A1 configuration', connection:'wired',
      hardwareVerified:false, identityVerified:false, evidenceLevel:'source-reviewed-synthetic-tested',
      // Every write re-emits the whole 1024-byte body, so one undecoded field stops all of them.
      writeMode:config.issues.length ? 'read-only' : 'experimental-device',
      ...(config.stagesUsable ? {dpiStageControls:{min:this.candidate.dpiMin, max:this.candidate.dpiMax, step:this.candidate.dpiStep, axes:'xy',
        ...(endgameDpiValues(this.candidate) ? {values:endgameDpiValues(this.candidate)} : {}),
        stages:config.stages.slice(0, config.enabledStages).map((entry, index) => ({stage:index + 1, value:entry.x}))}} : {}),
      // OP1 hides 8000 Hz while Motion Sync is stored, except when 8000 Hz is the observed current rate: the shared
      // control validator requires the current value in options, so dropping it would block lowering the rate.
      ...(!config.glassMode && rate !== undefined ? {pollingRate:{current:rate, options:this.candidate.pollingRates.filter(entry => !(this.candidate.family === 'op1-8k' && entry === 8000 && config.motionSync && rate !== 8000))}} : {}),
      ...(config.liftOffDistance === undefined || !config.liftOffDistanceOptions ? {} : {liftOffDistance:{current:config.liftOffDistance, options:[...config.liftOffDistanceOptions]}}),
      ...(config.motionSyncWritable ? {motionSync:{current:config.motionSync}} : {}),
      ...(settingGroups.length?{settingGroups}:{}),
      ...(config.issues.length ? {featureIssues:config.issues.map(issue => ({
        feature:issue.field === 'polling-divider' ? 'polling-rate' as const : 'dpi' as const, kind:'limitation' as const,
        label:issue.field === 'polling-divider' ? {zh:'回报率暂不可读', en:'Polling rate unreadable'} : {zh:'DPI 档位暂不可读', en:'DPI stages unreadable'},
        message:`Endgame ${issue.field} at body byte ${issue.offset}: ${issue.reason}`}))} : {}),
      // Withheld whole rather than shortened: a partial list would read as if a later
      // stage's value belonged to an earlier stage number.
      telemetry:{...(config.stagesUsable ? {dpiStages:config.stages.map(({x, y}) => ({x, y}))} : {}), ...(rate === undefined ? {} : {pollingRateHz:rate})}};
    this.state = structuredClone(state);
    this.publishedConfig = structuredClone(config);
    this.dispatchEvent(new CustomEvent('statechange', {detail:structuredClone(state)}));
    return structuredClone(state);
  }

  connect():Promise<EndgameDeviceState> {
    return this.enqueue(async () => {
      if (!this.state) {
        if (this.device.opened || OWNERS.has(this.device)) throw new Error('Endgame device is already open or opening in another session.');
        OWNERS.set(this.device, this.token); this.owned = true;
        await this.io(() => {this.opening = this.device.open(); return this.opening;});
      }
      return this.publish(await this.stableConfig());
    });
  }
  read():Promise<EndgameDeviceState> {return this.enqueue(async () => this.publish(await this.stableConfig()));}
  setDpi():Promise<never> {return Promise.reject(new Error('The running Endgame DPI stage is not reported. Select a specific DPI stage to edit.'));}

  /** Every setter funnels through write(), so one gate here covers all of them. */
  private requireWritableRead(config:EndgameConfig):void {
    if (config.issues.length) throw new ReadOnlyWriteError(`This Endgame device is read-only because a field could not be decoded: ${config.issues.map(issue => issue.reason).join('; ')}`);
  }

  private async write(displayed:EndgameConfig, build:(config:EndgameConfig)=>{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array}):Promise<EndgameDeviceState> {
    this.requireWritableRead(displayed);
    if (!this.publishedConfig || !sameEndgameConfig(displayed.bytes, this.publishedConfig.bytes)) throw new Error('Endgame configuration changed since this edit was requested. Reconnect to refresh before editing.');
    const config = await this.stableConfig();
    // Re-checked on the fresh read: the displayed snapshot is not trusted at the write boundary.
    this.requireWritableRead(config);
    if (!sameEndgameConfig(config.bytes, displayed.bytes)) throw new Error('Endgame configuration changed since it was displayed. Reconnect to refresh before editing.');
    const {frame, expected} = build(config);
    if (sameEndgameConfig(config.bytes, expected)) return this.publish(config);
    await this.io(() => this.device.sendFeatureReport(ENDGAME_REPORT.config, frame));
    await this.delay(300);
    await this.receive(ENDGAME_REPORT.command);
    const confirmed = await this.stableConfig();
    if (!sameEndgameConfig(confirmed.bytes, expected)) throw new Error('Endgame configuration readback mismatch. The device may have changed; reconnect to read it.');
    return this.publish(confirmed);
  }

  setDpiStage(stage:number, value:number, consent?:{confirm:true}):Promise<EndgameDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Endgame writes.'));
    if (!this.state) return Promise.reject(this.failure ?? new Error('Connect the Endgame device first.'));
    try {if (this.publishedConfig) this.requireWritableRead(this.publishedConfig);} catch (error) {return Promise.reject(error);}
    if (!this.state.dpiStageControls?.stages.some(entry => entry.stage === stage) || !validEndgameDpi(this.candidate, value)) return Promise.reject(new Error('Unsupported Endgame DPI stage, value or step.'));
    if (!this.publishedConfig) return Promise.reject(new Error('Read the Endgame configuration before writing.'));
    const displayed = structuredClone(this.publishedConfig);
    return this.enqueue(() => this.write(displayed, config => encodeEndgameDpiStage(config, this.candidate, stage, value)));
  }
  setPollingRate(value:number, consent?:{confirm:true}):Promise<EndgameDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Endgame writes.'));
    if (!this.state) return Promise.reject(this.failure ?? new Error('Connect the Endgame device first.'));
    try {if (this.publishedConfig) this.requireWritableRead(this.publishedConfig);} catch (error) {return Promise.reject(error);}
    if (!this.candidate.pollingRates.includes(value)) return Promise.reject(new Error('Unsupported Endgame polling rate.'));
    if (!this.publishedConfig) return Promise.reject(new Error('Read the Endgame configuration before writing.'));
    const displayed = structuredClone(this.publishedConfig);
    // Reject constraints already visible to the user without poisoning the queue.
    try {encodeEndgamePolling(displayed, this.candidate, value);}
    catch (error) {return Promise.reject(error);}
    return this.enqueue(() => this.write(displayed, config => encodeEndgamePolling(config, this.candidate, value)));
  }
  private controlChange(kind:'liftOffDistance'|'motionSync', value:number|boolean, consent?:{confirm:true}):Promise<EndgameDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Endgame writes.'));
    try {if (this.publishedConfig) this.requireWritableRead(this.publishedConfig);} catch (error) {return Promise.reject(error);}
    if (!this.state?.[kind] || !this.publishedConfig) return Promise.reject(this.failure ?? new Error('This Endgame control is unavailable in the displayed configuration.'));
    const displayed = structuredClone(this.publishedConfig);
    const build = (config:EndgameConfig) => kind === 'liftOffDistance'
      ? encodeEndgameLiftOffDistance(config, this.candidate, value as number)
      : encodeEndgameMotionSync(config, this.candidate, value as boolean);
    try {build(displayed);} catch (error) {return Promise.reject(error);}
    return this.enqueue(() => this.write(displayed, build));
  }
  setLiftOffDistance(value:number, consent?:{confirm:true}):Promise<EndgameDeviceState> {return this.controlChange('liftOffDistance', value, consent);}
  setMotionSync(value:boolean, consent?:{confirm:true}):Promise<EndgameDeviceState> {return this.controlChange('motionSync', value, consent);}
  setSettingGroup(id:string, values:Record<string,number>, consent?:{confirm:true}):Promise<EndgameDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Endgame writes.'));
    try {if (this.publishedConfig) this.requireWritableRead(this.publishedConfig);} catch (error) {return Promise.reject(error);}
    const group = this.state?.settingGroups?.find(entry => entry.id === id);
    if (!group || !this.publishedConfig) return Promise.reject(this.failure ?? new Error('This Endgame setting group is unavailable in the displayed configuration.'));
    const axes = /^endgame-dpi-([1-4])-axes$/.exec(id);
    if (axes) {
      if (!values || Array.isArray(values) || Object.getPrototypeOf(values) !== Object.prototype || Object.keys(values).length !== 2
        || !Object.hasOwn(values,'x') || !Object.hasOwn(values,'y') || !validEndgameDpi(this.candidate,values.x) || !validEndgameDpi(this.candidate,values.y)) return Promise.reject(new Error('Invalid Endgame axis values.'));
      const displayed = structuredClone(this.publishedConfig), stage = Number(axes[1]), {x,y} = values;
      return this.enqueue(() => this.write(displayed, config => encodeEndgameDpiAxes(config,this.candidate,stage,x,y)));
    }
    if(!['forceMaxSensorFps','cpiDownshift','smoothing'].includes(id))return Promise.reject(new Error('Unknown Endgame setting group.'));
    const key=id==='forceMaxSensorFps'?'enabled':'mode';
    if(!values||Array.isArray(values)||Object.getPrototypeOf(values)!==Object.prototype||Object.keys(values).length!==1||!Object.hasOwn(values,key)||!Number.isInteger(values[key])||values[key]<0||values[key]>(id==='forceMaxSensorFps'?1:id==='cpiDownshift'?3:2))return Promise.reject(new Error('Invalid Endgame setting group values.'));
    const displayed=structuredClone(this.publishedConfig),value=values[key];
    const build=(config:EndgameConfig)=>id==='forceMaxSensorFps'?encodeEndgameForceMaxSensorFps(config,this.candidate,value===1):encodeEndgameSensorTuning(config,this.candidate,id as 'cpiDownshift'|'smoothing',value);
    try {build(displayed);} catch (error) {return Promise.reject(error);}
    return this.enqueue(() => this.write(displayed, build));
  }
  cancel():void {this.end(new Error('Endgame session cancelled.'));}
  async disconnect():Promise<void> {this.cancel(); await this.close();}
}

export function createEndgameSession(device:HidDevice, options:EndgameSessionOptions = {}):EndgameSession {
  const match = matchEndgameAdapter(device); const feature = device as FeatureDevice;
  if (!match || !['open', 'close', 'sendFeatureReport', 'receiveFeatureReport'].every(key => typeof feature[key as keyof FeatureDevice] === 'function')) throw new Error('No reviewed Endgame configuration adapter matches this HID device.');
  return new Session(feature, match, {...options});
}
