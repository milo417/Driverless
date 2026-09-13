import type { DeviceRuntimeState, MouseSession } from './runtime';
import { dpiRequestMatches, dpiRequestValue, dpiSlotForOffer, dpiSlotHasChange, dpiSlotOffer, makeDpiSlotRequest, type DpiOperationRequest, type DpiOperationResult } from './dpi-operations';

export type HardwareWriteKind =
  | 'dpi'
  | 'pollingRate'
  | 'liftOffDistance'
  | 'debounce'
  | 'activeDpiStage'
  | 'dpiStage'
  | 'motionSync'
  | 'angleSnapping'
  | 'angleTuning'
  | 'sleepTimeout'
  | 'buttonMapping';

type SessionWriteMethod =
  | 'setDpi'
  | 'setPollingRate'
  | 'setLiftOffDistance'
  | 'setDebounce'
  | 'setActiveDpiStage'
  | 'setDpiStage'
  | 'setMotionSync'
  | 'setAngleSnapping'
  | 'setAngleTuning'
  | 'setSleepTimeout'
  | 'setButtonMapping';

interface HardwareActionDefinition {
  method: SessionWriteMethod;
  current: (state: DeviceRuntimeState, target?: number) => number | undefined;
  validate: (state: DeviceRuntimeState, value: number, target?: number) => boolean;
  validPayload: (value: number, target?: number) => boolean;
  write: (session: MouseSession, value: number, target?: number) => Promise<DeviceRuntimeState>;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const integer = (value: unknown): value is number => finite(value) && Number.isInteger(value);
const positiveInteger = (value: unknown): value is number => integer(value) && value > 0;

function validRange(range: { current: number; min: number; max: number; step: number; values?: number[] } | undefined, value: number): boolean {
  return !!range
    && [range.current, range.min, range.max, range.step].every(finite)
    && range.step > 0
    && range.min <= range.current && range.current <= range.max
    && range.min <= value && value <= range.max
    && (range.values ? range.values.includes(range.current) && range.values.includes(value) : Number.isInteger((value - range.min) / range.step));
}

function validDpiRange(range: { current: number; min: number; max: number; step: number; values?: number[] } | undefined, value: number): boolean {
  return !!range
    && integer(range.current)
    && finite(range.min) && finite(range.max) && finite(range.step)
    && range.step > 0
    && range.min <= range.current && range.current <= range.max
    && value >= range.min && value <= range.max
    && (range.values ? range.values.includes(value) : (value - range.min) % range.step === 0);
}

function validLiftOffDistance(range:DeviceRuntimeState['liftOffDistance'], value:number):boolean {
  if (!range || !range.options.includes(range.current) || !range.options.includes(value)) return false;
  const known = (option:number) => range.levels
    ? integer(option) && option >= 0 && Object.hasOwn(range.levels, option)
      && ['ultra-low','low','medium','high'].includes(range.levels[option])
    : finite(option) && option > 0;
  return known(range.current) && known(value);
}

const definitions = {
  dpi: {
    method: 'setDpi',
    current: state => finite(state.dpi?.current) ? state.dpi.current : undefined,
    validate: (state, value) => integer(value) && validDpiRange(state.dpi, value),
    validPayload: value => integer(value),
    write: (session, value) => session.setDpi(value, { confirm: true }),
  },
  pollingRate: {
    method: 'setPollingRate',
    current: state => finite(state.pollingRate?.current) ? state.pollingRate.current : undefined,
    validate: (state, value) => positiveInteger(value) && !!state.pollingRate
      && positiveInteger(state.pollingRate.current)
      && state.pollingRate.options.includes(state.pollingRate.current)
      && state.pollingRate.options.includes(value),
    validPayload: value => positiveInteger(value),
    write: (session, value) => session.setPollingRate(value, { confirm: true }),
  },
  liftOffDistance: {
    method: 'setLiftOffDistance',
    current: state => finite(state.liftOffDistance?.current) ? state.liftOffDistance.current : undefined,
    validate: (state, value) => validLiftOffDistance(state.liftOffDistance, value),
    validPayload: value => finite(value) && value >= 0,
    write: (session, value) => session.setLiftOffDistance!(value, { confirm: true }),
  },
  debounce: {
    method: 'setDebounce',
    current: state => finite(state.debounce?.current) ? state.debounce.current : undefined,
    validate: (state, value) => integer(value) && validRange(state.debounce, value),
    validPayload: value => integer(value),
    write: (session, value) => session.setDebounce!(value, { confirm: true }),
  },
  activeDpiStage: {
    method: 'setActiveDpiStage',
    current: state => integer(state.activeDpiStage?.current) ? state.activeDpiStage.current : undefined,
    validate: (state, value) => positiveInteger(value) && !!state.activeDpiStage
      && positiveInteger(state.activeDpiStage.current)
      && state.activeDpiStage.options.includes(state.activeDpiStage.current)
      && state.activeDpiStage.options.includes(value)
      && !!state.telemetry?.dpiStages?.[value - 1],
    validPayload: value => positiveInteger(value),
    write: (session, value) => session.setActiveDpiStage!(value, { confirm: true }),
  },
  dpiStage: {
    method: 'setDpiStage',
    current: (state, stage) => {
      if (!positiveInteger(stage)) return undefined;
      const stored = state.dpiStageControls?.stages.filter(row => row.stage === stage);
      const value = stored ? (stored.length === 1 ? stored[0].value : undefined) : state.telemetry?.dpiStages?.[stage - 1]?.x;
      return integer(value) ? value : undefined;
    },
    validate: (state, value, stage) => {
      if (!integer(value) || !positiveInteger(stage)) return false;
      if (state.dpiStageControls) {
        const range = state.dpiStageControls;
        const matches = range.stages.filter(row => row.stage === stage);
        return matches.length === 1 && integer(matches[0].value)
          && finite(range.min) && finite(range.max) && finite(range.step) && range.step > 0
          && value >= range.min && value <= range.max
          && (range.values ? range.values.includes(value) : (value - range.min) % range.step === 0);
      }
      return !!state.dpi?.editableStages?.includes(stage)
        && !!state.telemetry?.dpiStages?.[stage - 1]
        && validDpiRange(state.dpi, value);
    },
    validPayload: (value, stage) => integer(value) && positiveInteger(stage),
    write: (session, value, stage) => session.setDpiStage!(stage!, value, { confirm: true }),
  },
  motionSync: {
    method: 'setMotionSync',
    current: state => typeof state.motionSync?.current === 'boolean' ? Number(state.motionSync.current) : undefined,
    validate: (state, value) => typeof state.motionSync?.current === 'boolean' && (value === 0 || value === 1),
    validPayload: value => value === 0 || value === 1,
    write: (session, value) => session.setMotionSync!(value === 1, { confirm: true }),
  },
  angleSnapping: {
    method: 'setAngleSnapping',
    current: state => typeof state.angleSnapping?.current === 'boolean' ? Number(state.angleSnapping.current) : undefined,
    validate: (state, value) => typeof state.angleSnapping?.current === 'boolean' && (value === 0 || value === 1),
    validPayload: value => value === 0 || value === 1,
    write: (session, value) => session.setAngleSnapping!(value === 1, { confirm: true }),
  },
  angleTuning: {
    method: 'setAngleTuning',
    current: state => finite(state.angleTuning?.current) ? state.angleTuning.current : undefined,
    validate: (state, value) => finite(value) && validRange(state.angleTuning, value),
    validPayload: value => finite(value),
    write: (session, value) => session.setAngleTuning!(value, { confirm: true }),
  },
  sleepTimeout: {
    method: 'setSleepTimeout',
    current: state => finite(state.sleepTimeout?.current) ? state.sleepTimeout.current : undefined,
    validate: (state, value) => finite(value) && validRange(state.sleepTimeout, value),
    validPayload: value => finite(value),
    write: (session, value) => session.setSleepTimeout!(value, { confirm: true }),
  },
  buttonMapping: {
    method: 'setButtonMapping',
    current: (state, button) => {
      if (!positiveInteger(button) || button > 5) return undefined;
      const matches = state.buttonMappings?.buttons.filter(row => row.id === button);
      const value = matches?.length === 1 ? matches[0].current : undefined;
      return integer(value) && value >= 1 && value <= 5 && matches![0].options.includes(value) ? value : undefined;
    },
    validate: (state, value, button) => {
      if (!integer(value) || value < 1 || value > 5 || !positiveInteger(button) || button > 5) return false;
      const matches = state.buttonMappings?.buttons.filter(row => row.id === button);
      return matches?.length === 1
        && integer(matches[0].current) && matches[0].current >= 1 && matches[0].current <= 5
        && matches[0].options.includes(matches[0].current) && matches[0].options.includes(value);
    },
    validPayload: (value, button) => integer(value) && value >= 1 && value <= 5 && positiveInteger(button) && button <= 5,
    write: (session, value, button) => session.setButtonMapping!(button!, value, { confirm: true }),
  },
} satisfies Record<HardwareWriteKind, HardwareActionDefinition>;

function definitionFor(kind: HardwareWriteKind): HardwareActionDefinition | undefined {
  return Object.prototype.hasOwnProperty.call(definitions, kind)
    ? definitions[kind] as HardwareActionDefinition
    : undefined;
}

export function getHardwareCurrentValue(state: DeviceRuntimeState | null, kind: HardwareWriteKind, target?: number): number | undefined {
  if (kind === 'dpiStage' && state?.dpiControl) {
    const offer = dpiSlotOffer(state.dpiControl, target!);
    return offer ? dpiSlotForOffer(state.dpiControl, offer)?.x : undefined;
  }
  const definition = definitionFor(kind);
  return state && definition ? definition.current(state, target) : undefined;
}

export function canApplyHardwareValue(state: DeviceRuntimeState | null, kind: HardwareWriteKind, value: number, target?: number): boolean {
  if (kind === 'dpiStage' && state?.dpiControl) {
    const offer = dpiSlotOffer(state.dpiControl, target!);
    return state.writeMode !== 'read-only' && !!offer && dpiRequestMatches(offer, makeDpiSlotRequest(offer, value));
  }
  const definition = definitionFor(kind);
  return !!state && state.writeMode !== 'read-only' && finite(value) && !!definition && definition.validate(state, value, target);
}

/** Stage keys are one-based; each stage may bind its axes independently. */
export function getHardwareDpiAxes(state: DeviceRuntimeState | null, stage?: number): 'x' | 'xy' | undefined {
  if (stage !== undefined && state?.dpiControl) {
    const offer = dpiSlotOffer(state.dpiControl, stage);
    return offer ? offer.rule.axes === 'linked-xy' ? 'xy' : 'x' : undefined;
  }
  return stage === undefined ? state?.dpi?.axes : state?.dpi?.stageAxes?.[stage] ?? state?.dpiStageControls?.stageAxes?.[stage] ?? state?.dpiStageControls?.axes ?? state?.dpi?.axes;
}

/** Linked-axis setters can still change Y when the entered value already equals X. */
export function hasHardwareValueChange(state: DeviceRuntimeState | null, kind: HardwareWriteKind, value: number, target?: number): boolean {
  if (kind === 'dpiStage' && state?.dpiControl) {
    const offer = dpiSlotOffer(state.dpiControl, target!);
    return !!offer && dpiSlotHasChange(state.dpiControl, offer, value);
  }
  const current = getHardwareCurrentValue(state, kind, target);
  if (current === undefined) return false;
  if (current !== value) return true;
  if (kind === 'dpi' && state?.dpi?.axes === 'xy') {
    return finite(state.telemetry?.dpiY) && state.telemetry.dpiY !== value;
  }
  if (kind === 'dpiStage' && positiveInteger(target) && getHardwareDpiAxes(state, target) === 'xy') {
    const y = state?.telemetry?.dpiStages?.[target - 1]?.y;
    return finite(y) && y !== value;
  }
  return false;
}

export function sessionSupportsHardwareWrite(session: MouseSession | null, kind: HardwareWriteKind): boolean {
  const definition = definitionFor(kind);
  return !!session && !!definition && typeof session[definition.method] === 'function';
}

export function canDispatchHardwareWrite(state: DeviceRuntimeState | null, session: MouseSession | null, kind: HardwareWriteKind, value: number, target?: number): boolean {
  if (kind === 'dpiStage' && state?.dpiControl) {
    const offer = dpiSlotOffer(state.dpiControl, target!);
    return sessionSupportsHardwareWrite(session, kind) && !!offer && canDispatchDpiOperation(state, session, makeDpiSlotRequest(offer, value));
  }
  return hasHardwareValueChange(state, kind, value, target)
    && canApplyHardwareValue(state, kind, value, target)
    && sessionSupportsHardwareWrite(session, kind);
}

/** Route exactly one explicit action; unsupported setters never fall back. */
export function performHardwareWrite(session: MouseSession, kind: HardwareWriteKind, value: number, target?: number): Promise<DeviceRuntimeState> {
  const definition = definitionFor(kind);
  if (!definition || !definition.validPayload(value, target) || !sessionSupportsHardwareWrite(session, kind)) {
    return Promise.reject(new Error('当前会话尚未提供此设置操作。'));
  }
  return definition.write(session, value, target);
}

/** Native requests retain the offer seen by the UI, including its exact target
 * and revisions. They never select a legacy optional setter. */
export function canDispatchDpiOperation(state: DeviceRuntimeState | null, session: MouseSession | null, request: DpiOperationRequest): boolean {
  if (!state?.dpiControl || state.writeMode === 'read-only' || !session?.dpiOperations) return false;
  const offer = state.dpiControl.operations.find(offer => offer.id === request.operationId);
  const current = session.dpiOperations.describe().operations.find(offer => offer.id === request.operationId);
  return !!offer && !!current && dpiRequestMatches(offer, request) && dpiRequestMatches(current, request)
    && dpiSlotHasChange(state.dpiControl, offer, dpiRequestValue(request));
}
export function performDpiOperation(session: MouseSession, request: DpiOperationRequest): Promise<DpiOperationResult> {
  if (!session.dpiOperations) return Promise.resolve({ kind: 'rejected', reason: 'The DPI operation is unavailable.' });
  return session.dpiOperations.execute(request);
}
