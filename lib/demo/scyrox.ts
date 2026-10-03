import seed from '@/shared/demo/scyrox-seed.json';
import type { WriteResult } from '../protocols/write-result';
import type { DeviceRuntimeState } from '../protocols/runtime';
import { canApplyHardwareValue, type HardwareWriteKind } from '../protocols/control-actions';
import { canApplyHardwareCommand, type HardwareCommand } from '../protocols/hardware-commands';
import { findScyroxModel, scyroxLod } from '../protocols/scyrox-candidates';
import { encodeEepromRate, updateEepromScalar } from '../protocols/eeprom16-codec';
import {
  SCYROX_ADDRESS as A,
  SCYROX_DPI_BRIGHTNESS_CODES,
  decodeScyroxSnapshot,
  encodeScyroxDpi,
  encodeScyroxDpiColor
} from '../protocols/scyrox-codec';
import {
  SCYROX_BUTTON_ACTIONS,
  SCYROX_MEDIA_ACTIONS,
  encodeScyroxButtonRecord,
  encodeScyroxKeyboard,
  encodeScyroxMedia
} from '../protocols/scyrox-button-codec';
import {
  encodeScyroxMacroBinding,
  encodeScyroxMacroEvents,
  scyroxMacroBinding,
  scyroxMacroSnapshot
} from '../protocols/scyrox-macro-codec';
import { scyroxRuntimeState } from '../protocols/scyrox-state';

const model = findScyroxModel(seed.cid, seed.mid)!;
interface Memory {
  config: Uint8Array;
  shortcuts: Uint8Array;
  macros: Uint8Array[];
}
function initialMemory(): Memory {
  const config = Uint8Array.from(seed.configHex.match(/../g)!, byte => parseInt(byte, 16));
  // The expanded independent oracle already uses these six native assignments.
  // Preserve the earlier opaque configuration seed for its frozen evidence.
  config.set(seed.demoButtonRecords, 96);
  return {
    config,
    shortcuts: new Uint8Array(192),
    macros: Array.from({ length: 6 }, () => new Uint8Array(384))
  };
}
function project(memory: Memory): DeviceRuntimeState {
  const snapshot = decodeScyroxSnapshot(
    memory.config,
    new Uint8Array(),
    seed.profile,
    model,
    memory.shortcuts,
    memory.macros.map(scyroxMacroSnapshot)
  );
  return scyroxRuntimeState(snapshot, {
    model,
    mid: seed.mid,
    match: { adapterId: 'scyrox-config', connection: 'wired' },
    maxRate: 8000,
    information: { batteryPercent: seed.battery[0], charging: false, firmware: '1.0 (simulated)' }
  });
}

/** Page-local memory only. No HID device, transport, session or network exists here.
 * Native codecs encode the stored records; the real projector defines capabilities.
 * This is a configuration simulation, not hardware or firmware verification. */
export function createScyroxDemo() {
  let memory = initialMemory();
  let current = project(memory);
  const commit = (change: (next: Memory) => void): WriteResult => {
    const next = structuredClone(memory);
    change(next);
    const state = project(next);
    memory = next;
    current = state;
    return { state: structuredClone(state) };
  };
  const scalar = (next: Memory, address: number, value: number) => {
    next.config = updateEepromScalar(next.config, address, value);
  };
  const button = (next: Memory, id: number, record: Uint8Array) => {
    next.config.set(record, 96 + (id - 1) * 4);
  };
  return {
    state: () => structuredClone(current),
    reset() {
      memory = initialMemory();
      current = project(memory);
      return structuredClone(current);
    },
    applyValue(kind: HardwareWriteKind, value: number, stage?: number) {
      if (!canApplyHardwareValue(current, kind, value, stage)) throw Error('Unsupported demo value.');
      return commit(next => {
        if (kind === 'dpi' || kind === 'dpiStage') {
          const index = kind === 'dpiStage' ? stage! - 1 : current.activeDpiStage!.current - 1;
          next.config.set(encodeScyroxDpi(value, value, model), A.dpi + index * 4);
        } else if (kind === 'sleepTimeout') {
          scalar(next, A.sleep, Math.round(value * 6));
          scalar(next, A.performance, Math.round(value * 6));
        } else {
          const addresses: Partial<Record<HardwareWriteKind, number>> = {
            pollingRate: A.rate,
            liftOffDistance: A.lod,
            debounce: A.debounce,
            activeDpiStage: A.active,
            motionSync: A.motion,
            angleSnapping: A.angle
          };
          const address = addresses[kind];
          if (address === undefined) throw Error('Unsupported demo setting.');
          const code =
            kind === 'pollingRate'
              ? encodeEepromRate(value)
              : kind === 'liftOffDistance'
                ? scyroxLod(model).find(([mm]) => mm === value)![1]
                : kind === 'activeDpiStage'
                  ? value - 1
                  : value;
          scalar(next, address, code);
        }
      });
    },
    applyCommand(command: HardwareCommand) {
      if (!canApplyHardwareCommand(current, command)) throw Error('Unsupported demo command.');
      return commit(next => {
        if (command.kind === 'settingGroup') {
          const { groupId: id, values } = command;
          if (id.startsWith('dpiColor:')) {
            next.config.set(
              encodeScyroxDpiColor(values.r * 65536 + values.g * 256 + values.b),
              A.dpiColor + (Number(id.slice(9)) - 1) * 4
            );
          } else if (id === 'dpiEffectMode') {
            if (values.mode !== 0) scalar(next, A.dpiEffectMode, values.mode);
            scalar(next, A.dpiEffectEnabled, Number(values.mode !== 0));
          } else if (id === 'angleTune') {
            scalar(next, A.angleTuneState, 1);
            scalar(next, A.angleTune, values.degrees < 0 ? values.degrees + 256 : values.degrees);
          } else {
            const addresses: Record<string, number | undefined> = {
              rippleControl: A.ripple,
              competitiveMode: A.competitive,
              scanning20k: A.scanning20k,
              sensorMode: A.sensorMode,
              stageCount: A.count,
              dpiEffectBrightness: A.dpiEffectBrightness,
              dpiEffectSpeed: A.dpiEffectSpeed
            };
            const address = addresses[id];
            if (address === undefined) throw Error('Unsupported demo group.');
            const value = Object.values(values)[0];
            scalar(
              next,
              address,
              id === 'dpiEffectBrightness' ? SCYROX_DPI_BRIGHTNESS_CODES[value - 1] : value
            );
          }
        } else if (command.kind === 'buttonAction') {
          const action = SCYROX_BUTTON_ACTIONS.find(row => row.id === command.actionId);
          if (action) button(next, command.button, encodeScyroxButtonRecord(action.type, action.value));
          else {
            const media = SCYROX_MEDIA_ACTIONS.find(row => row.id === command.actionId)!;
            next.shortcuts.set(encodeScyroxMedia(media.usage), (command.button - 1) * 32);
            button(next, command.button, encodeScyroxButtonRecord(5, 0));
          }
        } else if (command.kind === 'keyboardBinding') {
          next.shortcuts.set(encodeScyroxKeyboard(command.binding), (command.button - 1) * 32);
          button(next, command.button, encodeScyroxButtonRecord(5, 0));
        } else if (command.kind === 'macroBinding') {
          button(next, command.button, encodeScyroxMacroBinding(command.button, command.binding));
        } else if (command.kind === 'macro') {
          const target = next.macros[command.slot - 1];
          const name = new TextEncoder().encode(`Macro ${command.slot}`);
          target.fill(255, 0, 31);
          target[0] = name.length;
          target.set(name, 1);
          target.set(encodeScyroxMacroEvents(command.events), 31);
        } else if (command.kind === 'deleteMacro') {
          next.macros[command.slot - 1].fill(0);
          for (let id = 1; id <= 6; id++) {
            if (scyroxMacroBinding(next.config, id)?.slot === command.slot)
              button(next, id, encodeScyroxButtonRecord(0, 0));
          }
        } else throw Error('Unsupported demo command.');
      });
    },
    export() {
      return {
        schemaVersion: 1,
        demo: true,
        deviceWrite: false,
        hardwareVerified: false,
        basis: seed.basis,
        state: structuredClone(current),
        memory: {
          config: [...memory.config],
          shortcuts: [...memory.shortcuts],
          macros: memory.macros.map(slot => [...slot])
        }
      };
    }
  };
}
