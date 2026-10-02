#!/usr/bin/env node
// Static source inventory only. Never imports, transpiles, builds or runs upstream code.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, 'research/protocol-extraction/openmouse');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, v, i, all) => (i % 2 ? a : [...a, [v.replace(/^--/, ''), all[i + 1]]]), [])
);
if (!args.source)
  throw new Error(
    'Usage: node scripts/research/openmouse-compare.mjs --source <pinned-source> [--compare <official-compare.json>] [--archive <tar.gz>]'
  );
const source = path.resolve(args.source);
const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const old = json(path.join(out, 'locked-catalog/openmouse-catalog.json'));
const current = json(path.join(root, 'data/upstream/openmouse-catalog.json'));
const discovery = json(path.join(root, 'data/upstream/openmouse-discovery.json'));
const registryText = fs.readFileSync(path.join(source, 'src/drivers/registry.ts'), 'utf8');
const registryAst = ts.createSourceFile('registry.ts', registryText, ts.ScriptTarget.Latest, true);
const registrySymbols = new Map();
for (const node of registryAst.statements)
  if (
    ts.isImportDeclaration(node) &&
    node.importClause?.namedBindings &&
    ts.isNamedImports(node.importClause.namedBindings)
  ) {
    const family = node.moduleSpecifier.text.split('/')[1];
    for (const item of node.importClause.namedBindings.elements) registrySymbols.set(item.name.text, family);
  }
const compare = args.compare ? json(args.compare) : null;
if (compare && (compare.base_commit.sha !== old.commit || compare.commits.at(-1).sha !== current.commit))
  throw new Error('Commit comparison does not match catalogs');
function walk(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .flatMap(x => (x.isDirectory() ? walk(path.join(dir, x.name)) : [path.join(dir, x.name)]));
}
const files = walk(path.join(source, 'src')).filter(p => /\.(ts|js)$/.test(p) && !/\.test\.(ts|js)$/.test(p));
const operations = {
  identity:
    /^(isSupported|supports|supportScore|.*[Ii]dentity.*|getDeviceId|deviceBrand|.*[Pp]roduct.*|.*[Mm]odel.*)$/,
  readDpi: /^(get|read).*([Dd][Pp][Ii]|Status|Config|Settings)/,
  setDpi: /^(set|write).*([Dd][Pp][Ii]|Cpi)/,
  rate: /^(get|read|set|write).*(Polling|ReportRate|PollRate)/,
  buttons: /^(get|read|set|write).*(Button|Keys|KeyMatrix|KeyMapping|KeyBinding)/,
  macros: /^(get|read|set|write|upload|delete).*[Mm]acro/
};
const inventory = [];
const sourceManifest = [];
const reviewedFactsPath = path.join(out, 'reviewed-facts.json');
if (fs.existsSync(reviewedFactsPath)) {
  const reviewed = json(reviewedFactsPath);
  if (reviewed.commit !== current.commit) throw new Error('Reviewed facts commit mismatch');
  for (const fact of reviewed.facts)
    for (const evidence of fact.evidence) {
      if (path.isAbsolute(evidence.path) || evidence.path.split('/').includes('..'))
        throw new Error('Unsafe evidence path');
      const bytes = fs.readFileSync(path.join(source, evidence.path));
      if (
        hash(bytes) !== evidence.sha256 ||
        hash(bytes.subarray(evidence.byteOffset, evidence.byteOffset + evidence.byteLength)) !==
          evidence.rangeSha256
      )
        throw new Error(`Reviewed source evidence changed: ${fact.id} ${evidence.path}`);
    }
}
for (const absolute of files) {
  const file = path.relative(source, absolute).split(path.sep).join('/');
  const content = fs.readFileSync(absolute, 'utf8');
  sourceManifest.push({ path: file, bytes: Buffer.byteLength(content), sha256: hash(content) });
  const ast = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
  const family = file.startsWith('src/drivers/') ? file.split('/')[2] : file.split('/')[1];
  const transport = [
    ...new Set(
      [...content.matchAll(/\b(sendFeatureReport|receiveFeatureReport|sendReport|inputreport)\b/g)].map(
        m => m[1]
      )
    )
  ];
  function visit(node) {
    if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isFunctionDeclaration(node)) {
      const name = node.name?.getText(ast) ?? '';
      const groups = Object.entries(operations)
        .filter(([, re]) => re.test(name))
        .map(([key]) => key);
      if (groups.length) {
        const calls = [];
        let assignments = 0;
        function inspect(n) {
          if (ts.isCallExpression(n)) calls.push(n.expression.getText(ast));
          if (
            ts.isBinaryExpression(n) &&
            n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            n.operatorToken.kind <= ts.SyntaxKind.LastAssignment
          )
            assignments++;
          ts.forEachChild(n, inspect);
        }
        if (node.body) inspect(node.body);
        const statements = node.body?.statements ?? [];
        const onlyReturns = statements.length > 0 && statements.every(s => ts.isReturnStatement(s));
        const state = !node.body
          ? 'declaration-only'
          : statements.length === 0
            ? 'empty-stub'
            : statements.every(s => ts.isThrowStatement(s))
              ? 'unsupported-throw'
              : onlyReturns && calls.length === 0 && assignments === 0
                ? 'return-only-no-io'
                : 'implementation-body-present';
        const start = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
        inventory.push({
          family,
          path: file,
          name,
          operations: groups,
          state,
          line: start,
          endLine: ast.getLineAndCharacterOfPosition(node.end).line + 1,
          sha256: hash(node.getText(ast)),
          calls: [...new Set(calls)],
          transportInFile: transport,
          url: `${current.repository}/blob/${current.commit}/${file}#L${start}`
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
}
const families = [...new Set(inventory.map(x => x.family))]
  .filter(x => !x.includes('.'))
  .sort()
  .map(family => ({
    family,
    registryEntries: discovery.driverRegistry.filter(x =>
      [...registrySymbols].some(
        ([symbol, f]) => f === family && new RegExp(`\\b${symbol}\\b`).test(x.matcherExpression)
      )
    ),
    transport: [...new Set(inventory.filter(x => x.family === family).flatMap(x => x.transportInFile))],
    operations: Object.fromEntries(
      Object.keys(operations).map(op => [
        op,
        inventory
          .filter(x => x.family === family && x.operations.includes(op))
          .map(({ path, name, state, line, url }) => ({ path, name, state, line, url }))
      ])
    )
  }));
const oldMap = new Map(old.records.map(x => [x.id, x]));
const newMap = new Map(current.records.map(x => [x.id, x]));
const semantic = x =>
  JSON.stringify({
    brand: x.brand,
    model: x.model,
    protocol: x.protocol,
    identifiers: x.identifiers,
    identityKind: x.identityKind,
    protocolIdentity: x.protocolIdentity,
    capabilities: x.capabilities,
    upstreamVerified: x.upstreamVerified
  });
const compact = x => ({
  id: x.id,
  brand: x.brand,
  model: x.model,
  protocol: x.protocol,
  identityKind: x.identityKind,
  identifiers: x.identifiers,
  protocolIdentity: x.protocolIdentity,
  source: x.source,
  sourceUrl: x.sourceUrl
});
const delta = {
  added: current.records.filter(x => !oldMap.has(x.id)).map(compact),
  removed: old.records.filter(x => !newMap.has(x.id)).map(compact),
  changed: current.records
    .filter(x => oldMap.has(x.id) && semantic(x) !== semantic(oldMap.get(x.id)))
    .map(x => ({ before: compact(oldMap.get(x.id)), after: compact(x) })),
  unchanged: current.records.filter(x => oldMap.has(x.id) && semantic(x) === semantic(oldMap.get(x.id)))
    .length
};
const result = {
  schemaVersion: 1,
  kind: 'openmouse-source-comparison',
  repository: current.repository,
  oldCommit: old.commit,
  currentCommit: current.commit,
  fetchedAt: current.fetchedAt,
  commitDate: compare?.commits.at(-1).commit.committer.date ?? null,
  archiveSha256: args.archive ? hash(fs.readFileSync(args.archive)) : null,
  license: current.license,
  oldCounts: old.counts,
  currentCounts: current.counts,
  delta,
  upstream: {
    aheadBy: compare?.ahead_by ?? null,
    commits:
      compare?.commits.map(c => ({
        sha: c.sha,
        date: c.commit.committer.date,
        subject: c.commit.message.split('\n')[0]
      })) ?? [],
    files:
      compare?.files.map(f => ({
        path: f.filename,
        status: f.status,
        previousPath: f.previous_filename ?? null,
        sha: f.sha,
        additions: f.additions,
        deletions: f.deletions
      })) ?? []
  },
  methodology: {
    execution: 'TypeScript AST traversal; no upstream code execution',
    states: {
      'declaration-only': 'Signature only; no implementation body',
      'empty-stub': 'Empty body, including comments-only bodies',
      'return-only-no-io': 'Only returns and no calls; constant/cached/echo value, never hardware proof',
      'unsupported-throw': 'Only throws; unavailable operation',
      'implementation-body-present':
        'Nontrivial source body. NOT a proven transport call chain or hardware support; consult reviewed facts.'
    },
    limitations: [
      'Automatic method inventory is an evidence index, not a capability certification. Conditional no-op branches require manual review.',
      'readStatus is indexed as a possible DPI read entry point; actual returned fields require review.',
      'Codec exports outside a registered driver (notably Valkyrie) do not imply an executable session.',
      'registryEntries are matched through static named imports; registry order and source URLs remain available for review.',
      'Catalog rows, protocol identities, discovery filters, registry entries and commercial models have different denominators.'
    ]
  },
  families,
  methods: inventory,
  sourceManifest
};
fs.mkdirSync(out, { recursive: true });
// Rebase review row pointers only when the stable record identity AND the
// catalog semantics are unchanged. Original review evidence is kept intact.
const reviewPath = path.join(root, 'research/artifacts/verified-driver-reviews.json');
const reviewBytes = fs.readFileSync(reviewPath);
const migratedReviews = JSON.parse(reviewBytes);
const reviewMappings = [];
for (const review of migratedReviews.reviews)
  for (const model of review.models) {
    const prefix = `${old.id}:${old.commit}:row-`;
    if (!model.sourceRowId.startsWith(prefix)) continue;
    const index = Number(model.sourceRowId.slice(prefix.length)) - 1;
    const before = old.records[index];
    const after = before && newMap.get(before.id);
    if (
      !before ||
      !after ||
      before.brand !== model.brand ||
      before.model !== model.model ||
      semantic(before) !== semantic(after)
    )
      throw new Error(`Cannot automatically migrate changed review scope: ${review.id} ${model.sourceRowId}`);
    const to = `${current.id}:${current.commit}:row-${current.records.indexOf(after) + 1}`;
    reviewMappings.push({
      reviewId: review.id,
      recordId: before.id,
      from: model.sourceRowId,
      to,
      reason:
        'stable record ID and unchanged catalog semantics; original review evidence and locator preserved'
    });
    model.sourceRowId = to;
  }
fs.writeFileSync(
  path.join(out, 'current-driver-reviews.json'),
  JSON.stringify(migratedReviews, null, 2) + '\n'
);
fs.writeFileSync(
  path.join(out, 'review-migration.json'),
  JSON.stringify(
    {
      schemaVersion: 1,
      source: 'research/artifacts/verified-driver-reviews.json',
      sourceSha256: hash(reviewBytes),
      oldCommit: old.commit,
      currentCommit: current.commit,
      mappings: reviewMappings,
      reviewEntries: migratedReviews.reviews.length,
      totalReviewModels: migratedReviews.reviews.reduce((n, r) => n + r.models.length, 0),
      hardwarePromotion: false
    },
    null,
    2
  ) + '\n'
);
fs.writeFileSync(path.join(out, 'comparison.json'), JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({
    oldCommit: old.commit,
    currentCommit: current.commit,
    added: delta.added.length,
    removed: delta.removed.length,
    changed: delta.changed.length,
    unchanged: delta.unchanged,
    families: families.length,
    methods: inventory.length,
    sourceFiles: sourceManifest.length
  })
);
