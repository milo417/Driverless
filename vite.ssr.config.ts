import { defineConfig } from 'vite';
import vinext from 'vinext';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const outputRoot = fileURLToPath(new URL('./dist-website/', import.meta.url));

export default defineConfig({
  // The repository also contains a Wrangler config for the edge gateway.
  // Use a neutral build root so vinext selects its portable Node pipeline.
  root: fileURLToPath(new URL('./deployment/', import.meta.url)),
  publicDir: fileURLToPath(new URL('./public/', import.meta.url)),
  plugins: [
    vinext({
      appDir: projectRoot,
      rscOutDir: `${outputRoot}server`,
      ssrOutDir: `${outputRoot}server/ssr`,
    }),
  ],
  resolve: {
    alias: {
      '@': projectRoot,
    },
  },
  environments: {
    client: {
      build: {
        outDir: `${outputRoot}client`,
        emptyOutDir: true,
      },
    },
    rsc: {
      build: {
        emptyOutDir: true,
      },
    },
    ssr: {
      build: {
        emptyOutDir: true,
      },
    },
  },
});
