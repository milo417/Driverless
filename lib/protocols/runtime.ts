import type { HidApi } from '../hid-browser';
import type { DpiOperationPort, DpiProjection } from './dpi-operations';
import type { FeatureMetaV1 } from './feature-meta';
import type { DeviceButtonParameters, DeviceDpiTable, DeviceKeyboardBinding, DeviceMacroBinding, DeviceMacroEvent, DeviceMacroStore, DeviceSettingGroup } from './settings-types';

// Compatibility exports for callers of the original HID++ entry point.
export { createMouseSession } from './hidpp-session';
export { matchRuntimeAdapter } from './hidpp-match';

export interface RuntimeAdapterMatch {
  adapterId:string; model:string; evidence:string[]; vendorId:number; productId:number;
  /** Descriptor candidate: capabilities exist only after connect succeeds. */
  discovery?:'protocol-handshake';
  connection:'wired' | 'receiver' | 'unknown'; hardwareVerified:false;
  writeMode:'experimental-volatile' | 'experimental-device' | 'read-only';
}

export interface DeviceRuntimeState {
  adapterId:string; model:string; protocolVersion:string;
  /** Explanatory annotations only; never a source of write authority. */
  featureMeta?: FeatureMetaV1;
  connection?:'wired' | 'receiver' | 'unknown';
  /** Profile or bank being edited; drafts must stay isolated between targets. */
  settingsTarget?:string;
  /** Registered DPI operations and separate observations, when migrated. */
  dpiControl?:DpiProjection;
  dpi?:{current:number; default?:number; /** Applying live DPI switches to software control at this settings target. */ softwareControlTarget?:string; min:number; max:number; step:number; values?:number[]; editableStages?:number[]; axes?:'x' | 'xy'; stageAxes?:Record<number,'x' | 'xy'>};
  /** Stored-stage editing independent of current-DPI and stage-selection capabilities. */
  dpiStageControls?:{min:number;max:number;step:number;values?:number[];stages:{stage:number;value:number}[];axes?:'x' | 'xy';stageAxes?:Record<number,'x' | 'xy'>};
  /** Whole-table edits, including independent axes and the enabled stage count. */
  dpiTable?:DeviceDpiTable;
  dpiColors?:{colors:{r:number;g:number;b:number}[]};
  settingGroups?:DeviceSettingGroup[];
  macros?:DeviceMacroStore;
  /** Known read failures or implementation limits; absence is not hardware non-support. */
  featureIssues?:({feature:'buttons'|'macros'|'power'|'dpi'|'polling-rate'|'profile'|'sensor'|'lighting';message:string}&({kind:'limitation';label:{zh:string;en:string}}|{kind?:'read'}))[];
  pollingRate?:{current:number; options:number[]};
  activeDpiStage?:{current:number; options:number[]};
  /** Without levels, values are millimeters; named levels retain protocol option IDs. */
  liftOffDistance?:{current:number; options:number[]; levels?:Record<number,'ultra-low' | 'low' | 'medium' | 'high'>};
  debounce?:{current:number; min:number; max:number; step:number; values?:number[]};
  motionSync?:{current:boolean};
  angleSnapping?:{current:boolean};
  angleTuning?:{current:number; min:number; max:number; step:number};
  sleepTimeout?:{current:number; min:number; max:number; step:number; values?:number[]};
  buttonMappings?:{buttons:{id:number; current:number; options:number[]}[]};
  buttonActions?:{
    actions:{id:string;label:{zh:string;en:string};category?:'mouse'|'dpi'|'sensor'|'media'|'keyboard'|'macro'}[];
    keyboard?:{actionId:string;usages:{usage:number;label:{zh:string;en:string}}[];modifierMask:number;modifierOptions?:number[];modifierLabels?:Record<number,{zh:string;en:string}>};
    macro?:{actionId:string;modes:DeviceMacroBinding['mode'][]};
    parameters?:DeviceButtonParameters[];
    buttons:{id:number;label?:{zh:string;en:string};current:string;options:string[];keyboard?:DeviceKeyboardBinding;macro?:DeviceMacroBinding;macroSlots?:number[];parameters?:Record<string,number>}[];
  };
  hardwareVerified:boolean; writeMode:'experimental-volatile' | 'experimental-device' | 'read-only';
  telemetry?: {
    buttonAssignments?: {id:number; type:number; data:number[]}[];
    firmware?: string;
    activeProfile?: number;
    dpiX?: number;
    dpiY?: number;
    dpiStages?: { x: number; y: number }[];
    activeStage?: number;
    pollingRateHz?: number;
    batteryPercent?: number | null;
    charging?: boolean;
    /** Seconds from hardware; null is an observed disabled sentinel, undefined is unavailable. */
    sleepTimeoutSeconds?: number | null;
  };
}
export interface MouseSessionOptions { hidApi?:HidApi; timeoutMs?:number; confirmRead?:boolean }
/** Bind an edit to the exact latest state object returned by this session.
 * Under its write lock the driver compares that reading with a fresh hardware
 * snapshot, then checks acceptsBaseline(preflight) before SET and any SAVE.
 * Stale consent before SET raises DpiOperationConflict. After SET, failures
 * leave the outcome uncertain. Success returns independent hardware readback
 * of the requested and preserved fields, including readback after any SAVE. */
export interface VerifiedCurrentDpiConsent {
  confirm: true;
  displayed: DeviceRuntimeState;
  acceptsBaseline(preflight: DeviceRuntimeState): boolean;
}
export interface MouseSession extends EventTarget {
  dpiOperations?:DpiOperationPort;
  connect():Promise<DeviceRuntimeState>;
  read():Promise<DeviceRuntimeState>;
  setVerifiedCurrentDpi?(value:number, consent:VerifiedCurrentDpiConsent):Promise<DeviceRuntimeState>;
  setDpi(value:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setPollingRate(value:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setDpiStage?(stage:number, value:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setDpiTable?(stages:{x:number;y:number}[], consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setDpiColor?(stage:number, color:{r:number;g:number;b:number}, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setSettingGroup?(id:string, values:Record<string,number>, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setActiveDpiStage?(stage:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setLiftOffDistance?(value:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setDebounce?(milliseconds:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setMotionSync?(enabled:boolean, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setAngleSnapping?(enabled:boolean, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setAngleTuning?(degrees:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setSleepTimeout?(minutes:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setButtonMapping?(button:number, action:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setButtonAction?(button:number, actionId:string, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setKeyboardBinding?(button:number, binding:DeviceKeyboardBinding, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setButtonParameters?(button:number, actionId:string, values:Record<string,number>, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setMacro?(slot:number, events:DeviceMacroEvent[], consent:{confirm:true}):Promise<DeviceRuntimeState>;
  deleteMacro?(slot:number, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  setMacroBinding?(button:number, binding:DeviceMacroBinding, consent:{confirm:true}):Promise<DeviceRuntimeState>;
  cancel():void;
  disconnect():Promise<void>;
}
