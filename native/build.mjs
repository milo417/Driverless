import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Build the C boundary from the same facts used by native admission. */
export function nativeCandidatesHeader() {
  const { outputFiles } = buildSync({
    stdin: {
      contents:
        "export { RAZER_CANDIDATES } from './lib/protocols/razer-candidates'; export { NATIVE_HIDPP_CANDIDATE } from './native/hidpp-descriptor';",
      resolveDir: root
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent'
  });
  const bundled = { exports: {} };
  runInNewContext(outputFiles[0].text, { module: bundled, exports: bundled.exports }, { timeout: 1000 });
  const candidates = bundled.exports.RAZER_CANDIDATES.filter(candidate => candidate.nativeAccess);
  const rows = candidates.map(
    ({ vendorId, productId, nativeAccess: access }) =>
      `    {${vendorId}, ${productId}, ${access.busType}, ${access.interfaceNumber}, ${access.reportId}, ${access.reportBytes}}`
  );
  const hidpp = bundled.exports.NATIVE_HIDPP_CANDIDATE;
  return `/* Generated from the two concrete native admission facts by native/build.mjs. */
static const struct NativeRazerFact {
    unsigned short vendor, pid;
    int bus, interface_number;
    unsigned int report_id, report_bytes;
} native_razer_facts[] = {
${rows.join(',\n')}
};
static const struct NativeHidppFact {
    unsigned short vendor, pid;
    int bus, interface_number;
} native_hidpp_fact = {${hidpp.vendorId}, ${hidpp.productId}, ${hidpp.busType}, ${hidpp.interfaceNumber}};
`;
}

export function buildInspector({
  mock = false,
  outputDir = join(root, 'output/native-inspector'),
  hidapiIncludeDir,
  hidapiLibraryPath,
  deploymentTarget
} = {}) {
  if (typeof mock !== 'boolean') throw new TypeError('mock must be a boolean');
  if (!mock && Boolean(hidapiIncludeDir) !== Boolean(hidapiLibraryPath))
    throw new TypeError('Explicit hidapi include and library paths must be supplied together');
  if (deploymentTarget !== undefined && !/^\d+\.\d+(?:\.\d+)?$/.test(deploymentTarget))
    throw new TypeError('deploymentTarget must be a macOS version');
  if (!mock && process.platform !== 'darwin') {
    throw new Error('The native inspector build currently supports macOS only.');
  }
  const prefix =
    !mock &&
    !hidapiIncludeDir &&
    ['/opt/homebrew/opt/hidapi', '/usr/local/opt/hidapi', '/opt/homebrew', '/usr/local', '/usr'].find(path =>
      existsSync(join(path, 'include/hidapi/hidapi.h'))
    );
  if (!mock && !hidapiIncludeDir && !prefix)
    throw new Error('Installed hidapi development headers are required; no dependencies were installed.');
  const directory = resolve(outputDir);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'native-candidates.generated.h'), nativeCandidatesHeader());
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
    directory,
    '-I',
    mock ? join(root, 'vendor/hidapi') : (hidapiIncludeDir ?? join(prefix, 'include/hidapi')),
    join(root, 'native/inspector.c')
  ];
  if (mock) args.push('-DINSPECTOR_MOCK=1', join(root, 'tests/fixtures/native-inspector-fake.c'));
  else if (hidapiLibraryPath) args.push(resolve(hidapiLibraryPath));
  else args.push('-L', join(prefix, 'lib'), `-Wl,-rpath,${join(prefix, 'lib')}`, '-lhidapi');
  if (deploymentTarget) args.push(`-mmacosx-version-min=${deploymentTarget}`);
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
  buildSync({
    entryPoints: [join(root, 'native/runtime.ts')],
    outfile: join(directory, 'runtime.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent'
  });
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
