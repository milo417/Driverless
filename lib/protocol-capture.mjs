// Selected-instance observation only. Never opens a device or generates HID IO.
/** @typedef {import('zod').output<typeof import('../shared/device-schema.mjs').descriptorSchema>} Descriptor */
/** @typedef {import('zod').output<typeof import('../shared/protocol-capture-schema.mjs').captureSchema>} Capture */
/** @typedef {NonNullable<Capture['vendorFeatureUsages']>[number]} FeatureUsage */
/** @typedef {{reportSize: number, reportCount: number, usages?: number[]}} CaptureItem */
/** @typedef {{reportId: number, items: CaptureItem[]}} CaptureReport */
/** @typedef {{usagePage: number, usage: number, children?: CaptureCollection[], inputReports?: CaptureReport[], outputReports?: CaptureReport[], featureReports?: CaptureReport[]}} CaptureCollection */
/** @typedef {{vendorId: number, productId: number, collections: CaptureCollection[], sendReport?: (...args: unknown[]) => unknown, sendFeatureReport?: (...args: unknown[]) => unknown, receiveFeatureReport?: (...args: unknown[]) => unknown} & Partial<Pick<EventTarget, 'addEventListener' | 'removeEventListener'>>} CaptureDevice */
/** @typedef {Event & {device: CaptureDevice, reportId: number, data: DataView}} CaptureInputEvent */
/** @typedef {{sourceOrigin?: string, inputReportIds?: number[], now?: () => number, hidApi?: EventTarget}} RecorderOptions */
const owners = new WeakSet();
const methods = /** @type {const} */ (['sendReport', 'sendFeatureReport', 'receiveFeatureReport']);
/** @param {Pick<CaptureDevice, 'vendorId' | 'productId' | 'collections'>} device @returns {Descriptor} */
export function captureDescriptor(device) {
  /** @type {Descriptor['collections']} */
  const collections = [];
  /** @param {CaptureReport[] | undefined} list */
  const reports = list =>
    (list || []).map(r => ({
      id: r.reportId,
      items: r.items.map(i => ({ size: i.reportSize, count: i.reportCount }))
    }));
  /** @param {CaptureCollection[]} list @param {string} [prefix] @param {number} [depth] */
  function visit(list, prefix = '', depth = 0) {
    if (depth > 7) throw new Error('HID descriptor too deep');
    list.forEach((c, i) => {
      if (collections.length >= 64) throw new Error('Too many HID collections');
      const path = prefix ? `${prefix}.${i}` : `${i}`;
      collections.push({
        path,
        usagePage: c.usagePage,
        usage: c.usage,
        input: reports(c.inputReports),
        output: reports(c.outputReports),
        feature: reports(c.featureReports)
      });
      visit(c.children || [], path, depth + 1);
    });
  }
  visit(device.collections);
  return { vendorId: device.vendorId, productId: device.productId, collections };
}
// Some configuration features (for example Razer's 90-byte report) live in a
// Consumer Control collection but every report field has an explicit vendor
// usage. Retain those descriptor facts separately; ordinary input/output
// reports never use this exception. No VID/PID or report size implies it.
/** @param {Pick<CaptureDevice, 'collections'>} device @returns {FeatureUsage[]} */
export function captureVendorFeatureUsages(device) {
  /** @type {FeatureUsage[]} */
  const evidence = [];
  /** @param {CaptureCollection[]} list @param {string} [prefix] @param {number} [depth] */
  function visit(list, prefix = '', depth = 0) {
    if (depth > 7) throw new Error('HID descriptor too deep');
    list.forEach((c, i) => {
      const path = prefix ? `${prefix}.${i}` : `${i}`;
      if (c.usagePage < 0xff00)
        for (const report of c.featureReports || []) {
          const items = report.items;
          if (!items?.length || items.length > 128) continue;
          if (
            !items.every(
              item =>
                Array.isArray(item.usages) &&
                item.usages.length > 0 &&
                item.usages.length <= 32 &&
                item.usages.every(v => Number.isInteger(v) && v >= 0xff000000 && v <= 0xffffffff)
            )
          )
            continue;
          if (evidence.length >= 64) throw new Error('Too many vendor feature reports');
          evidence.push({
            path,
            reportId: report.reportId,
            itemUsages: items.map(item => [.../** @type {number[]} */ (item.usages)])
          });
        }
      visit(c.children || [], path, depth + 1);
    });
  }
  visit(device.collections);
  return evidence;
}
// Reject IDs shared with any unproven standard report. Input is opt-in.
/** @param {Descriptor} descriptor @param {'input' | 'output' | 'feature'} kind @param {FeatureUsage[]} [featureUsages] */
export function vendorReportIds(descriptor, kind, featureUsages = []) {
  const allowed = new Set(),
    blocked = new Set();
  for (const c of descriptor.collections)
    for (const r of c[kind]) {
      const proof = kind === 'feature' && featureUsages.find(e => e.path === c.path && e.reportId === r.id);
      const vendorFields =
        proof &&
        r.items.length > 0 &&
        proof.itemUsages.length === r.items.length &&
        proof.itemUsages.every(
          usages =>
            Array.isArray(usages) &&
            usages.length > 0 &&
            usages.length <= 32 &&
            usages.every(v => Number.isInteger(v) && v >= 0xff000000 && v <= 0xffffffff)
        );
      (c.usagePage >= 0xff00 || vendorFields ? allowed : blocked).add(r.id);
    }
  return [...allowed].filter(id => !blocked.has(id));
}
/** @param {CaptureDevice} device @param {RecorderOptions} [options] */
export function createProtocolRecorder(device, options = {}) {
  if (owners.has(device)) throw new Error('This device already has a recorder');
  const descriptor = captureDescriptor(device);
  const vendorFeatureUsages = captureVendorFeatureUsages(device);
  let sourceOrigin;
  try {
    const source = new URL(options.sourceOrigin || globalThis.location?.origin || 'http://localhost');
    if (!['http:', 'https:'].includes(source.protocol)) throw new Error();
    sourceOrigin = source.origin;
  } catch {
    throw new Error('Recording requires an HTTP or HTTPS page');
  }
  const inputIds = [...new Set(options.inputReportIds || [])];
  if (inputIds.some(id => !vendorReportIds(descriptor, 'input').includes(id)))
    throw new Error('Only exclusive vendor input reports can be recorded');
  const allowed = {
    sendReport: vendorReportIds(descriptor, 'output'),
    sendFeatureReport: vendorReportIds(descriptor, 'feature', vendorFeatureUsages),
    receiveFeatureReport: vendorReportIds(descriptor, 'feature', vendorFeatureUsages),
    inputreport: inputIds
  };
  const now = options.now || (() => performance.now());
  let active = true,
    label = '',
    usedBytes = 0;
  const started = now(),
    /** @type {(() => void)[]} */
    restorations = [];
  /** @type {Capture} */
  const capture = {
    format: 'driverless-hid-capture',
    version: 1,
    captureId: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    sourceOrigin,
    device: descriptor,
    ...(vendorFeatureUsages.length ? { vendorFeatureUsages } : {}),
    stopReason: 'active',
    frames: []
  };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @param {Capture['stopReason']} [reason] */
  function stop(reason = 'manual') {
    if (!active) return;
    active = false;
    capture.stopReason = reason;
    clearTimeout(timer);
    for (const restore of restorations.reverse()) restore();
    owners.delete(device);
  }
  /** @param {Capture['frames'][number]['operation']} operation @param {number} reportId @param {unknown} data @param {Capture['frames'][number]['status']} [status] */
  function append(operation, reportId, data, status = 'pending') {
    if (!active || !allowed[operation].includes(reportId)) return;
    const elapsedMs = Math.max(0, Math.round(now() - started));
    if (elapsedMs > 300000) {
      stop('timeout');
      return;
    }
    let bytes;
    try {
      bytes =
        data === undefined
          ? new Uint8Array()
          : ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : data instanceof ArrayBuffer
              ? new Uint8Array(data)
              : null;
    } catch {
      return;
    }
    if (!bytes) return;
    if (capture.frames.length >= 256 || bytes.byteLength > 4096 || usedBytes + bytes.byteLength > 262144) {
      stop('limit');
      return;
    }
    usedBytes += bytes.byteLength;
    /** @type {Capture['frames'][number]} */
    const frame = {
      sequence: capture.frames.length,
      elapsedMs,
      operation,
      reportId,
      label,
      status,
      hex: Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    };
    capture.frames.push(frame);
    return frame;
  }
  /** @param {Event} event */
  function input(event) {
    if (/** @type {CaptureInputEvent} */ (event).device === device)
      append(
        'inputreport',
        /** @type {CaptureInputEvent} */ (event).reportId,
        /** @type {CaptureInputEvent} */ (event).data,
        'ok'
      );
  }
  /** @param {Event} event */
  function disconnected(event) {
    if (/** @type {Event & {device: CaptureDevice}} */ (event).device === device) stop('disconnect');
  }
  try {
    owners.add(device);
    for (const method of methods) {
      const original = device[method];
      if (typeof original !== 'function') continue;
      const own = Object.getOwnPropertyDescriptor(device, method);
      /** @this {unknown} @param {unknown[]} args */
      function wrapper(...args) {
        // Preserve arguments, receiver, return identity, and synchronous errors.
        const observes = this === device;
        const frame =
          observes && method !== 'receiveFeatureReport'
            ? append(method, /** @type {number} */ (args[0]), args[1])
            : undefined;
        const operationLabel = label;
        let result;
        try {
          result = Reflect.apply(/** @type {(...args: unknown[]) => unknown} */ (original), this, args);
        } catch (error) {
          if (frame && active) {
            frame.status = 'error';
            frame.errorName = safeError(error);
          }
          throw error;
        }
        if (observes)
          Promise.resolve(result)
            .then(
              value => {
                if (!active) return;
                if (frame) frame.status = 'ok';
                if (method === 'receiveFeatureReport') {
                  const response = append(method, /** @type {number} */ (args[0]), value, 'ok');
                  if (response) response.label = operationLabel;
                }
              },
              error => {
                if (!active) return;
                const failed = frame || append(method, /** @type {number} */ (args[0]), undefined, 'error');
                if (failed) {
                  failed.status = 'error';
                  failed.errorName = safeError(error);
                  failed.label = operationLabel;
                }
              }
            )
            .catch(() => {});
        return result;
      }
      Object.defineProperty(device, method, { configurable: true, writable: true, value: wrapper });
      restorations.push(() => {
        if (device[method] === wrapper) {
          if (own) Object.defineProperty(device, method, own);
          else delete device[method];
        }
      });
    }
    if (inputIds.length) {
      /** @type {Pick<EventTarget, 'addEventListener' | 'removeEventListener'>} */ (device).addEventListener(
        'inputreport',
        input
      );
      restorations.push(() =>
        /** @type {Pick<EventTarget, 'removeEventListener'>} */ (device).removeEventListener(
          'inputreport',
          input
        )
      );
    }
    const hid = options.hidApi || /** @type {Navigator & {hid?: EventTarget}} */ (globalThis.navigator)?.hid;
    if (hid) {
      hid.addEventListener('disconnect', disconnected);
      restorations.push(() => hid.removeEventListener('disconnect', disconnected));
    }
    timer = setTimeout(() => stop('timeout'), 300000);
    timer.unref?.();
  } catch (error) {
    stop();
    throw error;
  }
  return {
    stop: () => stop(),
    /** @param {unknown} value */
    setLabel(value) {
      if (typeof value !== 'string' || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value))
        throw new Error('Use a label under 120 characters');
      label = value;
    },
    snapshot: () => structuredClone(capture),
    get active() {
      return active;
    }
  };
}
// Error property inspection is retained for arbitrary rejected values.
/** @param {unknown} error */
function safeError(error) {
  const name = /** @type {{name?: unknown} | null | undefined} */ (error)?.name;
  return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name) ? name : 'Error';
}
