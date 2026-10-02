import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Each test file owns a fresh server and closes it in its existing after hook.
export function createProtocolTestServer(testModuleUrl) {
  return createServer({
    root: fileURLToPath(new URL('..', testModuleUrl)),
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false }
  });
}
