import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { secretMatches } from '../shared/secret-matches.mjs';
import {
  BRIDGE_PROTOCOL,
  NATIVE_CALL_TIMEOUT_MS,
  SEMANTIC_OPERATION_TIMEOUT_MS,
  MAX_STREAM_LINE_BYTES,
  MAX_STREAM_BYTES,
  MAX_STREAM_FRAMES,
  MAX_OPERATION_IDS,
  exactKeys,
  isCandidate,
  isNativeState,
  isWriteResult
} from '../shared/native-bridge-protocol.mjs';

const DEFAULT_PORT = 17847;
const MAX_BODY_BYTES = 4096;
const MAX_WORKER_LINE_BYTES = 16384;
const ID_PATTERN = /^[a-f0-9]{32}$/;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const ROUTES = new Set([
  '/v1/pair',
  '/v1/candidates',
  '/v1/inspect',
  '/v1/disconnect',
  '/v1/connect',
  '/v1/read',
  '/v1/write'
]);
const NATIVE_ERRORS = new Set([
  'unsupported_command',
  'invalid_candidate',
  'inventory_failed',
  'identity_changed',
  'open_failed',
  'descriptor_failed',
  'too_many_candidates',
  'internal_error',
  'busy',
  'not_open',
  'native_ineligible',
  'feature_send_failed',
  'feature_receive_failed',
  'feature_report_id',
  'output_send_failed',
  'input_read_failed',
  'input_length'
]);
const ERROR_MESSAGES = Object.freeze({
  invalid_origin: 'The browser origin does not match the controller launch origin.',
  invalid_host: 'Use the configured numeric loopback address and port.',
  invalid_method: 'This endpoint accepts POST requests only.',
  invalid_route: 'The requested inspector endpoint does not exist.',
  invalid_headers: 'The request headers are not supported.',
  invalid_body: 'The request body does not match the endpoint requirements.',
  invalid_pairing_code: 'The pairing code is incorrect.',
  invalid_session: 'Pair with the controller before continuing.',
  owner_active: 'Another client already owns this controller. Disconnect it first.',
  operation_busy: 'The controller is finishing another operation. Try again after it finishes.',
  invalid_candidate: 'List candidates again and select a current candidate.',
  worker_unavailable: 'The native inspector could not start. Check the local build and launch mode.',
  worker_failed: 'The native inspector exited. Pair again after it has stopped.',
  worker_protocol_error: 'The native inspector returned invalid evidence. Pair again.',
  operation_timeout: 'The native operation timed out and was stopped. Pair again.',
  operation_aborted: 'The operation was cancelled and the native inspector was stopped.',
  controller_unavailable: 'The previous native process has not stopped. Restart the controller.',
  unsupported_command: 'The native inspector rejected the command.',
  inventory_failed: 'The native candidate inventory could not be read.',
  identity_changed: 'The selected interface changed. List candidates again.',
  open_failed: 'The selected interface could not be opened.',
  descriptor_failed: 'The selected interface descriptor could not be read.',
  too_many_candidates: 'There are too many matching interfaces to inspect safely.',
  internal_error: 'The native inspector could not complete the operation.',
  stale_generation: 'This native settings connection is no longer current.',
  stale_revision: 'The observed settings changed. Read again before writing.',
  duplicate_operation: 'This operation ID has already been used. The operation was not repeated.',
  operation_limit: 'The operation ledger is full. Disconnect and pair again.',
  selection_required: 'Inspect and admit a current native mouse interface before connecting.',
  settings_active: 'Disconnect the settings session before changing its native selection.',
  native_admission_failed: 'The actual native descriptor does not admit this settings interface.',
  busy: 'The native worker already has an open handle.',
  not_open: 'The native handle is not open.',
  native_ineligible: 'The selected native interface is outside the reviewed settings scope.',
  feature_send_failed: 'The native Feature send failed.',
  feature_receive_failed: 'The native Feature receive failed.',
  feature_report_id: 'The native Feature reply used an unsupported report ID.',
  output_send_failed: 'The native Output send failed.',
  input_read_failed: 'The native Input read failed.',
  input_length: 'The admitted native Input report length is invalid.'
});

class InspectorError extends Error {
  constructor(code, status = 502) {
    super(ERROR_MESSAGES[code] ?? ERROR_MESSAGES.internal_error);
    this.code = code;
    this.status = status;
  }
}

function isIntegerBetween(value, low, high) {
  return Number.isInteger(value) && value >= low && value <= high;
}

const CANDIDATE_KEYS = [
  'id',
  'vendorId',
  'productId',
  'usagePage',
  'usage',
  'interfaceNumber',
  'releaseNumber',
  'busType'
];

function sameCandidate(left, right) {
  return CANDIDATE_KEYS.every(key => left[key] === right[key]);
}

function validateWorkerResponse(value, command, source, expectedCandidate) {
  if (
    exactKeys(value, ['ok', 'source', 'error']) &&
    value.ok === false &&
    value.source === source &&
    NATIVE_ERRORS.has(value.error)
  )
    return value;
  if (command === 'list') {
    if (
      !exactKeys(value, ['ok', 'source', 'candidates']) ||
      value.ok !== true ||
      value.source !== source ||
      !Array.isArray(value.candidates) ||
      value.candidates.length > 64 ||
      !value.candidates.every(isCandidate) ||
      new Set(value.candidates.map(candidate => candidate.id)).size !== value.candidates.length
    ) {
      throw new InspectorError('worker_protocol_error');
    }
  } else if (command === 'inspect' || command === 'open') {
    if (
      !exactKeys(value, ['ok', 'source', 'candidate', 'descriptorHex', 'byteLength', 'possiblyTruncated']) ||
      value.ok !== true ||
      value.source !== source ||
      !isCandidate(value.candidate) ||
      !sameCandidate(value.candidate, expectedCandidate) ||
      !isIntegerBetween(value.byteLength, 1, 4096) ||
      typeof value.descriptorHex !== 'string' ||
      !/^[a-f0-9]+$/.test(value.descriptorHex) ||
      value.descriptorHex.length !== value.byteLength * 2 ||
      value.possiblyTruncated !== (value.byteLength === 4096)
    ) {
      throw new InspectorError('worker_protocol_error');
    }
  } else if (command === 'receive') {
    if (
      !exactKeys(value, ['ok', 'source', 'reportHex']) ||
      value.ok !== true ||
      value.source !== source ||
      typeof value.reportHex !== 'string' ||
      !/^[a-f0-9]{180}$/.test(value.reportHex)
    ) {
      throw new InspectorError('worker_protocol_error');
    }
  } else if (!exactKeys(value, ['ok', 'source']) || value.ok !== true || value.source !== source) {
    throw new InspectorError('worker_protocol_error');
  }
  return value;
}

/** Owns one child, one command, bounded framing, and confirmed process retirement. */
class InspectorWorker {
  constructor(path, source, onFault) {
    this.source = source;
    this.onFault = onFault;
    this.buffer = Buffer.alloc(0);
    this.pending = null;
    this.inputListener = null;
    this.inputMask = 0;
    this.drainScheduled = null;
    this.retired = false;
    this.exited = false;
    this.retirement = null;
    this.child = spawn(path, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    this.exitPromise = new Promise(resolveExit => {
      this.child.once('close', () => {
        this.exited = true;
        resolveExit();
        if (!this.retired) this.fault(new InspectorError('worker_failed'));
      });
    });
    this.child.once('error', () => this.fault(new InspectorError('worker_unavailable')));
    this.child.stdin.on('error', () => {
      if (!this.retired) this.fault(new InspectorError('worker_failed'));
    });
    this.child.stdout.on('data', chunk => this.acceptOutput(chunk));
    this.child.stdout.on('error', () => {
      if (!this.retired) this.fault(new InspectorError('worker_failed'));
    });
  }

  subscribeInput(listener) {
    if (this.inputListener || this.retired) throw new InspectorError('worker_protocol_error');
    this.inputListener = listener;
    return () => {
      if (this.inputListener === listener) this.inputListener = null;
    };
  }

  acceptOutput(chunk) {
    if (this.retired) return;
    if (chunk.some(byte => byte > 127) || this.buffer.length + chunk.length > 8 * MAX_WORKER_LINE_BYTES) {
      this.fault(new InspectorError('worker_protocol_error'));
      return;
    }
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (!this.drainScheduled) this.drainOutput();
  }

  drainOutput() {
    this.drainScheduled = null;
    let frames = 0;
    while (!this.retired) {
      const newline = this.buffer.indexOf(10);
      if (newline < 0) {
        if (this.buffer.length > MAX_WORKER_LINE_BYTES)
          this.fault(new InspectorError('worker_protocol_error'));
        return;
      }
      if (++frames > 64) {
        this.drainScheduled = setImmediate(() => this.drainOutput());
        return;
      }
      if (newline > MAX_WORKER_LINE_BYTES) {
        this.fault(new InspectorError('worker_protocol_error'));
        return;
      }
      const line = this.buffer.subarray(0, newline);
      this.buffer = this.buffer.subarray(newline + 1);
      try {
        const value = JSON.parse(line.toString('ascii'));
        if (value.type === 'input') {
          const mask = value.reportId === 0x10 ? 1 : value.reportId === 0x11 ? 2 : 0;
          if (
            !exactKeys(value, ['type', 'source', 'reportId', 'reportHex']) ||
            value.source !== this.source ||
            !(this.inputMask & mask) ||
            !this.inputListener ||
            typeof value.reportHex !== 'string' ||
            !(value.reportId === 0x10 ? /^[a-f0-9]{12}$/ : /^[a-f0-9]{38}$/).test(value.reportHex)
          )
            throw new Error('Invalid Input');
          this.inputListener(value.reportId, value.reportHex);
          // A synchronous core callback can retire this worker. Never consume later ACKs then.
          if (this.retired) return;
          continue;
        }
        if (value.type === 'fault') {
          if (
            !exactKeys(value, ['type', 'source', 'error']) ||
            value.source !== this.source ||
            !['input_read_failed', 'input_length'].includes(value.error)
          )
            throw new Error('Invalid fault');
          this.fault(new InspectorError(value.error));
          return;
        }
        const pending = this.pending;
        if (!pending) throw new Error('Unexpected reply');
        const result = validateWorkerResponse(value, pending.command, this.source, pending.expectedCandidate);
        this.pending = null;
        clearTimeout(pending.timer);
        if (pending.command === 'arm' && result.ok) this.inputMask = Number(pending.argument.split(' ')[0]);
        if (pending.command === 'close' && result.ok) this.inputMask = 0;
        pending.resolve(result);
      } catch {
        this.fault(new InspectorError('worker_protocol_error'));
        return;
      }
    }
  }

  run(command, expectedCandidate, timeoutMs, argument) {
    if (this.retired || this.exited) return Promise.reject(new InspectorError('worker_failed'));
    if (this.pending) return Promise.reject(new InspectorError('operation_busy', 409));
    return new Promise((resolveResult, reject) => {
      this.pending = {
        command,
        argument,
        expectedCandidate,
        resolve: resolveResult,
        reject,
        timer: setTimeout(() => this.fault(new InspectorError('operation_timeout', 504)), timeoutMs)
      };
      const line = ['inspect', 'open'].includes(command)
        ? `${command} ${expectedCandidate.id}`
        : ['send', 'arm', 'output'].includes(command)
          ? `${command} ${argument}`
          : command;
      this.child.stdin.write(`${line}\n`);
    });
  }

  fault(error) {
    if (this.retired) return;
    this.rejectPending(error);
    this.onFault(this, error);
  }

  rejectPending(error) {
    if (!this.pending) return;
    clearTimeout(this.pending.timer);
    this.pending.reject(error);
    this.pending = null;
    this.buffer = Buffer.alloc(0);
  }

  retire(graceful = false) {
    if (this.retirement) return this.retirement;
    this.retired = true;
    this.inputListener = null;
    this.inputMask = 0;
    clearImmediate(this.drainScheduled);
    this.drainScheduled = null;
    this.rejectPending(new InspectorError('operation_aborted', 409));
    this.retirement = (async () => {
      if (this.exited) return true;
      // Idle children can clean up with quit; active children are terminated immediately.
      if (graceful && this.child.stdin.writable) this.child.stdin.end('quit\n');
      else this.child.kill('SIGTERM');
      const terminate = setTimeout(() => this.child.kill('SIGTERM'), 100);
      const kill = setTimeout(() => this.child.kill('SIGKILL'), 250);
      let limit;
      const reaped = await Promise.race([
        this.exitPromise.then(() => true),
        new Promise(resolveLimit => {
          limit = setTimeout(() => resolveLimit(false), 1500);
        })
      ]);
      clearTimeout(terminate);
      clearTimeout(kill);
      clearTimeout(limit);
      return reaped;
    })();
    return this.retirement;
  }
}

function readJsonBody(request, timeoutMs) {
  return new Promise((resolveBody, reject) => {
    let total = 0;
    const chunks = [];
    let settled = false;
    const timer = setTimeout(() => finish(new InspectorError('invalid_body', 400)), timeoutMs);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.off('data', onData);
      request.off('end', onEnd);
      request.off('aborted', onAbort);
      request.off('error', onAbort);
      if (error) {
        request.resume();
        reject(error);
      } else resolveBody(value);
    };
    const onAbort = () => finish(new InspectorError('invalid_body', 400));
    const onData = chunk => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) finish(new InspectorError('invalid_body', 400));
      else chunks.push(chunk);
    };
    const onEnd = () => {
      try {
        const bytes = Buffer.concat(chunks);
        // Reject replacement decoding rather than accepting a malformed UTF-8 body.
        const body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        finish(null, parseUniqueJson(body));
      } catch {
        finish(new InspectorError('invalid_body', 400));
      }
    };
    const length = request.headers['content-length'];
    if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) {
      finish(new InspectorError('invalid_body', 400));
      return;
    }
    request.on('data', onData);
    request.once('end', onEnd);
    request.once('aborted', onAbort);
    request.once('error', onAbort);
  });
}

function sendJson(response, status, body) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  response.end(JSON.stringify(body));
}

function parseUniqueJson(text) {
  const value = JSON.parse(text);
  const tokens =
    text.match(
      /"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g
    ) ?? [];
  let offset = 0;
  const visit = depth => {
    if (depth > 32) throw new Error('JSON nesting limit');
    const token = tokens[offset++];
    if (token === '{') {
      const keys = new Set();
      if (tokens[offset] !== '}')
        for (;;) {
          const key = JSON.parse(tokens[offset++]);
          if (keys.has(key)) throw new Error('Duplicate JSON key');
          keys.add(key);
          offset++; // colon: JSON.parse already verified the grammar
          visit(depth + 1);
          if (tokens[offset] !== ',') break;
          offset++;
        }
      offset++;
    } else if (token === '[') {
      if (tokens[offset] !== ']')
        for (;;) {
          visit(depth + 1);
          if (tokens[offset] !== ',') break;
          offset++;
        }
      offset++;
    }
  };
  visit(0);
  return value;
}

function validRequestBody(route, body) {
  const id = value => typeof value === 'string' && ID_PATTERN.test(value);
  if (route === '/v1/pair') return exactKeys(body, ['code']) && typeof body.code === 'string';
  if (route === '/v1/inspect') return exactKeys(body, ['candidateId']) && id(body.candidateId);
  if (route === '/v1/connect')
    return exactKeys(body, ['selectionId', 'operationId']) && id(body.selectionId) && id(body.operationId);
  if (route === '/v1/read')
    return exactKeys(body, ['generation', 'operationId']) && id(body.generation) && id(body.operationId);
  if (route !== '/v1/write') return exactKeys(body, []);
  if (
    !exactKeys(body, ['generation', 'operationId', 'observedRevision', 'confirm', 'method', 'args']) ||
    !id(body.generation) ||
    !id(body.operationId) ||
    !id(body.observedRevision) ||
    body.confirm !== true
  )
    return false;
  const number = value => isIntegerBetween(value, 0, 65535);
  const args = body.args;
  switch (body.method) {
    case 'setDpi':
    case 'setPollingRate':
    case 'setLiftOffDistance':
      return exactKeys(args, ['value']) && number(args.value);
    case 'setDpiStage':
      return exactKeys(args, ['stage', 'value']) && number(args.stage) && number(args.value);
    case 'setActiveDpiStage':
      return exactKeys(args, ['stage']) && number(args.stage);
    case 'setDpiTable':
      return (
        exactKeys(args, ['stages']) &&
        Array.isArray(args.stages) &&
        args.stages.length <= 16 &&
        args.stages.every(stage => exactKeys(stage, ['x', 'y']) && number(stage.x) && number(stage.y))
      );
    case 'setSettingGroup':
      return (
        exactKeys(args, ['id', 'values']) &&
        ((args.id === 'overallBrightness' &&
          exactKeys(args.values, ['level']) &&
          number(args.values.level)) ||
          (args.id === 'scrollSmartReel' &&
            exactKeys(args.values, ['enabled']) &&
            [0, 1].includes(args.values.enabled)) ||
          (args.id === 'hidpp-2202-dpi' &&
            exactKeys(args.values, ['x', 'y']) &&
            number(args.values.x) &&
            number(args.values.y)))
      );
    default:
      return false;
  }
}

function dispatchWrite(session, body, runtime) {
  if (typeof session[body.method] !== 'function')
    throw new runtime.DeviceError(
      'unavailable',
      'This setting is unavailable on the admitted native mouse.',
      { keepSession: true }
    );
  const consent = { confirm: body.confirm };
  switch (body.method) {
    case 'setDpi':
      return session.setDpi(body.args.value, consent);
    case 'setDpiStage':
      return session.setDpiStage(body.args.stage, body.args.value, consent);
    case 'setDpiTable':
      return session.setDpiTable(body.args.stages, consent);
    case 'setActiveDpiStage':
      return session.setActiveDpiStage(body.args.stage, consent);
    case 'setLiftOffDistance':
      return session.setLiftOffDistance(body.args.value, consent);
    case 'setPollingRate':
      return session.setPollingRate(body.args.value, consent);
    case 'setSettingGroup':
      return session.setSettingGroup(body.args.id, body.args.values, consent);
    default:
      throw new InspectorError('invalid_body', 400);
  }
}

function responseFinished(response) {
  if (response.writableFinished || response.destroyed) return Promise.resolve();
  return new Promise(resolveFinish => {
    const finish = () => {
      response.off('finish', finish);
      response.off('close', finish);
      resolveFinish();
    };
    response.once('finish', finish);
    response.once('close', finish);
  });
}

/** Bounded ordered NDJSON owner; backpressure remains inside the operation deadline. */
class WriteStream {
  constructor(response, onFault) {
    this.response = response;
    this.onFault = onFault;
    this.bytes = 0;
    this.frames = 0;
    this.terminal = false;
    this.tail = Promise.resolve();
    this.failed = false;
    response.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store'
    });
  }
  send(frame) {
    if (this.terminal || this.failed) return;
    const line = `${JSON.stringify(frame)}\n`;
    const bytes = Buffer.byteLength(line);
    this.bytes += bytes;
    this.frames++;
    if (bytes > MAX_STREAM_LINE_BYTES || this.bytes > MAX_STREAM_BYTES || this.frames > MAX_STREAM_FRAMES) {
      this.failed = true;
      this.onFault();
      this.response.destroy();
      return;
    }
    if (frame.type !== 'phase') this.terminal = true;
    this.tail = this.tail
      .then(async () => {
        if (this.response.destroyed) return;
        if (!this.response.write(line))
          await new Promise(resolveDrain => {
            const finish = () => {
              this.response.off('drain', finish);
              this.response.off('close', finish);
              resolveDrain();
            };
            this.response.once('drain', finish);
            this.response.once('close', finish);
          });
      })
      .catch(() => {
        this.failed = true;
        this.onFault();
        this.response.destroy();
      });
  }
  async finish() {
    await this.tail;
    const finished = responseFinished(this.response);
    if (!this.response.destroyed) this.response.end();
    await finished;
  }
}

/** The HTTP/lease owner. The runtime reuses the existing Razer and HID++ protocol sessions. */
export async function startInspectorController({
  origin,
  mode,
  port = DEFAULT_PORT,
  workerPath,
  operationTimeoutMs = 10000,
  idleTimeoutMs = 60000,
  nativeCallTimeoutMs = NATIVE_CALL_TIMEOUT_MS,
  semanticOperationTimeoutMs = SEMANTIC_OPERATION_TIMEOUT_MS
} = {}) {
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new TypeError('origin must be an exact http(s) URL origin');
  }
  if (!['http:', 'https:'].includes(parsedOrigin.protocol) || origin !== parsedOrigin.origin)
    throw new TypeError('origin must be an exact http(s) URL origin');
  if (mode !== 'native' && mode !== 'mock') throw new TypeError('mode must be native or mock');
  if (
    !isIntegerBetween(port, 0, 65535) ||
    !isIntegerBetween(operationTimeoutMs, 1, 300000) ||
    !isIntegerBetween(idleTimeoutMs, 1, 3600000) ||
    !isIntegerBetween(nativeCallTimeoutMs, 1, 1800) ||
    !isIntegerBetween(semanticOperationTimeoutMs, 1, 300000)
  )
    throw new TypeError('invalid controller port or deadline');
  if (workerPath !== undefined && (typeof workerPath !== 'string' || workerPath.length === 0))
    throw new TypeError('workerPath must be a trusted local executable path');
  const executable =
    workerPath === undefined
      ? fileURLToPath(
          new URL(`../output/native-inspector/inspector${mode === 'mock' ? '-mock' : ''}`, import.meta.url)
        )
      : resolve(workerPath);
  let runtimePromise;
  const loadRuntime = () =>
    (runtimePromise ??= import(pathToFileURL(join(dirname(executable), 'runtime.mjs')).href));
  const pairingCode = randomBytes(32).toString('hex');
  const randomId = () => randomBytes(16).toString('hex');
  let session = null;
  let worker = null;
  let operation = null;
  let retiring = null;
  let retirementReceipt = null;
  let unavailable = false;
  let closed = false;
  let idleTimer;
  let expectedHost;

  const retireOwner = (graceful = false) => {
    const owner = session;
    session = null;
    if (owner) retirementReceipt = { token: owner.id, reaped: false, pending: null };
    clearTimeout(idleTimer);
    if (owner) {
      const opened = owner.opened;
      owner.opened = null;
      owner.selection = null;
      owner.expiresAt = null;
      if (opened) {
        opened.revision = null;
        // Immediate promise settlement precedes core cancel and any process retirement.
        opened.transport.revoke();
        opened.session.cancel();
      }
    }
    if (retiring) return retiring;
    if (!worker) {
      if (retirementReceipt) retirementReceipt.reaped = true;
      return Promise.resolve(true);
    }
    const retiringWorker = worker;
    const receipt = retirementReceipt;
    retiring = retiringWorker.retire(graceful).then(reaped => {
      if (reaped && worker === retiringWorker) worker = null;
      if (!reaped) unavailable = true;
      if (receipt) receipt.reaped = reaped;
      retiring = null;
      return reaped;
    });
    if (receipt) receipt.pending = retiring;
    return retiring;
  };
  const scheduleIdle = owner => {
    clearTimeout(idleTimer);
    if (session !== owner || operation) return;
    idleTimer = setTimeout(
      () => {
        void retireOwner(true);
      },
      Math.max(0, Date.parse(owner.expiresAt) - Date.now())
    );
    idleTimer.unref();
  };
  const renewOwner = owner => {
    owner.expiresAt = new Date(Date.now() + idleTimeoutMs).toISOString();
    scheduleIdle(owner);
    return owner.expiresAt;
  };
  const ensureWorker = () => {
    if (!worker)
      worker = new InspectorWorker(executable, mode, (failedWorker, error) => {
        if (worker === failedWorker) {
          if (operation)
            operation.failure = {
              code:
                error.code === 'operation_timeout'
                  ? 'timeout'
                  : error.code === 'worker_protocol_error'
                    ? 'protocol'
                    : 'transport',
              message: error.message,
              terminal: true
            };
          void retireOwner(false);
        }
      });
    return worker;
  };
  const reserveOperationId = (opened, operationId) => {
    if (opened.ids.has(operationId)) throw new InspectorError('duplicate_operation', 409);
    if (opened.ids.size >= MAX_OPERATION_IDS) {
      void retireOwner(false);
      throw new InspectorError('operation_limit', 409);
    }
    opened.ids.add(operationId);
  };

  const server = createServer(async (request, response) => {
    let ownedOperation;
    response.once('close', () => {
      if (!response.writableFinished && ownedOperation && operation === ownedOperation)
        void retireOwner(false);
    });
    try {
      if (request.headersDistinct.host?.length !== 1 || request.headers.host !== expectedHost)
        throw new InspectorError('invalid_host', 403);
      if (request.headersDistinct.origin?.length !== 1 || request.headers.origin !== origin)
        throw new InspectorError('invalid_origin', 403);
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
      if (!ROUTES.has(request.url)) throw new InspectorError('invalid_route', 404);
      if (request.method === 'OPTIONS') {
        const requestedHeaders = request.headers['access-control-request-headers'];
        if (
          request.headersDistinct['access-control-request-method']?.length !== 1 ||
          request.headers['access-control-request-method'] !== 'POST' ||
          (requestedHeaders !== undefined &&
            (request.headersDistinct['access-control-request-headers']?.length !== 1 ||
              !requestedHeaders.trim() ||
              requestedHeaders
                .split(',')
                .some(header => !['authorization', 'content-type'].includes(header.trim().toLowerCase()))))
        ) {
          throw new InspectorError('invalid_headers', 400);
        }
        response.writeHead(204, {
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Cache-Control': 'no-store'
        });
        response.end();
        return;
      }
      if (request.method !== 'POST') throw new InspectorError('invalid_method', 405);
      if (closed || unavailable) throw new InspectorError('controller_unavailable', 503);
      if (
        request.headersDistinct['content-type']?.length !== 1 ||
        !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')
      )
        throw new InspectorError('invalid_headers', 400);
      const isPair = request.url === '/v1/pair';
      const owner = session;
      const releaseReceipt =
        request.url === '/v1/disconnect' &&
        retirementReceipt &&
        request.headersDistinct.authorization?.length === 1 &&
        secretMatches(request.headers.authorization, `Bearer ${retirementReceipt.token}`)
          ? retirementReceipt
          : null;
      if (
        !isPair &&
        !releaseReceipt &&
        (!owner ||
          request.headersDistinct.authorization?.length !== 1 ||
          !secretMatches(request.headers.authorization, `Bearer ${owner.id}`))
      )
        throw new InspectorError('invalid_session', 401);
      const body = await readJsonBody(request, operationTimeoutMs);
      if (request.aborted || response.destroyed) return;
      // Shutdown or failed retirement can change availability while the body arrives.
      if (closed || unavailable) throw new InspectorError('controller_unavailable', 503);
      if (!validRequestBody(request.url, body)) throw new InspectorError('invalid_body', 400);
      if (isPair) {
        if (!TOKEN_PATTERN.test(body.code) || !secretMatches(body.code, pairingCode))
          throw new InspectorError('invalid_pairing_code', 401);
        if (session) throw new InspectorError('owner_active', 409);
        if (retiring || operation) throw new InspectorError('operation_busy', 409);
        session = {
          id: randomBytes(32).toString('hex'),
          candidates: new Map(),
          selection: null,
          opened: null,
          expiresAt: null
        };
        retirementReceipt = null;
        sendJson(response, 200, {
          protocol: BRIDGE_PROTOCOL,
          source: mode,
          sessionId: session.id,
          expiresAt: renewOwner(session)
        });
        return;
      }
      const currentReceipt =
        request.url === '/v1/disconnect' &&
        retirementReceipt &&
        secretMatches(request.headers.authorization, `Bearer ${retirementReceipt.token}`)
          ? retirementReceipt
          : releaseReceipt;
      if (currentReceipt) {
        const reaped = currentReceipt.pending ? await currentReceipt.pending : currentReceipt.reaped;
        if (!reaped) throw new InspectorError('controller_unavailable', 503);
        sendJson(response, 200, { closed: true });
        return;
      }
      if (session !== owner) throw new InspectorError('invalid_session', 401);
      if (request.url === '/v1/disconnect') {
        const reaped = await retireOwner(!operation);
        if (!reaped) throw new InspectorError('controller_unavailable', 503);
        sendJson(response, 200, { closed: true });
        return;
      }
      if (operation || retiring) throw new InspectorError('operation_busy', 409);
      if (owner.opened && ['/v1/candidates', '/v1/inspect', '/v1/connect'].includes(request.url))
        throw new InspectorError('settings_active', 409);
      const expectedCandidate =
        request.url === '/v1/inspect' ? owner.candidates.get(body.candidateId) : undefined;
      if (request.url === '/v1/inspect' && !expectedCandidate)
        throw new InspectorError('invalid_candidate', 400);
      const semantic = ['/v1/connect', '/v1/read', '/v1/write'].includes(request.url);
      if (request.url === '/v1/connect' && (!owner.selection || owner.selection.id !== body.selectionId))
        throw new InspectorError('selection_required', 409);
      const opened = owner.opened;
      if (['/v1/read', '/v1/write'].includes(request.url)) {
        if (!opened || opened.generation !== body.generation)
          throw new InspectorError('stale_generation', 409);
        if (opened.ids.has(body.operationId)) throw new InspectorError('duplicate_operation', 409);
        if (request.url === '/v1/write' && opened.revision !== body.observedRevision) {
          opened.revision = null;
          throw new InspectorError('stale_revision', 409);
        }
        reserveOperationId(opened, body.operationId);
      }
      ownedOperation = { sent: false, failure: null };
      operation = ownedOperation;
      clearTimeout(idleTimer);
      const timer = semantic
        ? setTimeout(() => {
            ownedOperation.failure = {
              code: 'timeout',
              message: ERROR_MESSAGES.operation_timeout,
              terminal: true,
              mayHaveChanged: ownedOperation.sent
            };
            void retireOwner(false);
            // A nonreading response must not hold an expired stream indefinitely.
            if (response.writableNeedDrain) response.destroy();
          }, semanticOperationTimeoutMs)
        : null;
      try {
        if (semantic) {
          const runtime = await loadRuntime();
          if (session !== owner || response.destroyed) throw new InspectorError('operation_aborted', 409);
          let settings = opened;
          if (request.url === '/v1/connect') {
            const observed = owner.selection.observed;
            const nativeWorker = ensureWorker();
            const handle = runtime.createNativeMouseSession(observed, {
              command: async (command, argument) => {
                if (session !== owner || nativeWorker.retired)
                  throw new InspectorError('operation_aborted', 409);
                const reply = await nativeWorker.run(
                  command,
                  observed.candidate,
                  nativeCallTimeoutMs,
                  argument
                );
                if (!reply.ok) throw new InspectorError(reply.error);
                return reply;
              },
              subscribeInput: listener =>
                nativeWorker.subscribeInput((reportId, reportHex) => {
                  if (session === owner && !nativeWorker.retired) listener(reportId, reportHex);
                }),
              fault: () => {
                void retireOwner(false);
              }
            });
            settings = {
              ...handle,
              generation: randomId(),
              revision: null,
              ids: new Set([body.operationId])
            };
            owner.opened = settings;
            settings.session.addEventListener('disconnect', () => {
              if (session === owner && owner.opened === settings) void retireOwner(false);
            });
          }
          const envelope = {
            protocol: BRIDGE_PROTOCOL,
            source: mode,
            generation: settings.generation,
            operationId: body.operationId
          };
          if (request.url === '/v1/write') {
            const stream = new WriteStream(response, () => {
              void retireOwner(false);
            });
            const onPhase = event => {
              const phase = event.detail;
              if (phase === 'sending') ownedOperation.sent = true;
              if (session === owner && ['checking', 'sending', 'verifying'].includes(phase))
                stream.send({ ...envelope, type: 'phase', phase });
            };
            settings.session.addEventListener('writephasechange', onPhase);
            try {
              const result = await dispatchWrite(settings.session, body, runtime);
              if (session !== owner) throw new InspectorError('operation_aborted', 409);
              if (!isWriteResult(result)) {
                void retireOwner(false);
                throw new InspectorError('worker_protocol_error');
              }
              settings.revision = randomId();
              stream.send({
                ...envelope,
                type: 'result',
                result,
                observedRevision: settings.revision,
                expiresAt: renewOwner(owner)
              });
            } catch (error) {
              const data = runtime.serializeNativeError(ownedOperation.failure ?? error, ownedOperation.sent);
              if (data.terminal || session !== owner) {
                data.terminal = true;
                void retireOwner(false);
              }
              if (data.code === 'stale' || data.mayHaveChanged) settings.revision = null;
              stream.send({
                ...envelope,
                type: 'error',
                error: data,
                observedRevision: session === owner ? settings.revision : null,
                expiresAt: session === owner ? owner.expiresAt : null
              });
            } finally {
              settings.session.removeEventListener('writephasechange', onPhase);
            }
            await stream.finish();
          } else {
            try {
              const state = await (request.url === '/v1/connect'
                ? settings.session.connect()
                : settings.session.read());
              if (session !== owner) throw new InspectorError('operation_aborted', 409);
              if (!isNativeState(state)) {
                void retireOwner(false);
                throw new InspectorError('worker_protocol_error');
              }
              settings.revision = randomId();
              const finished = responseFinished(response);
              sendJson(response, 200, {
                ...envelope,
                observedRevision: settings.revision,
                state,
                expiresAt: renewOwner(owner)
              });
              await finished;
            } catch (error) {
              const data = runtime.serializeNativeError(ownedOperation.failure ?? error);
              if (data.terminal || session !== owner || request.url === '/v1/connect') {
                data.terminal = true;
                void retireOwner(false);
              }
              const finished = responseFinished(response);
              sendJson(response, 502, {
                error: 'session_failed',
                message: data.message,
                ...envelope,
                deviceError: data,
                expiresAt: session === owner ? owner.expiresAt : null
              });
              await finished;
            }
          }
        } else {
          const nativeWorker = ensureWorker();
          if (request.url === '/v1/candidates') {
            owner.candidates.clear();
            owner.selection = null;
          }
          const result = await nativeWorker.run(
            expectedCandidate ? 'inspect' : 'list',
            expectedCandidate,
            operationTimeoutMs
          );
          // A trailing invalid frame can fault after resolving the first reply in this batch.
          if (ownedOperation.failure?.code === 'protocol') throw new InspectorError('worker_protocol_error');
          if (session !== owner || nativeWorker.retired || response.destroyed)
            throw new InspectorError('operation_aborted', 409);
          if (!result.ok) throw new InspectorError(result.error);
          if (!expectedCandidate) {
            owner.candidates = new Map(result.candidates.map(candidate => [candidate.id, candidate]));
            sendJson(response, 200, {
              source: mode,
              candidates: result.candidates,
              expiresAt: renewOwner(owner)
            });
          } else {
            owner.selection = null;
            const candidate = Object.fromEntries(
              CANDIDATE_KEYS.filter(key => key !== 'id').map(key => [key, result.candidate[key]])
            );
            const inspection = {
              schemaVersion: 1,
              kind: 'driverless-native-descriptor',
              source: mode,
              capturedAt: new Date().toISOString(),
              qualification: 'unverified',
              candidate,
              descriptor: {
                hex: result.descriptorHex,
                byteLength: result.byteLength,
                sha256: createHash('sha256').update(Buffer.from(result.descriptorHex, 'hex')).digest('hex'),
                possiblyTruncated: result.possiblyTruncated
              }
            };
            let selection = null;
            let admissionError;
            if (
              candidate.vendorId === 0x1532 ||
              (candidate.vendorId === 0x046d && candidate.productId === 0xc092)
            ) {
              const runtime = await loadRuntime();
              try {
                const admitted = runtime.inspectNativeSelection(result);
                if (admitted) {
                  const selectionId = randomId();
                  owner.selection = { id: selectionId, observed: result };
                  const adapter = Object.fromEntries(
                    Object.entries(admitted.adapter).filter(([key]) => key !== 'candidate')
                  );
                  selection = { selectionId, snapshot: admitted.snapshot, adapter };
                }
              } catch (error) {
                admissionError = {
                  code: 'native_admission_failed',
                  message:
                    error instanceof Error
                      ? error.message.slice(0, 512)
                      : ERROR_MESSAGES.native_admission_failed
                };
              }
            }
            if (session !== owner || response.destroyed) throw new InspectorError('operation_aborted', 409);
            sendJson(response, 200, {
              source: mode,
              inspection,
              selection,
              ...(admissionError ? { admissionError } : {}),
              expiresAt: renewOwner(owner)
            });
          }
        }
      } catch (error) {
        if (retiring) await retiring;
        throw error;
      } finally {
        clearTimeout(timer);
        if (operation === ownedOperation) operation = null;
        if (session === owner) scheduleIdle(owner);
      }
    } catch (error) {
      const safeError = error instanceof InspectorError ? error : new InspectorError('internal_error');
      if (!response.headersSent)
        sendJson(response, safeError.status, { error: safeError.code, message: safeError.message });
      else response.destroy();
    }
  });
  server.requestTimeout = operationTimeoutMs;
  server.headersTimeout = operationTimeoutMs;
  server.keepAliveTimeout = 1000;
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  expectedHost = new URL(url).host;
  let closing;
  return {
    url,
    pairingCode,
    close() {
      if (closing) return closing;
      closed = true;
      closing = (async () => {
        const reaped = await retireOwner(!operation);
        await new Promise(resolveClose => {
          server.close(resolveClose);
          server.closeAllConnections();
        });
        if (!reaped) throw new InspectorError('controller_unavailable', 503);
      })();
      return closing;
    }
  };
}

function parseLaunchArguments(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--native' || arg === '--mock') {
      if (options.mode) throw new Error('Choose exactly one of --native or --mock.');
      options.mode = arg.slice(2);
    } else if (arg === '--origin' || arg === '--port') {
      const key = arg.slice(2);
      if (Object.hasOwn(options, key) || !args[index + 1] || args[index + 1].startsWith('--')) {
        throw new Error(`Provide one value for ${arg}.`);
      }
      const value = args[++index];
      if (key === 'port' && !/^\d+$/.test(value)) throw new Error('Port must be a numeric loopback port.');
      options[key] = key === 'port' ? Number(value) : value;
    } else
      throw new Error(
        'Usage: node native/controller.mjs --origin <exact-http(s)-origin> --native|--mock [--port <number>]'
      );
  }
  if (!options.origin || !options.mode)
    throw new Error('An exact --origin and exactly one of --native or --mock are required.');
  return options;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseLaunchArguments(process.argv.slice(2));
    const controller = await startInspectorController(options);
    console.log(`Native descriptor inspector (${options.mode}) at ${controller.url}`);
    console.log(`Pairing code: ${controller.pairingCode}`);
    console.log('Pair from the configured browser origin, then explicitly list and inspect a candidate.');
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      void controller.close().then(
        () => {
          process.exitCode = 0;
        },
        () => {
          process.exitCode = 1;
        }
      );
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
