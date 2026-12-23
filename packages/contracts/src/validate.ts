// Schema-bound contract validation: runs a registered schema's generated validator and the
// cross-field rules together under that schemaId, so no caller can skip the rules. Served MCP
// tools delegate their input and output validation through this entry point.

import type { ErrorObject } from "ajv";
import mcpCatalogue from "../documents/mcp-catalogue.v1.json" with { type: "json" };
import {
  DECLARED_FIELD_NAMES,
  type RegisteredSchemaId,
  SCHEMA_VALIDATORS,
  type SchemaValidator,
} from "../documents/schema-validators.ts";
import { type ToolCatalogueEntry, validateToolCatalogueEntry } from "../generated/index.ts";
import { checkRules, type RuleContext, type RuleViolation } from "./rules.ts";

export type { RegisteredSchemaId } from "../documents/schema-validators.ts";

/** Result of running a schema's generated validator together with cross-field rules. */
export type ContractValidationResult =
  | { readonly ok: true; readonly schemaErrors: readonly []; readonly violations: readonly [] }
  | { readonly ok: false; readonly schemaErrors: readonly string[]; readonly violations: readonly RuleViolation[] };

/** A served tool name from the generated MCP tool catalogue. */
export type ServedToolName = (typeof mcpCatalogue.tools)[number]["name"];

function catalogue(): readonly ToolCatalogueEntry[] {
  const tools: readonly unknown[] = mcpCatalogue.tools;
  if (!tools.every((entry) => validateToolCatalogueEntry(entry))) throw new Error("Invalid tool catalogue");
  return tools;
}
/** Every entry of the generated MCP tool catalogue. */
export const toolCatalogue = catalogue();

interface ToolSchemas {
  readonly inputSchemaId: string;
  readonly outputSchemaId: string;
}

const TOOL_SCHEMAS: ReadonlyMap<string, ToolSchemas> = new Map(
  mcpCatalogue.tools.map((entry) => [
    entry.name,
    { inputSchemaId: entry.inputSchemaId, outputSchemaId: entry.outputSchemaId },
  ]),
);

function formatSchemaErrors(errors: readonly ErrorObject[] | null | undefined): readonly string[] {
  if (errors === undefined || errors === null || errors.length === 0) return ["schema validation failed"];
  return errors.map((e) => {
    const extra: unknown = e.params.additionalProperty;
    const text = `${e.instancePath || "/"} ${e.message ?? "is invalid"}`;
    return typeof extra === "string" ? `${text}: ${extra}` : text;
  });
}

function lookupValidator(schemaId: string): SchemaValidator | undefined {
  if (!Object.hasOwn(SCHEMA_VALIDATORS, schemaId)) return undefined;
  return SCHEMA_VALIDATORS[schemaId as RegisteredSchemaId];
}

/**
 * Validates `value` against the registered schema named by `schemaId` and then runs every
 * cross-field rule bound to that `schemaId`. Unknown schema IDs are refused.
 */
export function validateContract(
  schemaId: string,
  value: unknown,
  context: Omit<RuleContext, "schemaId"> = {},
): ContractValidationResult {
  const validator = lookupValidator(schemaId);
  if (validator === undefined) {
    return { ok: false, schemaErrors: [`unknown schema ${schemaId}`], violations: [] };
  }
  if (!validator(value)) {
    return { ok: false, schemaErrors: formatSchemaErrors(validator.errors), violations: [] };
  }
  const violations = checkRules(value, { ...context, schemaId });
  if (violations.length > 0) {
    return { ok: false, schemaErrors: [], violations };
  }
  return { ok: true, schemaErrors: [], violations: [] };
}

/** Temporal declarations use the first matching schema. A rule failure on that shape is final. */
export function contractErrors(
  schemaIds: readonly [RegisteredSchemaId, ...RegisteredSchemaId[]],
  value: unknown,
  context?: Omit<RuleContext, "schemaId">,
): readonly string[] {
  const errors: string[] = [];
  for (const schemaId of schemaIds) {
    const result = validateContract(schemaId, value, context);
    if (result.ok) return [];
    if (result.schemaErrors.length === 0) return result.violations.map((v) => `${v.rule}: ${v.what}`);
    errors.push(...result.schemaErrors);
  }
  return errors;
}

const ARRAY_INDEX = /^(0|[1-9][0-9]*)$/;

function safeJsonPath(path: string): string {
  if (path === "" || path === "/") return "/";
  const segments = path.split("/").slice(1);
  const safe = segments.map((raw) => {
    const seg = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    return ARRAY_INDEX.test(seg) || DECLARED_FIELD_NAMES.has(seg) ? raw : "*";
  });
  return `/${safe.join("/")}`;
}

/**
 * Validates an activity result against its declared output schema(s) and cross-field rules,
 * reporting only schema keywords or rule names and paths made of declared field names and array
 * indexes so no result value or unexpected property name is ever repeated.
 */
export function contractResultErrors(
  schemaIds: readonly [RegisteredSchemaId, ...RegisteredSchemaId[]],
  value: unknown,
  context?: Omit<RuleContext, "schemaId">,
): readonly string[] {
  const errors: string[] = [];
  for (const schemaId of schemaIds) {
    const validator = lookupValidator(schemaId);
    if (validator === undefined) {
      errors.push("unknown-schema: /");
      continue;
    }
    if (!validator(value)) {
      const ajvErrors = validator.errors;
      if (ajvErrors === undefined || ajvErrors === null || ajvErrors.length === 0) {
        errors.push("/ schema");
      } else {
        for (const e of ajvErrors) {
          errors.push(`${safeJsonPath(e.instancePath)} ${e.keyword}`);
        }
      }
      continue;
    }
    const violations = checkRules(value, { ...context, schemaId });
    if (violations.length === 0) return [];
    return violations.map((v) => `${v.rule}: ${safeJsonPath(v.path)}`);
  }
  return errors;
}

/** Validates an input payload for a served MCP tool against its declared input schema and cross-field rules. */
export function validateToolInput(
  toolName: string,
  value: unknown,
  context: Omit<RuleContext, "schemaId"> = {},
): ContractValidationResult {
  const tool = TOOL_SCHEMAS.get(toolName);
  if (tool === undefined) {
    return { ok: false, schemaErrors: [`unknown served tool ${toolName}`], violations: [] };
  }
  return validateContract(tool.inputSchemaId, value, context);
}

/** Validates an output payload for a served MCP tool against its declared output schema and cross-field rules. */
export function validateToolOutput(
  toolName: string,
  value: unknown,
  context: Omit<RuleContext, "schemaId"> = {},
): ContractValidationResult {
  const tool = TOOL_SCHEMAS.get(toolName);
  if (tool === undefined) {
    return { ok: false, schemaErrors: [`unknown served tool ${toolName}`], violations: [] };
  }
  return validateContract(tool.outputSchemaId, value, context);
}
