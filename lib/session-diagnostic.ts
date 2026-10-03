import type { DeviceSnapshot } from './hid';
import { deviceErrorData, type DeviceErrorData } from './protocols/core/device-error';
import type { DeviceRuntimeState, RuntimeAdapterMatch } from './protocols/runtime';

export type SessionDiagnosticOperation = 'connect' | 'read' | 'write' | 'close' | 'disconnect';
export interface SessionDiagnosticOutcome {
  operation: SessionDiagnosticOperation;
  result: 'failed' | 'conflict' | 'invalid-offer' | 'disconnected' | 'closed';
  mayHaveChanged: boolean;
  failure: Pick<DeviceErrorData, 'code' | 'category' | 'setting' | 'terminal'> | null;
}

/** Error strings, parameters and causes can contain private data. Keep only catalog fields. */
export function sessionDiagnosticOutcome(
  operation: SessionDiagnosticOperation,
  result: SessionDiagnosticOutcome['result'],
  cause?: unknown,
  mayHaveChanged?: boolean
): SessionDiagnosticOutcome {
  const error = deviceErrorData(cause);
  return {
    operation,
    result,
    mayHaveChanged: mayHaveChanged ?? error?.mayHaveChanged ?? operation === 'write',
    failure: error
      ? {
          code: error.code,
          category: error.category,
          ...(error.setting ? { setting: error.setting } : {}),
          terminal: error.terminal
        }
      : null
  };
}

const numberValue = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const booleanValue = (value: unknown) => (typeof value === 'boolean' ? value : undefined);

/** A small value summary, never macros, keyboard bindings, opaque assignment bytes or raw reports. */
export function sessionDiagnosticReadback(state: DeviceRuntimeState) {
  const telemetry = state.telemetry;
  const stages = telemetry?.dpiStages;
  return {
    dpi: numberValue(state.dpi?.current),
    pollingRateHz: numberValue(state.pollingRate?.current ?? telemetry?.pollingRateHz),
    liftOffDistance: numberValue(state.liftOffDistance?.current),
    debounce: numberValue(state.debounce?.current),
    motionSync: booleanValue(state.motionSync?.current),
    angleSnapping: booleanValue(state.angleSnapping?.current),
    angleTuning: numberValue(state.angleTuning?.current),
    sleepTimeout: numberValue(state.sleepTimeout?.current),
    dpiX: numberValue(telemetry?.dpiX),
    dpiY: numberValue(telemetry?.dpiY),
    dpiStages: stages?.every(
      stage => numberValue(stage.x) !== undefined && numberValue(stage.y) !== undefined
    )
      ? stages.map(stage => ({ x: stage.x, y: stage.y }))
      : undefined,
    activeStage: numberValue(state.activeDpiStage?.current ?? telemetry?.activeStage),
    activeProfile: numberValue(telemetry?.activeProfile),
    batteryPercent: telemetry?.batteryPercent === null ? null : numberValue(telemetry?.batteryPercent),
    charging: booleanValue(telemetry?.charging),
    sleepTimeoutSeconds:
      telemetry?.sleepTimeoutSeconds === null ? null : numberValue(telemetry?.sleepTimeoutSeconds)
  };
}

/** Builds a local inspection file from already accepted UI state. This helper performs no IO. */
export function sessionDiagnosticExport({
  snapshot,
  adapter,
  phase,
  connected,
  readback,
  readAt,
  outcome,
  exportedAt
}: {
  snapshot: Pick<DeviceSnapshot, 'vendorId' | 'productId'>;
  adapter: Pick<RuntimeAdapterMatch, 'adapterId' | 'connection'>;
  phase: string;
  connected: boolean;
  readback: DeviceRuntimeState | null;
  readAt: string | null;
  outcome: SessionDiagnosticOutcome | null;
  exportedAt: string;
}) {
  return {
    schemaVersion: 1,
    evidenceKind: 'local-session-diagnostic-unreviewed',
    exportedAt,
    device: {
      vendorId: snapshot.vendorId,
      productId: snapshot.productId,
      adapterId: adapter.adapterId,
      connection: adapter.connection
    },
    session: { phase, connected, currentValuesConfirmed: false },
    outcome,
    lastSuccessfulReadback:
      readback && readAt ? { acceptedAt: readAt, values: sessionDiagnosticReadback(readback) } : null
  };
}
