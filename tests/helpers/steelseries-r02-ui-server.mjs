import { createServer } from 'vite';
import { createServer as createHttpServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const out = 'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/steelseries/r02';
const run = process.argv[2];
if (!/^[a-z0-9-]+$/.test(run ?? '')) throw new Error('Use an unused run name.');
const files = [
  'tests/helpers/steelseries-r02-ui-server.mjs',
  'tests/fixtures/steelseries-r02-ui.html',
  'tests/fixtures/steelseries-r02-ui.tsx',
  'tests/fixtures/steelseries-aerox-buttons.json',
  'tests/helpers/steelseries-aerox-device.mjs',
  'lib/protocols/registry.ts',
  'lib/protocols/steelseries-aerox-buttons.ts',
  'lib/protocols/steelseries-aerox-codec.ts',
  'lib/protocols/steelseries-aerox-session.ts',
  'components/hardware-session.tsx',
  'components/mouse-controls/hardware-controls.tsx',
  'components/mouse-controls/hardware-settings.tsx'
];
const inputs = files.map(path => ({
  path,
  sha256: createHash('sha256').update(readFileSync(path)).digest('hex')
}));
const start = new Date().toISOString();
const requests = [];
const vite = await createServer({
  configFile: false,
  envDir: false,
  publicDir: false,
  appType: 'mpa',
  cacheDir: `${out}/vite-${run}`,
  resolve: { alias: { '@': new URL('../../', import.meta.url).pathname.replace(/\/$/, '') } },
  css: { postcss: { plugins: [] }, preprocessorMaxWorkers: 0 },
  oxc: { jsx: { runtime: 'automatic' } },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'lucide-react',
      'class-variance-authority',
      'clsx',
      'tailwind-merge',
      'radix-ui'
    ]
  },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }
});
const http = createHttpServer((req, res) => {
  if (req.url === '/__steelseries-r02-result' && req.method === 'POST') {
    if (
      req.headers.origin !== `http://${req.headers.host}` ||
      req.headers['content-type'] !== 'application/json'
    ) {
      res.writeHead(403);
      res.end('Same-origin JSON required');
      return;
    }
    let text = '';
    req.on('data', part => {
      text += part;
      if (text.length > 300000) req.destroy();
    });
    req.on('end', () => {
      try {
        const result = JSON.parse(text);
        writeFileSync(
          `${out}/ego-${run}-observations.json`,
          JSON.stringify(
            {
              receivedAt: new Date().toISOString(),
              inputs,
              evidence:
                'Browser-supplied observations; root must attest Ego page and interactions independently.',
              result
            },
            null,
            2
          ) + '\n',
          { flag: 'wx' }
        );
        res.writeHead(201);
        res.end('Recorded');
      } catch (error) {
        res.writeHead(400);
        res.end(String(error));
      }
    });
    return;
  }
  if (req.url?.startsWith('/api/')) {
    requests.push(req.url);
    res.writeHead(403);
    res.end('APIs disabled');
    return;
  }
  vite.middlewares(req, res, () => {
    res.writeHead(404);
    res.end('Fixture resource not found');
  });
});
await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
const address = http.address();
const url = `http://127.0.0.1:${address.port}/tests/fixtures/steelseries-r02-ui.html`;
writeFileSync(
  `${out}/ui-server-${run}.json`,
  JSON.stringify(
    {
      command: [process.execPath, ...process.argv.slice(1)],
      start,
      url,
      inputs,
      browserLaunched: false,
      scope: 'Loopback isolated fixture serving only; no browser or physical HID.'
    },
    null,
    2
  ) + '\n',
  { flag: 'wx' }
);
console.log(JSON.stringify({ url, browserLaunched: false, run }));
let stopped = false;
async function stop(signal) {
  if (stopped) return;
  stopped = true;
  await vite.close();
  http.closeAllConnections();
  await new Promise(resolve => http.close(resolve));
  writeFileSync(
    `${out}/ui-server-${run}-closed.json`,
    JSON.stringify(
      { end: new Date().toISOString(), reason: signal, blockedApiRequests: requests, browserLaunched: false },
      null,
      2
    ) + '\n',
    { flag: 'wx' }
  );
}
process.on('SIGINT', () => void stop('SIGINT'));
process.on('SIGTERM', () => void stop('SIGTERM'));
if (process.argv[3] === 'smoke') {
  try {
    const response = await fetch(url);
    const html = await response.text();
    if (response.status !== 200 || !html.includes('steelseries-r02-ui.tsx'))
      throw new Error('Fixture HTML did not load.');
    const transformed = await vite.transformRequest('/tests/fixtures/steelseries-r02-ui.tsx');
    if (!transformed?.code.includes('HardwareSession')) throw new Error('Fixture module did not transform.');
    writeFileSync(
      `${out}/ui-server-${run}-smoke.json`,
      JSON.stringify(
        {
          inputs,
          httpStatus: response.status,
          moduleTransformed: true,
          browserLaunched: false,
          uiInteractions: 0,
          exit_code: 0
        },
        null,
        2
      ) + '\n',
      { flag: 'wx' }
    );
    console.log('Fixture HTTP and module smoke passed; no browser interactions.');
  } catch (error) {
    process.exitCode = 1;
    writeFileSync(
      `${out}/ui-server-${run}-smoke.json`,
      JSON.stringify({ inputs, browserLaunched: false, error: String(error), exit_code: 1 }, null, 2) + '\n',
      { flag: 'wx' }
    );
    console.error(error);
  } finally {
    await stop('smoke completed');
  }
}
