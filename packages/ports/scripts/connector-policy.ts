import { existsSync, readdirSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";

function refuse(message: string): never {
  throw new Error(message);
}
export function lockOptions(folder: string, kind: string, script: string, canStart: boolean) {
  if (!canStart) {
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
  return {
    args: ["--permission", ...readable.map((path) => `--allow-fs-read=${path}`), script, kind, real, "--locked"],
    cwd: real,
    env: {},
  };
}
export function checkExport(folder: string, connector: unknown, kind: string) {
  const entry = join(folder, "index.ts");
  const fields =
    typeof connector === "object" && connector !== null && Object.getPrototypeOf(connector) === Object.prototype
      ? Object.getOwnPropertyDescriptors(connector)
      : undefined;
  const id: unknown = fields?.id?.value;
  if (typeof id !== "string" || typeof fields?.title?.value !== "string" || typeof fields?.open?.value !== "function") {
    refuse(`${entry} must export a plain object \`connector\` with id, title and open.`);
  }
  if (id !== basename(folder)) refuse(`${entry} must use the folder name as its connector id.`);
  const title: string = fields.title.value;
  if (
    kind === "work-source" &&
    (!title ||
      title !== title.trim() ||
      title.includes(": ") ||
      /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(title) ||
      [...title].length > 34)
  )
    refuse(
      'A tracker title must have 1–34 characters with no surrounding whitespace, control characters, line breaks or ": ".',
    );
}
