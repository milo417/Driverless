import ts from 'typescript';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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
export const SCAN_VERSION = 'decode-throw-scan-v1';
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

function parse(file, text) { return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS); }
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
      specifiers.push(statement.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && !statement.isTypeOnly) specifiers.push(statement.moduleSpecifier.text);
  }
  return specifiers;
}

/** Codec files reachable from the registry through value imports, sorted, repo-relative. */
export async function reachableCodecFiles(root = process.cwd(), registry = REGISTRY_PATH) {
  const start = path.resolve(root, registry); const seen = new Set([start]); const queue = [start]; const codecs = [];
  const exists = async file => { try { return (await readFile(file)).toString(); } catch { return null; } };
  while (queue.length) {
    const file = queue.shift(); const text = await exists(file);
    if (text === null) continue;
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
        if ((ts.isMethodDeclaration(member) || ts.isConstructorDeclaration(member)) && member.body) {
          const label = ts.isConstructorDeclaration(member) ? 'constructor' : member.name.getText(source);
          register(`${statement.name.text}.${label}`, member, member.body, true);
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

/** Same-file top-level functions referenced from `body`, excluding property names. */
function references(body, names) {
  const found = new Set();
  collect(body, node => ts.isIdentifier(node) && names.has(node.text) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)).forEach(node => found.add(node.text));
  return found;
}

/** The thrown constructor/callee and its first argument as message text. A computed
 * message (conditional, concatenation) is reduced to the string literals it contains,
 * joined by ' | ', so an unrelated reformat of the expression cannot move the baseline. */
function messageOf(expression, source) {
  if (ts.isNewExpression(expression) || ts.isCallExpression(expression)) {
    const argument = expression.arguments?.[0];
    const callee = expression.expression.getText(source);
    if (!argument) return {callee, message:''};
    if (ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument)) return {callee, message:argument.text};
    if (ts.isTemplateExpression(argument)) return {callee, message:argument.getText(source).slice(1, -1)};
    const literals = branchLiterals(argument, source);
    return {callee, message:literals.length ? literals.join(' | ') : argument.getText(source).replace(/\s+/g, ' ')};
  }
  return {callee:expression.getText(source), message:''};
}
/** String literals a message expression can evaluate to: conditional branches and
 * concatenation operands, never the literals inside its conditions. */
function branchLiterals(node, source) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) return [node.getText(source).slice(1, -1)];
  if (ts.isParenthesizedExpression(node)) return branchLiterals(node.expression, source);
  if (ts.isConditionalExpression(node)) return [...branchLiterals(node.whenTrue, source), ...branchLiterals(node.whenFalse, source)];
  if (ts.isBinaryExpression(node) && [ts.SyntaxKind.PlusToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(node.operatorToken.kind)) return [...branchLiterals(node.left, source), ...branchLiterals(node.right, source)];
  return [];
}

/**
 * A bare `throw x` is a rethrow only when x is the enclosing catch clause's own binding.
 * Critic finding 2: treating every identifier as a rethrow let `const err = new Error(
 * 'DPI is out of range.'); if (bad) throw err;` disappear from the scan entirely, and
 * that is one refactor away from the hidpp-extended degradable-marker pattern.
 */
function rethrowOf(statement, boundary) {
  const expression = statement.expression;
  if (!ts.isIdentifier(expression)) return null;
  const name = expression.text;
  for (let child = statement, parent = statement.parent; parent && child !== boundary; child = parent, parent = parent.parent) {
    if (ts.isCatchClause(parent) && parent.variableDeclaration && ts.isIdentifier(parent.variableDeclaration.name)
      && parent.variableDeclaration.name.text === name) return {rethrow:true};
  }
  // Not a catch binding: resolve the nearest initializer and classify that instead.
  for (let scope = statement.parent; scope && scope !== boundary.parent; scope = scope.parent) {
    for (const declaration of collect(scope, ts.isVariableDeclaration)) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name && declaration.initializer) {
        return {rethrow:false, expression:declaration.initializer};
      }
    }
  }
  return {rethrow:false, expression:null};
}

/** True when the throw sits in a try block whose catch clause never throws. */
function caughtLocally(node, boundary) {
  for (let child = node, parent = node.parent; parent && child !== boundary; child = parent, parent = parent.parent) {
    if (ts.isTryStatement(parent) && parent.tryBlock === child && parent.catchClause && !collect(parent.catchClause, ts.isThrowStatement).length) return true;
  }
  return false;
}

/**
 * Every throw reachable from an exported decode- or read-prefixed function of one file.
 * Same-file top-level helpers called from those functions are followed, encoders
 * included: a decoder that validates by calling the write encoder's range check (the
 * Glorious case in FIX_SPEC BLOCKED-02) is exactly what this guard exists to freeze.
 * A helper's throws carry the helper's own name; `via` lists the decoders reaching it.
 * Not followed: class methods, callees in other files, and dynamic dispatch.
 */
export function scanSource(text, file = 'codec.ts') {
  const source = parse(file, text); const functions = topLevelFunctions(source); const names = new Set(functions.keys());
  const roots = [...functions].filter(([, entry]) => entry.exportedAs.some(name => DECODER_NAME.test(name))).map(([name]) => name);
  const calls = new Map(); const callees = name => { if (!calls.has(name)) calls.set(name, references(functions.get(name).body, names)); return calls.get(name); };
  // via: helper name -> the exported decoders that reach it (roots map to an empty set).
  const via = new Map(roots.map(root => [root, new Set()]));
  for (const root of roots) {
    const seen = new Set([root]); const stack = [root];
    while (stack.length) for (const callee of callees(stack.pop())) {
      if (seen.has(callee)) continue;
      seen.add(callee); stack.push(callee);
      if (roots.includes(callee)) continue;
      if (!via.has(callee)) via.set(callee, new Set());
      via.get(callee).add(root);
    }
  }
  const lineOf = position => source.getLineAndCharacterOfPosition(position).line + 1;
  const restOfLine = position => { const end = text.indexOf('\n', position); return text.slice(position, end < 0 ? text.length : end); };
  // Critic finding 1: a helper's throw was keyed once by (file, helper, message), so a new
  // value check routed through an existing throwing helper moved nothing. darmoshark-codec
  // has 19 `integer(...)` call sites behind a single baseline entry, and Darmoshark is the
  // next codec in the queue. Every call site of a throwing helper is therefore its own
  // frozen entry, named by the caller and the call text.
  const callSitesOf = name => {
    const sites = [];
    for (const [caller, entry] of functions) {
      if (caller === name || !via.has(caller)) continue;
      for (const call of collect(entry.body, ts.isCallExpression)) {
        if (ts.isIdentifier(call.expression) && call.expression.text === name) {
          sites.push({caller, text:call.getText(source).replace(/\s+/g, ' ')});
        }
      }
    }
    return sites;
  };
  const throws = [];
  for (const [name, entry] of functions) {
    if (!via.has(name)) continue;
    const isHelper = via.get(name).size > 0;
    for (const statement of collect(entry.body, ts.isThrowStatement)) {
      const resolved = rethrowOf(statement, entry.node);
      const {callee, message} = messageOf(resolved && !resolved.rethrow && resolved.expression ? resolved.expression : statement.expression, source);
      const rethrow = resolved?.rethrow === true;
      const tail = restOfLine(statement.end);
      const classification = rethrow ? 'rethrow' : caughtLocally(statement, entry.node) ? 'caught' : VALUE_COMMENT.test(tail) ? 'value' : IDENTITY_COMMENT.test(tail) ? 'comment' : IDENTITY_MESSAGE.test(message) ? 'identity' : 'value';
      const base = {file, line:lineOf(statement.getStart(source)), callee, message, classification, via:[...via.get(name)].sort()};
      const sites = isHelper && classification === 'value' ? callSitesOf(name) : [];
      if (sites.length) for (const site of sites) throws.push({...base, function:`${site.caller} \u2192 ${site.text}`, helper:name});
      else throws.push({...base, function:name});
    }
  }
  return throws;
}

export async function scanDecodeThrows(root = process.cwd(), registry = REGISTRY_PATH) {
  const files = await reachableCodecFiles(root, registry); const throws = [];
  for (const file of files) throws.push(...scanSource(await readFile(path.resolve(root, file), 'utf8'), file));
  return {files, throws};
}

/** The frozen part of a scan: value throws only, so identity checks may come and go freely. */
export function buildBaseline({throws}) {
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
  const byFile = {};
  for (const entry of value) byFile[entry.file] = (byFile[entry.file] ?? 0) + 1;
  // Critic finding 9: not every frozen entry is "a value problem in a device reply". Some
  // validate the request object this build is about to send, and some are encoder throws a
  // write-reply decoder reaches. Both belong in the freeze — a new one is still a change —
  // but the headline number must not be read as a count of device-reply value checks.
  const requestShape = value.filter(entry => /(^|\u2192 )(specification|finalmouseCommand)/.test(entry.function)).length;
  const encoderViaDecoder = value.filter(entry => /\u2192 encode/i.test(entry.function) || /^encode/i.test(entry.function)).length;
  return {schemaVersion:3, scanVersion:SCAN_VERSION, registry:REGISTRY_PATH, allowlist:IDENTITY_MESSAGE.source, annotation:IDENTITY_COMMENT.source, counts:{files:Object.keys(byFile).length, value:value.length, requestShape, encoderViaDecoder, deviceReply:value.length - requestShape - encoderViaDecoder, caught:caught.length}, byFile, value, annotated, caught};
}

const key = entry => `${entry.file} ${entry.function} ${JSON.stringify(entry.message)}`;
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
  return {added:added.sort(), removed:removed.sort(), annotated:annotated.sort(), unannotated:unannotated.sort(),
    caughtAdded:caughtAdded.sort(), caughtRemoved:caughtRemoved.sort()};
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
    const {added, removed, annotated, unannotated, caughtAdded, caughtRemoved} = diffBaseline(baseline, current);
    const drifted = added.length || removed.length || annotated.length || unannotated.length || caughtAdded.length || caughtRemoved.length;
    if (!object(current) || drifted) {
      for (const entry of added) console.error(`+ ${entry}`);
      for (const entry of removed) console.error(`- ${entry}`);
      for (const entry of annotated) console.error(`+ annotated ${entry}`);
      for (const entry of unannotated) console.error(`- annotated ${entry}`);
      for (const entry of caughtAdded) console.error(`+ caught ${entry}`);
      for (const entry of caughtRemoved) console.error(`- caught ${entry}`);
      throw new Error(`Decode value-throw baseline is stale: ${out} (${added.length} new, ${removed.length} removed, ${annotated.length} newly annotated, ${unannotated.length} un-annotated, ${caughtAdded.length} newly caught, ${caughtRemoved.length} no longer caught). Regenerate deliberately with \`npm run decode:scan\` and review the diff.`);
    }
    if (await readFile(out, 'utf8') !== contents) {
      throw new Error(`Decode value-throw baseline has the same contents but different formatting or metadata: ${out}. Regenerate with \`npm run decode:scan\`; check line endings (this file must be LF).`);
    }
  } else { await mkdir(path.dirname(out), {recursive:true}); await writeFile(out, contents); }
  console.log(JSON.stringify({check, ...summarize(scan), value:baseline.counts.value}));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
