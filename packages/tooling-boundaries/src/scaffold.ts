import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { stringify } from "yaml";
import { requiredSections } from "./charter.ts";
import { insideWorkspace } from "./generate.ts";
import { discover, KINDS, type Kind, placementOf, workspaceAreas } from "./workspace.ts";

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

/** Kinds that are always one package with a fixed folder name. */
const BARE_KINDS: ReadonlySet<Kind> = new Set<Kind>(["kernel", "contracts", "ports", "testkit"]);

/** Written as the repo's formatter prints it. */
const TSCONFIG = `{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "noEmit": true },
  "include": ["src/**/*.ts", "tests/**/*.ts"]
}
`;

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const ROOT_ENTRY = { ".": "./src/index.ts" } as const;
const TS_SCRIPTS = { typecheck: "tsc -p tsconfig.json", test: "node --test 'tests/**/*.test.ts'" } as const;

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

/** The folder a kind and name live in, from the workspace root. */
function folderOf(kind: Kind, name: string): string {
  if (kind === "app") return `apps/${name}`;
  return BARE_KINDS.has(kind) ? `packages/${kind}` : `packages/${kind}-${name}`;
}

/** Each required part of the charter body as an empty heading, for C1 to name until it is written. */
function charterBody(folder: string, kind: Kind): string {
  return [`# ${folder} (${kind})`, ...requiredSections(kind).map((section) => `## ${section}`)].join("\n\n");
}

/** The license of the workspace root, which every package carries. */
function rootLicense(root: string): string | undefined {
  const path = join(root, "package.json");
  if (!existsSync(path)) return undefined;
  const license: unknown = Reflect.get(Object(JSON.parse(readFileSync(path, "utf8"))), "license");
  return typeof license === "string" ? license : undefined;
}

/**
 * Creates a unit's package in the shape its kind takes: `package.json`, `tsconfig.json`,
 * one empty source file per entry, and a charter whose front matter is valid and whose
 * sections are empty headings. Every input is checked before anything is written; an
 * existing folder is never touched. Returns the new unit's path from the workspace root.
 */
export function scaffold(root: string, unit: NewUnit): Result<string, string> {
  const { kind, name } = unit;
  if (!isKind(kind)) return err(`unknown kind ${JSON.stringify(kind)}; kinds: ${KINDS.join(", ")}`);
  if (!NAME.test(name)) return err(`name ${JSON.stringify(name)} is not lower-case words joined by -`);
  if (BARE_KINDS.has(kind) && name !== kind) return err(`a ${kind} unit is named ${kind}`);
  const purpose = unit.purpose.trim();
  if (purpose === "" || /[\p{Cc}\p{Cf}]/u.test(purpose)) return err("--purpose must be one line of text");
  const shape = shapeOf(kind, unit.entries);
  if (!shape.ok) return shape;

  const dir = folderOf(kind, name);
  const placement = placementOf(dir);
  if (!placement.ok || placement.kind !== kind || placement.name !== name)
    return err(`${dir} would not read back as ${kind} "${name}"`);
  const [area = "", folder = ""] = dir.split("/");
  const areas = workspaceAreas(root);
  if (!areas.ok) return areas;
  if (!areas.value.includes(area))
    return err(`pnpm-workspace.yaml has no ${area}/* pattern, so ${dir} would not be a package`);
  const units = discover(root);
  if (!units.ok) return units;
  const clash = units.value.find((u) => u.folder === folder);
  if (clash !== undefined) return err(`${clash.dir} already uses the folder name ${folder}; folder names are unique`);
  const target = join(root, dir);
  if (existsSync(target)) return err(`${dir} already exists`);
  insideWorkspace(root, target);

  const { exports, scripts, sources, charter } = shape.value;
  const license = rootLicense(root);
  const manifest = {
    name: `${PACKAGE_PREFIX}${folder}`,
    version: "0.0.0",
    private: true,
    description: purpose,
    ...(license === undefined ? {} : { license }),
    type: "module",
    ...(Object.keys(exports).length === 0 ? {} : { exports }),
    ...(Object.keys(scripts).length === 0 ? {} : { scripts }),
  };
  const frontMatter = { kind, name, purpose, imports: [], external: [], ...charter };
  const files = new Map<string, string>([
    ["package.json", `${JSON.stringify(manifest, null, 2)}\n`],
    ["CHARTER.md", `---\n${stringify(frontMatter, { lineWidth: 0 })}---\n\n${charterBody(folder, kind)}\n`],
  ]);
  const code = [...Object.values(exports), ...sources];
  if (code.length > 0) {
    files.set("tsconfig.json", TSCONFIG);
    for (const path of code) files.set(path.slice(2), "export {};\n");
  }

  mkdirSync(join(root, area), { recursive: true });
  // Not recursive: fails if the folder appeared meanwhile, so nothing is overwritten.
  mkdirSync(target);
  try {
    for (const [path, content] of files) {
      mkdirSync(dirname(join(target, path)), { recursive: true });
      writeFileSync(join(target, path), content, { flag: "wx" });
    }
  } catch (error) {
    rmSync(target, { recursive: true, force: true });
    throw error;
  }
  return ok(dir);
}
