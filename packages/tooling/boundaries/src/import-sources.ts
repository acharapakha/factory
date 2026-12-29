import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { EntityName, Expression, Identifier, Node, SourceFile } from "typescript/ast";
import { SyntaxKind } from "typescript/ast";
import {
  isAsExpression,
  isCallExpression,
  isClassDeclaration,
  isElementAccessExpression,
  isExportAssignment,
  isExportDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isImportDeclaration,
  isImportTypeNode,
  isLiteralTypeNode,
  isMetaProperty,
  isNamedExports,
  isNamedImports,
  isNonNullExpression,
  isNoSubstitutionTemplateLiteral,
  isObjectBindingPattern,
  isParenthesizedExpression,
  isParenthesizedTypeNode,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertyDeclaration,
  isPropertySignatureDeclaration,
  isQualifiedName,
  isSatisfiesExpression,
  isStringLiteral,
  isTypeAliasDeclaration,
  isTypeQueryNode,
  isTypeReferenceNode,
  isVariableStatement,
} from "typescript/ast/is";
import { API } from "typescript/sync";
import type { CharterFrontMatter } from "./charter.ts";
import type { Finding } from "./checks.ts";
import { compositionFile, type Edge, privilegedImport, TEST } from "./import-graph.ts";
import { packagesOf, type Unit, unitAt } from "./workspace.ts";

/**
 * The part of C3 that reads source text instead of the import graph: what
 * dependency-cruiser cannot see (a loader it cannot trace, a type passed on by
 * re-export, a path mapping only the type checker follows, a zone entry outside its
 * zone folder). Parsed with the TypeScript compiler, never with regular expressions.
 */

/** The folder each feature zone's files live in: the zone rules match these paths. */
const ZONE_FOLDERS: Readonly<Record<string, string>> = {
  "./workflows": "./src/workflows/",
  "./activities": "./src/activities/",
  "./activities/host": "./src/activities/host/",
  "./api": "./src/api/",
};

/**
 * Names that load a module by a value the import graph never sees: `require` in any form
 * (aliased included), `createRequire`, and `getBuiltinModule`, which hands out `module`.
 */
const LOADERS: ReadonlySet<string> = new Set(["require", "createRequire", "getBuiltinModule"]);

/**
 * Objects that hand out loaders by member: a member access on one of them by a computed
 * key (one that is not a literal) is refused, since the key could name any loader.
 */
const LOADER_HOLDERS: ReadonlySet<string> = new Set(["process", "module", "require", "globalThis"]);

/** The built-in that makes loaders. Importing it at all is refused; its members can be reached by computed names. */
const LOADER_MODULES: ReadonlySet<string> = new Set(["module", "node:module"]);

/** Kinds whose code loads modules by design (the checks, the test harness). */
const LOADING_KINDS: ReadonlySet<CharterFrontMatter["kind"]> = new Set(["tooling", "testkit"]);

const CODE = /\.(c|m)?(t|j)sx?$/;

/** camelCase to kebab-case: `commitTurn` → `commit-turn`. */
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  node.forEachChild((child) => {
    walk(child, visit);
    return undefined;
  });
}

const isLiteral = (node: Node | undefined): boolean =>
  node !== undefined && (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node));

/** CommonJS globals. Units are ES modules, so any reference to one is a loader in disguise. */
const COMMONJS: ReadonlySet<string> = new Set(["module", "require", "exports", "__filename", "__dirname"]);

/** An identifier that names a property (`x.name`, `{ name: … }`) rather than a value in scope. */
function propertyName(node: Identifier): boolean {
  const parent = node.parent;
  return (
    (isPropertyAccessExpression(parent) ||
      isPropertyAssignment(parent) ||
      isPropertySignatureDeclaration(parent) ||
      isPropertyDeclaration(parent)) &&
    parent.name === node
  );
}

/**
 * Generated files (a unit's `generated/` folder, written by a generator and checked for
 * freshness) may carry schema fields named `require` as data: `data.require`, `{ require: … }`.
 * Hand-written code may not, since an alias of `module` would pass for data.
 */
const isGenerated = (unit: Unit, file: string): boolean => file.startsWith(`${unit.dir}/generated/`);

/** Why a node loads a module untraceably, or undefined. */
function untraceable(node: Node, generated: boolean): string | undefined {
  if (isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword) {
    return isLiteral(node.arguments[0]) ? undefined : "imports a computed specifier";
  }
  if (isPropertyAccessExpression(node) && isMetaProperty(node.expression) && node.name.text === "resolve")
    return "uses import.meta.resolve";
  // By name, by dot, or by literal key: `require`, `x.createRequire`, `process["getBuiltinModule"]`.
  if (isIdentifier(node)) {
    const data = propertyName(node);
    if (COMMONJS.has(node.text) && !data) return `uses the CommonJS global ${node.text}`;
    const onModule =
      isPropertyAccessExpression(node.parent) &&
      isIdentifier(node.parent.expression) &&
      node.parent.expression.text === "module";
    if (LOADERS.has(node.text) && !(generated && node.text === "require" && data && !onModule))
      return `uses ${node.text}`;
  }
  if (isElementAccessExpression(node)) {
    const key = node.argumentExpression;
    const onModule = isIdentifier(node.expression) && node.expression.text === "module";
    if (
      (isStringLiteral(key) || isNoSubstitutionTemplateLiteral(key)) &&
      LOADERS.has(key.text) &&
      (key.text !== "require" || onModule || !generated)
    )
      return `uses ${key.text}`;
    if (
      !isLiteral(key) &&
      key.kind !== SyntaxKind.NumericLiteral &&
      isIdentifier(node.expression) &&
      LOADER_HOLDERS.has(node.expression.text)
    )
      return `reads ${node.expression.text}[…] by a computed key`;
  }
  if ((isImportDeclaration(node) || isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
    const specifier = node.moduleSpecifier;
    if (isStringLiteral(specifier) && LOADER_MODULES.has(specifier.text)) return `imports ${specifier.text}`;
  }
  return undefined;
}

/**
 * `import { type A } from "x"` or `export { type A } from "x"`: every name is an inline
 * type, or there is none (`import {} from "x"`), but the declaration is not
 * `import type`/`export type`. TypeScript keeps it as a bare `import "x"` under verbatimModuleSyntax, and so does Node's type stripping, so the module
 * still runs; dependency-cruiser calls the edge type-only all the same.
 */
function inlineTypesOnly(statement: Node): boolean {
  if (isImportDeclaration(statement)) {
    const clause = statement.importClause;
    if (clause === undefined || clause.phaseModifier === SyntaxKind.TypeKeyword || clause.name !== undefined)
      return false;
    const bindings = clause.namedBindings;
    return bindings !== undefined && isNamedImports(bindings) && allTypes(bindings.elements);
  }
  if (isExportDeclaration(statement)) {
    const clause = statement.exportClause;
    return (
      !statement.isTypeOnly &&
      statement.moduleSpecifier !== undefined &&
      clause !== undefined &&
      isNamedExports(clause) &&
      allTypes(clause.elements)
    );
  }
  return false;
}

function specifierOf(statement: Node): string {
  const specifier =
    isImportDeclaration(statement) || isExportDeclaration(statement) ? statement.moduleSpecifier : undefined;
  return specifier !== undefined && isStringLiteral(specifier) ? `"${specifier.text}"` : "a module";
}

const allTypes = (elements: readonly { readonly isTypeOnly: boolean }[]): boolean =>
  elements.every((element) => element.isTypeOnly);

/** An export that could pass a type on: anything but an exported function, class or variable. */
function passesTypesOn(statement: Node): boolean {
  if (isExportDeclaration(statement) || isExportAssignment(statement)) return true;
  const exported = (statement.getModifiers() ?? []).some((m) => m.kind === SyntaxKind.ExportKeyword);
  if (!exported) return false;
  return !(isFunctionDeclaration(statement) || isClassDeclaration(statement) || isVariableStatement(statement));
}

/** A composition file may use a privileged import, but cannot forward it to another caller. */
function reexportsDatabase(source: SourceFile, db: string): boolean {
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (!isImportDeclaration(statement) && !isExportDeclaration(statement)) continue;
    const specifier = statement.moduleSpecifier;
    if (!specifier || !isStringLiteral(specifier) || !privilegedImport(db, specifier.text)) continue;
    if (isExportDeclaration(statement)) return true;
    const clause = statement.importClause;
    if (clause?.name) names.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (!bindings) continue;
    if (isNamedImports(bindings)) {
      for (const binding of bindings.elements) names.add(binding.name.text);
    } else names.add(bindings.name.text);
  }
  return (
    names.size > 0 &&
    source.statements.some((statement) => {
      if (isExportAssignment(statement))
        return isIdentifier(statement.expression) && names.has(statement.expression.text);
      if (!isExportDeclaration(statement) || statement.moduleSpecifier) return false;
      const clause = statement.exportClause;
      return (
        clause !== undefined &&
        isNamedExports(clause) &&
        clause.elements.some((element) => names.has((element.propertyName ?? element.name).text))
      );
    })
  );
}

const exported = (statement: Node): boolean =>
  isVariableStatement(statement) || isTypeAliasDeclaration(statement)
    ? (statement.modifiers ?? []).some((m) => m.kind === SyntaxKind.ExportKeyword)
    : false;

/**
 * The modules a file passes names on from: `export … from`, and an imported name it exports
 * again, as itself or through a plain alias. Anything built from the name is the file's own.
 */
function passedOn(source: SourceFile): Set<string> {
  const passed = new Set<string>();
  /** Imported local name → its module. */
  const origin = new Map<string, string>();
  /** Local name → the name it is a plain alias of. */
  const alias = new Map<string, string>();
  const namespaces = new Set<string>();
  const out: string[] = [];
  /** The name an expression stands for: `x`, or `ns` for `ns.x` of a namespace import. */
  const named = (node: Expression): string | undefined => {
    if (isParenthesizedExpression(node) || isAsExpression(node)) return named(node.expression);
    if (isSatisfiesExpression(node) || isNonNullExpression(node)) return named(node.expression);
    if (isIdentifier(node)) return node.text;
    if (!isPropertyAccessExpression(node) || !isIdentifier(node.expression)) return undefined;
    return namespaces.has(node.expression.text) ? node.expression.text : undefined;
  };
  const leftmost = (name: EntityName): string => (isQualifiedName(name) ? leftmost(name.left) : name.text);

  for (const statement of source.statements) {
    if (isImportDeclaration(statement) && isStringLiteral(statement.moduleSpecifier)) {
      const specifier = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      if (clause?.name) origin.set(clause.name.text, specifier);
      const bindings = clause?.namedBindings;
      if (bindings === undefined) continue;
      if (isNamedImports(bindings)) for (const each of bindings.elements) origin.set(each.name.text, specifier);
      else {
        origin.set(bindings.name.text, specifier);
        namespaces.add(bindings.name.text);
      }
    } else if (isExportDeclaration(statement)) {
      const { exportClause: clause, moduleSpecifier: from } = statement;
      const names = clause !== undefined && isNamedExports(clause) ? clause.elements : undefined;
      if (from !== undefined && isStringLiteral(from)) {
        if (names === undefined || names.length > 0) passed.add(from.text);
      } else for (const each of names ?? []) out.push((each.propertyName ?? each.name).text);
    } else if (isExportAssignment(statement)) {
      const name = named(statement.expression);
      if (name !== undefined) out.push(name);
    } else if (isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (initializer === undefined) continue;
        const target = named(initializer);
        const locals: string[] = [];
        if (isIdentifier(name)) locals.push(name.text);
        // `const { x } = ns` takes names out of a namespace import.
        else if (isObjectBindingPattern(name) && target !== undefined && namespaces.has(target))
          for (const each of name.elements) if (each.name && isIdentifier(each.name)) locals.push(each.name.text);
        for (const local of locals) {
          if (target !== undefined) alias.set(local, target);
          if (exported(statement)) out.push(local);
        }
      }
    } else if (isTypeAliasDeclaration(statement)) {
      const { name } = statement;
      let { type } = statement;
      while (isParenthesizedTypeNode(type)) type = type.type;
      if (isTypeReferenceNode(type)) alias.set(name.text, leftmost(type.typeName));
      else if (isTypeQueryNode(type)) alias.set(name.text, leftmost(type.exprName));
      else if (isImportTypeNode(type) && isLiteralTypeNode(type.argument) && isStringLiteral(type.argument.literal))
        origin.set(name.text, type.argument.literal.text);
      if (exported(statement)) out.push(name.text);
    }
  }
  for (let name of out) {
    const seen = new Set<string>();
    while (!origin.has(name) && !seen.has(name)) {
      seen.add(name);
      name = alias.get(name) ?? name;
    }
    const specifier = origin.get(name);
    if (specifier !== undefined) passed.add(specifier);
  }
  return passed;
}

/**
 * What a test reaches through helpers. From the files it imports, names passed on are followed
 * through files of its package outside `src/`, up to the first file under `src/` or one the test
 * may import. The finding names the test that started the chain.
 */
function testsThroughHelpers(context: SourceContext, parse: (path: string) => SourceFile): Finding[] {
  const { units, edges, reported, testMayImport } = context;
  const next = new Map<string, Edge[]>();
  for (const edge of edges) {
    const from = next.get(edge.from);
    if (from === undefined) next.set(edge.from, [edge]);
    else from.push(edge);
  }
  const cache = new Map<string, Set<string>>();
  const forwards = (file: string): Set<string> => {
    const known = cache.get(file) ?? (CODE.test(file) ? passedOn(parse(file)) : new Set<string>());
    cache.set(file, known);
    return known;
  };
  const findings: Finding[] = [];
  for (const test of next.keys()) {
    const unit = unitAt(units, test);
    if (unit === undefined || !TEST.test(test.slice(unit.dir.length + 1))) continue;
    // Files followed or reported, so a cycle of helpers ends and each target is reported once.
    const seen = new Set([test]);
    const chains: string[][] = [[test]];
    // The queue grows while it is read: breadth first, so a finding shows a shortest chain.
    for (const chain of chains) {
      const file = chain.at(-1) ?? test;
      for (const { to, specifier, unresolved } of next.get(file) ?? []) {
        if (seen.has(to) || unresolved || !to.startsWith(`${unit.pkg.dir}/`) || to.includes("/node_modules/")) continue;
        // The test itself may use what it imports in any way; a helper counts for what it passes on.
        if (file !== test && !forwards(file).has(specifier)) continue;
        if (testMayImport(unit, test, to)) continue;
        const owner = unitAt(units, to);
        if (owner === undefined || !to.startsWith(`${owner.dir}/src/`)) {
          seen.add(to);
          chains.push([...chain, to]);
          continue;
        }
        // A direct import, or a helper that is test code itself, is already reported.
        if (owner !== unit || file === test || reported.has(`${file}\0${to}`)) continue;
        seen.add(to);
        findings.push({
          check: "C3",
          rule: "tests-through-entry-points",
          file: test,
          detail: `reaches ${to} through ${chain.slice(1).join(" → ")}. Tests import their unit through its entry points like any caller, helpers included`,
        });
      }
    }
  }
  return findings;
}

/** What the source checks read. */
interface SourceContext {
  readonly root: string;
  readonly units: readonly Unit[];
  readonly charters: ReadonlyMap<string, CharterFrontMatter>;
  /** Every cruised file, by path from the root. */
  readonly files: readonly string[];
  /** Files that runtime code imports, directly or not: a script among them is checked like source. */
  readonly imported: ReadonlySet<string>;
  /** Every import, as both the runtime and the type checker's views resolve it. */
  readonly edges: readonly Edge[];
  /** `from\0to` of every edge the dependency-cruiser rules already reported. */
  readonly reported: ReadonlySet<string>;
  /** Whether a test may import this file of its unit: an exported one, or one its exception names. */
  readonly testMayImport: (unit: Unit, test: string, target: string) => boolean;
}

/** C3's source-level findings. Starts the TypeScript compiler process once and closes it. */
export interface Compiler {
  createSourceFile(path: string, source: string): { sourceFile: SourceFile; dispose(): void };
  parseConfigFile(path: string): { options: { paths?: unknown } };
  close(): void;
}
export function checkSources(
  context: SourceContext,
  compiler: (root: string) => Compiler = (cwd) => new API({ cwd }),
): Finding[] {
  const { root, units, charters, files, imported } = context;
  const findings: Finding[] = [];
  const add = (rule: Finding["rule"], file: string, detail: string): void => {
    findings.push({ check: "C3", rule, file, detail });
  };
  const api = compiler(root);
  try {
    // Kept: the helper walk reads files again, and the generated ones are large.
    const parsed = new Map<string, SourceFile>();
    const parse = (path: string): SourceFile => {
      const known = parsed.get(path);
      if (known !== undefined) return known;
      const retained = api.createSourceFile(path, readFileSync(join(root, path), "utf8"));
      retained.dispose();
      parsed.set(path, retained.sourceFile);
      return retained.sourceFile;
    };

    const db = units.find((unit) => unit.folder === "platform-db")?.manifest.name;
    // A unit in a shared package may still hold a tsconfig of its own.
    for (const dir of new Set([...packagesOf(units), ...units].map((each) => each.dir))) {
      // A path mapping makes the type checker resolve a specifier to another file than Node does.
      const tsconfig = join(root, dir, "tsconfig.json");
      if (existsSync(tsconfig)) {
        const paths = api.parseConfigFile(tsconfig).options.paths ?? {};
        if (Object.keys(paths).length > 0)
          add(
            "entry-points-only",
            `${dir}/tsconfig.json`,
            `maps ${Object.keys(paths).join(", ")} through compilerOptions.paths (its own or an extended config's), so the type checker resolves imports Node does not. Remove paths; import units by their package names`,
          );
      }
    }
    for (const unit of units) {
      const kind = charters.get(unit.dir)?.kind;
      if (kind === "feature")
        for (const [key, targets] of Object.entries(unit.manifest.exportTargets ?? {})) {
          const folder = Object.hasOwn(ZONE_FOLDERS, key) ? ZONE_FOLDERS[key] : undefined;
          for (const target of targets.filter((t) => folder === undefined || !t.startsWith(folder) || t.includes("..")))
            add(
              "entry-points-only",
              `${unit.pkg.dir}/package.json`,
              `exports "${key}" as ${target}, outside ${folder ?? "any zone folder"}. Point each zone entry into its zone's folder, so the zone rules see its code`,
            );
        }
      if (kind === undefined) continue;
      const own = files.filter(
        (file) =>
          unitAt(units, file) === unit &&
          CODE.test(file) &&
          // A build script loads what it likes, until runtime code imports it.
          (!file.startsWith(`${unit.dir}/scripts/`) || imported.has(file)),
      );
      const loads = !LOADING_KINDS.has(kind);
      for (const file of own) {
        const source = parse(file);
        if (kind === "app" && db && compositionFile(file.slice(unit.dir.length + 1)) && reexportsDatabase(source, db))
          add("import-matrix", file, "re-exports a privileged platform-db entry. Use it only to compose the app");
        for (const statement of source.statements)
          if (inlineTypesOnly(statement))
            add(
              "inline-type-import",
              file,
              `${isImportDeclaration(statement) ? "imports" : "re-exports"} no value from ${specifierOf(statement)}, which still loads that module at run time while the import rules read the edge as type-only. Write import type { … } or export type { … }, or a plain import if the module is to run`,
            );
        if (!loads) continue;
        const seen = new Set<string>();
        let allowOwnEntry = file === "packages/platform/own/src/connectors.ts";
        walk(source, (node) => {
          const why = untraceable(node, isGenerated(unit, file));
          if (why === undefined || seen.has(why)) return;
          if (
            allowOwnEntry &&
            why === "imports a computed specifier" &&
            node.getText(source) === 'import(pathToFileURL(join(copy, "index.ts")).href)'
          ) {
            allowOwnEntry = false;
            return;
          }
          seen.add(why);
          add(
            "entry-points-only",
            file,
            `${why}, which loads a module the import rules cannot trace. Import by a string literal with import or import()`,
          );
        });
      }
    }

    for (const charter of charters.values()) {
      const coWrite = charter.kind === "feature" ? charter.tables?.co_writes : undefined;
      if (coWrite === undefined || coWrite === "none") continue;
      const [feature, method] = coWrite.activity.split(".");
      if (feature === undefined || method === undefined) continue;
      const dir = units.find((unit) => unit.folder === `feature-${feature}`)?.dir;
      const path = `${dir}/src/activities/${kebab(method)}.ts`;
      if (dir === undefined || !existsSync(join(root, path))) continue;
      if (parse(path).statements.some(passesTypesOn))
        add(
          "cowrite-type-confined",
          path,
          "exports a type, an export list, a re-export or a default, any of which could pass the co-write transaction type on. Export only the activity's functions, classes and constants",
        );
    }

    findings.push(...testsThroughHelpers(context, parse));
  } finally {
    api.close();
  }
  return findings;
}
