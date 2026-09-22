import ts from 'typescript';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { stableJson } from './research-core.mjs';

// Static guard for FIX_SPEC BLOCKED-02 step 3: every throw inside a decode- or read-prefixed
// function of a codec the registry can reach is classified, and the VALUE throws
// (out-of-range DPI, unknown enum code, unknown flag bit) are frozen in a baseline.
// A new value throw changes the baseline and fails `--check`; a removed one does
// too, so the baseline shrinks only through a deliberate regeneration that the PR
// diff shows. Identity and framing throws (echo, length, checksum, unknown device)
// are the correct behaviour and stay free to change.
// Throws inside a try whose catch only records an issue are frozen in a separate `caught`
// list (see buildBaseline): gwolves-codec's strict decoder rethrows exactly those messages.
export const SCAN_VERSION = 'decode-throw-scan-v2';
export const REGISTRY_PATH = 'lib/protocols/registry.ts';
export const BASELINE_PATH = 'tests/fixtures/decode-value-throws.baseline.json';
// Critic finding 4: the scan saw only `*-codec.ts`, so razer-current-dpi.ts — queue #3,
// 13 throws, named in this guard's own pending block — was never looked at. Read-path
// modules that are not named `-codec` are listed here explicitly rather than by widening
// the pattern to every protocol file, which would pull in sessions and candidate tables.
export const CODEC_FILE = /(?:-codec|-current-dpi)\.ts$/;
/**
 * A root is any exported function that is not an encoder. The old `^(decode|read)` prefix
 * rule missed whole read paths: ninjutso's inspectNinjutsoV2Configuration, corsair's
 * corsairReply/corsairIdentity/corsairStage, roccatProfile, roccatStatus, steelSeriesDpi
 * and the verifyAerox* trio are all reached from their sessions and all throw on values.
 * Encoders are still followed as callees when a decoder calls one — that is the Glorious
 * pattern this guard exists to freeze — they just do not start a scan of their own.
 */
export const DECODER_NAME = /^(?!encode)/;
// Identity/framing vocabulary. A message matching it names a reply that is not the
// one asked for, which is always fatal (DECODE_THROW_PROGRAM.md, question 1).
// Critic finding 10 added the last seven alternatives. Each names a framing or identity
// fact and nothing else: a fixed byte count, a reply that never arrived, a truncated or
// incomplete record, a capacity trailer, a constant version prefix, a malformed frame.
// `padding` is deliberately NOT here: razer's 'Unexpected Razer DPI table padding.' is
// STAGE-EXTRA-WORD, which the audit graded a degradable value.
export const IDENTITY_MESSAGE = /length|checksum|mismatch|echo|identity|unknown .* (sensor|device|model|connection|protocol)|reply|malformed|rejected the command|packet|record checksum|not .* bytes|did not return|unexpected .* command|must contain exactly|did not answer|truncated|incomplete|oversized|capacity trailer|version prefix|information frame/i;
// A throw whose line ends in `// identity` or `// framing` is allowed by annotation;
// `// value` forces the value class when the vocabulary above would let it through.
export const IDENTITY_COMMENT = /\/\/\s*(identity|framing)\b/;
export const VALUE_COMMENT = /\/\/\s*value\b/;
const object = value => value && typeof value === 'object' && !Array.isArray(value);

function parse(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (source.parseDiagnostics.length) throw new Error(`Cannot scan invalid TypeScript: ${file}`);
  return source;
}
const hasExport = node => !!ts.getModifiers?.(node)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
const functionLike = node => node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

function resolveImport(from, specifier) {
  if (!specifier.startsWith('.')) return null;
  const base = path.resolve(path.dirname(from), specifier);
  return [base + '.ts', base + '.tsx', path.join(base, 'index.ts')];
}

/** Module specifiers that make code (not only types) reachable from `file`. */
export function moduleImports(text, file = 'module.ts') {
  const source = parse(file, text); const specifiers = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      if (statement.importClause?.isTypeOnly) continue;
      const bindings = statement.importClause?.namedBindings;
      if (!statement.importClause?.name && bindings && ts.isNamedImports(bindings) && bindings.elements.length && bindings.elements.every(entry => entry.isTypeOnly)) continue;
      specifiers.push(statement.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && !statement.isTypeOnly) {
      if (statement.exportClause && ts.isNamedExports(statement.exportClause) && statement.exportClause.elements.length && statement.exportClause.elements.every(entry => entry.isTypeOnly)) continue;
      specifiers.push(statement.moduleSpecifier.text);
    }
  }
  return specifiers;
}

/** Codec files reachable from the registry through value imports, sorted, repo-relative. */
export async function reachableCodecFiles(root = process.cwd(), registry = REGISTRY_PATH) {
  const start = path.resolve(root, registry); const seen = new Set([start]); const queue = [start]; const codecs = [];
  const cache = new Map();
  const exists = async file => {
    if (cache.has(file)) return cache.get(file);
    try {const text = await readFile(file, 'utf8'); cache.set(file, text); return text;}
    catch (error) {if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; cache.set(file, null); return null;}
  };
  while (queue.length) {
    const file = queue.shift(); const text = await exists(file);
    if (text === null) {if (file === start) throw new Error(`Missing registry: ${registry}`); continue;}
    if (CODEC_FILE.test(file)) codecs.push(path.relative(root, file).split(path.sep).join('/'));
    for (const specifier of moduleImports(text, file)) {
      const candidates = resolveImport(file, specifier);
      if (!candidates) continue;
      for (const candidate of candidates) {
        if (seen.has(candidate)) break;
        if (await exists(candidate) === null) continue;
        seen.add(candidate); queue.push(candidate); break;
      }
    }
  }
  return codecs.sort((a, b) => a.localeCompare(b, 'en'));
}

/** Top-level functions by local name. `exportedAs` lists every public name, so
 * `export { helper as decodeX }` is scanned under the name the registry sees. */
function topLevelFunctions(source) {
  const functions = new Map(); const aliases = new Map();
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && !statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) if (!element.isTypeOnly) aliases.set((element.propertyName ?? element.name).text, [...(aliases.get((element.propertyName ?? element.name).text) ?? []), element.name.text]);
    }
  }
  for (const statement of source.statements) {
    const register = (name, node, body, exported) => functions.set(name, {node, body, exportedAs:[...(exported ? [name] : []), ...(aliases.get(name) ?? [])]});
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) register(statement.name.text, statement, statement.body, hasExport(statement));
    else if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && functionLike(declaration.initializer)) register(declaration.name.text, declaration, declaration.initializer.body, hasExport(statement));
    }
    // Critic finding 4: hidpp-extended's decodeExtendedRangeWords is private and reached
    // only through ExtendedDpiRangeDecoder.add, so five throws including 'Invalid extended
    // DPI bounds.' were invisible. A method of an exported class is registered under
    // `Class.method` and is a root unless its own name is an encoder's.
    else if (ts.isClassDeclaration(statement) && statement.name && hasExport(statement)) {
      for (const member of statement.members) {
        if ((ts.isMethodDeclaration(member) || ts.isConstructorDeclaration(member) || ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) && member.body) {
          const label = ts.isConstructorDeclaration(member) ? 'constructor' : member.name.getText(source);
          const suffix = ts.isGetAccessorDeclaration(member) ? '.get' : ts.isSetAccessorDeclaration(member) ? '.set' : '';
          register(`${statement.name.text}.${label}${suffix}`, member, member.body, !label.startsWith('encode'));
        } else if (ts.isPropertyDeclaration(member) && functionLike(member.initializer)) {
          const label = member.name.getText(source);
          register(`${statement.name.text}.${label}`, member, member.initializer.body, !label.startsWith('encode'));
        }
      }
    }
  }
  return functions;
}

function collect(node, predicate, out = []) {
  if (predicate(node)) out.push(node);
  ts.forEachChild(node, child => { collect(child, predicate, out); });
  return out;
}

const compact = (node, source) => ts.createPrinter({removeComments:true}).printNode(ts.EmitHint.Unspecified, node, source).replace(/\r\n/g, '\n').trim();
const unwrap = node => {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
  return node;
};
function syntaxKey(node) {
  const children = []; ts.forEachChild(node, child => {children.push(syntaxKey(child));});
  return [node.kind, ts.isIdentifier(node) || ts.isLiteralExpression(node) || ts.isTemplateLiteralToken(node) ? node.text : '', children];
}

/** Bind this file only; no dependency code is executed or loaded. */
function localBindings(source, functions) {
  const options = {noLib:true, noResolve:true, target:ts.ScriptTarget.Latest};
  const filename = path.resolve(source.fileName);
  const host = {getSourceFile:name => path.resolve(name) === filename ? source : undefined,
    getDefaultLibFileName:() => '', writeFile:() => {}, getCurrentDirectory:() => process.cwd(),
    getDirectories:() => [], fileExists:name => path.resolve(name) === filename,
    readFile:name => path.resolve(name) === filename ? source.text : undefined,
    getCanonicalFileName:name => name, useCaseSensitiveFileNames:() => true, getNewLine:() => '\n'};
  const checker = ts.createProgram([filename], options, host).getTypeChecker();
  const symbol = node => checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : node);
  const names = new Map();
  for (const [name, entry] of functions) if (entry.node.name) {
    const bound = symbol(entry.node.name);
    if (bound) names.set(bound, name);
  }
  const target = (node, seen = new Set()) => {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return target(node.expression, seen);
    const bound = symbol(node);
    if (!bound || seen.has(bound)) return undefined;
    if (names.has(bound)) return names.get(bound);
    seen.add(bound);
    const declaration = bound.valueDeclaration;
    return declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
      ? target(declaration.initializer, seen) : undefined;
  };
  const writes = new Map();
  for (const node of collect(source, ts.isBinaryExpression)) {
    if (node.operatorToken.kind < ts.SyntaxKind.FirstAssignment || node.operatorToken.kind > ts.SyntaxKind.LastAssignment) continue;
    let left = unwrap(node.left);
    while (ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left)) left = unwrap(left.expression);
    const bound = symbol(left);
    if (bound) writes.set(bound, [...(writes.get(bound) ?? []), node]);
  }
  return {symbol, target, writes, assigned:bound => writes.has(bound)};
}

function staticValue(node, bindings, seen = new Set()) {
  node = unwrap(node);
  if (ts.isIdentifier(node)) {
    const bound = bindings.symbol(node), declaration = bound?.valueDeclaration;
    if (!bound || seen.has(bound) || bindings.assigned(bound) || !declaration || !ts.isVariableDeclaration(declaration) || !(declaration.parent.flags & ts.NodeFlags.Const) || !declaration.initializer) return node;
    seen.add(bound); return staticValue(declaration.initializer, bindings, seen);
  }
  if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isPropertyAccessExpression(node.expression)
    && node.expression.name.text === 'freeze' && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'Object'
    && !bindings.symbol(node.expression.expression)?.valueDeclaration) return staticValue(node.arguments[0], bindings, seen);
  return node;
}

function selectedValues(node, bindings) {
  const object = staticValue(node.expression, bindings);
  const key = ts.isPropertyAccessExpression(node) ? node.name.text : staticValue(node.argumentExpression, bindings);
  const fixed = typeof key === 'string' ? key : ts.isStringLiteral(key) || ts.isNumericLiteral(key) ? key.text : undefined;
  if (ts.isArrayLiteralExpression(object)) {
    if (object.elements.some(item => ts.isSpreadElement(item) || ts.isOmittedExpression(item))) return null;
    return fixed === undefined ? [...object.elements] : object.elements[Number(fixed)] ? [object.elements[Number(fixed)]] : null;
  }
  if (!ts.isObjectLiteralExpression(object)) return null;
  const entries = new Map();
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name)) return null;
    entries.set(property.name.text, property.initializer);
  }
  return fixed === undefined ? [...entries.values()] : entries.has(fixed) ? [entries.get(fixed)] : null;
}

/** Freeze only unresolved message dependencies, never an unrelated file body. */
function messageContext(expression, bindings) {
  const pieces = new Set([JSON.stringify(syntaxKey(expression))]), seen = new Set();
  const visit = node => {
    for (const reference of collect(node, ts.isIdentifier)) {
      const bound = bindings.symbol(reference), declaration = bound?.valueDeclaration;
      if (!bound || !declaration || seen.has(bound)) continue;
      seen.add(bound);
      if (seen.size > 512) throw new Error('Computed message dependency limit exceeded.');
      const value = ts.isVariableDeclaration(declaration) ? declaration.initializer
        : ts.isFunctionDeclaration(declaration) || ts.isEnumDeclaration(declaration) ? declaration : undefined;
      if (value) {pieces.add(JSON.stringify(syntaxKey(value))); visit(value);}
      for (const write of bindings.writes.get(bound) ?? []) {pieces.add(JSON.stringify(syntaxKey(write))); visit(write.right);}
    }
  };
  visit(expression);
  return createHash('sha256').update([...pieces].sort().join('\n')).digest('hex');
}

/** Each conditional arm must independently justify the vocabulary allowlist. */
function messageBranches(node, source, bindings, seen = new Set()) {
  node = unwrap(node);
  if (seen.has(node)) return [{text:compact(node, source), identity:false, opaque:true}];
  seen = new Set([...seen, node]);
  const value = staticValue(node, bindings);
  if (value !== node) return messageBranches(value, source, bindings, seen);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [{text:node.text, identity:IDENTITY_MESSAGE.test(node.text), opaque:false}];
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const values = selectedValues(node, bindings);
    if (values?.length) return values.flatMap(value => messageBranches(value, source, bindings, seen));
  }
  if (ts.isConditionalExpression(node)) return [...messageBranches(node.whenTrue, source, bindings, seen), ...messageBranches(node.whenFalse, source, bindings, seen)];
  if (ts.isTemplateExpression(node)) {
    const fixed = node.head.text + node.templateSpans.map(span => span.literal.text).join('');
    return [{text:node.getText(source).slice(1, -1), identity:IDENTITY_MESSAGE.test(fixed), opaque:true}];
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if ([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(operator)) return [...messageBranches(node.left, source, bindings, seen), ...messageBranches(node.right, source, bindings, seen)];
    if (operator === ts.SyntaxKind.PlusToken) {
      const left = messageBranches(node.left, source, bindings, seen), right = messageBranches(node.right, source, bindings, seen);
      if (left.length * right.length <= 64 && [...left, ...right].every(part => !part.opaque)) return left.flatMap(a => right.map(b => {
        const text = a.text + b.text;
        return {text, identity:IDENTITY_MESSAGE.test(text), opaque:false};
      }));
    }
  }
  return [{text:compact(node, source), identity:false, opaque:true}];
}

function messageOf(expression, source, bindings) {
  if (ts.isNewExpression(expression) || ts.isCallExpression(expression)) {
    const argument = expression.arguments?.[0], callee = expression.expression.getText(source);
    const branches = argument ? messageBranches(argument, source, bindings) : [{text:'', identity:false, opaque:true}];
    return {callee, message:branches.map(part => part.text).join(' | '), identity:branches.every(part => part.identity), opaque:branches.some(part => part.opaque)};
  }
  return {callee:expression.getText(source), message:'', identity:false, opaque:true};
}

function rethrowOf(statement, boundary, bindings) {
  if (!ts.isIdentifier(statement.expression)) return null;
  const bound = bindings.symbol(statement.expression), declaration = bound?.valueDeclaration;
  if (!declaration || bindings.assigned(bound)) return {rethrow:false};
  if (ts.isCatchClause(declaration.parent)) {
    for (let parent = statement.parent; parent && parent !== boundary; parent = parent.parent) {
      if (parent === declaration.parent) return {rethrow:true};
      if (ts.isFunctionLike(parent)) break;
    }
  }
  return {rethrow:false, expression:ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined};
}

/** Lexical catch only. Unknown callback execution remains conservative. */
function caughtLocally(node, boundary) {
  for (let child = node, parent = node.parent; parent && child !== boundary; child = parent, parent = parent.parent) {
    if (ts.isFunctionLike(parent)) break;
    if (ts.isTryStatement(parent) && parent.tryBlock === child && parent.catchClause && !collect(parent.catchClause, ts.isThrowStatement).length) return true;
  }
  return false;
}

/** Same-file call graph; dynamic dispatch and imported callees are not resolved. */
export function analyzeSource(text, file = 'codec.ts') {
  const source = parse(path.resolve(file), text), functions = topLevelFunctions(source);
  const bindings = localBindings(source, functions);
  const roots = [...functions].filter(([, entry]) => entry.exportedAs.some(name => DECODER_NAME.test(name))).map(([name]) => name);
  const edges = [];
  for (const [caller, entry] of functions) {
    const direct = new Set();
    for (const call of collect(entry.body, ts.isCallExpression)) {
      const target = bindings.target(call.expression);
      if (target) {
        const declaration = functions.get(target).node;
        const callable = ts.isVariableDeclaration(declaration) || ts.isPropertyDeclaration(declaration) ? declaration.initializer : declaration;
        const async = ts.getModifiers(callable)?.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword);
        const caught = (!async || ts.isAwaitExpression(call.parent)) && caughtLocally(call, entry.node);
        edges.push({caller, target, node:call, text:compact(call, source), caught}); direct.add(call.expression);
      }
    }
    for (const node of collect(entry.body, ts.isIdentifier)) {
      if (direct.has(node) || ts.isPropertyAccessExpression(node.parent) && node.parent.name === node || node.parent.name === node) continue;
      const target = bindings.target(node);
      if (target) edges.push({caller, target, node, text:`reference ${node.text}`, caught:false});
    }
  }
  const outgoing = new Map([...functions.keys()].map(name => [name, edges.filter(edge => edge.caller === name)]));
  const reach = uncaughtOnly => {
    const result = new Map();
    for (const root of roots) {
      const seen = new Set(), stack = [root];
      while (stack.length) {
        const name = stack.pop(); if (seen.has(name)) continue; seen.add(name);
        if (!result.has(name)) result.set(name, new Set()); result.get(name).add(root);
        for (const edge of outgoing.get(name)) if (!uncaughtOnly || !edge.caught) stack.push(edge.target);
      }
    }
    return result;
  };
  const reached = reach(false), escaping = reach(true);
  const localThrows = new Map([...functions].map(([name, entry]) => [name, collect(entry.body, ts.isThrowStatement)]));
  const records = new Map();
  for (const [name, entry] of functions) records.set(name, localThrows.get(name).map(statement => {
    const resolved = rethrowOf(statement, entry.node, bindings);
    const expression = resolved?.expression ?? statement.expression;
    const message = messageOf(expression, source, bindings);
    const tail = (ts.getTrailingCommentRanges(text, statement.end) ?? []).filter(range =>
      range.kind === ts.SyntaxKind.SingleLineCommentTrivia && !text.slice(statement.end, range.pos).includes('\n')).map(range => text.slice(range.pos, range.end)).join(' ');
    const classification = resolved?.rethrow ? 'rethrow' : caughtLocally(statement, entry.node) ? 'caught' : VALUE_COMMENT.test(tail) ? 'value' : IDENTITY_COMMENT.test(tail) ? 'comment' : message.identity ? 'identity' : 'value';
    return {file, line:source.getLineAndCharacterOfPosition(statement.getStart(source)).line + 1,
      callee:message.callee, message:message.message, classification, sourceFunction:name,
      ...(message.opaque && !resolved?.rethrow ? {contextHash:messageContext(expression, bindings)} : {})};
  }));
  const throwing = new Set([...records].filter(([, entries]) => entries.some(entry => ['value', 'comment', 'caught'].includes(entry.classification))).map(([name]) => name));
  for (let changed = true; changed;) {
    changed = false;
    for (const edge of edges) if (throwing.has(edge.target) && !throwing.has(edge.caller)) {throwing.add(edge.caller); changed = true;}
  }
  const calls = edges.filter(edge => reached.has(edge.caller) && throwing.has(edge.target)).map(edge =>
    ({file, function:edge.caller, message:`${edge.caught ? 'caught ' : ''}${edge.target}: ${edge.text}`}));
  const throws = [];
  for (const [name] of functions) {
    if (!reached.has(name)) continue;
    for (const base of records.get(name)) {
      const {classification} = base;
      const sites = ['value', 'caught', 'comment'].includes(classification) ? edges.filter(edge => edge.target === name && reached.has(edge.caller)) : [];
      if (roots.includes(name) || !sites.length) throws.push({...base, function:name,
        via:[...reached.get(name)].filter(root => root !== name).sort(),
        readerRoots:classification === 'caught' ? [] : [...(escaping.get(name) ?? [])].sort()});
      for (const site of sites) throws.push({...base, function:`${site.caller} \u2192 ${site.text}`, helper:name,
        classification:site.caught && classification !== 'comment' ? 'caught' : classification,
        via:[...reached.get(site.caller)].sort(),
        readerRoots:site.caught || classification === 'caught' ? [] : [...(escaping.get(site.caller) ?? [])].sort()});
    }
  }
  return {throws, calls};
}

export function scanSource(text, file = 'codec.ts') {return analyzeSource(text, file).throws;}

export function readerValueThrows(scan, file, reader) {
  return scan.throws.filter(entry => entry.file === file && entry.classification === 'value' && entry.readerRoots.includes(reader));
}

export async function scanDecodeThrows(root = process.cwd(), registry = REGISTRY_PATH) {
  const files = await reachableCodecFiles(root, registry); const throws = [], calls = [];
  for (const file of files) {
    const scan = analyzeSource(await readFile(path.resolve(root, file), 'utf8'), file);
    throws.push(...scan.throws); calls.push(...scan.calls);
  }
  return {files, throws, calls};
}

/** The frozen part of a scan: value throws only, so identity checks may come and go freely. */
export function buildBaseline({throws, calls = []}) {
  const shape = ({file, function:name, message}) => ({file, function:name, message});
  const order = (a, b) => a.file.localeCompare(b.file, 'en') || a.function.localeCompare(b.function, 'en') || a.message.localeCompare(b.message, 'en');
  const value = throws.filter(entry => entry.classification === 'value').map(shape).sort(order);
  // Critic finding 6: `// identity` / `// framing` turned any value throw green with
  // nothing in the diff. Every annotation is frozen too, so adding one is reviewable.
  const annotated = throws.filter(entry => entry.classification === 'comment').map(shape).sort(order);
  // A throw inside a try whose catch only records an issue is classified `caught`, on the
  // reasoning that it never escapes. It does: gwolves-codec's decodeGWolvesProfile rethrows
  // `issues[0].reason`, which is whichever of these four messages the reader caught, and a
  // computed message records only its own source text. So the four value conditions behind
  // it were frozen nowhere and a fifth would have moved nothing. A caught value condition a
  // strict decoder can re-raise is a value throw in disguise; the caught set is frozen too.
  const caught = throws.filter(entry => entry.classification === 'caught').map(shape).sort(order);
  // Opaque messages freeze only their local dependency context.
  const opaque = throws.filter(entry => entry.contextHash).map(entry => ({...shape(entry), contextHash:entry.contextHash})).sort(order);
  const callSites = calls.map(shape).sort(order);
  const byFile = {};
  for (const entry of value) byFile[entry.file] = (byFile[entry.file] ?? 0) + 1;
  // Critic finding 9: not every frozen entry is "a value problem in a device reply". Some
  // validate the request object this build is about to send, and some are encoder throws a
  // write-reply decoder reaches. Both belong in the freeze — a new one is still a change —
  // but the headline number must not be read as a count of device-reply value checks.
  const requestShape = value.filter(entry => /(^|\u2192 )(specification|finalmouseCommand)/.test(entry.function)).length;
  const encoderViaDecoder = value.filter(entry => /\u2192 encode/i.test(entry.function) || /^encode/i.test(entry.function)).length;
  return {schemaVersion:4, scanVersion:SCAN_VERSION, registry:REGISTRY_PATH, allowlist:IDENTITY_MESSAGE.source, annotation:IDENTITY_COMMENT.source, counts:{files:Object.keys(byFile).length, value:value.length, requestShape, encoderViaDecoder, deviceReply:value.length - requestShape - encoderViaDecoder, caught:caught.length, opaque:opaque.length, callSites:callSites.length}, byFile, value, annotated, caught, opaque, callSites};
}

const key = entry => `${entry.file} ${entry.function} ${JSON.stringify(entry.message)}${entry.contextHash ? ` context:${entry.contextHash}` : ''}`;
/** Multiset difference so a second throw with an already-frozen message still shows up. */
export function diffBaseline(live, baseline) {
  const count = entries => { const map = new Map(); for (const entry of entries ?? []) map.set(key(entry), (map.get(key(entry)) ?? 0) + 1); return map; };
  const before = count(baseline?.value), after = count(live.value); const added = [], removed = [];
  for (const [entry, n] of after) for (let i = (before.get(entry) ?? 0); i < n; i++) added.push(entry);
  for (const [entry, n] of before) for (let i = (after.get(entry) ?? 0); i < n; i++) removed.push(entry);
  // Annotations are frozen the same way: a new `// identity` on a value throw is a change.
  const wasAnnotated = count(baseline?.annotated), isAnnotated = count(live.annotated);
  const annotated = [], unannotated = [];
  for (const [entry, n] of isAnnotated) for (let i = (wasAnnotated.get(entry) ?? 0); i < n; i++) annotated.push(entry);
  for (const [entry, n] of wasAnnotated) for (let i = (isAnnotated.get(entry) ?? 0); i < n; i++) unannotated.push(entry);
  // And so is the caught set, for the reason buildBaseline states.
  const wasCaught = count(baseline?.caught), isCaught = count(live.caught);
  const caughtAdded = [], caughtRemoved = [];
  for (const [entry, n] of isCaught) for (let i = (wasCaught.get(entry) ?? 0); i < n; i++) caughtAdded.push(entry);
  for (const [entry, n] of wasCaught) for (let i = (isCaught.get(entry) ?? 0); i < n; i++) caughtRemoved.push(entry);
  const extra = {};
  for (const field of ['opaque', 'callSites']) {
    const was = count(baseline?.[field]), now = count(live[field]);
    const added = [], removed = [];
    for (const [entry, n] of now) for (let i = (was.get(entry) ?? 0); i < n; i++) added.push(entry);
    for (const [entry, n] of was) for (let i = (now.get(entry) ?? 0); i < n; i++) removed.push(entry);
    extra[`${field}Added`] = added.sort(); extra[`${field}Removed`] = removed.sort();
  }
  return {added:added.sort(), removed:removed.sort(), annotated:annotated.sort(), unannotated:unannotated.sort(),
    caughtAdded:caughtAdded.sort(), caughtRemoved:caughtRemoved.sort(), ...extra};
}

export function summarize({files, throws}) {
  const counts = {files:files.length, functions:new Set(throws.map(entry => `${entry.file}#${entry.function}`)).size, throws:throws.length};
  for (const entry of throws) counts[entry.classification] = (counts[entry.classification] ?? 0) + 1;
  return counts;
}

async function main(args) {
  let check = false, list = false, out = BASELINE_PATH;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check') check = true;
    else if (args[i] === '--list') list = true;
    else if (args[i] === '--out' && args[i + 1]) out = args[++i];
    else throw new Error(`Unknown argument: ${args[i]}`);
  }
  const scan = await scanDecodeThrows(); const baseline = buildBaseline(scan); const contents = stableJson(baseline);
  if (list) for (const entry of scan.throws) console.log(`${entry.file}:${entry.line}\t${entry.function}${entry.via.length ? ` (via ${entry.via.join(', ')})` : ''}\t[${entry.classification}]\t${entry.callee}: ${entry.message}`);
  if (check) {
    let current = null;
    try { current = JSON.parse(await readFile(out, 'utf8')); } catch { /* a missing baseline is reported below */ }
    // Critic finding 7: comparing file text made a CRLF checkout or a missing trailing
    // newline fail with "0 new, 0 removed", which misdirects. The frozen lists are
    // compared structurally; formatting drift is reported as what it is.
    const delta = diffBaseline(baseline, current);
    const {added, removed, annotated, unannotated, caughtAdded, caughtRemoved} = delta;
    const drifted = Object.values(delta).some(entries => entries.length);
    if (!object(current) || drifted) {
      for (const entry of added) console.error(`+ ${entry}`);
      for (const entry of removed) console.error(`- ${entry}`);
      for (const entry of annotated) console.error(`+ annotated ${entry}`);
      for (const entry of unannotated) console.error(`- annotated ${entry}`);
      for (const entry of caughtAdded) console.error(`+ caught ${entry}`);
      for (const entry of caughtRemoved) console.error(`- caught ${entry}`);
      for (const kind of ['opaque', 'callSites']) {
        for (const entry of delta[`${kind}Added`]) console.error(`+ ${kind} ${entry}`);
        for (const entry of delta[`${kind}Removed`]) console.error(`- ${kind} ${entry}`);
      }
      throw new Error(`Decode value-throw baseline is stale: ${out} (${added.length} new, ${removed.length} removed, ${annotated.length} newly annotated, ${unannotated.length} un-annotated, ${caughtAdded.length} newly caught, ${caughtRemoved.length} no longer caught). Regenerate deliberately with \`npm run decode:scan\` and review the diff.`);
    }
    if (await readFile(out, 'utf8') !== contents) {
      throw new Error(`Decode value-throw baseline has the same contents but different formatting or metadata: ${out}. Regenerate with \`npm run decode:scan\`; check line endings (this file must be LF).`);
    }
  } else { await mkdir(path.dirname(out), {recursive:true}); await writeFile(out, contents); }
  console.log(JSON.stringify({check, ...summarize(scan), value:baseline.counts.value}));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
