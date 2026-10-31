import { type EndgameAdapterMatch, matchEndgameAdapter } from './endgame-match';
export { type EndgameAdapterMatch, matchEndgameAdapter } from './endgame-match';
import { createHidCloser } from './hid-close';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceKeyboardBinding, DeviceSettingGroup } from './settings-types';
import type { DeviceRuntimeState } from './runtime';
import { endgameCandidate, endgameDpiValues, validEndgameDpi, type EndgameCandidate } from './endgame-candidates';
import { ENDGAME_REPORT, ENDGAME_MULTICLICK_VALUES, decodeEndgameClickSettings, encodeEndgameClickSetting, encodeEndgameSlamclick, decodeEndgameSensorSwitches, encodeEndgameSensorSwitch, ENDGAME_BUTTON_ACTIONS, ENDGAME_BUTTON_LABELS, ENDGAME_KEYBOARD_ACTION_ID, ENDGAME_KEYBOARD_USAGES, decodeEndgameButtonRecords, encodeEndgameButtonAction, encodeEndgameKeyboardBinding, decodeEndgameConfig, decodeEndgameFeature, encodeEndgameConfigQuery, encodeEndgameDpiStage, encodeEndgameDpiAxes, encodeEndgamePolling, encodeEndgameLiftOffDistance, encodeEndgameMotionSync, encodeEndgameForceMaxSensorFps, encodeEndgameSensorTuning, sameEndgameConfig, type EndgameConfig, type EndgameSensorSwitch } from './endgame-codec';
export interface EndgameDeviceState {
  adapterId:'endgame-op1-config'; model:string; protocolVersion:string; connection:'wired';
  hardwareVerified:false; identityVerified:false; writeMode:'experimental-device';
  evidenceLevel:'source-reviewed-synthetic-tested';
  dpiStageControls:{min:number; max:number; step:number; values?:number[]; stages:{stage:number; value:number}[]; axes:'xy'};
  pollingRate?:{current:number; options:number[]};
  liftOffDistance?:{current:number; options:number[]};
  motionSync?:{current:boolean};
  settingGroups?:DeviceSettingGroup[];
  buttonActions?:DeviceRuntimeState['buttonActions'];
  featureIssues?:DeviceRuntimeState['featureIssues'];
  telemetry:{dpiStages:{x:number; y:number}[]; pollingRateHz:number; buttonAssignments?:{id:number;type:number;data:number[]}[]};
}
export interface EndgameSessionOptions {hidApi?:HidApi; timeoutMs?:number; confirmRead?:boolean}
export interface EndgameSession extends EventTarget {
  connect():Promise<EndgameDeviceState>; read():Promise<EndgameDeviceState>;
  setDpi(value:number, consent?:{confirm:true}):Promise<never>;
  setDpiStage(stage:number, value:number, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setPollingRate(value:number, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setLiftOffDistance(value:number, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setMotionSync(value:boolean, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setButtonAction(button:number, actionId:string, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setKeyboardBinding(button:number, binding:DeviceKeyboardBinding, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  setSettingGroup(id:string, values:Record<string,number>, consent?:{confirm:true}):Promise<EndgameDeviceState>;
  cancel():void; disconnect():Promise<void>;
}
interface FeatureDevice extends HidDevice {
  opened:boolean; open():Promise<void>; close():Promise<void>;
  sendFeatureReport(id:number, data:BufferSource):Promise<void>;
  receiveFeatureReport(id:number):Promise<DataView>;
}
const OWNERS = new WeakMap<object, symbol>();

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
      catch (error) {const failure = error instanceof Error ? error : new Error(String(error)); this.end(failure); throw failure;}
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
    return decodeEndgameConfig(await this.receive(ENDGAME_REPORT.config), this.candidate);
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
    for (const [index, pair] of config.stages.slice(0, config.enabledStages).entries()) {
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
    const sensorSwitches=decodeEndgameSensorSwitches(config,this.candidate);
    for (const [id,labels] of [
      ['angleSnapping',{zh:'角度修正',en:'Angle Snapping'}],
      ['motionJitterFilter',{zh:'移动抖动过滤',en:'Motion Jitter Filter'}],
      ['rippleControl',{zh:'波纹抑制',en:'Ripple Control'}],
    ] as const) {
      const current=sensorSwitches[id];
      if (current!==undefined) settingGroups.push({id,section:'performance',label:labels,
        fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean',current:Number(current)}]});
    }
    const clickSettings=decodeEndgameClickSettings(config,this.candidate);
    for (const side of ['left','right'] as const) {
      const current=clickSettings[side];
      if (current !== undefined) settingGroups.push({id:`endgame-${side}-multiclick`,section:'buttons',
        label:{zh:`${side === 'left' ? '左' : '右'}主键多次点击过滤`,en:`${side === 'left' ? 'Left' : 'Right'} Button Multiclick Filter`},
        description:{zh:'数字为无单位的过滤设置；GX 模式与数字过滤互斥。未经实机验证。',en:'Unitless filter values; GX modes replace the numeric filter. Not hardware verified.'},
        fields:[{key:'value',label:{zh:'过滤值 / GX 模式',en:'Filter value / GX mode'},kind:'number',current,options:[...ENDGAME_MULTICLICK_VALUES],
          optionLabels:{240:{zh:'GX 安全模式',en:'GX Safe Mode'},241:{zh:'GX 速度模式',en:'GX Speed Mode'}}}]});
    }
    if (clickSettings.slamclick !== undefined) settingGroups.push({id:'endgame-slamclick',section:'buttons',label:{zh:'落地点击过滤',en:'Slamclick Filter'},
      fields:[{key:'enabled',label:{zh:'启用',en:'Enabled'},kind:'boolean',current:Number(clickSettings.slamclick)}]});
    const state:EndgameDeviceState = {adapterId:'endgame-op1-config', model:this.match.model, protocolVersion:'Endgame Gear A0/A1 configuration', connection:'wired',
      hardwareVerified:false, identityVerified:false, writeMode:'experimental-device', evidenceLevel:'source-reviewed-synthetic-tested',
      dpiStageControls:{min:this.candidate.dpiMin, max:this.candidate.dpiMax, step:this.candidate.dpiStep, axes:'xy',
        ...(endgameDpiValues(this.candidate) ? {values:endgameDpiValues(this.candidate)} : {}),
        stages:config.stages.slice(0, config.enabledStages).map((entry, index) => ({stage:index + 1, value:entry.x}))},
      // OP1 hides 8000 Hz while Motion Sync is stored, except when 8000 Hz is the observed current rate: the shared
      // control validator requires the current value in options, so dropping it would block lowering the rate.
      ...(!config.glassMode ? {pollingRate:{current:config.pollingRateHz, options:this.candidate.pollingRates.filter(rate => !(this.candidate.family === 'op1-8k' && rate === 8000 && config.motionSync && config.pollingRateHz !== 8000))}} : {}),
      ...(config.liftOffDistance === undefined || !config.liftOffDistanceOptions ? {} : {liftOffDistance:{current:config.liftOffDistance, options:[...config.liftOffDistanceOptions]}}),
      ...(config.motionSyncWritable ? {motionSync:{current:config.motionSync}} : {}),
      ...(settingGroups.length?{settingGroups}:{}),
      telemetry:{dpiStages:config.stages.map(({x, y}) => ({x, y})), pollingRateHz:config.pollingRateHz}};
    const records = decodeEndgameButtonRecords(config,this.candidate);
    if (records) {
      state.buttonActions = {
        actions:[...ENDGAME_BUTTON_ACTIONS.map(action => ({id:action.id,label:{...action.label},category:'mouse' as const})),
          {id:ENDGAME_KEYBOARD_ACTION_ID,label:{zh:'键盘按键 / 组合键',en:'Keyboard key / shortcut'},category:'keyboard' as const}],
        keyboard:{actionId:ENDGAME_KEYBOARD_ACTION_ID,usages:ENDGAME_KEYBOARD_USAGES.map(key => ({usage:key.usage,label:{...key.label}})),modifierMask:15,
          modifierLabels:{1:{zh:'Ctrl',en:'Ctrl'},2:{zh:'Shift',en:'Shift'},4:{zh:'Alt',en:'Alt'},8:{zh:'Win / ⌘',en:'Win / ⌘'}}},
        buttons:records.slice(0,5).map((record,index) => ({
          id:index + 1,label:{...ENDGAME_BUTTON_LABELS[index]},
          current:record.action ?? `raw:${record.bytes.map(byte => byte.toString(16).padStart(2,'0')).join('')}`,
          ...(record.keyboard ? {keyboard:{...record.keyboard}} : {}),
          options:record.action ? [
            ...ENDGAME_BUTTON_ACTIONS.filter(action => action.id === record.action || action.id === 'left-click'
              || records.slice(0,5).some((other,otherIndex) => otherIndex !== index && other.action === 'left-click')).map(action => action.id),
            ...(records.slice(0,5).some((other,otherIndex) => otherIndex !== index && other.action === 'left-click') ? [ENDGAME_KEYBOARD_ACTION_ID] : []),
          ] : [],
        })),
      };
      state.telemetry.buttonAssignments = records.map((record,index) => ({id:index + 1,type:record.bytes[0],data:record.bytes.slice(1)}));
      if (records.slice(0,5).some(record => !record.action)) state.featureIssues = [{feature:'buttons',message:'An unreviewed button mapping is preserved and cannot be edited.'}];
    }
    this.state = structuredClone(state);
    this.publishedConfig = structuredClone(config);
    this.dispatchEvent(new CustomEvent('statechange', {detail:structuredClone(state)}));this.connected();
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

  setButtonAction(button:number, actionId:string, consent?:{confirm:true}):Promise<EndgameDeviceState> {
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Endgame writes.');
      this.connected();
      if (!this.publishedConfig) throw new Error('Read the Endgame configuration before writing.');
      const displayed = structuredClone(this.publishedConfig);
      encodeEndgameButtonAction(displayed,this.candidate,button,actionId);
      return this.enqueue(() => this.write(displayed,config => encodeEndgameButtonAction(config,this.candidate,button,actionId)));
    } catch (error) {return Promise.reject(error);}
  }

  setKeyboardBinding(button:number,binding:DeviceKeyboardBinding,consent?:{confirm:true}):Promise<EndgameDeviceState> {
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Endgame writes.');
      this.connected();
      if (!this.publishedConfig) throw new Error('Read the Endgame configuration before writing.');
      if (!binding || typeof binding !== 'object' || Array.isArray(binding) || Object.keys(binding).length !== 2
        || !Object.hasOwn(binding,'usage') || !Object.hasOwn(binding,'modifiers')) throw new Error('Unsupported Endgame keyboard binding.');
      // Capture accessors once before queueing; later caller edits cannot change an I/O request.
      const captured={usage:binding.usage,modifiers:binding.modifiers};
      const displayed=structuredClone(this.publishedConfig);
      encodeEndgameKeyboardBinding(displayed,this.candidate,button,captured);
      return this.enqueue(() => this.write(displayed,config => encodeEndgameKeyboardBinding(config,this.candidate,button,captured)));
    } catch (error) {return Promise.reject(error);}
  }

  private async write(displayed:EndgameConfig, build:(config:EndgameConfig)=>{frame:Uint8Array<ArrayBuffer>; expected:Uint8Array}):Promise<EndgameDeviceState> {
    if (!this.publishedConfig || !sameEndgameConfig(displayed.bytes, this.publishedConfig.bytes)) throw new Error('Endgame configuration changed since this edit was requested. Reconnect to refresh before editing.');
    const config = await this.stableConfig();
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
    if (!this.state.dpiStageControls.stages.some(entry => entry.stage === stage) || !validEndgameDpi(this.candidate, value)) return Promise.reject(new Error('Unsupported Endgame DPI stage, value or step.'));
    if (!this.publishedConfig) return Promise.reject(new Error('Read the Endgame configuration before writing.'));
    const displayed = structuredClone(this.publishedConfig);
    return this.enqueue(() => this.write(displayed, config => encodeEndgameDpiStage(config, this.candidate, stage, value)));
  }
  setPollingRate(value:number, consent?:{confirm:true}):Promise<EndgameDeviceState> {
    if (consent?.confirm !== true) return Promise.reject(new Error('Explicit confirmation is required for Endgame writes.'));
    if (!this.state) return Promise.reject(this.failure ?? new Error('Connect the Endgame device first.'));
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
    try {
      if (consent?.confirm !== true) throw new Error('Explicit confirmation is required for Endgame writes.');
      this.connected();
      const group=this.state?.settingGroups?.find(entry => entry.id === id);
      if (!group || !this.publishedConfig) throw new Error('This Endgame setting group is unavailable in the displayed configuration.');
      const axes=/^endgame-dpi-([1-4])-axes$/.exec(id),click=/^endgame-(left|right)-multiclick$/.exec(id);
      const sensorSwitch=['angleSnapping','motionJitterFilter','rippleControl'].includes(id);
      if (!axes && !click && !sensorSwitch && !['endgame-slamclick','forceMaxSensorFps','cpiDownshift','smoothing'].includes(id)) throw new Error('Unknown Endgame setting group.');
      const key=click ? 'value' : sensorSwitch || ['endgame-slamclick','forceMaxSensorFps'].includes(id) ? 'enabled' : 'mode';
      const keys=axes ? ['x','y'] : [key];
      if (!values || Array.isArray(values) || Object.getPrototypeOf(values) !== Object.prototype || Object.keys(values).length !== keys.length
        || !keys.every(field => Object.hasOwn(values,field))) throw new Error('Invalid Endgame setting group values.');
      // Capture each accessor once before validation or queueing, including older axes/tuning groups.
      const captured=Object.fromEntries(keys.map(field => [field,values[field]]));
      const displayed=structuredClone(this.publishedConfig),value=captured[key];
      if (axes ? !validEndgameDpi(this.candidate,captured.x) || !validEndgameDpi(this.candidate,captured.y)
        : !Number.isInteger(value) || value < 0 || (!click && value > (sensorSwitch || ['endgame-slamclick','forceMaxSensorFps'].includes(id) ? 1 : id === 'cpiDownshift' ? 3 : 2)))
        throw new Error('Invalid Endgame setting group values.');
      const build=(config:EndgameConfig) => axes ? encodeEndgameDpiAxes(config,this.candidate,Number(axes[1]),captured.x,captured.y)
        : click ? encodeEndgameClickSetting(config,this.candidate,click[1] as 'left'|'right',value)
        : sensorSwitch ? encodeEndgameSensorSwitch(config,this.candidate,id as EndgameSensorSwitch,value===1)
        : id === 'endgame-slamclick' ? encodeEndgameSlamclick(config,this.candidate,value === 1)
        : id === 'forceMaxSensorFps' ? encodeEndgameForceMaxSensorFps(config,this.candidate,value === 1)
        : encodeEndgameSensorTuning(config,this.candidate,id as 'cpiDownshift'|'smoothing',value);
      build(displayed);
      return this.enqueue(() => this.write(displayed,build));
    } catch (error) {return Promise.reject(error);}
  }
  cancel():void {this.end(new Error('Endgame session cancelled.'));}
  async disconnect():Promise<void> {this.cancel(); await this.close();}
}

export function createEndgameSession(device:HidDevice, options:EndgameSessionOptions = {}):EndgameSession {
  const match = matchEndgameAdapter(device); const feature = device as FeatureDevice;
  if (!match || !['open', 'close', 'sendFeatureReport', 'receiveFeatureReport'].every(key => typeof feature[key as keyof FeatureDevice] === 'function')) throw new Error('No reviewed Endgame configuration adapter matches this HID device.');
  return new Session(feature, match, {...options});
}
