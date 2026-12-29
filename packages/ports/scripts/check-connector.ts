// Runs the conformance suite of one interface against the connector in a folder:
// `node check-connector.ts <kind> <folder>`. The folder's `conformance.ts` exports `open`.
// The script starts itself again with `--permission` and an empty environment, and runs the suite there.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type OpenWorkSource, workSourceConformance } from "../src/work-source/conformance.ts";
import { type OpenRuntime, workerRuntimeConformance } from "../src/worker-runtime/conformance.ts";
import type { RuntimeValues } from "../src/worker-runtime/index.ts";

const SUITES = new Map<string, (label: string, open: unknown) => void>([
  ["work-source", (label, open) => workSourceConformance(label, open as OpenWorkSource)],
  ["worker-runtime", (label, open) => workerRuntimeConformance(label, open as OpenRuntime<RuntimeValues>)],
]);

function refuse(message: string): never {
  console.error(message);
  process.exit(1);
}

const [kind = "", folder = "", locked] = process.argv.slice(2);
const suite = SUITES.get(kind);
if (suite === undefined || folder === "") {
  refuse(`Usage: check-connector.ts <kind> <folder>. The known kinds are: ${[...SUITES.keys()].join(", ")}.`);
}

// Only this script passes `--locked`. A caller's own `--permission` doesn't make this the locked process.
if (locked !== "--locked") {
  if (process.permission?.has("child") === false) {
    refuse("Node's permissions don't let this script start its locked process.");
  }
  if (!existsSync(join(folder, "conformance.ts"))) refuse(`There is no conformance.ts in ${folder}.`);
  const real = realpathSync(folder);
  const readable = [real, join(import.meta.dirname, "..")];
  // Node reads a `*` in a permission path as a wildcard, even where it is part of a name.
  const wildcard = readable.find((path) => path.includes("*"));
  if (wildcard !== undefined) refuse(`${wildcard} can't be locked: Node's permissions read its * as a wildcard.`);
  const entries = readdirSync(real, { recursive: true, withFileTypes: true });
  const modules = entries.find((entry) => entry.name === "node_modules");
  if (modules !== undefined) {
    refuse(`${join(modules.parentPath, modules.name)} can't be there: a connector uses only Node's own modules.`);
  }
  // The lock follows a symbolic link out of the folders it allows.
  const link = entries.find((entry) => entry.isSymbolicLink());
  if (link !== undefined) {
    refuse(`${join(link.parentPath, link.name)} is a symbolic link. A connector's folder can't hold one.`);
  }
  const locked = spawnSync(
    process.execPath,
    [
      "--permission",
      ...readable.map((path) => `--allow-fs-read=${path}`),
      import.meta.filename,
      kind,
      real,
      "--locked",
    ],
    { cwd: real, env: {}, stdio: "inherit" },
  );
  process.exit(locked.status === 0 ? 0 : 1);
}

async function load(file: string): Promise<{ connector?: unknown; open?: unknown }> {
  return import(pathToFileURL(file).href).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    refuse(`Could not load ${file}: ${message.replace(/\s*[\r\n]\s*/g, " ")}`);
  });
}

if (kind === "work-source") {
  const entry = join(folder, "index.ts");
  const { connector } = await load(entry);
  const fields =
    typeof connector === "object" && connector !== null && Object.getPrototypeOf(connector) === Object.prototype
      ? Object.getOwnPropertyDescriptors(connector)
      : undefined;
  const id: unknown = fields?.id?.value;
  if (typeof id !== "string" || typeof fields?.title?.value !== "string" || typeof fields?.open?.value !== "function") {
    refuse(`${entry} must export a plain object \`connector\` with id, title and open.`);
  }
  if (id !== basename(folder)) refuse(`${entry} must use the folder name as its connector id.`);
}

const file = join(folder, "conformance.ts");
const { open } = await load(file);
if (typeof open !== "function") refuse(`${file} exports no function \`open\`.`);
suite(kind, open);
