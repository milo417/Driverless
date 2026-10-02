import type { DeviceRuntimeState } from './runtime';
import type { DeviceMacroBinding, DeviceMacroEvent, DeviceMacroStore } from './settings-types';
import { eepromMacroRecords } from './eeprom16-events';
import { encodeNinjutsoMacroEvents } from './ninjutso-macros';
import { encodeDarmosharkMacroEvents } from './darmoshark-macro-codec';

/** Editing semantics of the selected encoding; absent timing means standalone delay events. */
export function macroEditorCapabilities(store: DeviceMacroStore): {
  timing: 'before' | 'after' | undefined;
  wheel: boolean;
} {
  const layout = store.storageLayout;
  return {
    timing: layout ? (layout.kind === 'ninjutso' ? 'before' : 'after') : undefined,
    wheel: !layout || layout.kind !== 'eeprom16' || layout.wheel !== 'none'
  };
}

const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value);
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const exact = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

/** Structural check of one macro event; adapter-specific allowlists are checked against the device separately. */
export function isMacroEvent(event: unknown): event is DeviceMacroEvent {
  if (!object(event)) return false;
  if (event.type === 'key')
    return (
      exact(event, ['type', 'usage', 'pressed']) &&
      integer(event.usage) &&
      event.usage >= 0 &&
      event.usage <= 0xffff &&
      typeof event.pressed === 'boolean'
    );
  if (event.type === 'modifier')
    return (
      exact(event, ['type', 'mask', 'pressed']) &&
      integer(event.mask) &&
      event.mask >= 1 &&
      event.mask <= 255 &&
      typeof event.pressed === 'boolean'
    );
  if (event.type === 'mouse')
    return (
      exact(event, ['type', 'buttons']) &&
      integer(event.buttons) &&
      event.buttons >= 0 &&
      event.buttons <= 255
    );
  if (event.type === 'wheel')
    return exact(event, ['type', 'delta']) && (event.delta === -1 || event.delta === 1);
  return (
    event.type === 'delay' &&
    exact(event, ['type', 'milliseconds']) &&
    integer(event.milliseconds) &&
    event.milliseconds >= 0 &&
    event.milliseconds <= 0xffffffff
  );
}

function validStore(store: DeviceMacroStore | undefined): store is DeviceMacroStore {
  if (
    !store ||
    !integer(store.maxBytes) ||
    store.maxBytes < 1 ||
    !integer(store.maxEvents) ||
    store.maxEvents < 1 ||
    !store.slots.length ||
    store.slots.length > 256 ||
    !store.slots.every(
      slot =>
        integer(slot.id) &&
        slot.id >= 1 &&
        slot.id <= 0xffff &&
        integer(slot.byteLength) &&
        slot.byteLength >= 0
    ) ||
    new Set(store.slots.map(slot => slot.id)).size !== store.slots.length ||
    !integer(store.delay.min) ||
    !integer(store.delay.max) ||
    store.delay.min < 0 ||
    store.delay.max < store.delay.min ||
    store.delay.max > 0xffffffff ||
    !integer(store.repeat.min) ||
    !integer(store.repeat.max) ||
    store.repeat.min < 1 ||
    store.repeat.max < store.repeat.min
  )
    return false;
  const layout = store.storageLayout;
  if (
    layout &&
    layout.kind !== 'ninjutso' &&
    layout.kind !== 'darmoshark' &&
    (layout.kind !== 'eeprom16' ||
      !['none', 'paired'].includes(layout.wheel) ||
      ![0, 1].includes(layout.minDelayMs))
  )
    return false;
  const costs = store.storageCost;
  if (
    !layout &&
    (!costs ||
      ![costs.key, costs.modifier, costs.mouse, costs.wheel].every(cost => integer(cost) && cost > 0) ||
      !costs.delay.length ||
      costs.delay.at(-1)!.max < store.delay.max ||
      !costs.delay.every(
        (entry, index) =>
          integer(entry.max) &&
          entry.max >= 0 &&
          integer(entry.bytes) &&
          entry.bytes > 0 &&
          (index === 0 || entry.max > costs.delay[index - 1].max)
      ))
  )
    return false;
  const usages = store.keyboardUsages.map(key => key.usage);
  return (
    usages.every(usage => integer(usage) && usage >= 0 && usage <= 0xffff) &&
    new Set(usages).size === usages.length &&
    store.modifierMasks.every(mask => integer(mask) && mask >= 1 && mask <= 255) &&
    new Set(store.modifierMasks).size === store.modifierMasks.length &&
    store.mouseButtons.every(mask => integer(mask) && mask >= 0 && mask <= 255) &&
    new Set(store.mouseButtons).size === store.mouseButtons.length
  );
}

/** Validate semantic allowlists, then measure the selected encoding. */
export function macroDraftByteLength(
  store: DeviceMacroStore | undefined,
  events: DeviceMacroEvent[]
): number | null {
  if (!validStore(store) || !Array.isArray(events) || events.length > store.maxEvents) return null;
  const usages = new Set(store.keyboardUsages.map(key => key.usage));
  const costs = store.storageLayout ? undefined : store.storageCost;
  let bytes = 0;
  for (const event of events) {
    if (!object(event)) return null;
    switch (event.type) {
      case 'key':
        if (
          !exact(event, ['type', 'usage', 'pressed']) ||
          !integer(event.usage) ||
          !usages.has(event.usage) ||
          typeof event.pressed !== 'boolean'
        )
          return null;
        if (costs) bytes += costs.key;
        break;
      case 'modifier':
        if (
          !exact(event, ['type', 'mask', 'pressed']) ||
          !integer(event.mask) ||
          !store.modifierMasks.includes(event.mask) ||
          typeof event.pressed !== 'boolean'
        )
          return null;
        if (costs) bytes += costs.modifier;
        break;
      case 'mouse':
        if (
          !exact(event, ['type', 'buttons']) ||
          !integer(event.buttons) ||
          !store.mouseButtons.includes(event.buttons)
        )
          return null;
        if (costs) bytes += costs.mouse;
        break;
      case 'wheel':
        if (!exact(event, ['type', 'delta']) || ![-1, 1].includes(event.delta)) return null;
        if (costs) bytes += costs.wheel;
        break;
      case 'delay': {
        if (
          !exact(event, ['type', 'milliseconds']) ||
          !integer(event.milliseconds) ||
          event.milliseconds < store.delay.min ||
          event.milliseconds > store.delay.max
        )
          return null;
        if (costs) {
          const cost = costs.delay.find(cost => event.milliseconds <= cost.max);
          if (!cost) return null;
          bytes += cost.bytes;
        }
        break;
      }
      default:
        return null;
    }
  }
  if (store.storageLayout) {
    if (store.storageLayout.kind === 'darmoshark') {
      try {
        return encodeDarmosharkMacroEvents(events).length;
      } catch {
        return null;
      }
    }
    if (store.storageLayout.kind === 'ninjutso') {
      try {
        return encodeNinjutsoMacroEvents(events).length - 1;
      } catch {
        return null;
      }
    }
    const records = eepromMacroRecords(events, store.storageLayout);
    return records === null ? null : records.length * 5;
  }
  return bytes;
}

export function canReplaceMacro(
  state: DeviceRuntimeState | null,
  slotId: number,
  events: DeviceMacroEvent[]
): boolean {
  const store = state?.macros;
  if (!state || state.writeMode === 'read-only' || !validStore(store) || !integer(slotId)) return false;
  const slot = store.slots.find(slot => slot.id === slotId);
  const bytes = macroDraftByteLength(store, events);
  return (
    !!slot?.editable &&
    Array.isArray(slot.events) &&
    events.length > 0 &&
    bytes !== null &&
    bytes > 0 &&
    bytes <= store.maxBytes
  );
}

export function hasMacroDraftChange(
  state: DeviceRuntimeState | null,
  slotId: number,
  events: DeviceMacroEvent[]
): boolean {
  return (
    canReplaceMacro(state, slotId, events) &&
    JSON.stringify(state!.macros!.slots.find(slot => slot.id === slotId)!.events) !== JSON.stringify(events)
  );
}

export function canDeleteMacro(state: DeviceRuntimeState | null, slotId: number): boolean {
  const store = state?.macros;
  if (!state || state.writeMode === 'read-only' || !validStore(store) || !integer(slotId)) return false;
  const slot = store.slots.find(slot => slot.id === slotId);
  return !!slot?.editable && slot.deletable !== false && slot.byteLength > 0;
}

/** Existing references remain replaceable without reading their slot; new bindings need contents. */
export function validMacroBinding(
  state: DeviceRuntimeState,
  binding: DeviceMacroBinding | undefined,
  requireContents: boolean
): boolean {
  const store = state.macros;
  const capability = state.buttonActions?.macro;
  if (
    !capability ||
    !object(binding) ||
    !exact(binding, ['slot', 'mode', 'repeat']) ||
    !integer(binding.slot) ||
    binding.slot < 1 ||
    binding.slot > 0xffff ||
    !['repeat', 'hold', 'toggle'].includes(binding.mode) ||
    !capability.modes.includes(binding.mode) ||
    !integer(binding.repeat) ||
    (binding.mode === 'repeat' ? binding.repeat < 1 || binding.repeat > 255 : binding.repeat !== 1)
  )
    return false;
  if (!requireContents) return true;
  if (
    !validStore(store) ||
    (binding.mode === 'repeat' && (binding.repeat < store.repeat.min || binding.repeat > store.repeat.max))
  )
    return false;
  const slot = store.slots.find(slot => slot.id === binding.slot);
  if (!slot) return false;
  return slot.byteLength > 0 && !!slot.events?.length && macroDraftByteLength(store, slot.events) !== null;
}
