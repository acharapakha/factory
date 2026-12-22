import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { stringify } from "yaml";
import { requiredSections } from "./charter.ts";
import { GENERATED_DIR, insideWorkspace, refuseSymlinks, staleFiles } from "./generate.ts";
import { discover, GROUPS, groupFolder, KINDS, type Kind, placementOf, workspaceAreas } from "./workspace.ts";

/** Every workspace package is named after its folder under this prefix. */
const PACKAGE_PREFIX = "@acharapakha/factory-";

/** A feature's entry points, each with the charter field of its zone. */
const FEATURE_ZONES = {
  workflows: "workflow",
  activities: "activities",
  "activities/host": "host_activities",
  api: "api",
} as const;
type FeatureEntry = keyof typeof FEATURE_ZONES;
const isFeatureEntry = (entry: string): entry is FeatureEntry => Object.hasOwn(FEATURE_ZONES, entry);

/**
 * The workflow SDK a workflow zone's generated calls.ts imports, at the range this tool uses, so a
 * scaffolded zone declares it in package.json and the charter as the import rules require.
 */
const SDK = "@temporalio/workflow";
function sdkRange(): string {
  const manifest: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const dependencies =
    typeof manifest === "object" && manifest !== null ? Reflect.get(manifest, "dependencies") : undefined;
  const range = typeof dependencies === "object" && dependencies !== null ? Reflect.get(dependencies, SDK) : undefined;
  if (typeof range !== "string") throw new Error(`this tool's package.json does not depend on ${SDK}`);
  return range;
}

/** Kinds that are always one package with a fixed folder name. */
const BARE_KINDS: ReadonlySet<Kind> = new Set<Kind>(["kernel", "contracts", "ports", "testkit"]);

// Written as the repo's formatter prints it. `prefix` is empty, or `*/` for a package of unit folders.
const tsconfig = (prefix: string): string => `{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "noEmit": true },
  "include": ["${prefix}src/**/*.ts", "${prefix}tests/**/*.ts"]
}
`;

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const ROOT_ENTRY = { ".": "./src/index.ts" } as const;
const TS_SCRIPTS = { typecheck: "tsc -p tsconfig.json", test: "node --test 'tests/**/*.test.ts'" } as const;
const GROUP_SCRIPTS = { ...TS_SCRIPTS, test: "node --test '*/tests/**/*.test.ts'" } as const;

export interface NewUnit {
  readonly kind: string;
  readonly name: string;
  readonly purpose: string;
  /** Feature zones to create (default: all four), or the ports to create (at least one). */
  readonly entries: readonly string[];
}

/** What a kind's package looks like: `exports` (subpath to source file), scripts, and charter fields. */
interface Shape {
  readonly exports: Readonly<Record<string, string>>;
  readonly scripts: Readonly<Record<string, string>>;
  /** Source files with no `exports` entry (an app's `main.ts`). */
  readonly sources: readonly string[];
  /** Front matter beyond kind, name, purpose, imports and external. */
  readonly charter: Readonly<Record<string, unknown>>;
}

function shapeOf(kind: Kind, entries: readonly string[]): Result<Shape, string> {
  const noEntries = (shape: Shape): Result<Shape, string> =>
    entries.length > 0 ? err(`--entry applies only to feature and ports units`) : ok(shape);
  switch (kind) {
    case "kernel":
    case "domain":
    case "platform":
    case "connector":
    case "tooling":
    case "testkit":
      return noEntries({ exports: ROOT_ENTRY, scripts: TS_SCRIPTS, sources: [], charter: {} });
    case "contracts": {
      const exports = {
        ".": "./src/index.ts",
        "./temporal": "./src/temporal.ts",
        "./sdk": "./src/sdk.ts",
        "./readers": "./src/readers.ts",
      };
      return noEntries({ exports, scripts: TS_SCRIPTS, sources: [], charter: { entries: Object.keys(exports) } });
    }
    case "ports": {
      if (entries.length === 0) return err("a ports unit needs at least one --entry <port>");
      const bad = entries.find((entry) => !NAME.test(entry));
      if (bad !== undefined) return err(`port name ${JSON.stringify(bad)} is not lower-case words joined by -`);
      // One entry per port, and its conformance suite beside it.
      const exports = Object.fromEntries(
        entries.flatMap((port) => [
          [`./${port}`, `./src/${port}/index.ts`],
          [`./${port}/conformance`, `./src/${port}/conformance.ts`],
        ]),
      );
      return ok({
        exports,
        scripts: { typecheck: TS_SCRIPTS.typecheck },
        sources: [],
        charter: { entries: Object.keys(exports) },
      });
    }
    case "feature": {
      const zones = entries.length === 0 ? Object.keys(FEATURE_ZONES) : entries;
      const bad = zones.find((zone) => !isFeatureEntry(zone));
      if (bad !== undefined)
        return err(`feature entry ${JSON.stringify(bad)} is not one of ${Object.keys(FEATURE_ZONES).join(", ")}`);
      const chosen = zones.filter(isFeatureEntry);
      const exports = Object.fromEntries(chosen.map((zone) => [`./${zone}`, `./src/${zone}/index.ts`]));
      const zoneFields = Object.fromEntries(chosen.map((zone) => [FEATURE_ZONES[zone], { imports: [] }]));
      return ok({
        exports,
        scripts: TS_SCRIPTS,
        sources: [],
        charter: { entries: Object.keys(exports), ...zoneFields },
      });
    }
    case "pack":
      return noEntries({ exports: {}, scripts: {}, sources: [], charter: {} });
    case "app":
      return noEntries({ exports: {}, scripts: TS_SCRIPTS, sources: ["./src/main.ts"], charter: {} });
  }
}

const isKind = (value: string): value is Kind => KINDS.some((kind) => kind === value);

/** The package that holds every unit of a kind, once the workspace has it. */
function groupOf(root: string, kind: Kind): string | undefined {
  const group = Object.keys(GROUPS).find((folder) => GROUPS[folder] === kind);
  return group !== undefined && existsSync(join(root, "packages", group, "package.json")) ? group : undefined;
}

/** The folder a kind and name live in, from the workspace root. */
function folderOf(kind: Kind, name: string, group: string | undefined): string {
  if (kind === "app") return `apps/${name}`;
  if (group !== undefined) return `packages/${group}/${groupFolder(kind, name)}`;
  return BARE_KINDS.has(kind) ? `packages/${kind}` : `packages/${kind}-${name}`;
}

/** The shared package.json with the unit's exports, moved under its folder, and dependencies added. */
function extendManifest(
  manifest: object,
  name: string,
  shape: Shape,
  dependencies: Readonly<Record<string, string>>,
): string {
  const merge = (field: string, more: Readonly<Record<string, string>>): void => {
    if (Object.keys(more).length === 0) return;
    const all = { ...more, ...Object(Reflect.get(manifest, field)) };
    Reflect.set(manifest, field, Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))));
  };
  const under = (path: string): string => `./${name}${path.slice(1)}`;
  merge(
    "exports",
    Object.fromEntries(
      Object.entries(shape.exports).map(([key, target]) => [key === "." ? `./${name}` : under(key), under(target)]),
    ),
  );
  merge("dependencies", dependencies);
  if (Object.keys(shape.scripts).length > 0)
    Reflect.set(manifest, "scripts", { ...GROUP_SCRIPTS, ...Object(Reflect.get(manifest, "scripts")) });
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** What each required section says until someone writes it: true of the empty package. */
const SECTION_TEXT: Readonly<Record<string, string>> = {
  Boundary: "Owns nothing yet. It may import only what its front matter lists in `imports` and `external`.",
  State: "none",
  Language: "none yet",
};

/** The charter body: the title with the purpose, and every required section with text C1 accepts. */
function charterBody(folder: string, kind: Kind, purpose: string, entries: readonly string[]): string {
  // "Purpose:" keeps a purpose that starts with `#` or a code fence from becoming markdown structure.
  const interfaceText =
    entries.length === 0 ? "none yet" : entries.map((entry) => `- \`${entry}\`: empty so far.`).join("\n");
  const sections = requiredSections(kind).map(
    (section) => `## ${section}\n\n${section === "Interface" ? interfaceText : (SECTION_TEXT[section] ?? "none")}`,
  );
  return [`# ${folder} (${kind})`, `Purpose: ${purpose}`, ...sections].join("\n\n");
}

/** The feature name the persistence registry gives platform-appended tables. */
const RESERVED_FEATURE = "platform";

/** The license of the workspace root, which every package carries. */
function rootLicense(root: string): string | undefined {
  const path = join(root, "package.json");
  if (!existsSync(path)) return undefined;
  const license: unknown = Reflect.get(Object(JSON.parse(readFileSync(path, "utf8"))), "license");
  return typeof license === "string" ? license : undefined;
}

/**
 * Creates a unit in the shape its kind takes: in a package of its own (`package.json`,
 * `tsconfig.json`), or as a folder of the package that holds its kind, adding its exports there; with
 * one empty source file per entry, and a charter that passes every check as it stands. Every input is checked before anything is written; an
 * existing folder is never touched. Returns the new unit's path from the workspace root.
 */
export function scaffold(root: string, unit: NewUnit): Result<string, string> {
  const { kind, name } = unit;
  if (!isKind(kind)) return err(`unknown kind ${JSON.stringify(kind)}; kinds: ${KINDS.join(", ")}`);
  if (!NAME.test(name)) return err(`name ${JSON.stringify(name)} is not lower-case words joined by -`);
  if (BARE_KINDS.has(kind) && name !== kind) return err(`a ${kind} unit is named ${kind}`);
  if (kind === "feature" && name === RESERVED_FEATURE)
    return err(`a feature may not be named ${RESERVED_FEATURE}: the table registry uses it for platform tables`);
  const purpose = unit.purpose.trim();
  if (purpose === "" || /[\p{Cc}\p{Cf}]/u.test(purpose)) return err("--purpose must be one line of text");
  const shape = shapeOf(kind, unit.entries);
  if (!shape.ok) return shape;

  const group = groupOf(root, kind);
  const dir = folderOf(kind, name, group);
  const placement = placementOf(dir);
  if (!placement.ok || placement.kind !== kind || placement.name !== name)
    return err(`${dir} would not read back as ${kind} "${name}"`);
  const last = dir.slice(dir.lastIndexOf("/") + 1);
  const folder = group === undefined ? last : `${kind}-${name}`;
  const areas = workspaceAreas(root);
  if (!areas.ok) return areas;
  // Before discovery, which would follow a symlinked area.
  for (const each of new Set([...areas.value, dir, GENERATED_DIR])) {
    const real = refuseSymlinks(root, each);
    if (!real.ok) return real;
  }
  const units = discover(root);
  if (!units.ok) return units;
  const clash = units.value.find((u) => u.folder.toLowerCase() === folder.toLowerCase());
  if (clash !== undefined) return err(`${clash.dir} already uses the folder name ${folder}; folder names are unique`);
  const packageName = `${PACKAGE_PREFIX}${folder}`;
  const named = units.value.find((u) => u.manifest.name?.toLowerCase() === packageName.toLowerCase());
  if (named !== undefined) return err(`${named.dir} is already named ${named.manifest.name ?? packageName}`);
  // `new` regenerates the generated folder afterwards; a file there it did not write is refused, not deleted.
  const foreign = staleFiles(root, units.value).find((file) => file.why === "is not a generated file");
  if (foreign !== undefined) return err(`${foreign.path} ${foreign.why}; move it out of the generated folder first`);
  const target = join(root, dir);
  if (existsSync(target)) return err(`${dir} already exists`);
  insideWorkspace(root, target);

  const { exports, scripts, sources, charter } = shape.value;
  const zone = Object.hasOwn(exports, "./workflows");
  const license = rootLicense(root);
  const dependencies: Record<string, string> = zone ? { [SDK]: sdkRange() } : {};
  const manifestOf = (unscoped: string, description: string) => ({
    name: `${PACKAGE_PREFIX}${unscoped}`,
    version: "0.0.0",
    private: true,
    description,
    ...(license === undefined ? {} : { license }),
    type: "module",
  });
  const manifest = {
    ...manifestOf(folder, purpose),
    ...(Object.keys(exports).length === 0 ? {} : { exports }),
    ...(Object.keys(scripts).length === 0 ? {} : { scripts }),
    ...(zone ? { dependencies } : {}),
  };
  const external = zone
    ? [{ name: SDK, verdict: "direct", reason: "the workflow SDK its generated calls.ts uses" }]
    : [];
  const frontMatter = { kind, name, purpose, imports: [], external, ...charter };
  const files = new Map<string, string>([
    ...(group === undefined ? [["package.json", `${JSON.stringify(manifest, null, 2)}\n`] as const] : []),
    [
      "CHARTER.md",
      `---\n${stringify(frontMatter, { lineWidth: 0 })}---\n\n${charterBody(folder, kind, purpose, Object.keys(exports))}\n`,
    ],
  ]);
  const code = [...Object.values(exports), ...sources];
  if (code.length > 0) {
    if (group === undefined) files.set("tsconfig.json", tsconfig(""));
    for (const path of code) files.set(path.slice(2), "export {};\n");
  }

  const shared = group === undefined ? undefined : join(root, "packages", group, "package.json");
  let extended: string | undefined;
  if (group !== undefined && shared !== undefined) {
    const current: unknown = existsSync(shared)
      ? JSON.parse(readFileSync(shared, "utf8"))
      : manifestOf(group, `Every ${kind} unit, one folder each.`);
    if (typeof current !== "object" || current === null) return err(`packages/${group}/package.json is not an object`);
    extended = extendManifest(current, name, shape.value, dependencies);
  }

  mkdirSync(dirname(target), { recursive: true });
  // Not recursive: fails if the folder appeared meanwhile, so nothing is overwritten.
  mkdirSync(target);
  try {
    for (const [path, content] of files) {
      mkdirSync(dirname(join(target, path)), { recursive: true });
      writeFileSync(join(target, path), content, { flag: "wx" });
    }
    if (shared !== undefined && extended !== undefined) {
      const config = join(dirname(shared), "tsconfig.json");
      if (code.length > 0 && !existsSync(config)) writeFileSync(config, tsconfig("*/"));
      writeFileSync(shared, extended);
    }
  } catch (error) {
    rmSync(target, { recursive: true, force: true });
    throw error;
  }
  return ok(dir);
}
