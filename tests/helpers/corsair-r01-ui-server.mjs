import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../..', import.meta.url));
const port = Number(process.env.CORSAIR_UI_PORT ?? 5179);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid fixture port');
const server = await createServer({
  root,
  configFile: false,
  appType: 'mpa',
  cacheDir: path.join(
    root,
    'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/corsair/vite-ui-cache'
  ),
  resolve: { alias: { '@': root } },
  optimizeDeps: {
    noDiscovery: true,
    include: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'lucide-react']
  },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, ws: false, open: false }
});
await server.listen();
console.log(`Corsair synthetic fixture: http://127.0.0.1:${port}/tests/fixtures/corsair-r01-ui.html`);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
