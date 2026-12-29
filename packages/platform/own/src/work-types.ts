import { createReadStream, type Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import {
  type CommonPackDefaults,
  checkPackNumber,
  checkRules,
  checkWorkTypePackRules,
  type RoleDefinition,
  type ToolCatalogueEntry,
  validateId,
  validateWorkTypePackEntry,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { isScalar, parseDocument, visit } from "yaml";

const MAX_BYTES = 64 * 1024;
type CheckRunnable = (entry: WorkTypePackEntry) => string | undefined;
interface Packs {
  readonly common: CommonPackDefaults;
  readonly roles: readonly RoleDefinition[];
  readonly catalogue: readonly ToolCatalogueEntry[];
  readonly workTypes: readonly WorkTypePackEntry[];
}

async function checkEntry(
  folder: string,
  file: Dirent,
  name: string,
  shipped: ReadonlySet<string>,
  packs: Packs,
  checkRunnable: CheckRunnable,
) {
  if (shipped.has(name)) return "the factory already ships that name";
  if (!file.isFile()) return "the file must be a regular file";
  let value: unknown;
  let invalidNumber = false;
  try {
    const bytes = await buffer(createReadStream(join(folder, file.name), { end: MAX_BYTES }));
    if (bytes.length > MAX_BYTES) return "the file is larger than 64 KiB";
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const document = parseDocument(text, { strict: true });
    if (document.errors.length || document.warnings.length) return "the file is not valid YAML";
    visit(document, (_, node) => {
      if (isScalar(node) && typeof node.value === "number")
        checkPackNumber(node.value, node.source, 0, () => {
          invalidNumber = true;
        });
    });
    value = document.toJS({ maxAliasCount: 0 });
  } catch {
    return "the file could not be read as UTF-8 YAML";
  }
  if (invalidNumber) return "the file contains a number that is not a safe integer";
  if (!validateWorkTypePackEntry(value)) return "the file does not match the work type format";
  if (value.definition.typeId !== name) return "the definition name does not match the file name";
  const [issue] = checkRules(value);
  if (issue?.rule === "work-graph") return "the definition has an invalid stage graph";
  if (issue) return "the definition violates work type rules";
  let permission: string | undefined;
  checkWorkTypePackRules(value, packs.common, packs.roles, packs.catalogue, shipped, (rule, _path, what) => {
    // Catalogue diagnostics may quote unknown tool, role or work type names from the file.
    permission ??=
      what === "shipping effects or gates conflict with the merge policy"
        ? what
        : rule === "pack-tool-permissions"
          ? "an effect or tool exceeds stage or role permissions"
          : `it fails ${rule}`;
  });
  if (permission) return permission;
  return checkRunnable(value) ?? value;
}

/** Read own types once for new starts, with a public refusal for each unusable name. */
export async function loadOwnWorkTypes(
  root: string | undefined,
  packs: Packs,
  checkRunnable: CheckRunnable,
  report = (_line: string) => {},
) {
  const entries: WorkTypePackEntry[] = [];
  const refused = new Map<string, string>();
  if (!root?.trim()) return { entries, refused };
  const folder = join(root, "work-types");
  const files = await readdir(folder, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") report("The own work types folder could not be read.");
    return [];
  });
  const shipped = new Set(packs.workTypes.map(({ definition }) => definition.typeId));
  for (const file of files.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!file.name.endsWith(".yaml")) continue;
    const name = file.name.slice(0, -5);
    if (!validateId(name)) {
      report("An own work type file has an invalid name.");
      continue;
    }
    const result = await checkEntry(folder, file, name, shipped, packs, checkRunnable);
    if (typeof result === "string") {
      const named = `Own work type "${name}" can't be used because ${result}.`;
      // The same sentence must fit the API problem title.
      const reason = named.length <= 200 ? named : `Own work type "${name}" failed validation.`;
      report(reason);
      if (!shipped.has(name)) refused.set(name, reason);
    } else entries.push(result);
  }
  return { entries, refused };
}
