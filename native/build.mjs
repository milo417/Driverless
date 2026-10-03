import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function buildInspector({ mock = false, outputDir = join(root, 'output/native-inspector') } = {}) {
  if (typeof mock !== 'boolean') throw new TypeError('mock must be a boolean');
  if (!mock && process.platform !== 'darwin') {
    throw new Error('The native inspector build currently supports macOS only.');
  }
  const prefix = [
    '/opt/homebrew/opt/hidapi',
    '/usr/local/opt/hidapi',
    '/opt/homebrew',
    '/usr/local',
    '/usr'
  ].find(path => existsSync(join(path, 'include/hidapi/hidapi.h')));
  if (!mock && !prefix)
    throw new Error('Installed hidapi development headers are required; no dependencies were installed.');
  const directory = resolve(outputDir);
  mkdirSync(directory, { recursive: true });
  const binary = join(directory, mock ? 'inspector-mock' : 'inspector');
  const args = [
    '-std=c11',
    '-Wall',
    '-Wextra',
    '-Wpedantic',
    '-Werror',
    '-Wconversion',
    '-Wshadow',
    '-O2',
    '-I',
    mock ? join(root, 'vendor/hidapi') : join(prefix, 'include/hidapi'),
    join(root, 'native/inspector.c')
  ];
  if (mock) args.push('-DINSPECTOR_MOCK=1', join(root, 'tests/fixtures/native-inspector-fake.c'));
  else args.push('-L', join(prefix, 'lib'), `-Wl,-rpath,${join(prefix, 'lib')}`, '-lhidapi');
  args.push('-o', binary);
  let result = spawnSync('clang', args, { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  if (mock && result.error?.code === 'ENOENT') {
    result = spawnSync('cc', args, { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  }
  if (result.error || result.status !== 0) {
    throw new Error(
      `Inspector compilation failed. Install/configure clang and hidapi locally.\n${result.error?.message ?? result.stderr}`
    );
  }
  return binary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--mock') || args.length > 1) {
    console.error('Usage: node native/build.mjs [--mock]');
    process.exitCode = 1;
  } else {
    try {
      console.log(buildInspector({ mock: args.includes('--mock') }));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
