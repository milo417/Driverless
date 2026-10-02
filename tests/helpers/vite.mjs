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

// Alias-aware tests also own a fresh server and keep their existing cleanup hook.
export function createAliasedTestServer(testModuleUrl) {
  const root = fileURLToPath(new URL('..', testModuleUrl));
  return createServer({
    root,
    configFile: false,
    appType: 'custom',
    resolve: { alias: { '@': root } },
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, ws: false }
  });
}

// Keep Vite's implicit WebSocket default; each caller owns and closes its fresh server.
export function createDefaultWebSocketTestServer(testModuleUrl) {
  return createServer({
    root: fileURLToPath(new URL('..', testModuleUrl)),
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false }
  });
}
