import ts from 'typescript';
import { createHash } from 'node:crypto';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SURFACE_JSON = 'research/generated/runtime-surface.json';
export const SURFACE_MARKDOWN = 'RUNTIME-SURFACE.md';
const REGISTRY = 'lib/protocols/registry.ts';
const CONTRACT = 'lib/protocols/runtime.ts';
const LIFECYCLE = new Set(['connect', 'read', 'cancel', 'disconnect']);
const sha256 = value => createHash('sha256').update(value).digest('hex');
const normalized = value => value.split(path.sep).join('/');
const unwrap = expression => {
  while (expression && (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isSatisfiesExpression(expression))) expression = expression.expression;
  return expression;
};
const nameOf = node => node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) ? node.text : undefined;
const location = (source, node) => ({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, endLine: source.getLineAndCharacterOfPosition(Math.max(node.getStart(source), node.end - 1)).line + 1 });
const parse = (file, text) => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  if (source.parseDiagnostics.length) throw new Error(`Cannot parse ${file}: ${ts.flattenDiagnosticMessageText(source.parseDiagnostics[0].messageText, ' ')}`);
  return source;
};
function walk(node, visit) { visit(node); ts.forEachChild(node, child => walk(child, visit)); }
function variables(source) {
  const result = new Map();
  for (const statement of source.statements) if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) result.set(declaration.name.text, declaration);
  return result;
}

/** Inspect syntax only. No session module, device, firmware or vendor artifact runs. */
export function parseMouseSessionContract(text, file = CONTRACT) {
  const source = parse(file, text);
  const contract = source.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === 'MouseSession');
  if (!contract) throw new Error(`MouseSession interface missing from ${file}`);
  const methods = contract.members.filter(ts.isMethodSignature).filter(node => !LIFECYCLE.has(nameOf(node.name))).map(node => {
    const name = nameOf(node.name);
    if (!name) throw new Error('Computed MouseSession method names need explicit inventory support');
    return { name, optional: Boolean(node.questionToken), ...location(source, node) };
  });
  if (!methods.length || new Set(methods.map(row => row.name)).size !== methods.length) throw new Error('MouseSession write methods missing or duplicated');
  return { path: file, sha256: sha256(text), ...location(source, contract), methods };
}

export function parseDriverRegistry(text, file = REGISTRY) {
  const source = parse(file, text), imports = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const binding of bindings.elements) if (!binding.isTypeOnly && !statement.importClause.isTypeOnly) imports.set(binding.name.text, { module: statement.moduleSpecifier.text, symbol: binding.propertyName?.text ?? binding.name.text });
  }
  let array = unwrap(variables(source).get('MOUSE_DRIVERS')?.initializer);
  if (array && ts.isCallExpression(array) && ts.isPropertyAccessExpression(array.expression) && array.expression.expression.getText(source) === 'Object' && array.expression.name.text === 'freeze' && array.arguments.length === 1) array = unwrap(array.arguments[0]);
  if (!array || !ts.isArrayLiteralExpression(array)) throw new Error(`MOUSE_DRIVERS literal array missing from ${file}`);
  const ids = new Set(), adapterIds = new Set();
  const drivers = array.elements.map(node => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== 'driver' || ![4, 5].includes(node.arguments.length)) throw new Error('Every registry entry must be an explicit driver(id, adapterIds, match, create[, groupSelection]) call');
    const [id, adapters, matcher, factory, groupSelection] = node.arguments.map(unwrap);
    if (!ts.isStringLiteralLike(id) || !ts.isArrayLiteralExpression(adapters) || adapters.elements.length === 0 || !adapters.elements.every(ts.isStringLiteralLike) || !ts.isIdentifier(matcher) || !ts.isIdentifier(factory) || (groupSelection && !ts.isIdentifier(groupSelection))) throw new Error('Nonliteral driver ID/adapter IDs or indirect registry functions need explicit inventory support');
    if (!id.text || ids.has(id.text)) throw new Error(`Duplicate or empty driver ID: ${id.text}`);
    ids.add(id.text);
    const variants = adapters.elements.map(item => item.text);
    for (const variant of variants) {
      if (!variant || adapterIds.has(variant)) throw new Error(`Duplicate or empty adapter ID: ${variant}`);
      adapterIds.add(variant);
    }
    const resolve = identifier => {
      const imported = imports.get(identifier.text);
      if (!imported || !imported.module.startsWith('.')) throw new Error(`Missing local registry import for ${identifier.text}`);
      const modulePath = imported.module.endsWith('.ts') ? imported.module : `${imported.module}.ts`;
      return { localName: identifier.text, exportName: imported.symbol, path: normalized(path.posix.normalize(path.posix.join(path.posix.dirname(file), modulePath))) };
    };
    return { id: id.text, adapterIds: variants, ...location(source, node), matcher: resolve(matcher), factory: resolve(factory), ...(groupSelection && { groupSelection: resolve(groupSelection) }) };
  });
  if (!drivers.length) throw new Error('Registered driver list is empty');
  return { path: file, sha256: sha256(text), drivers };
}

function promiseReject(expression) {
  expression = unwrap(expression);
  if (expression && ts.isAwaitExpression(expression)) expression = unwrap(expression.expression);
  return Boolean(expression && ts.isCallExpression(expression) && ts.isPropertyAccessExpression(expression.expression) && ts.isIdentifier(expression.expression.expression) && expression.expression.expression.text === 'Promise' && expression.expression.name.text === 'reject');
}
export function classifyWriteBody(body, source) {
  if (!body) return { status: 'declaration-only' };
  const statements = ts.isBlock(body) ? [...body.statements].filter(node => !ts.isEmptyStatement(node)) : undefined;
  const direct = statements?.length === 1 ? statements[0] : undefined;
  const rejected = direct && ts.isReturnStatement(direct) ? direct.expression : !statements ? body : undefined;
  if ((direct && ts.isThrowStatement(direct)) || promiseReject(rejected)) {
    const expression = direct && ts.isThrowStatement(direct) ? direct.expression : unwrap(rejected);
    const messages = [];
    walk(expression, node => { if (ts.isStringLiteralLike(node)) messages.push(node.text); });
    return { status: 'unconditional-rejection', ...(messages.length ? { reason: messages.join(' | ') } : {}) };
  }
  // This label means an implementation path exists in source. Its wrapper,
  // callees, device identity and runtime state can still reject every attempt.
  let hasLocalBranch = false;
  walk(body, node => { if (ts.isIfStatement(node) || ts.isConditionalExpression(node) || ts.isSwitchStatement(node)) hasLocalBranch = true; });
  return { status: 'conditional-implementation', hasLocalBranch, bodySha256: sha256(body.getText(source)) };
}
function isPublicInstance(member) {
  return !member.modifiers?.some(modifier => [ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.StaticKeyword].includes(modifier.kind)) && !ts.isPrivateIdentifier(member.name);
}
function classMethods(source, declaration, classes, wanted, visited = new Set()) {
  if (visited.has(declaration.name.text)) throw new Error('Cyclic session inheritance');
  visited.add(declaration.name.text);
  const result = new Map();
  for (const clause of declaration.heritageClauses ?? []) if (clause.token === ts.SyntaxKind.ExtendsKeyword) for (const type of clause.types) {
    const base = nameOf(type.expression);
    if (classes.has(base)) for (const [key, value] of classMethods(source, classes.get(base), classes, wanted, visited)) result.set(key, value);
    else if (!['EventTarget', 'Object'].includes(base)) throw new Error(`Unresolved inherited session methods from ${base}`);
  }
  for (const member of declaration.members) {
    if (!member.name || !isPublicInstance(member)) continue;
    const name = nameOf(member.name);
    if (!name) continue;
    if (ts.isMethodDeclaration(member)) result.set(name, { node: member, body: member.body, className: declaration.name.text });
    else if (ts.isPropertyDeclaration(member) && member.initializer && (ts.isArrowFunction(member.initializer) || ts.isFunctionExpression(member.initializer))) result.set(name, { node: member, body: member.initializer.body, className: declaration.name.text });
    else if (ts.isPropertyDeclaration(member) && wanted.has(name)) {
      if (!member.initializer && member.type && ts.isFunctionTypeNode(member.type)) result.set(name, { node: member, body: undefined, className: declaration.name.text });
      else throw new Error(`Unresolved public session method binding ${name} in ${source.fileName}`);
    }
  }
  return result;
}
function factoryDeclaration(source, factoryName) {
  const declaration = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === factoryName);
  if (declaration?.body) return declaration;
  const variable = variables(source).get(factoryName), initializer = unwrap(variable?.initializer);
  if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) return initializer;
  throw new Error(`Missing concrete factory ${factoryName} in ${source.fileName}`);
}
function returnedClasses(source, factory) {
  const constructors = new Set();
  const inspectExpression = node => {
    node = unwrap(node);
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) constructors.add(node.expression.text);
    else if (ts.isConditionalExpression(node)) { inspectExpression(node.whenTrue); inspectExpression(node.whenFalse); }
    else throw new Error(`Unresolved factory return in ${source.fileName}; expected a local session constructor`);
  };
  const visit = node => {
    if (node !== factory && (ts.isFunctionLike(node) || ts.isClassLike(node))) return;
    if (ts.isReturnStatement(node)) {
      if (!node.expression) throw new Error(`Empty factory return in ${source.fileName}`);
      inspectExpression(node.expression);
    } else ts.forEachChild(node, visit);
  };
  if (ts.isBlock(factory.body)) visit(factory);
  else inspectExpression(factory.body);
  if (!constructors.size) throw new Error(`No session constructor returned by factory in ${source.fileName}`);
  return [...constructors];
}

function declaredClasses(source) {
  return new Map(source.statements.filter(ts.isClassDeclaration).filter(node => node.name).map(node => [node.name.text, node]));
}

// Follow only the named constructor actually returned by the registered factory.
function factoryConstructors(text, factoryName, file) {
  const source = parse(file, text);
  const factory = factoryDeclaration(source, factoryName);
  const classes = declaredClasses(source);
  const constructors = returnedClasses(source, factory).map(name => {
    if (classes.has(name)) return { name, path: file };
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      const binding = bindings.elements.find(node => !node.isTypeOnly && node.name.text === name);
      if (!binding || !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
      const module = statement.moduleSpecifier.text;
      if (!module.startsWith('./') && !module.startsWith('../')) break;
      const importedPath = path.posix.join(path.posix.dirname(file), module.endsWith('.ts') ? module : `${module}.ts`);
      return { name: binding.propertyName?.text ?? name, path: importedPath };
    }
    throw new Error(`Factory returns unresolved class ${name} in ${file}`);
  });
  return { source, factory, classes, constructors };
}

function inspectConstructors({ source, factory, classes, constructors }, factoryName, methodNames, importedModules) {
  return {
    path: source.fileName, sha256: sha256(source.text), factory: { exportName: factoryName, ...location(source, factory) },
    classes: constructors.map(({ name, path: classPath }) => {
      const imported = classPath !== source.fileName;
      const classSource = imported ? importedModules.get(classPath) : source;
      if (!classSource) throw new Error(`Missing imported class source ${classPath}`);
      const classMap = imported ? declaredClasses(classSource) : classes;
      const declaration = classMap.get(name);
      if (!declaration || (imported && (!declaration.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)
        || declaration.modifiers.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)))) {
        throw new Error(`Unresolved exported session class ${name} in ${classPath}`);
      }
      const methods = classMethods(classSource, declaration, classMap, new Set(methodNames));
      return {
        name, ...(imported ? { path: classPath, sha256: sha256(classSource.text) } : {}), ...location(classSource, declaration),
        methods: methodNames.map(method => {
          const value = methods.get(method);
          return value ? { name: method, ...classifyWriteBody(value.body, classSource), declaredIn: value.className, ...location(classSource, value.node) } : { name: method, status: 'absent' };
        }),
      };
    }),
  };
}

export function inspectFactorySource(text, factoryName, methodNames, file) {
  return inspectConstructors(factoryConstructors(text, factoryName, file), factoryName, methodNames, new Map());
}
async function listFiles(root, directory, suffix) {
  const entries = await readdir(path.join(root, directory), { withFileTypes: true }), files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const name = normalized(path.posix.join(directory, entry.name));
    if (entry.isDirectory()) files.push(...await listFiles(root, name, suffix));
    else if (entry.isFile() && name.endsWith(suffix)) files.push(name);
  }
  return files;
}
function testReferences(source, sourcePath) {
  const references = new Map();
  walk(source, node => {
    if (ts.isStringLiteralLike(node)) {
      const literal = node.text;
      const resolved = literal.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(source.fileName), literal)) : literal.replace(/^\//, '');
      if (resolved === sourcePath || resolved === sourcePath.replace(/\.ts$/, '') || literal === path.posix.basename(sourcePath)) references.set(`source:${node.pos}`, { kind: 'source-literal', ...location(source, node) });
    }
  });
  return [...references.values()].sort((a, b) => a.line - b.line || a.kind.localeCompare(b.kind));
}
export async function buildRuntimeSurface({ root = fileURLToPath(new URL('..', import.meta.url)) } = {}) {
  const inputs = new Map(), texts = new Map();
  const read = async file => {
    if (!texts.has(file)) {
      let value;
      try { value = await readFile(path.join(root, file), 'utf8'); } catch (error) { throw new Error(`Missing inventory source ${file}: ${error.message}`); }
      texts.set(file, value); inputs.set(file, { path: file, sha256: sha256(value) });
    }
    return texts.get(file);
  };
  const contract = parseMouseSessionContract(await read(CONTRACT));
  const registry = parseDriverRegistry(await read(REGISTRY));
  const methodNames = contract.methods.map(row => row.name);
  const testFiles = await listFiles(root, 'tests', '.test.mjs');
  const tests = await Promise.all(testFiles.map(async file => ({ path: file, source: parse(file, await read(file)), sha256: inputs.get(file).sha256 })));
  const sessionPaths = await listFiles(root, 'lib/protocols', '-session.ts');
  const registeredPaths = new Set(registry.drivers.map(row => row.factory.path));
  const reference = sourcePath => tests.flatMap(test => {
    const locations = testReferences(test.source, sourcePath);
    return locations.length ? [{ path: test.path, sha256: test.sha256, references: locations }] : [];
  });
  const importedModules = new Map();
  const drivers = [];
  for (const driver of registry.drivers) {
    const context = factoryConstructors(await read(driver.factory.path), driver.factory.exportName, driver.factory.path);
    for (const constructor of context.constructors) {
      if (constructor.path === driver.factory.path || importedModules.has(constructor.path)) continue;
      importedModules.set(constructor.path, parse(constructor.path, await read(constructor.path)));
      registeredPaths.add(constructor.path);
    }
    const implementation = inspectConstructors(context, driver.factory.exportName, methodNames, importedModules);
    // Matchers are also registered executable entrypoints; missing source is a hard error.
    const matcherSource = parse(driver.matcher.path, await read(driver.matcher.path));
    const matcher = factoryDeclaration(matcherSource, driver.matcher.exportName);
    drivers.push({ ...driver, matcher: { ...driver.matcher, sha256: sha256(texts.get(driver.matcher.path)), ...location(matcherSource, matcher) }, source: implementation, tests: reference(driver.factory.path) });
  }
  const unregisteredSessions = [];
  for (const file of sessionPaths.filter(file => !registeredPaths.has(file))) {
    const text = await read(file), source = parse(file, text);
    unregisteredSessions.push({ path: file, sha256: sha256(text), status: 'unregistered-source-only',
      declaredClasses: source.statements.filter(ts.isClassDeclaration).filter(node => node.name).map(node => ({ name: node.name.text, ...location(source, node), declaredContractMethods: node.members.filter(ts.isMethodDeclaration).filter(member => isPublicInstance(member) && methodNames.includes(nameOf(member.name))).map(member => ({ name: nameOf(member.name), ...classifyWriteBody(member.body, source), ...location(source, member) })) })),
      tests: reference(file),
    });
  }
  const methodCounts = contract.methods.map(({ name }) => ({ name, drivers: Object.fromEntries(['conditional-implementation', 'unconditional-rejection', 'declaration-only', 'absent'].map(status => [status, drivers.filter(driver => driver.source.classes.some(row => row.methods.some(method => method.name === name && method.status === status))).length])) }));
  return {
    schemaVersion: 1, kind: 'static-runtime-surface-inventory',
    interpretation: 'Conditional implementation means a public method has a source implementation path; it is not per-model coverage, runtime availability, protocol validation, hardware acceptance, or persistence proof. Unconditional rejection identifies only a direct throw or Promise.reject stub. Absent means absent from the returned session class and resolved local base classes. Test references identify explicit source-path literal mentions and do not establish that behavior is tested.',
    counts: { registeredDrivers: drivers.length, adapterIds: registry.drivers.reduce((count, row) => count + row.adapterIds.length, 0), contractWriteMethods: methodNames.length, unregisteredSessionSources: unregisteredSessions.length, scannedTestFiles: tests.length },
    contract, registry: { path: registry.path, sha256: registry.sha256 }, methodCounts, drivers, unregisteredSessions,
    registryTests: reference(REGISTRY),
    inputs: [...inputs.values()].sort((a, b) => a.path.localeCompare(b.path, 'en')),
  };
}
const link = (file, line) => `[${file}${line ? `:${line}` : ''}](${file}${line ? `#L${line}` : ''})`;
const codeList = names => names.length ? names.map(name => `\`${name}\``).join(', ') : '—';
export function runtimeSurfaceMarkdown(report) {
  const lines = ['# Runtime source surface', '', 'Generated by `node scripts/runtime-surface.mjs`. Check freshness with `node scripts/runtime-surface.mjs --check`.', '', report.interpretation, '',
    `${report.counts.registeredDrivers} registered drivers; ${report.counts.adapterIds} adapter IDs; ${report.counts.contractWriteMethods} public write methods in ${link(report.contract.path, report.contract.line)}; ${report.counts.unregisteredSessionSources} unregistered session sources.`, '',
    '## Public write-method inventory', '', 'Counts refer to registered driver factories, including all returned local session classes. A factory returning different classes can occur in multiple columns. Model/firmware restrictions and runtime capability publication still decide whether an operation is available.', '',
    '| Method | Conditional implementation paths | Direct rejection stubs | Declaration only | Absent |', '|---|---:|---:|---:|---:|'];
  for (const row of report.methodCounts) lines.push(`| \`${row.name}\` | ${row.drivers['conditional-implementation']} | ${row.drivers['unconditional-rejection']} | ${row.drivers['declaration-only']} | ${row.drivers.absent} |`);
  lines.push('', '## Registered factories', '', '| Driver / source | Adapter IDs | Conditional implementation methods | Direct rejection stubs |', '|---|---|---|---|');
  for (const driver of report.drivers) {
    const methods = driver.source.classes.flatMap(row => row.methods);
    const names = status => [...new Set(methods.filter(row => row.status === status).map(row => row.name))];
    lines.push(`| \`${driver.id}\` · ${link(driver.factory.path, driver.source.factory.line)} | ${codeList(driver.adapterIds)} | ${codeList(names('conditional-implementation'))} | ${codeList(names('unconditional-rejection'))} |`);
  }
  lines.push('', '## Direct rejection reasons', '', '| Driver | Method / source | Reason |', '|---|---|---|');
  for (const driver of report.drivers) for (const cls of driver.source.classes) for (const method of cls.methods.filter(row => row.status === 'unconditional-rejection')) lines.push(`| \`${driver.id}\` | \`${method.name}\` · ${link(cls.path ?? driver.factory.path, method.line)} | ${(method.reason ?? 'Direct unconditional rejection').replaceAll('|', '\\|').replaceAll('\n', ' ')} |`);
  lines.push('', '## Unregistered session sources', '', 'These files are not returned by the formal driver registry. Their declarations are research/source inventory only; registration, device scope, read/write safety and product readiness require separate review.', '', '| Source | Declared classes | Explicit source references in tests |', '|---|---|---|');
  for (const row of report.unregisteredSessions) lines.push(`| ${link(row.path)} | ${codeList(row.declaredClasses.map(cls => cls.name))} | ${row.tests.map(test => link(test.path, test.references[0].line)).join(', ') || '—'} |`);
  lines.push('', 'The JSON includes SHA-256 source hashes, one-based method/factory lines, each contract method (including absences), exact factory/matcher imports and test reference locations. Source analysis never imports or executes a session module. Generic `setSettingGroup` paths do not enumerate the settings or models they permit.', '');
  return lines.join('\n');
}
export async function runRuntimeSurface({ root = fileURLToPath(new URL('..', import.meta.url)), check = false } = {}) {
  const report = await buildRuntimeSurface({ root });
  const outputs = [[SURFACE_JSON, `${JSON.stringify(report, null, 2)}\n`], [SURFACE_MARKDOWN, runtimeSurfaceMarkdown(report)]];
  const stale = [];
  for (const [file, expected] of outputs) {
    if (check) {
      let current;
      try { current = await readFile(path.join(root, file), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (current !== expected) stale.push(file);
    } else {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), expected);
    }
  }
  if (stale.length) throw new Error(`Runtime surface inventory is stale: ${stale.join(', ')}. Run node scripts/runtime-surface.mjs.`);
  return report;
}
export async function runtimeSurfaceCli({ args = process.argv.slice(2), root, stdout = process.stdout, stderr = process.stderr } = {}) {
  if (args.some(arg => arg !== '--check')) { stderr.write('Usage: node scripts/runtime-surface.mjs [--check]\n'); return 1; }
  try {
    const report = await runRuntimeSurface({ root, check: args.includes('--check') });
    stdout.write(`Runtime source surface ${args.includes('--check') ? 'current' : 'generated'}: ${report.counts.registeredDrivers} drivers, ${report.counts.adapterIds} adapter IDs, ${report.counts.unregisteredSessionSources} unregistered session sources. No hardware claim.\n`);
    return 0;
  } catch (error) { stderr.write(`${error.message}\n`); return 1; }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await runtimeSurfaceCli();
