import { ControlhubSession, freezeModel } from './teevolution-controlhub-session.ts';
import type { ControlhubPort } from './teevolution-controlhub-session.ts';

// Identical desktop HID components; legacy XD7 and older HELIOS stay excluded.
export const FANTECH_CONTROLHUB_MODELS = Object.freeze({
  aria2Pro: freezeModel({ key: 'fantech-aria-ii-pro-xd7v2p-desktop-1.1', vendorId: 0x3554,
    wiredPids: [0xf5a5], receiverPids: [0xf523], cid: 13, mids: [8],
    sensor: '3395', maxDpi: 26000, maxShortcutKeys: 3, admission: 'experimental-unregistered' }),
  helios2ProS: freezeModel({ key: 'fantech-helios-ii-pro-s-desktop-1.2.0.43', vendorId: 0x3554,
    wiredPids: [0xf5a5], receiverPids: [0xf523], cid: 13, mids: [5],
    sensor: '3395', maxDpi: 32000, maxShortcutKeys: 3, admission: 'experimental-unregistered' }),
});

export function createFantechExperimentalSession(port: ControlhubPort, model: keyof typeof FANTECH_CONTROLHUB_MODELS) {
  if (!Object.hasOwn(FANTECH_CONTROLHUB_MODELS, model)) throw new RangeError('Unknown Fantech source model');
  return new ControlhubSession(port, FANTECH_CONTROLHUB_MODELS[model], { experimental: true, declaredBatch: 'not-classified' });
}
