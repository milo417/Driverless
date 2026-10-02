import type { HardwareControlsProps } from '../../components/mouse-controls/hardware-controls';
import { createDpiDraftStore } from '../../lib/protocols/dpi-drafts';

const neverWrite = () => {
  throw new Error('This render must not write.');
};

/**
 * What HardwareSession hands HardwareControls for one device: empty draft
 * stores, a session id, and write callbacks, which here throw. Callers
 * override the callbacks and stores their test drives.
 */
export function hardwareControlsProps(): Omit<HardwareControlsProps, 'state' | 'connected'> {
  return {
    macroDraftCache: new Map(),
    buttonDraftCache: new Map(),
    settingDraftCache: new Map(),
    dpiDraftStore: createDpiDraftStore(),
    dpiSessionId: 'session',
    onApply: neverWrite,
    onApplyDpi: neverWrite,
    onApplyCommand: neverWrite
  };
}
