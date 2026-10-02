#!/usr/bin/env node
/** Public catalog importer. Reads TypeScript syntax as data; never imports or runs upstream code. */
import { readFile, writeFile, mkdir, mkdtemp, rm, readdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const REPO = 'OpenMouse-Project/mouse-protocol';
const REPOSITORY = `https://github.com/${REPO}`;
const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const options = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i];
  if (!['--commit', '--source', '--out', '--fetched-at'].includes(key) || !process.argv[i + 1])
    throw new Error(`Unknown/missing argument: ${key}`);
  options[key.slice(2)] = process.argv[i + 1];
}
const sha256 = data => createHash('sha256').update(data).digest('hex');
async function fetchPublic(url, binary = false) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Driverless-public-catalog-importer', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(60000)
  });
  if (!res.ok) throw new Error(`Public source returned ${res.status}: ${url}`);
  return binary ? Buffer.from(await res.arrayBuffer()) : res.json();
}
let commit = options.commit;
let commitDate = null;
if (!commit) {
  const revision = await fetchPublic(`https://api.github.com/repos/${REPO}/commits/main`);
  commit = revision.sha;
  commitDate = revision.commit.committer.date;
}
if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('--commit must be a full lowercase Git SHA');
let temporary = null;
let sourceDir = options.source ? path.resolve(options.source) : null;
let archiveSha256 = null;
try {
  if (!sourceDir) {
    temporary = await mkdtemp(path.join(tmpdir(), 'mouselab-public-catalog-'));
    const archive = await fetchPublic(`https://codeload.github.com/${REPO}/tar.gz/${commit}`, true);
    archiveSha256 = sha256(archive);
    const archivePath = path.join(temporary, 'source.tar.gz');
    await writeFile(archivePath, archive);
    const names = execFileSync('tar', ['-tzf', archivePath], {
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024
    })
      .trim()
      .split('\n');
    const prefix = `mouse-protocol-${commit}/`;
    if (names.some(name => !name.startsWith(prefix) || name.split('/').includes('..')))
      throw new Error('Unexpected archive paths');
    execFileSync('tar', ['-xzf', archivePath, '-C', temporary]);
    sourceDir = path.join(temporary, `mouse-protocol-${commit}`);
  }

  const parsed = new Map();
  const usedFiles = new Set();
  const packageJson = JSON.parse(await readFile(path.join(sourceDir, 'package.json'), 'utf8'));
  function load(file) {
    file = path.posix.normalize(file);
    if (!file.startsWith('src/') || file.includes('..')) throw new Error(`Unexpected source ${file}`);
    if (parsed.has(file)) return parsed.get(file);
    const text = readFileSync(path.join(sourceDir, file), 'utf8');
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const declarations = new Map();
    const imports = new Map();
    const parsedFile = { file, text, ast, declarations, imports, exports: [], cache: new Map() };
    parsed.set(file, parsedFile);
    usedFiles.add(file);
    for (const statement of ast.statements) {
      if (ts.isExportDeclaration(statement) && statement.moduleSpecifier?.text?.startsWith('.'))
        parsedFile.exports.push(
          path.posix
            .normalize(path.posix.join(path.posix.dirname(file), statement.moduleSpecifier.text))
            .replace(/\.js$/, '.ts')
        );
      if (ts.isVariableStatement(statement))
        for (const node of statement.declarationList.declarations) {
          if (ts.isIdentifier(node.name) && node.initializer) declarations.set(node.name.text, node);
        }
      if (
        ts.isImportDeclaration(statement) &&
        statement.importClause?.namedBindings &&
        ts.isNamedImports(statement.importClause.namedBindings)
      ) {
        const specifier = statement.moduleSpecifier.text;
        let target;
        if (specifier.startsWith('.'))
          target = path.posix
            .normalize(path.posix.join(path.posix.dirname(file), specifier))
            .replace(/\.js$/, '.ts');
        else if (specifier.startsWith('@openmouse/protocol/')) {
          const exported = packageJson.exports[`./${specifier.slice('@openmouse/protocol/'.length)}`];
          const types = typeof exported === 'object' ? exported.types : exported;
          if (typeof types === 'string')
            target = types
              .replace(/^\.\/dist\//, 'src/')
              .replace(/\.d\.ts$/, '.ts')
              .replace(/\.js$/, '.ts');
        }
        if (target)
          for (const item of statement.importClause.namedBindings.elements)
            imports.set(item.name.text, { file: target, name: item.propertyName?.text ?? item.name.text });
      }
    }
    return parsedFile;
  }
  function declaration(file, name) {
    const mod = load(file);
    if (mod.cache.has(name)) return mod.cache.get(name);
    if (mod.imports.has(name)) {
      const imported = mod.imports.get(name);
      return declaration(imported.file, imported.name);
    }
    const node = mod.declarations.get(name);
    if (!node) {
      for (const target of mod.exports) {
        const other = load(target);
        if (other.declarations.has(name) || other.imports.has(name)) return declaration(target, name);
      }
      throw new Error(`Missing declaration ${file}:${name}`);
    }
    const value = literal(node.initializer, mod, {});
    mod.cache.set(name, value);
    return value;
  }
  function bind(binding, value, scope) {
    if (ts.isIdentifier(binding)) scope[binding.text] = value;
    else if (ts.isArrayBindingPattern(binding))
      binding.elements.forEach((part, i) => bind(part.name, value[i], scope));
    else throw new Error('Only literal map parameter bindings are accepted');
  }
  function literal(node, mod, scope) {
    if (
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isNonNullExpression(node)
    )
      return literal(node.expression, mod, scope);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text.replaceAll('_', ''));
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isIdentifier(node))
      return Object.hasOwn(scope, node.text) ? scope[node.text] : declaration(mod.file, node.text);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken)
      return -literal(node.operand, mod, scope);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken)
      return !literal(node.operand, mod, scope);
    if (ts.isTemplateExpression(node))
      return (
        node.head.text +
        node.templateSpans.map(s => String(literal(s.expression, mod, scope)) + s.literal.text).join('')
      );
    if (ts.isArrayLiteralExpression(node))
      return node.elements.flatMap(element =>
        ts.isSpreadElement(element)
          ? [...literal(element.expression, mod, scope)]
          : [literal(element, mod, scope)]
      );
    if (ts.isObjectLiteralExpression(node)) {
      const value = Object.create(null);
      for (const member of node.properties) {
        if (ts.isSpreadAssignment(member)) Object.assign(value, literal(member.expression, mod, scope));
        else if (ts.isPropertyAssignment(member))
          value[
            ts.isComputedPropertyName(member.name)
              ? literal(member.name.expression, mod, scope)
              : member.name.text
          ] = literal(member.initializer, mod, scope);
        else if (ts.isShorthandPropertyAssignment(member))
          value[member.name.text] = literal(member.name, mod, scope);
        else throw new Error(`Non-data object member: ${mod.file}`);
      }
      return value;
    }
    if (ts.isPropertyAccessExpression(node)) {
      const obj = literal(node.expression, mod, scope);
      if (obj === null || obj === undefined) {
        if (node.questionDotToken) return undefined;
        throw new Error('Unexpected null literal receiver');
      }
      return Object.hasOwn(obj, node.name.text) ? obj[node.name.text] : undefined;
    }
    if (ts.isElementAccessExpression(node))
      return literal(node.expression, mod, scope)[literal(node.argumentExpression, mod, scope)];
    if (ts.isNewExpression(node) && ['Map', 'Set'].includes(node.expression.getText(mod.ast))) {
      const items = literal(node.arguments[0], mod, scope);
      return node.expression.getText(mod.ast) === 'Map' ? new Map(items) : new Set(items);
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const receiver = literal(node.expression.expression, mod, scope);
      const method = node.expression.name.text;
      if (
        ['keys', 'values', 'entries'].includes(method) &&
        (receiver instanceof Map || receiver instanceof Set) &&
        node.arguments.length === 0
      )
        return [...receiver[method]()];
      if (
        ['has', 'get'].includes(method) &&
        (receiver instanceof Map || (receiver instanceof Set && method === 'has')) &&
        node.arguments.length === 1
      )
        return receiver[method](literal(node.arguments[0], mod, scope));
      if (
        ['map', 'flatMap', 'filter'].includes(method) &&
        Array.isArray(receiver) &&
        node.arguments.length === 1 &&
        ts.isArrowFunction(node.arguments[0])
      ) {
        const fn = node.arguments[0];
        if (ts.isBlock(fn.body)) throw new Error('Statement callbacks are not accepted');
        const results = receiver.map((value, index) => {
          const local = { ...scope };
          fn.parameters.forEach((param, i) => bind(param.name, i === 0 ? value : index, local));
          return literal(fn.body, mod, local);
        });
        return method === 'flatMap'
          ? results.flat()
          : method === 'filter'
            ? receiver.filter((_, index) => results[index])
            : results;
      }
    }
    throw new Error(`Unsupported non-data syntax in ${mod.file}: ${node.getText(mod.ast).slice(0, 120)}`);
  }

  const records = [];
  const catalogs = [];
  const docs = [
    'README.md',
    'CONTRIBUTING.md',
    'docs/atk-testing.md',
    'docs/finalmouse-testing.md',
    'docs/lamzu-inca-testing.md',
    'docs/logitech-testing.md',
    'docs/moddo-testing.md',
    'docs/orbital-testing.md',
    'docs/razer-testing.md',
    'docs/steelseries-testing.md'
  ];
  const docFor = {
    atk: 'atk',
    bitmouse: 'atk',
    finalmouse: 'finalmouse',
    'lamzu-inca': 'lamzu-inca',
    logitech: 'logitech',
    moddo: 'moddo',
    orbital: 'orbital',
    razer: 'razer',
    steelseries: 'steelseries'
  };
  const sourceUrl = (file, line) => `${REPOSITORY}/blob/${commit}/${file}${line ? `#L${line}` : ''}`;
  const hex = n => Number(n).toString(16).padStart(4, '0');
  function push(file, symbol, key, value, brand, protocol, vendorIds, config = {}) {
    const mod = load(file);
    const node = mod.declarations.get(symbol);
    const line = node ? mod.ast.getLineAndCharacterOfPosition(node.getStart(mod.ast)).line + 1 : undefined;
    const raw = typeof value === 'string' ? { model: value } : value;
    const model = raw.model ?? raw.name ?? config.model;
    if (!model) throw new Error(`Unnamed record: ${file}:${symbol}:${key}`);
    const {
      model: ignoredModel,
      name: ignoredName,
      brand: ignoredBrand,
      verified: ignoredVerified,
      ...capabilities
    } = raw;
    void ignoredModel;
    void ignoredName;
    void ignoredBrand;
    void ignoredVerified;
    const upstreamVerifiedField = typeof raw.verified === 'boolean' ? raw.verified : null;
    let upstreamVerified = upstreamVerifiedField;
    let verificationBasis = upstreamVerifiedField === null ? 'not-stated' : 'catalog-field';
    const effectiveBrand = raw.brand ?? brand;
    const effectiveProtocol = [protocol, raw.protocol ?? raw.family ?? raw.generation ?? raw.configFamily]
      .filter(Boolean)
      .join('/');
    let identifiers;
    if (config.cid || config.noUsb) identifiers = [];
    else if (config.composite) {
      const [vendorId, productId] = String(key).split(':').map(Number);
      identifiers = [{ vendorId, productId }];
    } else
      identifiers = vendorIds.map(vendorId => ({
        vendorId,
        productId: Number(raw.productId ?? raw.pid ?? key)
      }));
    const evidence = [{ kind: 'upstream-catalog', url: sourceUrl(file, line) }];
    const docName = docFor[protocol];
    if (docName)
      evidence.push({ kind: 'upstream-testing-document', url: sourceUrl(`docs/${docName}-testing.md`) });
    if (protocol === 'lamzu-inca') {
      // Explicitly scoped statements in the catalog comment, rather than inferred family-wide support.
      upstreamVerified = [0x0009, 0x0010].includes(Number(key));
      verificationBasis = 'catalog-comment';
      evidence.push({ kind: 'upstream-verification-comment', url: sourceUrl(file, 51) });
    }
    if (protocol === 'bitmouse') {
      upstreamVerified = true;
      verificationBasis = 'catalog-comment';
      evidence.push({ kind: 'upstream-verification-comment', url: sourceUrl(file, 386) });
    }
    const stableKey = `${file}:${symbol}:${key}`;
    records.push({
      id: `openmouse-${sha256(stableKey).slice(0, 20)}`,
      brand: effectiveBrand,
      model,
      protocol: effectiveProtocol,
      identifiers: identifiers.map(id => ({
        ...id,
        vendorIdHex: `0x${hex(id.vendorId)}`,
        productIdHex: `0x${hex(id.productId)}`
      })),
      identityKind: config.cid ? 'protocol-identity' : (config.kind ?? 'usb-product'),
      ...(config.cid ? { protocolIdentity: { [config.cid]: key } } : {}),
      ...(config.candidates ? { identifierRelationship: 'upstream-matcher-candidates' } : {}),
      sourceUrl: sourceUrl(file, line),
      source: { path: file, symbol, key: String(key), line },
      upstreamStatus:
        upstreamVerified === true ? 'verified' : upstreamVerified === false ? 'unverified' : 'not-stated',
      upstreamVerified,
      upstreamVerifiedField,
      verificationBasis,
      mouseLabStatus: 'catalog-only',
      capabilities,
      evidence,
      ...(config.note ? { note: config.note } : {})
    });
  }
  function catalog(file, symbol, brand, protocol, vids, config = {}) {
    const result = declaration(file, symbol);
    const entries =
      result instanceof Map
        ? [...result]
        : Array.isArray(result)
          ? config.tuples
            ? result
            : result.map((item, index) => [item.productId ?? index, item])
          : Object.entries(result);
    entries.forEach(([key, value]) => push(file, symbol, key, value, brand, protocol, vids, config));
    catalogs.push({ path: file, symbol, entries: entries.length });
  }
  catalog('src/razer/devices.ts', 'PRODUCT_DEFINITIONS', 'Razer', 'razer', [0x1532], {
    tuples: true,
    note: 'Extracted declarative definitions only; transactionIdFor() is deliberately not executed. Capabilities are upstream claims.'
  });
  catalog('src/steelseries/devices.ts', 'STEELSERIES_PRODUCTS', 'SteelSeries', 'steelseries', [0x1038]);
  catalog('src/lamzu/index.ts', 'LAMZU_PRODUCTS', 'Lamzu', 'lamzu', [0x373e]);
  catalog('src/lamzu/index.ts', 'LAMZU_INCA_PRODUCTS', 'Lamzu', 'lamzu-inca', [0x37b0]);
  catalog('src/ninjutso/index.ts', 'NINJUTSO_DEVICES', 'Ninjutso', 'ninjutso', [], { composite: true });
  catalog('src/orbital/index.ts', 'ORBITAL_DEVICES', 'Orbital', 'orbital', [0x1915]);
  catalog('src/zaunkoenig/index.ts', 'ZAUNKOENIG_DEVICES', 'Zaunkoenig', 'zaunkoenig', [0x0483]);
  catalog('src/bitmouse/index.ts', 'BITMOUSE_PRODUCTS', 'ATK', 'bitmouse', [0x373b]);
  catalog('src/drivers/atk/products.ts', 'ATK_PRODUCTS', 'ATK', 'atk', [], {
    cid: 'cidMid',
    note: 'CID/MID identities are not USB PIDs. They require a protocol identity read; no VID/PID-only match is asserted.'
  });
  catalog('src/drivers/gwolves/products.ts', 'GWOLVES_PRODUCTS', 'G-Wolves', 'gwolves', [0x33e4]);
  if (existsSync(path.join(sourceDir, 'src/gearhub/index.ts'))) {
    // GearHub USB PIDs select the transport, not the commercial mouse. Keep
    // GET_USB_VERSION device IDs separate, including unknown future siblings.
    const file = 'src/gearhub/index.ts';
    for (const [pid, transport] of declaration(file, 'GEARHUB_PRODUCTS')) {
      push(
        file,
        'GEARHUB_PRODUCTS',
        pid,
        { ...transport, model: `GearHub-V5 shared ${transport.transport} transport` },
        'GearHub',
        'gearhub-v5',
        [0x3151],
        {
          kind: 'vendor-declared-transport',
          note: 'Shared ODM USB identity; query GET_USB_VERSION deviceId before assigning a model. Fantech shares this VID but uses a different exchange; never merge by VID alone.'
        }
      );
    }
    catalog(file, 'GEARHUB_DEVICE_PROFILES', 'GearHub', 'gearhub-v5', [], {
      cid: 'deviceId',
      note: 'GET_USB_VERSION deviceId is a reply identity, not a USB PID. Unknown IDs must remain unknown; the upstream M5 Pro fallback is not identity evidence.'
    });
  } else {
    catalog('src/drivers/lingbao/hid.ts', 'LINGBAO_PRODUCTS', 'Lingbao', 'lingbao', [0x3151]);
  }
  if (existsSync(path.join(sourceDir, 'src/corsair/index.ts'))) {
    catalog('src/corsair/index.ts', 'CORSAIR_PRODUCTS', 'Corsair', 'corsair/nxp', [0x1b1c]);
  }
  if (existsSync(path.join(sourceDir, 'src/microsoft/index.ts'))) {
    for (const pid of declaration('src/microsoft/index.ts', 'MICROSOFT_PRODUCTS')) {
      push(
        'src/microsoft/index.ts',
        'MICROSOFT_PRODUCTS',
        pid,
        {
          model:
            pid === 0x082a
              ? 'Pro Intellimouse'
              : pid === 0x0823
                ? 'Classic Intellimouse'
                : `Intellimouse USB ${hex(pid)}`
        },
        'Microsoft',
        'microsoft',
        [0x045e],
        {
          note: 'Model labels match the product-set comments. Classic polling is fixed at 1000 Hz; a shared method name does not imply a writable capability.'
        }
      );
    }
  }
  catalog('src/fantech/index.ts', 'FANTECH_PRODUCTS', 'Fantech', 'fantech', [0x3151]);
  catalog('src/keychron/index.ts', 'KEYCHRON_NAPE_PRODUCTS', 'Keychron', 'keychron/nape', [0x3434]);
  catalog('src/ksnake/index.ts', 'KSNAKE_PRODUCTS', 'K-snake', 'ksnake', [0xa8a4, 0xa8a5]);
  catalog('src/mchose/index.ts', 'MCHOSE_PRODUCTS', 'MCHOSE', 'mchose', [], {
    cid: 'mouseProductId',
    note: 'The model-specific productId is returned inside the battery protocol reply. It is not the host-facing USB PID; the shared link identifiers are exported separately.'
  });
  catalog('src/wooting/index.ts', 'WOOTING_PRODUCTS', 'Wooting', 'wooting', [0x31e3], { kind: 'keyboard' });
  catalog('src/endgame-gear/op1.ts', 'EGG_DEVICE_PROFILES', 'Endgame Gear', 'endgame-gear/op1', [0x3367], {
    note: 'Some dongle PIDs are shared by OP1w/XM2w; product name and HID collection probing remain necessary.'
  });
  catalog('src/teevolution/index.ts', 'TEEVOLUTION_DEVICE_PROFILES', 'Teevolution', 'teevolution', [], {
    cid: 'cid'
  });
  catalog('src/drivers/vendors.ts', 'GLORIOUS_PRODUCTS', 'Glorious', 'glorious', [0x093a]);
  catalog(
    'src/drivers/vendors.ts',
    'GLORIOUS_CLASSIC_PRODUCTS',
    'Glorious',
    'glorious-classic',
    [0x258a, 0x22d4, 0x320f, 0x3794],
    {
      candidates: true,
      note: 'Upstream checks these four vendor IDs plus the PID catalog. Candidate combinations are matching rules, not 100 independently observed devices. Source documents unresolved Model O/Model D naming discrepancy for PID 0x2011.'
    }
  );
  catalog('src/drivers/vendors.ts', 'WLMOUSE_PRODUCTS', 'WLMouse', 'wlmouse', [0x36a7]);
  catalog('src/drivers/attackshark/hid.ts', 'X11_FAMILY_NAMES', 'Attack Shark', 'attackshark', [0x1d57]);
  catalog('src/drivers/pulsar/pulsar-xs1-hid.ts', 'XS1_PRODUCT_NAMES', 'Pulsar', 'pulsar/xs1', [0x3710]);

  // Small drivers keep identities outside a formal named catalog. Values are parsed from their constants.
  for (const [file, symbol, brand, protocol, vendorId, model] of [
    ['src/drivers/razer/cobra-hid.ts', 'COBRA_PRODUCT_ID', 'Razer', 'razer/cobra', 0x1532, 'Cobra'],
    ['src/drivers/razer/viper-hid.ts', 'VIPER_PRODUCT_ID', 'Razer', 'razer/viper', 0x1532, 'Viper'],
    [
      'src/drivers/razer/viper-mini-hid.ts',
      'VIPER_MINI_PRODUCT_ID',
      'Razer',
      'razer/viper-mini',
      0x1532,
      'Viper Mini'
    ],
    ['src/drivers/vgn/hid.ts', 'VGN_RECEIVER_PID', 'VGN', 'vgn', 0x3554, 'Dragonfly F2 Master+ receiver'],
    ['src/drivers/vgn/hid.ts', 'VGN_WIRED_PID', 'VGN', 'vgn', 0x3554, 'Dragonfly F2 Master+'],
    [
      'src/drivers/finalmouse/hid.ts',
      'FINALMOUSE_ULX_DONGLE_PRODUCT_ID',
      'Finalmouse',
      'finalmouse',
      0x361d,
      'ULX receiver'
    ],
    ['src/keychron/index.ts', 'KEYCHRON_M6_PRODUCT_ID', 'Keychron', 'keychron/m6', 0x3434, 'M6'],
    [
      'src/keychron/index.ts',
      'KEYCHRON_M6_RECEIVER_PRODUCT_ID',
      'Keychron',
      'keychron/m6',
      0x3434,
      'M6 receiver'
    ],
    ['src/mchose/dock.ts', 'MCHOSE_DOCK_PRODUCT_ID', 'MCHOSE', 'mchose/dock', 0x3837, 'RGB charging dock'],
    ['src/pulsar/index.ts', 'PULSAR_PRO_PRODUCT_ID', 'Pulsar', 'pulsar/pro', 0x3710, 'Pro protocol receiver']
  ])
    push(file, symbol, declaration(file, symbol), { model }, brand, protocol, [vendorId], {
      kind: /receiver|dock/.test(model) ? 'receiver-or-accessory' : 'usb-product'
    });
  catalog('src/razer/v4.ts', 'RAZER_V4_PRODUCTS', 'Razer', 'razer-v4', [0x1532], { model: 'Viper V4 Pro' });

  for (const [symbol, model] of [
    ['OP1WE_CABLE_PIDS', 'OP1we (wired)'],
    ['OP1WE_RECEIVER_PIDS', 'OP1we receiver'],
    ['XM2WE_RECEIVER_PIDS', 'XM2we receiver']
  ]) {
    const file = 'src/drivers/endgame/egg-we-hid.ts';
    for (const pid of declaration(file, symbol))
      push(file, symbol, pid, { model }, 'Endgame Gear', 'endgame-gear/we', [0x3367], {
        note: 'HID reports must distinguish this WE protocol from newer 4K dongles that reuse a PID.'
      });
  }
  for (const [link, pid] of Object.entries(declaration('src/mchose/index.ts', 'MCHOSE_LINK_PRODUCT_IDS')))
    push(
      'src/mchose/index.ts',
      'MCHOSE_LINK_PRODUCT_IDS',
      pid,
      { model: `A7 V2 shared ${link} link` },
      'MCHOSE',
      'mchose',
      [0x3837],
      {
        kind: 'receiver-or-accessory',
        note: 'Shared host-facing link; the paired mouse model must be identified separately.'
      }
    );
  const wallhack = 'src/wallhack/index.ts';
  for (const pid of declaration(wallhack, 'WALLHACK_MOUSE_PRODUCT_IDS'))
    push(
      wallhack,
      'WALLHACK_MOUSE_PRODUCT_IDS',
      pid,
      { model: 'M-001' },
      'WALLHACK',
      'wallhack/mouse',
      [0x3879],
      {
        kind: pid === 0x0807 ? 'upstream-demo' : 'usb-product',
        note: pid === 0x0807 ? 'Upstream in-app demo PID, not evidence of a physical USB product.' : undefined
      }
    );
  for (const pid of declaration(wallhack, 'WALLHACK_KEYBOARD_PRODUCT_IDS'))
    push(
      wallhack,
      'WALLHACK_KEYBOARD_PRODUCT_IDS',
      pid,
      { model: 'K-001' },
      'WALLHACK',
      'wallhack/keyboard',
      [0x3879, 0x1caa],
      { kind: 'keyboard' }
    );
  push(
    'src/drivers/vendors.ts',
    'MODDO_HID_FILTERS',
    'vendor-interface',
    { model: 'moddoMOUSE' },
    'moddoMOUSE',
    'moddo',
    [],
    {
      kind: 'interface-family',
      noUsb: true,
      note: 'Upstream matches VID 0x2fe3 and a vendor configuration collection, not one exact PID. Consult discovery filters; this row is a protocol family.'
    }
  );

  // Documented Logitech USB identities. Do not invent a product name for generic shared receivers.
  const logitechFile = 'src/logitech/index.ts';
  const logitechText = load(logitechFile).text;
  const logitechNames = new Map(
    [...logitechText.matchAll(/\* - (0x[0-9a-f]+) — ([^\n]+)/gi)].map(m => [Number(m[1]), m[2].trim()])
  );
  for (const symbol of ['LOGITECH_DIRECT_PRODUCT_IDS', 'LOGITECH_BOLT_PRODUCT_IDS'])
    for (const pid of declaration(logitechFile, symbol)) {
      push(
        logitechFile,
        symbol,
        pid,
        { model: logitechNames.get(pid) ?? `HID++ USB ${hex(pid)}` },
        'Logitech',
        'logitech/hidpp',
        [0x046d],
        {
          note: 'Name is from the upstream PID comment; HID++ queries still determine actual identity and features.'
        }
      );
    }
  for (const pid of declaration('src/drivers/vendors.ts', 'LOGITECH_RECEIVER_PRODUCT_IDS')) {
    if (records.some(r => r.brand === 'Logitech' && r.identifiers.some(i => i.productId === pid))) continue;
    push(
      'src/drivers/vendors.ts',
      'LOGITECH_RECEIVER_PRODUCT_IDS',
      pid,
      { model: pid === 0xc0a8 ? 'PRO X 2 Superstrike USB interface' : `LIGHTSPEED receiver ${hex(pid)}` },
      'Logitech',
      'logitech/hidpp',
      [0x046d],
      { kind: 'receiver-or-accessory', note: 'Shared receiver identity does not identify its paired mouse.' }
    );
  }

  // Preserve public discovery rules separately: a broad VID filter is never promoted into a tested model.
  load('src/razer/devices.ts').cache.set(
    'RAZER_PRODUCTS',
    new Map(declaration('src/razer/devices.ts', 'PRODUCT_DEFINITIONS'))
  );
  const filters = declaration('src/drivers/vendors.ts', 'SUPPORTED_HID_FILTERS');
  const registry = load('src/drivers/registry.ts');
  const registryDecl = registry.declarations.get('DEVICE_DRIVERS');
  const driverRegistry = registryDecl.initializer.elements.map((node, index) => {
    const brandNode = node.properties.find(p => p.name?.getText(registry.ast) === 'brand');
    const supportNode = node.properties.find(p => p.name?.getText(registry.ast) === 'supports');
    return {
      order: index,
      brand: brandNode.initializer.text,
      matcherExpression: supportNode.initializer.getText(registry.ast),
      sourceUrl: sourceUrl(
        registry.file,
        registry.ast.getLineAndCharacterOfPosition(node.getStart(registry.ast)).line + 1
      )
    };
  });
  records.sort(
    (a, b) =>
      a.brand.localeCompare(b.brand, 'en') ||
      a.model.localeCompare(b.model, 'en') ||
      a.id.localeCompare(b.id, 'en')
  );
  if (new Set(records.map(r => r.id)).size !== records.length) throw new Error('Duplicate record identity');
  for (const record of records)
    for (const id of record.identifiers)
      for (const key of ['vendorId', 'productId'])
        if (!Number.isInteger(id[key]) || id[key] < 0 || id[key] > 65535)
          throw new Error(`Invalid USB ID ${record.id}`);
  const topLevel = await readdir(sourceDir);
  const licenseFiles = topLevel.filter(name => /^(licen[cs]e|copying|notice)(\.|$)/i.test(name));
  const license = {
    status: licenseFiles.length || packageJson.license ? 'declaration-found-review-required' : 'not-declared',
    packageLicense: packageJson.license ?? null,
    files: licenseFiles,
    reviewedCommit: commit,
    note: 'Independent protocol repository license was not inherited from the OpenMouse application. This catalog stores public identifiers and provenance for local/private research; upstream driver implementation is not bundled.'
  };
  const counts = {
    records: records.length,
    distinctBrandNames: new Set(records.map(r => r.brand)).size,
    distinctModelLabels: new Set(records.map(r => `${r.brand}:${r.model}`)).size,
    usbIdentifierOccurrences: records.reduce((n, r) => n + r.identifiers.length, 0),
    protocolIdentityRecords: records.filter(r => r.identityKind === 'protocol-identity').length,
    keyboardRecords: records.filter(r => r.identityKind === 'keyboard').length,
    upstreamVerified: records.filter(r => r.upstreamVerified === true).length,
    upstreamUnverified: records.filter(r => r.upstreamVerified === false).length,
    upstreamVerificationNotStated: records.filter(r => r.upstreamVerified === null).length,
    driverRegistryEntries: driverRegistry.length,
    discoveryFilters: filters.length
  };
  const outDir = path.resolve(options.out ?? path.join(PROJECT, 'data/upstream'));
  await mkdir(outDir, { recursive: true });
  const fetchedAt = options['fetched-at'] ?? new Date().toISOString();
  const result = {
    schemaVersion: 1,
    id: 'openmouse-mouse-protocol',
    repository: REPOSITORY,
    commit,
    commitDate,
    fetchedAt,
    license,
    counts,
    records
  };
  const discovery = {
    schemaVersion: 1,
    sourceId: result.id,
    repository: REPOSITORY,
    commit,
    fetchedAt,
    note: 'Discovery rules only. Broad filters, shared receiver PIDs and registry entries are not an exact supported-model list; never automatically authorize writes.',
    filters,
    driverRegistry
  };
  const sourceFiles = [...new Set([...usedFiles, ...docs, 'package.json', ...licenseFiles])]
    .sort()
    .filter(file => existsSync(path.join(sourceDir, file)))
    .map(file => ({
      path: file,
      sha256: sha256(readFileSync(path.join(sourceDir, file))),
      url: sourceUrl(file)
    }));
  const provenance = {
    schemaVersion: 1,
    repository: REPOSITORY,
    commit,
    commitDate,
    fetchedAt,
    archiveSha256,
    extraction:
      'TypeScript AST literal parser with an allowlist of literal forms and expression-only array mapping; no upstream JavaScript execution, install, or build',
    catalogs,
    sourceFiles,
    counts,
    limitations: [
      'Contains named declarative catalogs, documented per-PID constants, and a separate discovery-rule export; dynamic device names and paired mouse identities may only be known after local hardware communication.',
      'Each row is a catalog identity, not one unique commercial mouse model. Wired/receiver/firmware variants stay separate.',
      'Upstream verified flags are claims by upstream, not Driverless validation. Missing verified is null, never true.',
      'Glorious classic vendor/PID candidate combinations are intentionally tagged, not claimed as observed.',
      'ATK/Teevolution CID identities and MCHOSE model IDs from protocol replies are not host USB PIDs.',
      'Razer transactionIdFor runtime logic is not executed or copied. No driver command implementation is included.',
      'No private database, Supabase admin endpoint, user report, or personal data was requested.'
    ]
  };
  await writeFile(path.join(outDir, 'openmouse-catalog.json'), JSON.stringify(result, null, 2) + '\n');
  await writeFile(path.join(outDir, 'openmouse-discovery.json'), JSON.stringify(discovery, null, 2) + '\n');
  await writeFile(path.join(outDir, 'openmouse-provenance.json'), JSON.stringify(provenance, null, 2) + '\n');
  console.log(JSON.stringify({ commit, counts, output: outDir }, null, 2));
} finally {
  if (temporary) await rm(temporary, { recursive: true, force: true });
}
