import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = fileURLToPath(new URL('../node_modules/vinext/dist/cli.js', import.meta.url));

// GNU timeout-compatible positive durations, bounded to Node's timer range.
// Zero is deliberately rejected: builds must always have a finite deadline.
function duration(name, fallback) {
  const value = process.env[name] || fallback;
  const match = /^(\d+(?:\.\d+)?)([smhd]?)$/.exec(value);
  const milliseconds = match && Number(match[1]) * ({ '': 1000, s: 1000, m: 60000, h: 3600000, d: 86400000 }[match[2]]);
  if (!milliseconds || !Number.isFinite(milliseconds) || milliseconds < 1 || milliseconds > 2147483647) {
    throw new Error(`${name} must be a positive duration (seconds or s/m/h/d), between 1 ms and 2147483647 ms.`);
  }
  return Math.ceil(milliseconds);
}

let timeoutMs, graceMs;
try {
  timeoutMs = duration('SITES_BUILD_TIMEOUT', '3m');
  graceMs = duration('SITES_BUILD_KILL_AFTER', '10s');
} catch (error) {
  console.error(error.message);
  process.exit(64);
}
if (!existsSync(cli)) {
  console.error('vinext is unavailable. Install project dependencies before building.');
  process.exit(69);
}

// An explicit Sites environment retains its existing shell setup. Ordinary
// local builds inherit their current environment without replacing HOME.
const setupSites = process.env.SITES_ENV_READY !== '1'
  && Boolean(process.env.SITES_RUNTIME_ROOT || process.env.SITES_PROJECT_ROOT || process.env.SITES_NPM_CACHE_SEED);
const command = setupSites ? 'bash' : process.execPath;
const args = setupSites
  ? [fileURLToPath(new URL('./sites-env.sh', import.meta.url)), '--', process.execPath, cli, 'build']
  : [cli, 'build'];
const processGroup = process.platform !== 'win32';
console.log(`Running bounded vinext build (${timeoutMs / 1000}s, ${graceMs / 1000}s termination grace)...`);
const child = spawn(command, args, { cwd: root, stdio: 'inherit', detached: processGroup });
let exitCode;
let killTimer;
let finished = false;
function signalChild(signal) {
  if (!child.pid) return;
  try {
    if (processGroup) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch (error) {
    if (error.code !== 'ESRCH') console.error(`Unable to send ${signal}: ${error.message}`);
  }
}
function terminate(code, signal = 'SIGTERM') {
  if (finished || exitCode !== undefined) return;
  exitCode = code;
  signalChild(signal);
  killTimer = setTimeout(() => {
    signalChild('SIGKILL');
    // The watchdog also exits if a child never reports closure.
    process.exit(exitCode);
  }, graceMs);
}
const deadline = setTimeout(() => {
  console.error('Build deadline exceeded; terminating the build process.');
  terminate(124);
}, timeoutMs);
const onTerm = () => terminate(143);
const onInterrupt = () => terminate(130, 'SIGINT');
process.on('SIGTERM', onTerm);
process.on('SIGINT', onInterrupt);
child.on('error', error => {
  console.error(`Cannot start vinext: ${error.message}`);
  exitCode = 69;
});
child.on('close', (code, signal) => {
  finished = true;
  clearTimeout(deadline);
  // After termination, remaining descendants must not escape the watchdog.
  if (exitCode !== undefined && processGroup) signalChild('SIGKILL');
  clearTimeout(killTimer);
  process.off('SIGTERM', onTerm);
  process.off('SIGINT', onInterrupt);
  process.exitCode = exitCode ?? code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1);
});
