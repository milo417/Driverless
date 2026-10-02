// Selected-instance observation only. Never opens a device or generates HID IO.
const owners = new WeakSet();
const methods = ['sendReport', 'sendFeatureReport', 'receiveFeatureReport'];
export function captureDescriptor(device) {
  const collections = [];
  const reports = list =>
    (list || []).map(r => ({
      id: r.reportId,
      items: r.items.map(i => ({ size: i.reportSize, count: i.reportCount }))
    }));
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
export function captureVendorFeatureUsages(device) {
  const evidence = [];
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
          evidence.push({ path, reportId: report.reportId, itemUsages: items.map(item => [...item.usages]) });
        }
      visit(c.children || [], path, depth + 1);
    });
  }
  visit(device.collections);
  return evidence;
}
// Reject IDs shared with any unproven standard report. Input is opt-in.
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
    restorations = [];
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
  let timer;
  function stop(reason = 'manual') {
    if (!active) return;
    active = false;
    capture.stopReason = reason;
    clearTimeout(timer);
    for (const restore of restorations.reverse()) restore();
    owners.delete(device);
  }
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
  function input(event) {
    if (event.device === device) append('inputreport', event.reportId, event.data, 'ok');
  }
  function disconnected(event) {
    if (event.device === device) stop('disconnect');
  }
  try {
    owners.add(device);
    for (const method of methods) {
      const original = device[method];
      if (typeof original !== 'function') continue;
      const own = Object.getOwnPropertyDescriptor(device, method);
      function wrapper(...args) {
        // Preserve arguments, receiver, return identity, and synchronous errors.
        const observes = this === device;
        const frame =
          observes && method !== 'receiveFeatureReport' ? append(method, args[0], args[1]) : undefined;
        const operationLabel = label;
        let result;
        try {
          result = Reflect.apply(original, this, args);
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
                  const response = append(method, args[0], value, 'ok');
                  if (response) response.label = operationLabel;
                }
              },
              error => {
                if (!active) return;
                const failed = frame || append(method, args[0], undefined, 'error');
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
      device.addEventListener('inputreport', input);
      restorations.push(() => device.removeEventListener('inputreport', input));
    }
    const hid = options.hidApi || globalThis.navigator?.hid;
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
function safeError(error) {
  const name = error?.name;
  return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name) ? name : 'Error';
}
