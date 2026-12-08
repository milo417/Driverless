import { canDispatchDpiOperation, canDispatchHardwareWrite, performDpiOperation, performHardwareWrite } from '../protocols/control-actions';
import { dpiDraftScope } from '../protocols/dpi-drafts';
import { DpiOperationConflict, dpiSlotOffer, makeDpiSlotRequest, type DpiDomain, type DpiEditSlotOffer } from '../protocols/dpi-operations';
import type { DeviceRuntimeState, MouseSession } from '../protocols/runtime';

interface CurrentDpi {
  x?: number;
  y?: number;
  stage?: number;
  axes?: 'x' | 'xy';
  domain?: DpiDomain;
  offer?: DpiEditSlotOffer;
}

const positive = (value: number | undefined) => value !== undefined && Number.isSafeInteger(value) && value > 0 ? value : undefined;

/** A stored slot becomes the current DPI only when the adapter identifies it as active. */
export function currentDpi(state: DeviceRuntimeState): CurrentDpi {
  if (state.dpiControl) {
    const bank = state.dpiControl.observed;
    const active = bank?.enabledSlots.filter(slot => slot.id === bank.activeSlotId);
    if (active?.length !== 1) return {};
    const [{ stage, x, y, id }] = active;
    const offer = dpiSlotOffer(state.dpiControl, stage);
    const ready = state.writeMode !== 'read-only' && offer?.availability.kind === 'ready' && offer.rule.slotId === id ? offer : undefined;
    return { stage, x: positive(x), y: positive(y), offer: ready, domain: ready?.rule.domain,
      axes: ready ? ready.rule.axes === 'linked-xy' ? 'xy' : 'x' : undefined };
  }

  const { dpi, telemetry, activeDpiStage } = state;
  const stage = activeDpiStage?.current ?? telemetry?.activeStage;
  const x = positive(dpi?.current ?? telemetry?.dpiX);
  const y = positive(telemetry?.dpiY);
  if (dpi && telemetry?.dpiX !== undefined && telemetry.dpiX !== dpi.current) return { y };
  const axes = dpi?.axes ?? (state.dpiTable?.axes === 'linked' ? 'xy' : undefined);
  // Only setDpi is authorized by the legacy current-value capability. An editable
  // stored stage, including the first stage in a table, grants no such authority.
  if (!dpi || !x || state.writeMode === 'read-only' || (!axes && y !== undefined && y !== x)
    || (stage !== undefined && !positive(stage)) || (activeDpiStage && !activeDpiStage.options.includes(activeDpiStage.current))
    || (activeDpiStage && telemetry?.activeStage !== undefined && activeDpiStage.current !== telemetry.activeStage)
    || (dpi.editableStages && stage === undefined)) return { x, y, stage };
  const domain: DpiDomain = dpi.values ? { kind: 'values', values: dpi.values }
    : { kind: 'grid', min: dpi.min, max: dpi.max, step: dpi.step, origin: dpi.min };
  return { x, y, stage, axes, domain };
}

export function currentDpiBaseline(state: DeviceRuntimeState, sessionId: string): string {
  const { x, y, stage, axes, domain, offer } = currentDpi(state);
  return JSON.stringify([dpiDraftScope(state, sessionId), state.telemetry?.activeProfile, state.dpi?.softwareControlTarget, stage, x, y, axes, domain, offer?.id, offer?.expected]);
}

export async function applyCurrentDpi(state: DeviceRuntimeState, session: MouseSession, value: number, stillConnected: () => boolean): Promise<DeviceRuntimeState> {
  const original = currentDpi(state);
  const conflict = () => new DpiOperationConflict('The active DPI or its target changed.');
  if (!original.domain || !stillConnected()) throw conflict();
  let next: DeviceRuntimeState;
  if (original.offer) {
    const request = makeDpiSlotRequest(original.offer, value);
    const live = session.dpiOperations?.describe().observed;
    if (live?.activeSlotId !== original.offer.rule.slotId || !canDispatchDpiOperation(state, session, request)) throw conflict();
    const result = await performDpiOperation(session, request);
    if (result.kind === 'conflict' || result.kind === 'rejected') throw conflict();
    if (result.kind !== 'confirmed') throw new Error(result.reason);
    next = result.state;
  } else {
    if (!canDispatchHardwareWrite(state, session, 'dpi', value)) throw conflict();
    const baseline = currentDpiBaseline(state, '');
    const acceptsBaseline = (fresh: DeviceRuntimeState) => stillConnected() && currentDpiBaseline(fresh, '') === baseline
      && canDispatchHardwareWrite(fresh, session, 'dpi', value);
    if (session.setVerifiedCurrentDpi) {
      next = await session.setVerifiedCurrentDpi(value, { confirm: true, displayed: state, acceptsBaseline });
    } else {
      // Legacy setters do not bind consent or guarantee independent readback.
      if (!acceptsBaseline(await session.read())) throw conflict();
      await performHardwareWrite(session, 'dpi', value);
      if (!stillConnected()) throw new Error('The mouse disconnected before DPI readback.');
      next = await session.read();
    }
  }
  if (!stillConnected()) throw new Error('The mouse disconnected before DPI readback.');
  const readback = currentDpi(next);
  const targetMatches = state.dpi?.softwareControlTarget && !original.offer
    ? next.settingsTarget === state.dpi.softwareControlTarget
    : dpiDraftScope(next, '') === dpiDraftScope(state, '') && next.telemetry?.activeProfile === state.telemetry?.activeProfile;
  const yMatches = original.y === undefined || (original.axes === 'xy' ? readback.y === value
    : readback.y === original.y || (!original.axes && original.y === original.x && readback.y === value));
  if (!targetMatches || !yMatches || next.adapterId !== state.adapterId || next.model !== state.model || next.connection !== state.connection
    || readback.stage !== original.stage || readback.x !== value) throw new Error('The mouse did not confirm the requested current DPI.');
  return next;
}
