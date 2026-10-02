import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': 'error'
    }
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    // Downloaded vendor artifacts, isolated browser fixtures and generated bundles.
    '.mouselab-local/**',
    '.playwright-cli/**',
    'output/**',
    'outputs/**',
    'dist-vps/**',
    'dist-website/**',
    '.sites-runtime/**',
    '.wrangler/**',
    'data/upstream/raw/**',
    'vendor/openmouse*/**'
  ]),
  {
    files: ['components/ui/**/*.{ts,tsx}'],
    rules: {
      // These files are vendored verbatim from shadcn@4.17.0. Keep the
      // registry source intact while applying the stricter rules to Site code.
      '@typescript-eslint/no-unused-vars': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/set-state-in-effect': 'off'
    }
  },
  {
    // Browser test fixtures mutate their simulated device and test bridge from inside components on purpose.
    files: ['tests/fixtures/**/*.tsx', 'tests/helpers/**/*.tsx'],
    rules: {
      'react-hooks/immutability': 'off',
      'react-hooks/globals': 'off'
    }
  },
  {
    rules: {
      // Site pages link to each other with plain <a> and full page loads.
      '@next/next/no-html-link-for-pages': 'off'
    }
  }
]);

export default eslintConfig;
