import {
  checkRules,
  type SessionAssembly,
  type ToolCatalogueEntry,
  validateId,
  validateToolCatalogueEntry,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import type { CompiledPolicy } from "./compile.ts";

/** Match the exact assembled versions before applying live restrictions. A deny cannot hide a bad assembly. */
export function filterAuthorizedTools(
  assembly: Pick<SessionAssembly, "resolvedComponents" | "toolSchemaRefs">,
  policy: Pick<CompiledPolicy, "hardDeny">,
  catalogue: readonly ToolCatalogueEntry[],
  handlers: ReadonlySet<string>,
): Result<readonly string[], "unknown_tool" | "access_denied"> {
  if (!Array.isArray(policy.hardDeny) || !policy.hardDeny.every(validateId)) return err("access_denied");
  const denied = new Set(policy.hardDeny);
  const schemas = new Set(assembly.toolSchemaRefs);
  const allowed = new Set<string>();
  for (const component of assembly.resolvedComponents) {
    if (component.kind !== "tool") continue;
    const matches = catalogue.filter((entry) => entry.name === component.family && entry.version === component.version);
    const entry = matches[0];
    if (!entry || matches.length !== 1 || !schemas.has(entry.inputSchemaId) || !schemas.has(entry.outputSchemaId)) {
      return err("unknown_tool");
    }
    if (!validateToolCatalogueEntry(entry) || entry.audience !== "run" || checkRules(entry).length > 0)
      return err("access_denied");
    if (denied.has(`tool:${entry.name}`) || entry.effects.some((effect) => denied.has(`effect:${effect}`))) continue;
    if (handlers.has(entry.name)) allowed.add(entry.name);
  }
  return ok([...allowed].sort());
}
