import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CAPTURE_MAX_BODY } from '../../../shared/http-body-limits.mjs';
import { captureSchema } from '../../../shared/protocol-capture-schema.mjs';

const attributionText = max =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(value => !/[\u0000-\u001f\u007f]/.test(value), 'Attribution contains control characters');

// Attribution is supplied separately from the capture and bound to its original
// bytes. A valid hash proves file identity, not physical provenance or coverage.
export const captureReplayEvidenceSchema = z
  .object({
    format: z.literal('driverless-capture-replay-evidence'),
    version: z.literal(1),
    sourceSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/i)
      .transform(value => value.toLowerCase()),
    captureId: z
      .string()
      .uuid()
      .transform(value => value.toLowerCase()),
    model: attributionText(120),
    firmware: attributionText(160),
    connection: z.enum(['wired', 'receiver', 'bluetooth', 'unknown']),
    scope: z.array(attributionText(240)).min(1).max(32),
    provenanceReference: attributionText(2048)
  })
  .strict();

function replayError(code, message) {
  const error = new Error(message);
  error.name = 'CaptureReplayError';
  error.code = code;
  return error;
}

function freezeTree(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freezeTree(item);
    Object.freeze(value);
  }
  return value;
}

function copyBufferSource(value) {
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  }
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  throw replayError('INVALID_BUFFER', 'Expected an ArrayBuffer or an ArrayBuffer view');
}

function parseSource(source) {
  const bytes = typeof source === 'string' ? new TextEncoder().encode(source) : copyBufferSource(source);
  if (bytes.byteLength > CAPTURE_MAX_BODY) {
    throw replayError('CAPTURE_TOO_LARGE', `Capture exceeds ${CAPTURE_MAX_BODY} bytes`);
  }
  const hash = createHash('sha256').update(bytes).digest('hex');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return { capture: captureSchema.parse(JSON.parse(text)), hash };
}

function validateTrajectory(capture) {
  if (capture.stopReason === 'active' || !capture.frames.length) {
    throw replayError('INCOMPLETE_CAPTURE', 'Replay requires a stopped capture containing frames');
  }
  let previousTime = -1;
  for (const frame of capture.frames) {
    if (frame.elapsedMs < previousTime) {
      throw replayError('AMBIGUOUS_ORDER', `Frame ${frame.sequence} has a decreasing timestamp`);
    }
    previousTime = frame.elapsedMs;
    if (frame.status === 'pending') {
      throw replayError('PENDING_FRAME', `Frame ${frame.sequence} never completed in the capture`);
    }
    if (
      (frame.status === 'ok' && frame.errorName !== undefined) ||
      (frame.status === 'error' && !frame.errorName) ||
      (frame.operation === 'inputreport' && frame.status !== 'ok') ||
      (frame.operation === 'receiveFeatureReport' && frame.status === 'error' && frame.hex !== '')
    ) {
      throw replayError('AMBIGUOUS_FRAME', `Frame ${frame.sequence} has inconsistent result evidence`);
    }
  }
}

function restoreCollections(capture) {
  const nodes = new Map();
  const groups = new Map();
  for (const source of capture.device.collections) {
    if (source.path.split('.').some(part => String(Number(part)) !== part)) {
      throw replayError('INCOMPLETE_DESCRIPTOR', 'Collection paths must use canonical integer indices');
    }
    const reports = kind =>
      source[kind].map(report => {
        const proof =
          kind === 'feature' &&
          capture.vendorFeatureUsages?.find(item => item.path === source.path && item.reportId === report.id);
        return {
          reportId: report.id,
          items: report.items.map((item, i) => ({
            reportSize: item.size,
            reportCount: item.count,
            ...(proof ? { usages: [...proof.itemUsages[i]] } : {})
          }))
        };
      });
    nodes.set(source.path, {
      usagePage: source.usagePage,
      usage: source.usage,
      inputReports: reports('input'),
      outputReports: reports('output'),
      featureReports: reports('feature'),
      children: []
    });
    const parts = source.path.split('.');
    const index = Number(parts.pop());
    const parent = parts.join('.');
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push({ path: source.path, index });
  }
  for (const [parent, children] of groups) {
    children.sort((a, b) => a.index - b.index);
    if ((parent && !nodes.has(parent)) || children.some((child, i) => child.index !== i)) {
      throw replayError(
        'INCOMPLETE_DESCRIPTOR',
        'Collection paths do not describe a complete ordered HID tree'
      );
    }
    if (parent) nodes.get(parent).children = children.map(child => nodes.get(child.path));
  }
  return freezeTree(groups.get('').map(child => nodes.get(child.path)));
}

/**
 * Create a single-use, offline WebHID-shaped replay of one captured trajectory.
 *
 * captureSource must be the original JSON text or bytes, not an already-parsed
 * object. evidenceManifest is independent attribution with the exact source hash.
 * Every method must be awaited before the next operation. Input events are
 * delivered only by replay.dispatchNextInputReport(), with no synthetic timing.
 * Open/close are local lifecycle controls; the source schema does not record them.
 * No method accesses navigator.hid, imports vendor code, or infers new responses.
 */
export function createCaptureReplay({ captureSource, evidenceManifest }) {
  const { capture, hash } = parseSource(captureSource);
  const evidence = captureReplayEvidenceSchema.parse(evidenceManifest);
  if (evidence.sourceSha256 !== hash || evidence.captureId !== capture.captureId) {
    throw replayError(
      'SOURCE_MISMATCH',
      'Evidence manifest does not match the original capture bytes and ID'
    );
  }
  validateTrajectory(capture);
  const collections = restoreCollections(capture);
  freezeTree(capture);
  const metadata = freezeTree({
    mode: 'captured-trajectory-replay',
    hardwareVerified: false,
    fullFunctionalityVerified: false,
    sourceSha256: hash,
    captureId: capture.captureId,
    sourceOrigin: capture.sourceOrigin,
    recordedStopReason: capture.stopReason,
    frameCount: capture.frames.length,
    attribution: evidence,
    coverage:
      'Only the exact ordered frames in this capture. Unknown requests and concurrent calls are rejected.',
    timing:
      'Manual ordered input delivery; captured timestamps are retained as evidence, not reproduced latency.',
    concurrency:
      'The capture has no complete call-span evidence. Replay requires serial calls and does not assert the original calls were serial.',
    provenance: 'The external attribution is not independently authenticated by this offline replay.'
  });

  let cursor = 0;
  let opened = false;
  let ended = false;
  let pending = null;
  let failure = null;
  let inputHandler = null;
  const listeners = new Map();
  const transcript = [];
  const device = {};

  function fail(error) {
    if (failure === null) {
      failure =
        error instanceof Error
          ? error
          : replayError('NON_ERROR_THROW', 'Replay failed with a non-Error thrown value');
      if (failure !== error) failure.cause = error;
    }
    opened = false;
    ended = true;
    return failure;
  }

  function enter(operation, needsOpen = true) {
    if (failure) throw failure;
    if (pending)
      throw fail(
        replayError('CONCURRENT_CALL', `Cannot ${operation} while ${pending.operation} is unsettled`)
      );
    if (ended || (needsOpen && !opened)) {
      throw fail(replayError('INVALID_STATE', `Cannot ${operation} on a closed replay device`));
    }
    const token = { operation };
    pending = token;
    return token;
  }

  function record(frame) {
    transcript.push({
      sequence: frame.sequence,
      operation: frame.operation,
      reportId: frame.reportId,
      status: frame.status,
      hex: frame.hex,
      capturedElapsedMs: frame.elapsedMs,
      ...(frame.errorName ? { errorName: frame.errorName } : {})
    });
  }

  function expect(operation, reportId, hex) {
    const frame = capture.frames[cursor];
    if (!frame) throw replayError('TRACE_EXHAUSTED', 'No captured frame remains for this request');
    if (!Number.isInteger(reportId) || reportId < 0 || reportId > 255) {
      throw replayError('INVALID_REPORT_ID', 'Report ID must be an integer from 0 to 255');
    }
    if (
      frame.operation !== operation ||
      frame.reportId !== reportId ||
      (hex !== undefined && frame.hex !== hex)
    ) {
      throw replayError(
        'REQUEST_MISMATCH',
        `Frame ${cursor} requires ${frame.operation} report ${frame.reportId} with the exact captured payload`
      );
    }
    return frame;
  }

  function capturedError(frame) {
    const error = new Error(
      `Recorded ${frame.operation} failure at capture frame ${frame.sequence}; original message was not recorded`
    );
    error.name = frame.errorName;
    error.captureSequence = frame.sequence;
    error.recordedFailure = true;
    return error;
  }

  function invoke(operation, args, receiver) {
    let token;
    let frame;
    try {
      if (receiver !== device)
        throw replayError('INVALID_RECEIVER', 'HID methods must be called on their replay device');
      token = enter(operation);
      const receives = operation === 'receiveFeatureReport';
      if (args.length !== (receives ? 1 : 2)) {
        throw replayError('INVALID_ARGUMENTS', `${operation} received uncaptured arguments`);
      }
      const hex = receives ? undefined : Buffer.from(copyBufferSource(args[1])).toString('hex');
      frame = expect(operation, args[0], hex);
    } catch (error) {
      if (token && pending === token) pending = null;
      return Promise.reject(fail(error));
    }
    return Promise.resolve()
      .then(() => {
        if (failure) throw failure;
        if (!opened) throw fail(replayError('INVALID_STATE', 'Replay closed before the operation completed'));
        cursor++;
        record(frame);
        if (frame.status === 'error') throw capturedError(frame);
        if (operation === 'receiveFeatureReport') {
          const bytes = Uint8Array.from(Buffer.from(frame.hex, 'hex'));
          return new DataView(bytes.buffer);
        }
      })
      .finally(() => {
        if (pending === token) pending = null;
      });
  }

  function validListener(listener) {
    return typeof listener === 'function' || (listener && typeof listener.handleEvent === 'function');
  }

  function callListener(listener, event) {
    const result =
      typeof listener === 'function' ? listener.call(device, event) : listener.handleEvent(event);
    if (result && typeof result.then === 'function') {
      // Do not leave a rejected async callback unobserved after rejecting this
      // unsupported event execution pattern.
      Promise.resolve(result).catch(() => {});
      throw replayError(
        'ASYNC_LISTENER',
        'Async input listeners are not supported by ordered capture replay'
      );
    }
  }

  function dispatchNextInputReport(...args) {
    let token;
    let frame;
    try {
      token = enter('dispatchNextInputReport');
      if (args.length) throw replayError('INVALID_ARGUMENTS', 'Input replay accepts no injected report data');
      frame = capture.frames[cursor];
      if (!frame || frame.operation !== 'inputreport') {
        throw replayError('INPUT_OUT_OF_ORDER', 'The next captured frame is not an input report');
      }
      if (!inputHandler && !listeners.size) {
        throw replayError('NO_INPUT_LISTENER', 'No listener is registered for the captured input report');
      }
    } catch (error) {
      if (token && pending === token) pending = null;
      return Promise.reject(fail(error));
    }
    return Promise.resolve()
      .then(() => {
        if (failure) throw failure;
        const bytes = Uint8Array.from(Buffer.from(frame.hex, 'hex'));
        const event = Object.freeze({
          type: 'inputreport',
          device,
          target: device,
          currentTarget: device,
          reportId: frame.reportId,
          data: new DataView(bytes.buffer)
        });
        cursor++;
        record(frame);
        try {
          if (inputHandler) callListener(inputHandler, event);
          for (const [listener, options] of [...listeners]) {
            if (!listeners.has(listener)) continue;
            if (options.once) listeners.delete(listener);
            callListener(listener, event);
          }
          if (failure) throw failure;
        } catch (error) {
          throw fail(error);
        }
        return { ...transcript[transcript.length - 1] };
      })
      .finally(() => {
        if (pending === token) pending = null;
      });
  }

  Object.defineProperties(device, {
    vendorId: { enumerable: true, value: capture.device.vendorId },
    productId: { enumerable: true, value: capture.device.productId },
    productName: { enumerable: true, value: evidence.model },
    collections: { enumerable: true, value: collections },
    opened: { enumerable: true, get: () => opened },
    oninputreport: {
      enumerable: true,
      get: () => inputHandler,
      set: listener => {
        if (listener !== null && typeof listener !== 'function') {
          throw replayError('INVALID_LISTENER', 'oninputreport must be a function or null');
        }
        inputHandler = listener;
      }
    }
  });
  Object.assign(device, {
    open(...args) {
      let token;
      try {
        if (this !== device)
          throw replayError('INVALID_RECEIVER', 'open must be called on its replay device');
        token = enter('open', false);
        if (args.length) throw replayError('INVALID_ARGUMENTS', 'open accepts no arguments');
      } catch (error) {
        if (token && pending === token) pending = null;
        return Promise.reject(fail(error));
      }
      return Promise.resolve()
        .then(() => {
          if (failure) throw failure;
          opened = true;
        })
        .finally(() => {
          if (pending === token) pending = null;
        });
    },
    close(...args) {
      if (this !== device)
        return Promise.reject(
          fail(replayError('INVALID_RECEIVER', 'close must be called on its replay device'))
        );
      if (args.length)
        return Promise.reject(fail(replayError('INVALID_ARGUMENTS', 'close accepts no arguments')));
      if (pending)
        fail(
          replayError('CLOSED_DURING_OPERATION', `Replay closed while ${pending.operation} was unsettled`)
        );
      opened = false;
      ended = true;
      listeners.clear();
      inputHandler = null;
      return Promise.resolve();
    },
    sendFeatureReport(...args) {
      return invoke('sendFeatureReport', args, this);
    },
    receiveFeatureReport(...args) {
      return invoke('receiveFeatureReport', args, this);
    },
    sendReport(...args) {
      return invoke('sendReport', args, this);
    },
    addEventListener(type, listener, options) {
      if (type !== 'inputreport' || !validListener(listener)) {
        throw replayError('INVALID_LISTENER', 'Only inputreport listeners are supported');
      }
      if (
        options !== undefined &&
        (typeof options !== 'object' ||
          options === null ||
          Object.keys(options).some(key => key !== 'once') ||
          (options.once !== undefined && typeof options.once !== 'boolean'))
      ) {
        throw replayError(
          'UNSUPPORTED_LISTENER_OPTIONS',
          'Only the once option is supported for inputreport'
        );
      }
      if (!listeners.has(listener)) listeners.set(listener, { once: options?.once === true });
    },
    removeEventListener(type, listener) {
      if (type !== 'inputreport')
        throw replayError('INVALID_LISTENER', 'Only inputreport listeners are supported');
      listeners.delete(listener);
    }
  });

  const replay = Object.freeze({
    dispatchNextInputReport,
    get state() {
      return freezeTree({
        cursor,
        remaining: capture.frames.length - cursor,
        complete: cursor === capture.frames.length && !failure && !pending,
        opened,
        closed: ended,
        pending: pending?.operation ?? null,
        failure: failure ? { name: failure.name, code: failure.code ?? null, message: failure.message } : null
      });
    },
    get transcript() {
      return freezeTree(transcript.map(frame => ({ ...frame })));
    },
    assertComplete() {
      if (failure) throw failure;
      if (pending || cursor !== capture.frames.length) {
        throw replayError('TRACE_INCOMPLETE', `${capture.frames.length - cursor} captured frames remain`);
      }
      return true;
    }
  });
  return Object.freeze({ device, replay, metadata });
}
