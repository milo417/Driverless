import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Resolve the real Worker import graph, including shared modules. Only the
// platform bindings are supplied by each test's environment fixture.
export async function loadEdgeWorker() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../../worker/edge.ts', import.meta.url))],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'es2022',
    write: false
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
}
