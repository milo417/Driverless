import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

function sourcePath(root, candidate) {
  const normalized = path.posix.normalize(candidate).replace(/\.js$/, '.ts').replace(/\.d\.ts$/, '.ts');
  if (!normalized.startsWith('src/') || normalized.includes('..')) throw new Error(`Unexpected source ${candidate}`);
  for (const file of [normalized, `${normalized}.ts`, `${normalized}/index.ts`]) {
    if (existsSync(path.join(root.dir, file))) return file;
  }
  throw new Error(`Missing source module ${root.package}:${normalized}`);
}

/** Evaluate an intentionally small, data-only subset of TypeScript across package roots. */
export class StaticTypeScriptData {
  constructor(roots) {
    this.roots = new Map(roots.map((root) => {
      const packageJson = JSON.parse(readFileSync(path.join(root.dir, 'package.json'), 'utf8'));
      return [root.package ?? packageJson.name, { ...root, package: root.package ?? packageJson.name, packageJson }];
    }));
    this.parsed = new Map();
    this.resolving = new Set();
    this.usedFiles = new Map([...this.roots].map(([name]) => [name, new Set()]));
  }

  resolve(fromRoot, fromFile, specifier) {
    if (specifier.startsWith('.')) return { root: fromRoot, file: sourcePath(fromRoot, path.posix.join(path.posix.dirname(fromFile), specifier)) };
    const match = [...this.roots.keys()].sort((a, b) => b.length - a.length).find((name) => specifier === name || specifier.startsWith(`${name}/`));
    if (!match) return null;
    const root = this.roots.get(match);
    const subpath = specifier === match ? '.' : `./${specifier.slice(match.length + 1)}`;
    const exported = root.packageJson.exports?.[subpath];
    const types = typeof exported === 'object' ? exported.types : exported;
    if (typeof types !== 'string') throw new Error(`No static TypeScript export for ${specifier}`);
    return { root, file: sourcePath(root, types.replace(/^\.\/dist\//, 'src/')) };
  }

  load(rootOrPackage, file) {
    const root = typeof rootOrPackage === 'string' ? this.roots.get(rootOrPackage) : rootOrPackage;
    if (!root) throw new Error(`Unknown source package ${rootOrPackage}`);
    file = sourcePath(root, file);
    const id = `${root.package}:${file}`;
    if (this.parsed.has(id)) return this.parsed.get(id);
    const text = readFileSync(path.join(root.dir, file), 'utf8');
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const mod = { root, file, text, ast, declarations: new Map(), imports: new Map(), exports: [], cache: new Map() };
    this.parsed.set(id, mod);
    this.usedFiles.get(root.package).add(file);
    for (const statement of ast.statements) {
      if (ts.isVariableStatement(statement)) for (const node of statement.declarationList.declarations) {
        if (ts.isIdentifier(node.name) && node.initializer) mod.declarations.set(node.name.text, node);
      }
      if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
        const target = this.resolve(root, file, statement.moduleSpecifier.text);
        if (target) mod.exports.push(target);
      }
      if (ts.isImportDeclaration(statement) && statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings)) {
        const target = this.resolve(root, file, statement.moduleSpecifier.text);
        if (target) for (const item of statement.importClause.namedBindings.elements) {
          mod.imports.set(item.name.text, { ...target, name: item.propertyName?.text ?? item.name.text });
        }
      }
    }
    return mod;
  }

  declaration(rootOrPackage, file, name) {
    const mod = this.load(rootOrPackage, file);
    const key = `${mod.root.package}:${mod.file}:${name}`;
    if (mod.cache.has(name)) return mod.cache.get(name);
    if (this.resolving.has(key)) throw new Error(`Circular static declaration ${key}`);
    this.resolving.add(key);
    try {
    if (mod.imports.has(name)) {
      const imported = mod.imports.get(name);
      return this.declaration(imported.root, imported.file, imported.name);
    }
    const node = mod.declarations.get(name);
    if (!node) {
      for (const target of mod.exports) {
        const other = this.load(target.root, target.file);
        if (other.declarations.has(name) || other.imports.has(name)) return this.declaration(target.root, target.file, name);
      }
      throw new Error(`Missing declaration ${key}`);
    }
    const value = this.literal(node.initializer, mod, {});
    mod.cache.set(name, value);
    return value;
    } finally {
      this.resolving.delete(key);
    }
  }

  bind(binding, value, scope) {
    if (ts.isIdentifier(binding)) scope[binding.text] = value;
    else if (ts.isArrayBindingPattern(binding)) binding.elements.forEach((part, index) => this.bind(part.name, value[index], scope));
    else throw new Error('Only literal map parameter bindings are accepted');
  }

  literal(node, mod, scope) {
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) return this.literal(node.expression, mod, scope);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text.replaceAll('_', ''));
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isIdentifier(node)) return Object.hasOwn(scope, node.text) ? scope[node.text] : this.declaration(mod.root, mod.file, node.text);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) return -this.literal(node.operand, mod, scope);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) return !this.literal(node.operand, mod, scope);
    if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => String(this.literal(span.expression, mod, scope)) + span.literal.text).join('');
    if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((element) => ts.isSpreadElement(element) ? [...this.literal(element.expression, mod, scope)] : [this.literal(element, mod, scope)]);
    if (ts.isObjectLiteralExpression(node)) {
      const value = Object.create(null);
      for (const member of node.properties) {
        if (ts.isSpreadAssignment(member)) Object.assign(value, this.literal(member.expression, mod, scope));
        else if (ts.isPropertyAssignment(member)) value[ts.isComputedPropertyName(member.name) ? this.literal(member.name.expression, mod, scope) : member.name.text] = this.literal(member.initializer, mod, scope);
        else if (ts.isShorthandPropertyAssignment(member)) value[member.name.text] = this.literal(member.name, mod, scope);
        else throw new Error(`Non-data object member: ${mod.root.package}:${mod.file}`);
      }
      return value;
    }
    if (ts.isPropertyAccessExpression(node)) {
      const receiver = this.literal(node.expression, mod, scope);
      if (receiver === null || receiver === undefined) {
        if (node.questionDotToken) return undefined;
        throw new Error('Unexpected null literal receiver');
      }
      return Object.hasOwn(receiver, node.name.text) ? receiver[node.name.text] : undefined;
    }
    if (ts.isElementAccessExpression(node)) return this.literal(node.expression, mod, scope)[this.literal(node.argumentExpression, mod, scope)];
    if (ts.isNewExpression(node) && ['Map', 'Set'].includes(node.expression.getText(mod.ast))) {
      const items = this.literal(node.arguments[0], mod, scope);
      return node.expression.getText(mod.ast) === 'Map' ? new Map(items) : new Set(items);
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const receiver = this.literal(node.expression.expression, mod, scope);
      const method = node.expression.name.text;
      if (['keys', 'values', 'entries'].includes(method) && (receiver instanceof Map || receiver instanceof Set || typeof receiver === 'object') && node.arguments.length === 0) {
        if (receiver instanceof Map || receiver instanceof Set) return [...receiver[method]()];
        return Object[method](receiver);
      }
      if (['has', 'get'].includes(method) && (receiver instanceof Map || (receiver instanceof Set && method === 'has')) && node.arguments.length === 1) return receiver[method](this.literal(node.arguments[0], mod, scope));
      if (method === 'includes' && Array.isArray(receiver) && node.arguments.length === 1) return receiver.includes(this.literal(node.arguments[0], mod, scope));
      if (['map', 'flatMap', 'filter'].includes(method) && Array.isArray(receiver) && node.arguments.length === 1 && ts.isArrowFunction(node.arguments[0])) {
        const fn = node.arguments[0];
        if (ts.isBlock(fn.body)) throw new Error('Statement callbacks are not accepted');
        const results = receiver.map((value, index) => {
          const local = { ...scope };
          fn.parameters.forEach((parameter, i) => this.bind(parameter.name, i === 0 ? value : index, local));
          return this.literal(fn.body, mod, local);
        });
        return method === 'flatMap' ? results.flat() : method === 'filter' ? receiver.filter((_, index) => results[index]) : results;
      }
    }
    throw new Error(`Unsupported non-data syntax in ${mod.root.package}:${mod.file}: ${node.getText(mod.ast).slice(0, 120)}`);
  }
}
