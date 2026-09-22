#!/usr/bin/env node
// Compare pinned public data without changing the production catalog or migrating reviews.
import {readFile, mkdir, writeFile, realpath, mkdtemp, rename, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const repository = 'https://github.com/OpenMouse-Project/mouse-protocol';
const fields = ['brand', 'model', 'protocol', 'identifiers', 'identityKind', 'protocolIdentity',
  'capabilities', 'upstreamStatus', 'upstreamVerified', 'upstreamVerifiedField', 'verificationBasis'];
const stable = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b, 'en'))) : item);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const compact = row => Object.fromEntries(['id', ...fields, 'sourceUrl'].filter(key => row[key] !== undefined).map(key => [key, row[key]]));

export function validateCatalog(catalog) {
  if (catalog?.schemaVersion !== 1 || catalog.repository !== repository || !/^[a-f0-9]{40}$/.test(catalog.commit ?? '')
      || !Array.isArray(catalog.records) || catalog.counts?.records !== catalog.records.length) {
    throw new Error('Invalid pinned OpenMouse catalog or record count.');
  }
  const ids = new Set();
  for (const row of catalog.records) {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)
        || typeof row.brand !== 'string' || !row.brand || typeof row.model !== 'string' || !row.model
        || typeof row.sourceUrl !== 'string' || !row.sourceUrl.startsWith(`${repository}/blob/${catalog.commit}/`)) {
      throw new Error('Catalog records require unique identities and source URLs pinned to their commit.');
    }
    if (row.mouseLabStatus !== 'catalog-only' || row.hardwareVerified === true || row.writeEnabled === true || row.runtimeEnabled === true) {
      throw new Error('A source snapshot cannot grant local hardware verification or runtime access.');
    }
    ids.add(row.id);
  }
  return catalog;
}

export function compareCatalogs(before, after) {
  validateCatalog(before); validateCatalog(after);
  const previous = new Map(before.records.map(row => [row.id, row]));
  const next = new Map(after.records.map(row => [row.id, row]));
  const order = rows => rows.sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const added = order(after.records.filter(row => !previous.has(row.id)).map(compact));
  const removed = order(before.records.filter(row => !next.has(row.id)).map(compact));
  const changed = [];
  let unchanged = 0;
  for (const row of after.records) {
    const old = previous.get(row.id);
    if (!old) continue;
    const changedFields = fields.filter(field => stable(old[field]) !== stable(row[field]));
    if (changedFields.length) changed.push({id: row.id, fields: changedFields, before: compact(old), after: compact(row)});
    else unchanged++;
  }
  order(changed);
  return {
    schemaVersion: 1, kind: 'openmouse-pinned-catalog-diff', repository,
    beforeCommit: before.commit, afterCommit: after.commit,
    scope: 'Catalog identities and upstream claims only; not commercial model totals or working-device coverage. No review evidence is migrated.',
    beforeCounts: before.counts, afterCounts: after.counts,
    counts: {added: added.length, removed: removed.length, changed: changed.length, unchanged},
    added, removed, changed,
    safety: {hardwarePromotion: false, runtimePromotion: false, reviewMigration: false, productionCatalogModified: false},
  };
}

export async function readSnapshot(directory) {
  const documents = {}, files = [];
  for (const name of ['openmouse-catalog.json', 'openmouse-discovery.json', 'openmouse-provenance.json']) {
    const bytes = await readFile(path.join(directory, name));
    documents[name] = JSON.parse(bytes);
    files.push({name, sha256: hash(bytes), bytes: bytes.length});
  }
  const catalog = validateCatalog(documents['openmouse-catalog.json']);
  const discovery = documents['openmouse-discovery.json'];
  const provenance = documents['openmouse-provenance.json'];
  if ([discovery, provenance].some(document => document.schemaVersion !== 1 || document.commit !== catalog.commit || document.repository !== repository)
      || !Array.isArray(discovery.driverRegistry) || !Array.isArray(discovery.filters)
      || discovery.driverRegistry.length !== catalog.counts.driverRegistryEntries
      || discovery.filters.length !== catalog.counts.discoveryFilters
      || stable(provenance.counts) !== stable(catalog.counts)) {
    throw new Error('Snapshot catalog, discovery and provenance disagree.');
  }
  return {catalog, files};
}

export async function main(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    if (!['--before', '--after', '--out'].includes(args[index]) || !args[index + 1] || options[args[index]]) {
      throw new Error('Usage: --before <snapshot-directory> --after <snapshot-directory> --out <diff.json>');
    }
    options[args[index]] = args[index + 1];
  }
  if (!options['--before'] || !options['--after'] || !options['--out']) throw new Error('Both snapshots and an output file are required.');
  const output = path.resolve(options['--out']);
  const directories = [path.resolve(options['--before']), path.resolve(options['--after'])];
  // Resolve existing parent links too, when the output file does not exist yet.
  async function canonical(file) {
    try {return await realpath(file);} catch (error) {
      const parent = path.dirname(file);
      if (error.code !== 'ENOENT' || parent === file) throw error;
      return path.join(await canonical(parent), path.basename(file));
    }
  }
  const resolvedOutput = await canonical(output);
  for (const directory of directories) for (const name of ['openmouse-catalog.json', 'openmouse-discovery.json', 'openmouse-provenance.json']) {
    if (resolvedOutput === await realpath(path.join(directory, name))) throw new Error('The diff must not overwrite a snapshot input.');
  }
  const [before, after] = await Promise.all(directories.map(readSnapshot));
  const result = {...compareCatalogs(before.catalog, after.catalog), inputFiles: {before: before.files, after: after.files}};
  await mkdir(path.dirname(output), {recursive: true});
  // Atomic replacement also leaves a snapshot safe if an output alias is a hard link.
  const temporary = await mkdtemp(path.join(path.dirname(output), '.openmouse-diff-'));
  try {
    const pending = path.join(temporary, 'diff.json');
    await writeFile(pending, `${JSON.stringify(result, null, 2)}\n`);
    await rename(pending, output);
  } finally {await rm(temporary, {recursive: true, force: true});}
  console.log(JSON.stringify({beforeCommit: result.beforeCommit, afterCommit: result.afterCommit, ...result.counts}));
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {console.error(error.message); process.exitCode = 1;});
}
