// Small raw Chrome DevTools Protocol helper shared by the browser tests.
// No browser automation dependency: it finds an installed Chrome, starts it
// headless with its own profile, and talks to it over the DevTools WebSocket.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

export const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));

// CHROME_BIN wins when set (GitHub's Ubuntu runners set it); otherwise the
// usual install locations and PATH names are tried in order.
export async function findChrome() {
  const explicit = process.env.CHROME_BIN;
  const names = explicit
    ? [explicit]
    : process.platform === 'win32'
      ? ['chrome.exe', 'chromium.exe']
      : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
  const candidates =
    explicit && /[\\/\\\\]/.test(explicit)
      ? [resolve(explicit)]
      : [
          ...(!explicit && process.platform === 'darwin'
            ? [
                '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
                '/Applications/Chromium.app/Contents/MacOS/Chromium'
              ]
            : []),
          ...(process.env.PATH || '')
            .split(delimiter)
            .filter(Boolean)
            .flatMap(directory => names.map(name => join(directory, name)))
        ];
  for (const path of candidates) {
    try {
      await access(path, constants.X_OK);
      return path;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
    }
  }
  throw new Error(
    explicit
      ? `CHROME_BIN is not executable: ${explicit}`
      : 'Chrome/Chromium is required for this browser test; set CHROME_BIN to an installed executable.'
  );
}

// Flags for a quiet, isolated headless Chrome that never talks to Google.
export function chromeArgs(profileDir, extraArgs = []) {
  return [
    '--headless',
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-breakpad',
    '--disable-crash-reporter',
    '--enable-logging=stderr',
    '--password-store=basic',
    '--use-mock-keychain',
    ...extraArgs,
    'about:blank'
  ];
}

// Starts Chrome and resolves once it prints its DevTools WebSocket endpoint.
// `logs` collects stdout and stderr so a failed start can say why.
// A cold CI runner has taken more than 15 s to start Chrome; 60 s only bounds a real failure.
export async function launchChrome({ chrome, args, cwd, env = process.env, startupTimeoutMs = 60000 }) {
  const logs = [];
  let spawnError;
  const child = spawn(chrome, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.on('error', error => {
    spawnError = error;
  });
  child.stdout.on('data', chunk => logs.push(chunk.toString()));
  child.stderr.on('data', chunk => logs.push(chunk.toString()));
  const deadline = Date.now() + startupTimeoutMs;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    const endpoint = logs.join('').match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
    if (endpoint) return { child, endpoint, logs };
    if (child.exitCode !== null) throw new Error(`Browser exited ${child.exitCode}: ${logs.join('')}`);
    await delay(50);
  }
  await stopChrome(child);
  throw new Error(`Chrome did not print a DevTools endpoint within ${startupTimeoutMs} ms: ${logs.join('')}`);
}

// SIGTERM first, SIGKILL if Chrome is still running two seconds later.
export async function stopChrome(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await Promise.race([exited, delay(2000)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await Promise.race([exited, delay(2000)]);
  }
}

// One WebSocket to the browser endpoint. Page commands carry the sessionId
// returned by Target.attachToTarget with {flatten: true}. Events are kept in
// `events` for tests that inspect console output or network requests.
export class CDP {
  sequence = 0;
  pending = new Map();
  events = [];
  constructor(ws, { timeoutMs = 8000 } = {}) {
    this.ws = ws;
    this.timeoutMs = timeoutMs;
    ws.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const task = this.pending.get(message.id);
        if (!task) return;
        this.pending.delete(message.id);
        clearTimeout(task.timer);
        if (message.error) task.reject(new Error(`${task.method}: ${JSON.stringify(message.error)}`));
        else task.resolve(message.result);
      } else this.events.push(message);
    });
  }
  // Calls `listener` with every event from now on; returns a function that stops it.
  onEvent(listener) {
    const handle = event => {
      const message = JSON.parse(event.data);
      if (!message.id) listener(message);
    };
    this.ws.addEventListener('message', handle);
    return () => this.ws.removeEventListener('message', handle);
  }
  static async connect(url, options) {
    const ws = new WebSocket(url);
    await new Promise((resolveOpen, reject) => {
      ws.addEventListener('open', resolveOpen, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    return new CDP(ws, options);
  }
  call(method, params = {}, sessionId) {
    return new Promise((resolveCall, reject) => {
      const id = ++this.sequence;
      const startedAt = performance.now();
      const timeoutMs = this.timeoutMs;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        const details = {
          id,
          method: typeof method === 'string' ? method : undefined,
          elapsedMs: Math.round(performance.now() - startedAt),
          pendingCount: this.pending.size
        };
        if (Number.isFinite(timeoutMs)) details.timeoutMs = timeoutMs;
        // Only bounded command metadata belongs in the failure log. Never
        // include arbitrary parameters, page expressions, input text or session IDs.
        try {
          const readyState = this.ws.readyState;
          if ([0, 1, 2, 3].includes(readyState)) details.readyState = readyState;
          if (method === 'Input.dispatchMouseEvent') {
            const type = Object.getOwnPropertyDescriptor(params, 'type')?.value;
            if (['mousePressed', 'mouseReleased', 'mouseMoved', 'mouseWheel'].includes(type))
              details.type = type;
            for (const coordinate of ['x', 'y']) {
              const value = Object.getOwnPropertyDescriptor(params, coordinate)?.value;
              if (Number.isFinite(value)) details[coordinate] = value;
            }
          }
        } catch {
          // Diagnostic access must not replace the original timeout rejection.
        }
        reject(new Error(`CDP timeout: ${method}; ${JSON.stringify(details)}`));
      }, timeoutMs);
      this.pending.set(id, { method, resolve: resolveCall, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  async evaluate(expression, sessionId) {
    const result = await this.call(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId
    );
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  close() {
    this.ws.close();
    for (const task of this.pending.values()) {
      clearTimeout(task.timer);
      task.reject(new Error('CDP closed'));
    }
    this.pending.clear();
  }
}
