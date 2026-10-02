#!/usr/bin/env node
/** Offline source indexing: no source execution, network or device access. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';

export const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const transportNames = new Set([
  'sendReport',
  'sendFeatureReport',
  'receiveFeatureReport',
  'transferOut',
  'transferIn',
  'controlTransferOut',
  'controlTransferIn',
  'requestDevice'
]);
const operations = /dpi|macro|button|polling|reportrate|mousekey|ms_key/i;
const memberName = node =>
  node?.type === 'Identifier' ? node.name : node?.type === 'Literal' ? String(node.value) : null;
export function literalNumber(node) {
  if (node?.type === 'Literal' && typeof node.value === 'number' && Number.isFinite(node.value))
    return node.value;
  if (node?.type === 'UnaryExpression' && ['-', '+', '~'].includes(node.operator)) {
    const n = literalNumber(node.argument);
    return n === null ? null : node.operator === '-' ? -n : node.operator === '+' ? n : ~n;
  }
  return null;
}

export function locateEvidence(bytes, start, end) {
  // Acorn indexes UTF-16 code units. Published locators index original UTF-8 bytes.
  const source = bytes.toString('utf8');
  const byteOffset = Buffer.byteLength(source.slice(0, start));
  const byteLength = Buffer.byteLength(source.slice(start, end));
  return {
    byteOffset,
    byteLength,
    segmentSha256: sha256(bytes.subarray(byteOffset, byteOffset + byteLength))
  };
}

export function scanJavaScript(bytes) {
  const source = bytes.toString('utf8');
  if (!Buffer.from(source).equals(bytes))
    return {
      status: 'parse-failed',
      error: 'Invalid UTF-8; byte-preserving parsing unavailable',
      transportCalls: [],
      operationCandidates: [],
      deviceFilters: []
    };
  let ast;
  try {
    ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });
  } catch (error) {
    return {
      status: 'parse-failed',
      error: `${error.name}: ${error.message}`,
      transportCalls: [],
      operationCandidates: [],
      deviceFilters: []
    };
  }
  const result = { status: 'parsed', transportCalls: [], operationCandidates: [], deviceFilters: [] };
  let offsets;
  const locator = n => {
    if (!offsets) {
      offsets = new Uint32Array(source.length + 1);
      let byte = 0;
      for (let i = 0; i < source.length; i++) {
        const point = source.codePointAt(i);
        if (point > 0xffff) {
          offsets[i + 1] = byte + 3;
          byte += 4;
          i++;
        } else byte += point < 0x80 ? 1 : point < 0x800 ? 2 : 3;
        offsets[i + 1] = byte;
      }
    }
    const byteOffset = offsets[n.start],
      byteLength = offsets[n.end] - byteOffset;
    return {
      byteOffset,
      byteLength,
      segmentSha256: sha256(bytes.subarray(byteOffset, byteOffset + byteLength))
    };
  };
  const functions = new Set();
  const stack = [{ node: ast, context: null, proposedName: null }];
  while (stack.length) {
    const { node, context, proposedName } = stack.pop();
    let nextContext = context;
    if (['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node.type)) {
      nextContext = { name: node.id?.name ?? proposedName ?? '(anonymous)', node };
      if (operations.test(nextContext.name) && !functions.has(node.start)) {
        functions.add(node.start);
        result.operationCandidates.push({
          name: nextContext.name,
          evidenceLevel: 'name-only-candidate',
          ...locator(node)
        });
      }
    }
    if (node.type === 'CallExpression') {
      const callee = node.callee;
      const method =
        callee?.type === 'MemberExpression' && (!callee.computed || callee.property.type === 'Literal')
          ? memberName(callee.property)
          : null;
      if (transportNames.has(method))
        result.transportCalls.push({
          method,
          reportIdLiteral: literalNumber(node.arguments[0]),
          argumentExpressions: node.arguments
            .slice(0, 3)
            .map(a => source.slice(a.start, Math.min(a.end, a.start + 160))),
          enclosingFunction: context?.name ?? null,
          evidenceLevel: 'syntax-only-call-target-unresolved',
          ...locator(node)
        });
    }
    if (node.type === 'ObjectExpression') {
      const props = new Map(
        node.properties
          .filter(p => p.type === 'Property' && !p.computed)
          .map(p => [memberName(p.key), p.value])
      );
      if (props.has('vendorId') || props.has('productId')) {
        const vendorId = literalNumber(props.get('vendorId')),
          productId = literalNumber(props.get('productId'));
        if (vendorId !== null || productId !== null)
          result.deviceFilters.push({
            vendorId,
            productId,
            usagePage: literalNumber(props.get('usagePage')),
            usage: literalNumber(props.get('usage')),
            evidenceLevel: 'literal-object-not-device-compatibility',
            ...locator(node)
          });
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (['start', 'end', 'loc', 'range'].includes(key)) continue;
      const children = Array.isArray(value) ? value : [value];
      for (let index = children.length - 1; index >= 0; index--) {
        const child = children[index];
        if (!child || typeof child.type !== 'string') continue;
        let name = null;
        if (['Property', 'MethodDefinition'].includes(node.type) && key === 'value')
          name = memberName(node.key);
        if (node.type === 'VariableDeclarator' && key === 'init') name = memberName(node.id);
        if (node.type === 'AssignmentExpression' && key === 'right')
          name = memberName(node.left?.property ?? node.left);
        // Bundled class fields commonly use helper(this, "method", arrowFunction).
        if (
          node.type === 'CallExpression' &&
          key === 'arguments' &&
          index === 2 &&
          node.arguments[0]?.type === 'ThisExpression'
        )
          name = memberName(node.arguments[1]);
        stack.push({ node: child, context: nextContext, proposedName: name });
      }
    }
  }
  for (const key of ['transportCalls', 'operationCandidates', 'deviceFilters'])
    result[key].sort((a, b) => a.byteOffset - b.byteOffset);
  return result;
}

export function resolveReviewedEvidence(bytes, recipe) {
  const needle = Buffer.from(recipe.anchor);
  if (recipe.sha256 && recipe.sha256 !== sha256(bytes))
    throw new Error(`Reviewed source SHA mismatch: ${recipe.path}`);
  const byteOffset = recipe.byteOffset ?? bytes.indexOf(needle);
  if (byteOffset < 0 || !bytes.subarray(byteOffset, byteOffset + needle.length).equals(needle))
    throw new Error(`Missing evidence anchor: ${recipe.anchor}`);
  if (recipe.byteOffset === undefined && bytes.indexOf(needle, byteOffset + 1) !== -1)
    throw new Error(`Evidence anchor must match exactly once: ${recipe.anchor}`);
  if (recipe.byteOffset !== undefined && !recipe.sha256)
    throw new Error('Pinned offsets require a source SHA');
  let byteLength = recipe.byteLength;
  if (recipe.endAnchor) {
    const end = bytes.indexOf(Buffer.from(recipe.endAnchor), byteOffset + needle.length);
    if (end < 0) throw new Error(`Missing end anchor: ${recipe.endAnchor}`);
    byteLength = end - byteOffset;
  }
  if (
    !Number.isSafeInteger(byteLength) ||
    byteLength < needle.length ||
    byteOffset + byteLength > bytes.length
  )
    throw new Error('Invalid reviewed evidence span');
  return {
    path: recipe.path,
    sha256: sha256(bytes),
    byteOffset,
    byteLength,
    segmentSha256: sha256(bytes.subarray(byteOffset, byteOffset + byteLength))
  };
}

export function extract({ webRoot, outputRoot, recipesPath }) {
  const manifestBytes = fs.readFileSync(path.join(webRoot, 'manifest.json'));
  const manifest = JSON.parse(manifestBytes);
  const includedKinds = new Set([
    'web-script',
    'web-wasm',
    'device-manifest',
    'web-build-metadata',
    'non-mouse-config',
    'web-app-config',
    'sensor-metadata',
    'asset-index'
  ]);
  const assets = manifest.artifacts.filter(a => a.status === 'downloaded' && includedKinds.has(a.kind));
  const sources = [],
    scans = [],
    cache = new Map();
  for (const a of assets.sort((x, y) => x.path.localeCompare(y.path))) {
    const absolute = path.resolve(webRoot, a.path);
    if (!absolute.startsWith(path.resolve(webRoot) + path.sep))
      throw new Error('Asset escaped acquisition root');
    const bytes = fs.readFileSync(absolute),
      hash = sha256(bytes);
    if (hash !== a.sha256 || bytes.length !== a.bytes)
      throw new Error(`Acquired source integrity mismatch: ${a.path}`);
    const kind = a.kind === 'web-script' ? 'javascript' : a.kind === 'web-wasm' ? 'wasm' : 'config';
    const scan =
      kind === 'javascript'
        ? scanJavaScript(bytes)
        : {
            status: kind === 'wasm' ? 'binary-hashed-not-decompiled' : 'config-hashed',
            transportCalls: [],
            operationCandidates: [],
            deviceFilters: []
          };
    if (kind === 'config') {
      try {
        JSON.parse(bytes.toString('utf8'));
        scan.jsonValid = true;
      } catch {
        scan.jsonValid = false;
      }
    }
    sources.push({
      path: a.path,
      brandId: a.brandId,
      url: a.finalUrl ?? a.url,
      sha256: hash,
      byteLength: bytes.length,
      kind,
      acquisitionKind: a.kind,
      scanStatus: scan.status
    });
    scans.push({ path: a.path, sha256: hash, ...scan });
  }
  const recipes = JSON.parse(fs.readFileSync(recipesPath));
  const sourceMap = new Map(sources.map(s => [s.path, s]));
  const evidence = Object.fromEntries(
    Object.entries(recipes.evidence).map(([id, recipe]) => {
      if (!sourceMap.has(recipe.path)) throw new Error(`Reviewed source not in acquisition: ${recipe.path}`);
      if (!cache.has(recipe.path)) cache.set(recipe.path, fs.readFileSync(path.join(webRoot, recipe.path)));
      return [id, resolveReviewedEvidence(cache.get(recipe.path), recipe)];
    })
  );
  const facts = recipes.facts.map(fact => {
    for (const id of fact.evidence) if (!evidence[id]) throw new Error(`Unknown evidence: ${id}`);
    return {
      ...fact,
      evidenceLevel: 'manually-reviewed-static-code',
      hardwareVerified: false,
      runtimeEnabled: false
    };
  });
  const routes = manifest.brands.map(b => {
    const paths = new Set(sources.filter(s => s.brandId === b.brandId).map(s => s.path));
    const rows = scans.filter(s => paths.has(s.path));
    return {
      brandId: b.brandId,
      brand: b.brand,
      officialWebUrls: b.webUrls,
      assets: rows.length,
      bytes: sources.filter(s => paths.has(s.path)).reduce((n, s) => n + s.byteLength, 0),
      parseFailures: rows.filter(s => s.status === 'parse-failed').map(s => s.path),
      transportCallSites: rows.reduce((n, s) => n + s.transportCalls.length, 0),
      operationNameCandidates: rows.reduce((n, s) => n + s.operationCandidates.length, 0),
      literalDeviceObjects: rows.reduce((n, s) => n + s.deviceFilters.length, 0),
      reviewedFacts: facts.filter(f => f.brands.includes(b.brandId)).map(f => f.id),
      ...(recipes.routes[b.brandId] ?? {
        status: 'unreviewed',
        gaps: ['No operation-level manual review yet.']
      })
    };
  });
  const summary = {
    schemaVersion: 1,
    acquisitionManifestSha256: sha256(manifestBytes),
    method:
      'Whole acquired artifact integrity checks; JavaScript AST indexing; separately reviewed static facts with original byte spans. No source execution, network or HID access.',
    hardwareVerified: false,
    runtimeEnabled: false,
    counts: {
      routes: routes.length,
      assets: sources.length,
      bytes: sources.reduce((n, s) => n + s.byteLength, 0),
      javascript: sources.filter(s => s.kind === 'javascript').length,
      wasm: sources.filter(s => s.kind === 'wasm').length,
      config: sources.filter(s => s.kind === 'config').length,
      parseFailures: scans.filter(s => s.status === 'parse-failed').length,
      transportCallSites: scans.reduce((n, s) => n + s.transportCalls.length, 0),
      operationNameCandidates: scans.reduce((n, s) => n + s.operationCandidates.length, 0),
      reviewedFacts: facts.length
    },
    routes
  };
  fs.mkdirSync(outputRoot, { recursive: true });
  for (const [file, data] of Object.entries({
    'coverage.json': summary,
    'sources.json': sources,
    'commands.json': { schemaVersion: 1, evidence, facts }
  }))
    fs.writeFileSync(path.join(outputRoot, file), JSON.stringify(data, null, 2) + '\n');
  fs.writeFileSync(
    path.join(outputRoot, 'candidates.ndjson'),
    scans.map(scan => JSON.stringify(scan)).join('\n') + '\n'
  );
  return summary.counts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const outputRoot = option('--out', 'research/protocol-extraction/web');
  console.log(
    JSON.stringify(
      extract({
        webRoot: option('--web', '.mouselab-local/pipelines/eloshapes-20260907/web'),
        outputRoot,
        recipesPath: option('--recipes', path.join(outputRoot, 'reviewed-facts.json'))
      }),
      null,
      2
    )
  );
}
