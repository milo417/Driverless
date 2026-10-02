// Runs a packaged release the way the VPS does, against a throwaway local
// PostgreSQL: the deploy's database steps (migrate, catalog import), then the
// API and the website from the same release directory, then the release check
// the deploy uses. The build runs it on the unpacked archive in a temporary
// directory outside the repository, so only the release's own files and
// packages can be loaded.
//   node scripts/smoke-release.mjs <unpacked release directory>
import { fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { freeLoopbackPort, startLocalPostgres } from './lib/local-postgres.mjs';

const releaseRoot = resolve(process.argv[2] ?? '.');
const secret = 'release-smoke-origin-secret-00000000000000001';
const publicOrigin = 'http://127.0.0.1';
const CATALOGS = ['openmouse-catalog.json', 'vendor-catalog.json'];

async function runStep(args, env) {
  const child = spawn(process.execPath, args, {
    cwd: releaseRoot,
    env,
    stdio: ['ignore', 'inherit', 'inherit']
  });
  const [code, signal] = await once(child, 'exit');
  if (code !== 0)
    throw new Error(`Release step failed: node ${args.join(' ')} (${signal ?? `exit ${code}`})`);
}

function startService(entry, env) {
  const child = fork(resolve(releaseRoot, entry), [], {
    cwd: releaseRoot,
    env,
    stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  const ready = new Promise((resolveReady, reject) => {
    const timer = setTimeout(() => reject(new Error(`${entry} did not become ready.`)), 20_000);
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`${entry} exited before ready (${code}).`));
    });
    child.on('message', message => {
      if (message?.type !== 'ready') return;
      clearTimeout(timer);
      resolveReady(message.port);
    });
  });
  return { child, ready };
}

async function stopService(service) {
  const { child } = service;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const killTimer = setTimeout(() => child.kill('SIGKILL'), 2_000);
  child.kill('SIGTERM');
  await once(child, 'exit');
  clearTimeout(killTimer);
}

const database = await startLocalPostgres();
const services = [];
try {
  const baseEnv = { PATH: process.env.PATH, NODE_ENV: 'production' };
  const databaseEnv = { ...baseEnv, DATABASE_URL: database.url };
  await runStep(['server/migrate.mjs'], databaseEnv);
  for (const catalog of CATALOGS)
    await runStep(['server/import-compatibility.mjs', `data/upstream/${catalog}`], databaseEnv);

  const apiPort = await freeLoopbackPort();
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const website = startService('server/website.mjs', {
    ...baseEnv,
    HOST: '127.0.0.1',
    PORT: '0',
    PUBLIC_ORIGIN: publicOrigin,
    ORIGIN_SHARED_SECRET: secret,
    BACKEND_ORIGIN: apiOrigin
  });
  services.push(website);
  const websiteOrigin = `http://127.0.0.1:${await website.ready}`;
  const api = startService('server/vps.mjs', {
    ...databaseEnv,
    HOST: '127.0.0.1',
    PORT: String(apiPort),
    PUBLIC_ORIGIN: publicOrigin,
    ADMIN_TOKEN: 'release-smoke-admin-token-000000000000000000001',
    RATE_LIMIT_SALT: 'release-smoke-rate-limit-salt',
    ORIGIN_SHARED_SECRET: secret,
    WEBSITE_ORIGIN: websiteOrigin
  });
  services.push(api);
  await api.ready;

  const { checkRelease } = await import(pathToFileURL(resolve(releaseRoot, 'server/release-check.mjs')).href);
  if (!(await checkRelease({ secret, apiOrigin, websiteOrigin }))) throw new Error('Release check failed.');
  console.log(
    'Release smoke passed: migrations, catalog import, API and website from one release directory.'
  );
} finally {
  await Promise.all(services.map(stopService));
  await database.stop();
}
