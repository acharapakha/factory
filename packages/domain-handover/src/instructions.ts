// Strict identifier checks, host allowlists, instruction validation and plain-text rendering.

import {
  type BindingFacts,
  checkRules,
  type HumanStepPreparation,
  type Instructions,
  type ObservationDiagnosis,
  type RecipeText,
  validateBindingFacts,
  validateHumanStepPreparation,
  validateInstructions,
  validateObservationDiagnosis,
  validateRecipeText,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-kernel";

/** Stricter than contract Id: forbids `~` so binding and detection IDs stay shell-safe. */
export const BINDING_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const HTTPS_HOST_PATTERN = /^(?!.*\.\.)[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::[1-9][0-9]{0,4})?$/;

const DNS_LABEL_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const HTTPS_URL_AUTHORITY_PATTERN =
  /^https:\/\/([A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)(?::([1-9][0-9]{0,4}))?(?:[/?#].*)?$/;
const HOST_PORT_SPLIT_PATTERN = /^([A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)(?::([1-9][0-9]{0,4}))?$/;

const SCHEME_PREFIX_PATTERN = /^(?:https?|ftp|file|mailto|javascript|data):/i;
const PERMISSION_TARGET_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,63}(?::[A-Za-z][A-Za-z0-9_.-]{0,31})?$/;
const ORG_OR_TEAM_TARGET_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
// Owner segment before `/` forbids `.` so bare domain/path values (for example `evil.example/reset`) are refused.
const REPO_TARGET_PATTERN =
  /^(?:[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/)?(?:[A-Za-z0-9][A-Za-z0-9._-]{0,127}|\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,126}|\.\.[A-Za-z0-9._-]{1,126})$/;

const DIAGNOSIS_TARGET_PATTERN: Readonly<Record<ObservationDiagnosis["code"], RegExp>> = {
  missing_binding: BINDING_NAME_PATTERN,
  binding_unverified: BINDING_NAME_PATTERN,
  binding_failing: BINDING_NAME_PATTERN,
  credential_not_updated: BINDING_NAME_PATTERN,
  previous_value_still_valid: BINDING_NAME_PATTERN,
  invalid_private_key: BINDING_NAME_PATTERN,
  app_credentials_invalid: BINDING_NAME_PATTERN,
  installation_not_found: BINDING_NAME_PATTERN,
  installation_suspended: BINDING_NAME_PATTERN,
  missing_permission: PERMISSION_TARGET_PATTERN,
  excessive_permission: PERMISSION_TARGET_PATTERN,
  repository_not_accessible: REPO_TARGET_PATTERN,
  poc_protection_not_enforced: REPO_TARGET_PATTERN,
  oauth_token_rejected: BINDING_NAME_PATTERN,
  organization_mismatch: ORG_OR_TEAM_TARGET_PATTERN,
  team_not_accessible: ORG_OR_TEAM_TARGET_PATTERN,
  health_check_failed: BINDING_NAME_PATTERN,
};

const DIAGNOSIS_TEXT: Readonly<Record<ObservationDiagnosis["code"], (target?: string) => string>> = {
  missing_binding: (t) => `${t ? `Connector binding ${t}` : "The connector binding"} has no stored credential.`,
  binding_unverified: (t) => `${t ? `Connector binding ${t}` : "The connector binding"} has not been verified yet.`,
  binding_failing: (t) => `${t ? `Connector binding ${t}` : "The connector binding"} is failing verification.`,
  credential_not_updated: (t) =>
    `${t ? `Credential for ${t}` : "The stored credential"} has not been replaced since the leak was detected.`,
  previous_value_still_valid: (t) =>
    `The previous credential${t ? ` for ${t}` : ""} is still accepted by the external system; revoke it.`,
  invalid_private_key: (t) => `The ${t ? `private key for ${t}` : "configured private key"} is invalid.`,
  app_credentials_invalid: (t) =>
    `${t ? `Application credentials for ${t}` : "The application credentials"} were rejected.`,
  installation_not_found: (t) => `No application installation was found${t ? ` for ${t}` : ""}.`,
  installation_suspended: (t) => `The application installation${t ? ` for ${t}` : ""} is suspended.`,
  missing_permission: (t) => (t ? `Missing required permission: ${t}.` : "A required permission is missing."),
  excessive_permission: (t) =>
    t ? `Excessive permission granted: ${t}; remove it.` : "An excessive permission is granted; remove it.",
  repository_not_accessible: (t) =>
    `${t ? `Repository ${t}` : "The target repository"} is not accessible to the installation.`,
  poc_protection_not_enforced: (t) => `Branch protection and required checks are not enforced${t ? ` on ${t}` : ""}.`,
  oauth_token_rejected: (t) => `The ${t ? `token for ${t}` : "configured token"} was rejected.`,
  organization_mismatch: (t) =>
    t
      ? `The credential does not belong to expected organization ${t}.`
      : "The credential belongs to a different organization.",
  team_not_accessible: (t) =>
    `${t ? `Team ${t}` : "The target team"} is not accessible with the configured credential.`,
  health_check_failed: (t) => `The connector health check failed${t ? ` for ${t}` : ""}.`,
};

export type ParameterField = "bindingRef" | "detectionId" | "binding";

/** Closed rejection reasons; untrusted input text is never echoed. */
export type InstructionRejection =
  | { readonly rejected: "invalid_parameter"; readonly field: ParameterField }
  | { readonly rejected: "invalid_url"; readonly index: number }
  | { readonly rejected: "disallowed_host"; readonly index: number }
  | { readonly rejected: "invalid_allowed_host" }
  | { readonly rejected: "too_large"; readonly target: "preparation" | "instructions" }
  | { readonly rejected: "invalid_preparation" }
  | { readonly rejected: "invalid_recipe_text" }
  | { readonly rejected: "invalid_instructions" };

export interface RenderInstructionsOptions {
  /** Connector-declared HTTPS hosts (`host` or `host:port`) permitted in `visit` actions. */
  readonly allowedHosts?: readonly string[];
  /** Structured diagnosis findings from the initial observation in `preparing`, when `unmet`. */
  readonly missing?: readonly ObservationDiagnosis[];
  /** Trusted notice placed before the goal (for example, unsupported action handover fallback or unknown initial state). */
  readonly preamble?: string;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function allStringsWellFormed(value: unknown): boolean {
  if (typeof value === "string") return value.isWellFormed();
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (!(i in value) || !allStringsWellFormed(value[i])) return false;
    }
    return true;
  }
  if (isRecord(value)) return Object.values(value).every(allStringsWellFormed);
  return true;
}

function normalizeHostAndPort(hostname: string, port: string | undefined): string | null {
  if (hostname.length === 0 || hostname.length > 253) return null;
  if (!hostname.split(".").every((label) => DNS_LABEL_PATTERN.test(label))) return null;
  const lower = hostname.toLowerCase();
  if (port === undefined) return lower;
  const portNum = Number(port);
  if (!Number.isSafeInteger(portNum) || portNum < 1 || portNum > 65_535) return null;
  return portNum === 443 ? lower : `${lower}:${port}`;
}

function normalizeAllowedHost(entry: string): string | null {
  if (!entry.isWellFormed() || !HTTPS_HOST_PATTERN.test(entry)) return null;
  const match = HOST_PORT_SPLIT_PATTERN.exec(entry);
  return match?.[1] === undefined ? null : normalizeHostAndPort(match[1], match[2]);
}

function parseHttpsUrlHost(url: string): string | null {
  const match = HTTPS_URL_AUTHORITY_PATTERN.exec(url);
  return match?.[1] === undefined ? null : normalizeHostAndPort(match[1], match[2]);
}

/** True when `diagnosis` passes the contract validator and its optional target matches the code's identifier shape. */
export function isValidDiagnosis(diagnosis: unknown): diagnosis is ObservationDiagnosis {
  if (!validateObservationDiagnosis(diagnosis)) return false;
  if (diagnosis.target === undefined) return true;
  const { target } = diagnosis;
  if (target.length > 128 || target.includes("//") || SCHEME_PREFIX_PATTERN.test(target)) return false;
  return DIAGNOSIS_TARGET_PATTERN[diagnosis.code].test(target);
}

/**
 * Validates connector binding parameters from project settings before asking a connector guide for
 * recipe text, refusing shell-unsafe IDs and malformed settings without echoing rejected values.
 */
export function validateBindingParameters(binding: BindingFacts): Result<BindingFacts, InstructionRejection> {
  if (!validateBindingFacts(binding)) return err({ rejected: "invalid_parameter", field: "binding" });
  if (!BINDING_NAME_PATTERN.test(binding.bindingRef)) {
    return err({ rejected: "invalid_parameter", field: "bindingRef" });
  }
  return ok({ ...binding });
}

/**
 * Merges agent-supplied `HumanStepPreparation`, required `BindingFacts`, and connector-authored
 * `RecipeText` into structured `Instructions`, enforcing strict IDs, well-formed Unicode, UTF-8
 * byte limits, diagnosis target shapes, and connector HTTPS host allowlists.
 */
export function renderInstructions(
  preparation: HumanStepPreparation,
  binding: BindingFacts,
  recipeText: RecipeText,
  options?: RenderInstructionsOptions,
): Result<Instructions, InstructionRejection> {
  if (!validateHumanStepPreparation(preparation) || !allStringsWellFormed(preparation)) {
    return err({ rejected: "invalid_preparation" });
  }
  if (!BINDING_NAME_PATTERN.test(preparation.recipe.bindingRef)) {
    return err({ rejected: "invalid_parameter", field: "bindingRef" });
  }
  if (
    preparation.recipe.variant === "credential_rotate" &&
    !BINDING_NAME_PATTERN.test(preparation.recipe.detectionId)
  ) {
    return err({ rejected: "invalid_parameter", field: "detectionId" });
  }
  const prepViolations = checkRules(preparation);
  if (prepViolations.some((v) => v.rule === "human-step-size")) {
    return err({ rejected: "too_large", target: "preparation" });
  }
  if (prepViolations.length > 0) return err({ rejected: "invalid_preparation" });

  const checkedBinding = validateBindingParameters(binding);
  if (!checkedBinding.ok) return checkedBinding;
  if (checkedBinding.value.bindingRef !== preparation.recipe.bindingRef) {
    return err({ rejected: "invalid_parameter", field: "binding" });
  }

  const allowedHosts = new Set<string>();
  if (options?.allowedHosts !== undefined) {
    if (!Array.isArray(options.allowedHosts)) return err({ rejected: "invalid_allowed_host" });
    for (let i = 0; i < options.allowedHosts.length; i += 1) {
      const rawHost = options.allowedHosts[i];
      if (!(i in options.allowedHosts) || typeof rawHost !== "string") return err({ rejected: "invalid_allowed_host" });
      const normalized = normalizeAllowedHost(rawHost);
      if (normalized === null) return err({ rejected: "invalid_allowed_host" });
      allowedHosts.add(normalized);
    }
  }

  if (options?.missing !== undefined) {
    if (!Array.isArray(options.missing)) return err({ rejected: "invalid_instructions" });
    for (let i = 0; i < options.missing.length; i += 1) {
      if (!(i in options.missing) || !isValidDiagnosis(options.missing[i])) {
        return err({ rejected: "invalid_instructions" });
      }
    }
  }

  if (!validateRecipeText(recipeText) || !allStringsWellFormed(recipeText)) {
    return err({ rejected: "invalid_recipe_text" });
  }
  for (let i = 0; i < recipeText.actions.length; i += 1) {
    const action = recipeText.actions[i];
    if (action?.variant !== "visit") continue;
    const urlHost = parseHttpsUrlHost(action.url);
    if (urlHost === null) return err({ rejected: "invalid_url", index: i });
    if (!allowedHosts.has(urlHost)) return err({ rejected: "disallowed_host", index: i });
  }

  const instructions: Instructions = {
    ...(options?.preamble === undefined ? {} : { preamble: options.preamble }),
    ...structuredClone(recipeText),
    missing: options?.missing === undefined ? [] : structuredClone([...options.missing]),
    agentReason: preparation.reason,
    ...(preparation.notes === undefined ? {} : { agentNotes: preparation.notes }),
  };

  if (!validateInstructions(instructions) || !allStringsWellFormed(instructions)) {
    return err({ rejected: "invalid_instructions" });
  }
  const instructionViolations = checkRules(instructions);
  if (instructionViolations.some((v) => v.rule === "human-step-size")) {
    return err({ rejected: "too_large", target: "instructions" });
  }
  if (instructionViolations.length > 0) return err({ rejected: "invalid_instructions" });
  return ok(instructions);
}

/** Renders one trusted human-readable sentence from a closed `ObservationDiagnosis`. */
export function describeDiagnosis(diagnosis: ObservationDiagnosis): string {
  if (!isValidDiagnosis(diagnosis)) throw new RangeError("invalid observation diagnosis");
  return DIAGNOSIS_TEXT[diagnosis.code](diagnosis.target);
}

function environmentLabel(kind: Instructions["environment"]["kind"]): string {
  switch (kind) {
    case "host_terminal":
      return "Host terminal";
    case "browser":
      return "Browser";
    case "both":
      return "Host terminal and browser";
  }
}

/**
 * Renders one plain-text instruction message for channels without rich content. Commands appear on
 * their own lines with no prompt character, and agent prose is isolated under "From the agent:".
 */
export function instructionsText(instructions: Instructions): string {
  if (
    !validateInstructions(instructions) ||
    checkRules(instructions).length > 0 ||
    !allStringsWellFormed(instructions) ||
    !instructions.missing.every(isValidDiagnosis)
  ) {
    throw new RangeError("invalid instructions");
  }

  const lines: string[] = [];
  if (instructions.preamble !== undefined) lines.push(instructions.preamble, "");
  lines.push(
    `Goal: ${instructions.goal}`,
    `Why this needs you: ${instructions.whyHuman}`,
    `Avoid next time: ${instructions.removal}`,
    "",
    `Environment: ${environmentLabel(instructions.environment.kind)}`,
  );
  if (instructions.environment.workingDirectory !== undefined) {
    lines.push(`Working directory: ${instructions.environment.workingDirectory}`);
  }
  if (instructions.missing.length > 0) {
    lines.push("", "Current state:");
    for (const item of instructions.missing) lines.push(`- ${describeDiagnosis(item)}`);
  }
  lines.push("", "Steps:");
  for (const action of instructions.actions) {
    lines.push(...(action.variant === "command" ? [action.text] : [`Open: ${action.url}`, `  ${action.what}`]));
  }
  lines.push("", "What success looks like:");
  for (const item of instructions.success) lines.push(`- ${item}`);
  lines.push("", "Known failure modes:");
  if (instructions.failureModes.length === 0) {
    lines.push("- None listed.");
  } else {
    for (const mode of instructions.failureModes) {
      lines.push(`- ${mode.symptom}: ${mode.meaning} Next: ${mode.next}`);
    }
  }
  lines.push(
    "",
    `Report back: ${instructions.reportBack}`,
    "",
    "From the agent:",
    `Reason: ${instructions.agentReason}`,
  );
  if (instructions.agentNotes !== undefined) lines.push(`Notes: ${instructions.agentNotes}`);
  return lines.join("\n");
}
