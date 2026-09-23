// Derives the headline support counts from the code the product ships and
// keeps the generated block in README.md in step with them.
//
//   node scripts/product-facts.mjs          rewrite the README block
//   node scripts/product-facts.mjs --check  fail when the README block is stale
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const README_PATH = 'README.md';
const REGISTRY_PATH = 'lib/protocols/registry.ts';
const ADAPTER_METADATA_PATH = 'lib/protocols/adapter-metadata.ts';
const CATALOG_PATHS = ['data/upstream/openmouse-catalog.json', 'data/upstream/vendor-catalog.json'];
export const START_MARKER = '<!-- product-facts:start -->';
export const END_MARKER = '<!-- product-facts:end -->';

// Bundles one TypeScript module with its imports and loads it. Matchers and
// metadata only; nothing here opens a device.
async function importTypeScript(relativePath) {
  const entry = fileURLToPath(new URL(relativePath, ROOT));
  const result = await build({entryPoints:[entry], bundle:true, write:false, platform:'node', format:'esm', logLevel:'silent'});
  const encoded = Buffer.from(result.outputFiles[0].text).toString('base64');
  return import(`data:text/javascript;base64,${encoded}`);
}

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, ROOT), 'utf8'));
}

/** Loads the inputs the counts are derived from. */
export async function loadProductSources() {
  const {MOUSE_DRIVERS} = await importTypeScript(REGISTRY_PATH);
  const {ADAPTER_CANDIDATES} = await importTypeScript(ADAPTER_METADATA_PATH);
  const catalogs = await Promise.all(CATALOG_PATHS.map(readJson));
  return {drivers:MOUSE_DRIVERS, candidates:ADAPTER_CANDIDATES, catalogs};
}

function hex4(value) {
  return value.toString(16).padStart(4, '0');
}

/** One USB interface identity; the same VID:PID listed twice counts once. */
export function usbIdentity(candidate) {
  return `${hex4(candidate.vendorId)}:${hex4(candidate.productId)}`;
}

function uniqueIdentities(candidates) {
  return new Set(candidates.map(usbIdentity));
}

function driverBreakdown(drivers, candidates) {
  return drivers.map(driver => {
    const own = candidates.filter(candidate => driver.adapterIds.includes(candidate.adapterId));
    return {id:driver.id, adapterIds:[...driver.adapterIds], usbCandidates:uniqueIdentities(own).size};
  });
}

/** Headline counts. An identity is writable when any adapter row for it allows writes. */
export function countProductFacts({drivers, candidates, catalogs}) {
  const identities = uniqueIdentities(candidates);
  const writable = uniqueIdentities(candidates.filter(candidate => candidate.writeMode !== 'read-only'));
  return {
    mouseDrivers:drivers.length,
    adapters:new Set(drivers.flatMap(driver => driver.adapterIds)).size,
    usbCandidates:identities.size,
    writableUsbCandidates:writable.size,
    readOnlyUsbCandidates:identities.size - writable.size,
    catalogRecords:catalogs.reduce((sum, catalog) => sum + catalog.records.length, 0),
    drivers:driverBreakdown(drivers, candidates),
  };
}

function driverRow(driver) {
  const adapters = driver.adapterIds.map(id => `\`${id}\``).join(', ');
  return `| \`${driver.id}\` | ${adapters} | ${driver.usbCandidates} |`;
}

/** The README block, markers included. Chinese to match the README. */
export function renderFactsBlock(facts) {
  return [
    START_MARKER,
    '<!-- 由 scripts/product-facts.mjs 从代码生成，请勿手改。更新：node scripts/product-facts.mjs -->',
    '| 项目 | 数量 | 来源 |',
    '| --- | ---: | --- |',
    `| 已注册的鼠标驱动 | ${facts.mouseDrivers} | \`MOUSE_DRIVERS\`，[registry.ts](${REGISTRY_PATH}) |`,
    `| 驱动下的适配器 | ${facts.adapters} | 各驱动的 \`adapterIds\` |`,
    `| 精确 USB 接口候选（VID:PID） | ${facts.usbCandidates} | \`ADAPTER_CANDIDATES\`，[adapter-metadata.ts](${ADAPTER_METADATA_PATH}) |`,
    `| 其中可写 / 只读 | ${facts.writableUsbCandidates} / ${facts.readOnlyUsbCandidates} | 候选的 \`writeMode\` |`,
    `| 公开目录来源记录 | ${facts.catalogRecords} | ${CATALOG_PATHS.map(file => `[${file.split('/').pop()}](${file})`).join('、')} |`,
    '',
    '<details><summary>按驱动统计 USB 接口候选</summary>',
    '',
    '| 驱动 | 适配器 | USB 候选 |',
    '| --- | --- | ---: |',
    ...facts.drivers.map(driverRow),
    '',
    '</details>',
    END_MARKER,
  ].join('\n');
}

/** Replaces the marked block; the markers must appear exactly once, in order. */
export function replaceFactsBlock(markdown, block) {
  const start = markdown.indexOf(START_MARKER);
  const end = markdown.indexOf(END_MARKER);
  const markersValid = start !== -1 && end > start
    && markdown.indexOf(START_MARKER, start + 1) === -1
    && markdown.indexOf(END_MARKER, end + 1) === -1;
  if (!markersValid) throw new Error(`${README_PATH} needs exactly one ${START_MARKER} ... ${END_MARKER} block.`);
  return markdown.slice(0, start) + block + markdown.slice(end + END_MARKER.length);
}

/** Returns the README text as it should be, plus whether it already is. */
export async function expectedReadme() {
  const facts = countProductFacts(await loadProductSources());
  const current = await readFile(new URL(README_PATH, ROOT), 'utf8');
  const expected = replaceFactsBlock(current, renderFactsBlock(facts));
  return {facts, current, expected, stale:current !== expected};
}

async function main(args) {
  const check = args.includes('--check');
  const {facts, expected, stale} = await expectedReadme();
  const summary = `${facts.mouseDrivers} drivers, ${facts.usbCandidates} USB candidates, ${facts.catalogRecords} catalog records`;
  if (check && stale) throw new Error(`${README_PATH} product facts are stale. Run node scripts/product-facts.mjs`);
  if (!check && stale) await writeFile(new URL(README_PATH, ROOT), expected);
  console.log(`${check || !stale ? 'Product facts are current' : 'Updated README product facts'}: ${summary}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
