import type { DeviceRuntimeState } from './runtime';
import { aeroxCommand, aeroxReply, type AeroxConfig, type AeroxEdit } from './steelseries-aerox-codec';

const ACTIONS = [
  { id: 'mouse:left', code: 1, label: { zh: '左键', en: 'Left click' } },
  { id: 'mouse:right', code: 2, label: { zh: '右键', en: 'Right click' } },
  { id: 'mouse:middle', code: 3, label: { zh: '中键', en: 'Middle click' } },
  { id: 'mouse:back', code: 4, label: { zh: '鼠标键 4', en: 'Mouse button 4' } },
  { id: 'mouse:forward', code: 5, label: { zh: '鼠标键 5', en: 'Mouse button 5' } }
] as const;

export function decodeAeroxButtons(reply: Uint8Array): Uint8Array<ArrayBuffer> {
  return aeroxReply(reply, 0xaa, 40);
}
function validTable(bytes: Uint8Array): void {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 40)
    throw new Error('Aerox requires all eight 5-byte button records.');
}
function keepsLeftClick(bytes: Uint8Array, button: number, code: number): boolean {
  return Array.from({ length: 6 }, (_, index) => (index === button - 1 ? code : bytes[index * 5])).includes(
    1
  );
}
export function aeroxButtonCapabilities(bytes: Uint8Array): NonNullable<DeviceRuntimeState['buttonActions']> {
  validTable(bytes);
  return {
    actions: ACTIONS.map(({ id, label }) => ({ id, label: { ...label }, category: 'mouse' })),
    buttons: Array.from({ length: 6 }, (_, index) => ({
      id: index + 1,
      label: { zh: `实体键 ${index + 1}`, en: `Physical button ${index + 1}` },
      current:
        ACTIONS.find(action => action.code === bytes[index * 5])?.id ??
        `raw:${bytes[index * 5].toString(16).padStart(2, '0')}`,
      options: ACTIONS.filter(action => keepsLeftClick(bytes, index + 1, action.code)).map(
        action => action.id
      )
    }))
  };
}
export function encodeAeroxButton(config: AeroxConfig, button: number, actionId: string): AeroxEdit {
  validTable(config.buttons);
  const action = ACTIONS.find(item => item.id === actionId);
  if (!Number.isInteger(button) || button < 1 || button > 6 || !action)
    throw new Error('Unsupported Aerox physical button or action.');
  if (!keepsLeftClick(config.buttons, button, action.code))
    throw new Error('Keep at least one physical left-click button.');
  const buttons = config.buttons.slice();
  // Firmware's mouse-action branch ignores the four parameter bytes.
  buttons[(button - 1) * 5] = action.code;
  return { frame: aeroxCommand(0x2a, ...buttons), expected: { ...structuredClone(config), buttons } };
}
