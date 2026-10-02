import { createRequire } from 'node:module';
import { cp, mkdir, readFile, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export async function copyDependencyClosure(initialPackages, destinationRoot, projectRoot) {
  if (!initialPackages.length) return;
  const sourceModules = await realpath(resolve(projectRoot, 'node_modules'));
  const rootRequire = createRequire(resolve(projectRoot, 'package.json'));
  const queue = initialPackages.map(packageName => ({ packageName, resolver: rootRequire }));
  const copied = new Set();
  for (let index = 0; index < queue.length; index++) {
    const { packageName, resolver } = queue[index];
    const packageJsonPath = await findPackageJson(packageName, resolver);
    const packageDirectory = dirname(await realpath(packageJsonPath));
    if (copied.has(packageDirectory)) continue;
    const location = relative(sourceModules, packageDirectory);
    if (!location || isAbsolute(location) || location === '..' || location.startsWith(`..${sep}`)) {
      throw new Error(`Dependency ${packageName} is outside the npm node_modules tree: ${packageDirectory}`);
    }
    const manifest = JSON.parse(await readFile(packageJsonPath, 'utf8'));
    // Keep each installed instance in its original resolution slot.
    const target = join(destinationRoot, 'node_modules', location);
    await mkdir(dirname(target), { recursive: true });
    await cp(packageDirectory, target, {
      recursive: true,
      dereference: true,
      filter: source => !basename(source).endsWith('.map') && !basename(source).endsWith('.md')
    });
    copied.add(packageDirectory);
    const dependencyRequire = createRequire(join(packageDirectory, 'package.json'));
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      queue.push({ packageName: dependency, resolver: dependencyRequire });
    }
  }
}

async function findPackageJson(packageName, resolver) {
  const paths = resolver.resolve.paths(packageName) ?? [];
  // Metadata belongs to the installed slot, independent of exports or aliases.
  for (const path of paths) {
    try {
      return await realpath(join(path, packageName, 'package.json'));
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    }
  }
  throw Object.assign(
    new Error(`Cannot find required package ${packageName} from ${paths[0] ?? 'this resolver'}.`),
    { code: 'MODULE_NOT_FOUND' }
  );
}
