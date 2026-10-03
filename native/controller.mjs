import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { secretMatches } from '../shared/secret-matches.mjs';

const DEFAULT_PORT = 17847;
const MAX_BODY_BYTES = 4096;
const MAX_WORKER_LINE_BYTES = 16384;
const ID_PATTERN = /^[a-f0-9]{32}$/;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const ROUTES = new Set(['/v1/pair', '/v1/candidates', '/v1/inspect', '/v1/disconnect']);
const NATIVE_ERRORS = new Set([
  'unsupported_command',
  'invalid_candidate',
  'inventory_failed',
  'identity_changed',
  'open_failed',
  'descriptor_failed',
  'too_many_candidates',
  'internal_error'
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
  internal_error: 'The native inspector could not complete the operation.'
});

class InspectorError extends Error {
  constructor(code, status = 502) {
    super(ERROR_MESSAGES[code] ?? ERROR_MESSAGES.internal_error);
    this.code = code;
    this.status = status;
  }
}

function hasExactKeys(value, keys) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key))
  );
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

function isCandidate(value) {
  return (
    hasExactKeys(value, CANDIDATE_KEYS) &&
    typeof value.id === 'string' &&
    ID_PATTERN.test(value.id) &&
    ['vendorId', 'productId', 'usagePage', 'usage', 'releaseNumber', 'busType'].every(key =>
      isIntegerBetween(value[key], 0, 65535)
    ) &&
    isIntegerBetween(value.interfaceNumber, -1, 255)
  );
}

function sameCandidate(left, right) {
  return CANDIDATE_KEYS.every(key => left[key] === right[key]);
}

function validateWorkerResponse(value, command, source, expectedCandidate) {
  if (
    hasExactKeys(value, ['ok', 'source', 'error']) &&
    value.ok === false &&
    value.source === source &&
    NATIVE_ERRORS.has(value.error)
  )
    return value;
  if (command === 'list') {
    if (
      !hasExactKeys(value, ['ok', 'source', 'candidates']) ||
      value.ok !== true ||
      value.source !== source ||
      !Array.isArray(value.candidates) ||
      value.candidates.length > 64 ||
      !value.candidates.every(isCandidate) ||
      new Set(value.candidates.map(candidate => candidate.id)).size !== value.candidates.length
    ) {
      throw new InspectorError('worker_protocol_error');
    }
  } else {
    if (
      !hasExactKeys(value, [
        'ok',
        'source',
        'candidate',
        'descriptorHex',
        'byteLength',
        'possiblyTruncated'
      ]) ||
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

  acceptOutput(chunk) {
    if (this.retired) return;
    if (!this.pending || chunk.some(byte => byte > 127)) {
      this.fault(new InspectorError('worker_protocol_error'));
      return;
    }
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const newline = this.buffer.indexOf(10);
    if (
      (newline < 0 && this.buffer.length > MAX_WORKER_LINE_BYTES) ||
      newline > MAX_WORKER_LINE_BYTES ||
      (newline >= 0 && newline !== this.buffer.length - 1)
    ) {
      this.fault(new InspectorError('worker_protocol_error'));
      return;
    }
    if (newline < 0) return;
    const pending = this.pending;
    try {
      const result = validateWorkerResponse(
        JSON.parse(this.buffer.subarray(0, newline).toString('ascii')),
        pending.command,
        this.source,
        pending.expectedCandidate
      );
      this.pending = null;
      this.buffer = Buffer.alloc(0);
      clearTimeout(pending.timer);
      pending.resolve(result);
    } catch {
      this.fault(new InspectorError('worker_protocol_error'));
    }
  }

  run(command, expectedCandidate, timeoutMs) {
    if (this.retired || this.exited) return Promise.reject(new InspectorError('worker_failed'));
    if (this.pending) return Promise.reject(new InspectorError('operation_busy', 409));
    return new Promise((resolveResult, reject) => {
      this.pending = {
        command,
        expectedCandidate,
        resolve: resolveResult,
        reject,
        timer: setTimeout(() => this.fault(new InspectorError('operation_timeout', 504)), timeoutMs)
      };
      this.child.stdin.write(command === 'list' ? 'list\n' : `inspect ${expectedCandidate.id}\n`);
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
        finish(null, JSON.parse(body));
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

/** Start only the loopback server. Pairing never starts or enumerates the native worker. */
export async function startInspectorController({
  origin,
  mode,
  port = DEFAULT_PORT,
  workerPath,
  operationTimeoutMs = 10000,
  idleTimeoutMs = 60000
} = {}) {
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new TypeError('origin must be an exact http(s) URL origin');
  }
  if (!['http:', 'https:'].includes(parsedOrigin.protocol) || origin !== parsedOrigin.origin) {
    throw new TypeError('origin must be an exact http(s) URL origin');
  }
  if (mode !== 'native' && mode !== 'mock') throw new TypeError('mode must be native or mock');
  if (
    !isIntegerBetween(port, 0, 65535) ||
    !isIntegerBetween(operationTimeoutMs, 1, 300000) ||
    !isIntegerBetween(idleTimeoutMs, 1, 3600000)
  )
    throw new TypeError('invalid controller port or deadline');
  if (workerPath !== undefined && (typeof workerPath !== 'string' || workerPath.length === 0)) {
    throw new TypeError('workerPath must be a trusted local executable path');
  }
  const executable =
    workerPath === undefined
      ? fileURLToPath(
          new URL(`../output/native-inspector/inspector${mode === 'mock' ? '-mock' : ''}`, import.meta.url)
        )
      : resolve(workerPath);
  const pairingCode = randomBytes(32).toString('hex');
  let session = null;
  let worker = null;
  let operation = null;
  let retiring = null;
  let unavailable = false;
  let closed = false;
  let idleTimer;
  let expectedHost;

  const retireOwner = (graceful = false) => {
    session = null;
    clearTimeout(idleTimer);
    if (retiring) return retiring;
    if (!worker) return Promise.resolve(true);
    const retiringWorker = worker;
    retiring = retiringWorker.retire(graceful).then(reaped => {
      if (reaped && worker === retiringWorker) worker = null;
      if (!reaped) unavailable = true;
      retiring = null;
      return reaped;
    });
    return retiring;
  };
  const touchOwner = () => {
    clearTimeout(idleTimer);
    if (operation) return;
    idleTimer = setTimeout(() => {
      void retireOwner(!operation);
    }, idleTimeoutMs);
    idleTimer.unref();
  };
  const ensureWorker = () => {
    if (!worker) {
      worker = new InspectorWorker(executable, mode, failedWorker => {
        if (worker === failedWorker) void retireOwner(false);
      });
    }
    return worker;
  };

  const server = createServer(async (request, response) => {
    let ownedOperation;
    // A completed response also emits close; only an unfinished owned request cancels work.
    response.once('close', () => {
      if (!response.writableEnded && ownedOperation && operation === ownedOperation) void retireOwner(false);
    });
    try {
      if (request.headersDistinct.host?.length !== 1 || request.headers.host !== expectedHost) {
        throw new InspectorError('invalid_host', 403);
      }
      if (request.headersDistinct.origin?.length !== 1 || request.headers.origin !== origin) {
        throw new InspectorError('invalid_origin', 403);
      }
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Vary', 'Origin');
      if (!ROUTES.has(request.url)) throw new InspectorError('invalid_route', 404);
      if (request.method === 'OPTIONS') {
        const requestedHeaders = request.headers['access-control-request-headers'];
        if (
          request.headers['access-control-request-method'] !== 'POST' ||
          (requestedHeaders !== undefined &&
            (!requestedHeaders.trim() ||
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
      ) {
        throw new InspectorError('invalid_headers', 400);
      }
      const isPair = request.url === '/v1/pair';
      const owner = session;
      if (
        !isPair &&
        (!owner ||
          request.headersDistinct.authorization?.length !== 1 ||
          !secretMatches(request.headers.authorization, `Bearer ${owner.id}`))
      ) {
        throw new InspectorError('invalid_session', 401);
      }
      const body = await readJsonBody(request, operationTimeoutMs);
      if (request.aborted || response.destroyed) return;
      const validBody =
        request.url === '/v1/pair'
          ? hasExactKeys(body, ['code']) && typeof body.code === 'string'
          : request.url === '/v1/inspect'
            ? hasExactKeys(body, ['candidateId']) &&
              typeof body.candidateId === 'string' &&
              ID_PATTERN.test(body.candidateId)
            : hasExactKeys(body, []);
      if (!validBody) throw new InspectorError('invalid_body', 400);
      if (isPair) {
        if (!TOKEN_PATTERN.test(body.code) || !secretMatches(body.code, pairingCode)) {
          throw new InspectorError('invalid_pairing_code', 401);
        }
        if (session) throw new InspectorError('owner_active', 409);
        if (retiring || operation) throw new InspectorError('operation_busy', 409);
        session = { id: randomBytes(32).toString('hex'), candidates: new Map() };
        touchOwner();
        sendJson(response, 200, { protocol: 1, source: mode, sessionId: session.id });
        return;
      }
      // The body may have arrived after expiry, disconnect, or another owner pairing.
      if (session !== owner) throw new InspectorError('invalid_session', 401);
      touchOwner();
      if (request.url === '/v1/disconnect') {
        const reaped = await retireOwner(!operation);
        if (!reaped) throw new InspectorError('controller_unavailable', 503);
        sendJson(response, 200, { closed: true });
        return;
      }
      if (operation || retiring) throw new InspectorError('operation_busy', 409);
      const expectedCandidate =
        request.url === '/v1/inspect' ? owner.candidates.get(body.candidateId) : undefined;
      if (request.url === '/v1/inspect' && !expectedCandidate)
        throw new InspectorError('invalid_candidate', 400);
      ownedOperation = {};
      operation = ownedOperation;
      clearTimeout(idleTimer);
      if (request.url === '/v1/candidates') owner.candidates.clear();
      try {
        const activeWorker = ensureWorker();
        const result = await activeWorker.run(
          expectedCandidate ? 'inspect' : 'list',
          expectedCandidate,
          operationTimeoutMs
        );
        if (session !== owner || worker !== activeWorker || activeWorker.retired || response.destroyed) {
          throw new InspectorError('operation_aborted', 409);
        }
        if (!result.ok) throw new InspectorError(result.error);
        touchOwner();
        if (!expectedCandidate) {
          owner.candidates = new Map(result.candidates.map(candidate => [candidate.id, candidate]));
          sendJson(response, 200, { source: mode, candidates: result.candidates });
        } else {
          const candidate = Object.fromEntries(
            CANDIDATE_KEYS.filter(key => key !== 'id').map(key => [key, result.candidate[key]])
          );
          const bytes = Buffer.from(result.descriptorHex, 'hex');
          sendJson(response, 200, {
            source: mode,
            inspection: {
              schemaVersion: 1,
              kind: 'driverless-native-descriptor',
              source: mode,
              capturedAt: new Date().toISOString(),
              qualification: 'unverified',
              candidate,
              descriptor: {
                hex: result.descriptorHex,
                byteLength: result.byteLength,
                sha256: createHash('sha256').update(bytes).digest('hex'),
                possiblyTruncated: result.possiblyTruncated
              }
            }
          });
        }
      } catch (error) {
        // Fatal child faults revoke ownership synchronously, then wait for confirmed exit.
        if (retiring) await retiring;
        throw error;
      } finally {
        if (operation === ownedOperation) operation = null;
        if (session === owner) touchOwner();
      }
    } catch (error) {
      const safeError = error instanceof InspectorError ? error : new InspectorError('internal_error');
      sendJson(response, safeError.status, { error: safeError.code, message: safeError.message });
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
  expectedHost = `127.0.0.1:${server.address().port}`;
  let closing;
  return {
    url: `http://${expectedHost}`,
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
