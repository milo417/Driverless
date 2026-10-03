import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildInspector } from './build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sha256 = path => digest(readFileSync(path));
const systemDependency = path => path.startsWith('/usr/lib/') || path.startsWith('/System/Library/');
const cleanEnvironment = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(NODE_|DYLD_|LD_PRELOAD$|LD_LIBRARY_PATH$)/.test(name))
  );
function run(tool, args, options = {}) {
  const result = spawnSync(tool, args, {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    timeout: 30000,
    env: cleanEnvironment(),
    ...options
  });
  if (result.error || result.status !== 0)
    throw new Error(`${basename(tool)} failed: ${result.error?.message ?? result.stderr}`);
  return result.stdout.trim();
}
const versionParts = value => value.split('.').map(Number);
function compareVersion(a, b) {
  const aa = versionParts(a),
    bb = versionParts(b);
  for (let i = 0; i < 3; i++) {
    const difference = (aa[i] ?? 0) - (bb[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

/** Static thin arm64 Mach-O facts; never loads a native library or worker. */
export function inspectMachO(path) {
  const bytes = readFileSync(path);
  if (bytes.length < 32 || bytes.readUInt32LE(0) !== 0xfeedfacf || bytes.readUInt32LE(4) !== 0x0100000c)
    throw new Error('Package inputs must be thin arm64 Mach-O files');
  const count = bytes.readUInt32LE(16),
    end = 32 + bytes.readUInt32LE(20);
  if (end > bytes.length || count > 4096) throw new Error('Invalid Mach-O load commands');
  const dependencies = [],
    rpaths = [],
    floors = [];
  let id = null,
    offset = 32;
  const packedVersion = value => `${value >>> 16}.${(value >>> 8) & 255}.${value & 255}`;
  for (let i = 0; i < count; i++) {
    if (offset + 8 > end) throw new Error('Truncated Mach-O command');
    const command = bytes.readUInt32LE(offset),
      size = bytes.readUInt32LE(offset + 4);
    if (size < 8 || offset + size > end) throw new Error('Invalid Mach-O command length');
    if ([0xc, 0xd, 0x80000018, 0x8000001f, 0x20, 0x80000023, 0x8000001c].includes(command)) {
      const minimum = command === 0x8000001c ? 12 : 24;
      if (size < minimum) throw new Error('Truncated Mach-O path command');
      const start = bytes.readUInt32LE(offset + 8),
        nul = bytes.indexOf(0, offset + start);
      if (start < minimum || start >= size || nul < 0 || nul >= offset + size)
        throw new Error('Invalid Mach-O path');
      const value = bytes.toString('utf8', offset + start, nul);
      if (command === 0xd) id = value;
      else if (command === 0x8000001c) rpaths.push(value);
      else dependencies.push(value);
    }
    if (command === 0x32) {
      if (size < 24 || bytes.readUInt32LE(offset + 8) !== 1) throw new Error('Expected macOS Mach-O');
      floors.push(packedVersion(bytes.readUInt32LE(offset + 12)));
    } else if (command === 0x24) {
      if (size < 16) throw new Error('Truncated minimum-version command');
      floors.push(packedVersion(bytes.readUInt32LE(offset + 8)));
    }
    offset += size;
  }
  if (offset !== end || !floors.length) throw new Error('Missing or invalid macOS minimum version');
  return { architecture: 'arm64', minimumOs: floors.sort(compareVersion).at(-1), dependencies, rpaths, id };
}
function regular(path) {
  const canonical = realpathSync(resolve(path));
  if (!statSync(canonical).isFile()) throw new Error('Expected a regular input file');
  return canonical;
}
function validateLoads(facts, sibling = false) {
  if (
    facts.rpaths.length ||
    facts.dependencies.some(
      path => !systemDependency(path) && !(sibling && path === '@loader_path/libhidapi.0.dylib')
    )
  )
    throw new Error('Unexpected non-system dependency or RPATH');
}
function launcher(mock) {
  return `#!/bin/sh
unset CDPATH NODE_OPTIONS NODE_PATH NODE_REPL_EXTERNAL_MODULE LD_PRELOAD LD_LIBRARY_PATH
unset DYLD_LIBRARY_PATH DYLD_FRAMEWORK_PATH DYLD_FALLBACK_LIBRARY_PATH DYLD_FALLBACK_FRAMEWORK_PATH
unset DYLD_VERSIONED_LIBRARY_PATH DYLD_VERSIONED_FRAMEWORK_PATH DYLD_INSERT_LIBRARIES DYLD_ROOT_PATH DYLD_IMAGE_SUFFIX
bridge_dir=$(CDPATH= cd -P -- "$(/usr/bin/dirname -- "$0")" && /bin/pwd -P) || exit 1
/usr/bin/printf 'Exact Driverless page origin (for example https://example.com): '
IFS= read -r origin || { /usr/bin/printf '\\nAn explicit origin is required.\\n' >&2; exit 1; }
exec /usr/bin/env -i PATH=/usr/bin:/bin ${mock ? '${INSPECTOR_FAKE_SCENARIO+"INSPECTOR_FAKE_SCENARIO=$INSPECTOR_FAKE_SCENARIO"} ${INSPECTOR_FAKE_LOG+"INSPECTOR_FAKE_LOG=$INSPECTOR_FAKE_LOG"} ${INSPECTOR_FAKE_TRANSCRIPT+"INSPECTOR_FAKE_TRANSCRIPT=$INSPECTOR_FAKE_TRANSCRIPT"} ' : ''}"$bridge_dir/bin/node" "$bridge_dir/native/controller.mjs" --${mock ? 'mock' : 'native'} --origin "$origin" "$@"
`;
}

/** Creates an exclusive private container; returns its ready foreground companion folder. */
export function buildBridgePackage({
  outputDir,
  nodeBinary,
  nodeLicense,
  nodeProvenance,
  hidapiIncludeDir,
  hidapiLibraryPath,
  hidapiLicense,
  hidapiBsdLicense,
  mock = false
} = {}) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw new Error('Packaging requires an arm64 macOS host');
  if (typeof mock !== 'boolean') throw new TypeError('mock must be a boolean');
  for (const value of [outputDir, nodeBinary, nodeLicense, nodeProvenance, hidapiLicense, hidapiBsdLicense])
    if (typeof value !== 'string' || !value)
      throw new TypeError('Explicit output, runtime and notice paths are required');
  const node = regular(nodeBinary),
    license = regular(nodeLicense),
    provenancePath = regular(nodeProvenance);
  const hidLicense = regular(hidapiLicense),
    hidBsd = regular(hidapiBsdLicense);
  const provenance = JSON.parse(readFileSync(provenancePath, 'utf8'));
  const keys = ['version', 'architecture', 'archiveUrl', 'archiveSha256', 'binarySha256', 'licenseSha256'];
  if (
    Object.keys(provenance).length !== keys.length ||
    keys.some(key => !Object.hasOwn(provenance, key)) ||
    !/^22\.\d+\.\d+$/.test(provenance.version) ||
    compareVersion(provenance.version, '22.13.0') < 0 ||
    provenance.architecture !== 'arm64' ||
    provenance.archiveUrl !==
      `https://nodejs.org/dist/v${provenance.version}/node-v${provenance.version}-darwin-arm64.tar.gz` ||
    ['archiveSha256', 'binarySha256', 'licenseSha256'].some(key => !/^[a-f0-9]{64}$/.test(provenance[key]))
  )
    throw new Error('Invalid Node provenance; this package supports arm64 Node 22.x >=22.13.0');
  if (sha256(node) !== provenance.binarySha256 || sha256(license) !== provenance.licenseSha256)
    throw new Error('Node binary or complete LICENSE hash mismatch');
  if (!(statSync(node).mode & 0o111)) throw new Error('Node input must be executable');
  const nodeFacts = inspectMachO(node);
  validateLoads(nodeFacts);
  const actual = JSON.parse(
    run(node, ['-p', 'JSON.stringify({version:process.versions.node,architecture:process.arch})'])
  );
  if (actual.version !== provenance.version || actual.architecture !== provenance.architecture)
    throw new Error('Actual Node version or architecture differs from provenance');
  const library = mock ? null : regular(hidapiLibraryPath);
  const include = mock ? null : realpathSync(resolve(hidapiIncludeDir));
  const libraryFacts = library ? inspectMachO(library) : null;
  if (
    libraryFacts &&
    (libraryFacts.dependencies.some(path => !systemDependency(path)) ||
      libraryFacts.rpaths.some(path => path !== '@loader_path/../lib'))
  )
    throw new Error('Unexpected hidapi dependency or RPATH');
  if (include && !statSync(join(include, 'hidapi.h')).isFile()) throw new Error('Missing hidapi header');
  if (include && !statSync(join(include, 'hidapi_darwin.h')).isFile())
    throw new Error('Missing macOS hidapi header');
  const floor = [nodeFacts.minimumOs, libraryFacts?.minimumOs].filter(Boolean).sort(compareVersion).at(-1);
  const requested = resolve(outputDir),
    parent = realpathSync(dirname(requested));
  const container = join(parent, basename(requested));
  try {
    lstatSync(container);
    throw new Error('Output already exists');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const inputs = [
    node,
    license,
    provenancePath,
    hidLicense,
    hidBsd,
    library,
    include,
    ...['native', 'lib', 'shared', 'vendor', 'tests/fixtures'].map(path => join(root, path))
  ].filter(Boolean);
  const contains = (a, b) => a === b || b.startsWith(a + sep);
  if (inputs.some(input => contains(container, input) || contains(input, container)))
    throw new Error('Output overlaps source or supplied inputs');
  mkdirSync(container, { mode: 0o700 });
  const identity = lstatSync(container);
  try {
    const stage = join(container, '.staging'),
      nativeOut = join(stage, 'output/native-inspector');
    for (const path of ['bin', 'native', 'shared', 'notices', 'output/native-inspector'])
      mkdirSync(join(stage, path), { recursive: true });
    const inventory = [];
    const copy = (source, target, mode = 0o644) => {
      copyFileSync(source, join(stage, target));
      chmodSync(join(stage, target), mode);
      inventory.push(target);
    };
    copy(node, 'bin/node', 0o755);
    copy(license, 'notices/node-LICENSE.txt');
    copy(hidLicense, 'notices/hidapi-LICENSE.txt');
    copy(hidBsd, 'notices/hidapi-LICENSE-bsd.txt');
    const sourceFiles = [
      'native/controller.mjs',
      'shared/native-bridge-protocol.mjs',
      'shared/secret-matches.mjs'
    ];
    for (const path of sourceFiles) copy(join(root, path), path);
    if (library) {
      copy(library, 'output/native-inspector/libhidapi.0.dylib', 0o755);
      const stagedLib = join(nativeOut, 'libhidapi.0.dylib');
      run('/usr/bin/install_name_tool', ['-id', '@loader_path/libhidapi.0.dylib', stagedLib]);
      for (const rpath of libraryFacts.rpaths)
        run('/usr/bin/install_name_tool', ['-delete_rpath', rpath, stagedLib]);
      run('/usr/bin/codesign', ['--force', '--sign', '-', stagedLib]);
    }
    const worker = buildInspector({
      mock,
      outputDir: nativeOut,
      deploymentTarget: floor,
      ...(library
        ? { hidapiIncludeDir: include, hidapiLibraryPath: join(nativeOut, 'libhidapi.0.dylib') }
        : {})
    });
    rmSync(join(nativeOut, 'native-candidates.generated.h'));
    inventory.push(`output/native-inspector/${basename(worker)}`, 'output/native-inspector/runtime.mjs');
    const workerFacts = inspectMachO(worker);
    validateLoads(workerFacts, !mock);
    if (!mock && !workerFacts.dependencies.includes('@loader_path/libhidapi.0.dylib'))
      throw new Error('Worker is missing its relative hidapi dependency');
    run('/usr/bin/codesign', ['--force', '--sign', '-', worker]);
    run('/usr/bin/codesign', ['--verify', '--strict', worker]);
    run('/usr/bin/codesign', ['--verify', '--strict', join(stage, 'bin/node')]);
    const components = { node: nodeFacts, worker: workerFacts };
    if (library) {
      const facts = inspectMachO(join(nativeOut, 'libhidapi.0.dylib'));
      validateLoads(facts);
      if (facts.id !== '@loader_path/libhidapi.0.dylib') throw new Error('Incorrect relocated hidapi ID');
      run('/usr/bin/codesign', ['--verify', '--strict', join(nativeOut, 'libhidapi.0.dylib')]);
      components.hidapi = facts;
    }
    if (compareVersion(workerFacts.minimumOs, floor) > 0)
      throw new Error('Compiler emitted a higher macOS minimum than requested');
    const revision = run('/usr/bin/git', ['-C', root, 'rev-parse', 'HEAD']);
    const write = (target, content, mode = 0o644) => {
      writeFileSync(join(stage, target), content, { mode });
      inventory.push(target);
    };
    write('Start Driverless Bridge.command', launcher(mock), 0o755);
    write(
      'notices/driverless-NOTICE.txt',
      `Driverless foreground companion, local private artifact.\nSource: https://github.com/milo417/Driverless\nRevision: ${revision}\nThis informational notice grants no license or redistribution rights.\nNode and HIDAPI notices are preserved separately.\n`
    );
    write(
      'README.txt',
      `Driverless foreground companion (${mock ? 'strict mock; no native HID library' : 'experimental native; physical hardware unverified'}).\narm64 macOS ${floor} or newer (static build facts; macOS ${floor} execution unverified).\nRun the quoted absolute path to "Start Driverless Bridge.command" in Terminal.\nEnter the exact Driverless page origin, then pair using the per-start code printed in this foreground terminal.\nPairing does not list or open a device. Use the existing page to explicitly list, inspect and open settings; writes need explicit consent.\nKeep this terminal open. Ctrl+C stops the controller and retires its worker. No background service is installed.\nAdditional arguments such as --port 0 go to the existing controller parser.\nFinder launch, Gatekeeper, notarization and browser-to-loopback permission are unverified. Ad-hoc signing is not Developer ID or notarization.\n`
    );
    const hashes = Object.fromEntries(inventory.sort().map(path => [path, sha256(join(stage, path))]));
    if (
      hashes['bin/node'] !== provenance.binarySha256 ||
      hashes['notices/node-LICENSE.txt'] !== provenance.licenseSha256
    )
      throw new Error('Copied Node inputs changed');
    const tracked = run('/usr/bin/git', [
      '-C',
      root,
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      'native',
      'lib',
      'shared',
      'vendor/hidapi',
      'tests/fixtures/native-inspector-fake.c'
    ]).split('\n');
    const manifest = {
      mode: mock ? 'mock' : 'native',
      architecture: 'arm64',
      minimumOs: floor,
      source: {
        url: 'https://github.com/milo417/Driverless',
        revision,
        hashes: Object.fromEntries(
          [...new Set([...tracked, 'native/package.mjs'])]
            .sort()
            .map(path => [path, sha256(join(root, path))])
        )
      },
      runtime: provenance,
      inputs: {
        hidapiHeaderSha256: sha256(join(mock ? join(root, 'vendor/hidapi') : include, 'hidapi.h')),
        hidapiDarwinHeaderSha256: sha256(
          join(mock ? join(root, 'vendor/hidapi') : include, 'hidapi_darwin.h')
        ),
        hidapiLibrarySha256: library ? sha256(library) : null,
        hidapiLicenseSha256: sha256(hidLicense),
        hidapiBsdLicenseSha256: sha256(hidBsd)
      },
      toolchain: {
        compiler: run('clang', ['--version']).split('\n')[0],
        buildNodeVersion: process.versions.node
      },
      components,
      signatures: {
        node: 'existing signature verified, unchanged',
        worker: 'ad-hoc verified',
        ...(library ? { hidapi: 'copied, relocated, ad-hoc verified' } : {})
      },
      files: hashes
    };
    writeFileSync(join(stage, 'package-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    const actualFiles = [];
    const visit = directory => {
      for (const entry of readdirSync(directory)) {
        const path = join(directory, entry),
          info = lstatSync(path);
        if (info.isSymbolicLink()) throw new Error('Package contains a symlink');
        if (info.isDirectory()) visit(path);
        else if (info.isFile()) actualFiles.push(relative(stage, path));
        else throw new Error('Package contains an unexpected file type');
      }
    };
    visit(stage);
    if (JSON.stringify(actualFiles.sort()) !== JSON.stringify([...inventory, 'package-manifest.json'].sort()))
      throw new Error('Package inventory differs from its explicit allowlist');
    const ready = join(container, 'Driverless Bridge');
    renameSync(stage, ready);
    return { directory: ready, manifest };
  } catch (error) {
    let current;
    try {
      current = lstatSync(container);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') throw cleanupError;
    }
    if (current?.isDirectory() && current.dev === identity.dev && current.ino === identity.ino)
      rmSync(container, { recursive: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const names = {
      '--output': 'outputDir',
      '--node': 'nodeBinary',
      '--node-license': 'nodeLicense',
      '--node-provenance': 'nodeProvenance',
      '--hidapi-include': 'hidapiIncludeDir',
      '--hidapi-library': 'hidapiLibraryPath',
      '--hidapi-license': 'hidapiLicense',
      '--hidapi-bsd-license': 'hidapiBsdLicense'
    };
    const options = {};
    const args = process.argv.slice(2);
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--mock' && !Object.hasOwn(options, 'mock')) options.mock = true;
      else {
        const key = names[args[i]];
        if (!key || Object.hasOwn(options, key) || !args[i + 1] || args[i + 1].startsWith('--'))
          throw new Error('Unknown, repeated or missing package build argument');
        options[key] = args[++i];
      }
    }
    console.log(buildBridgePackage(options).directory);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
