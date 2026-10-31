import type { HidDevice } from '../hid-browser';
import type { MouseSessionOptions } from './runtime';
import { resolveMouseDriver } from './driver-discovery';
import { MOUSE_DRIVER_LOADERS, type MouseSessionFactory } from './driver-loaders';

export class MouseDriverLoadError extends Error {
  readonly code = 'MOUSE_DRIVER_LOAD_FAILED';
  constructor(cause: unknown) {
    super('The mouse driver could not be loaded.', { cause });
    this.name = 'MouseDriverLoadError';
  }
}

const factories = new Map<string, Promise<MouseSessionFactory>>();

/**
 * Load code only. Evict failed application promises; the browser may still cache
 * a failed ES module fetch until reload, so the UI must explain that recovery.
 */
function loadFactory(id: string): Promise<MouseSessionFactory> {
  const existing = factories.get(id);
  if (existing) return existing;
  const loader = MOUSE_DRIVER_LOADERS[id];
  if (!loader) return Promise.reject(new Error('No implementation is registered for this mouse.'));
  const pending = Promise.resolve().then(loader).catch(error => {
    if (factories.get(id) === pending) factories.delete(id);
    throw new MouseDriverLoadError(error);
  });
  factories.set(id, pending);
  return pending;
}

/**
 * Resolve without I/O, load only that implementation, and return its synchronous
 * constructor. The host checks its lifecycle token before calling the result.
 * Read consent is supplied by the initiating UI, never inferred from a file.
 */
export async function loadMouseSessionFactory(device: HidDevice, options: MouseSessionOptions = {}) {
  const resolved = resolveMouseDriver(device);
  if (!resolved) throw new Error('设备未匹配经过范围限制的适配器，仅允许提交描述信息。');
  const id = resolved.driver.id;
  const create = await loadFactory(id);
  return (selected: HidDevice) => {
    if (selected !== device || resolveMouseDriver(selected)?.driver.id !== id) {
      throw new Error('The selected mouse changed while its driver loaded. Select it again.');
    }
    return create(selected, options);
  };
}
