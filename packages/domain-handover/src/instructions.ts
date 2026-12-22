// Parameter validation patterns, structured instruction validation and plain-text rendering.

import {
  type BindingFacts,
  checkRules,
  formats,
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

export const OWNER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const REPOSITORY_NAME_PATTERN =
  /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,127}|\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,126}|\.\.[A-Za-z0-9._-]{1,126})$/;
export const BINDING_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const CONNECTOR_NAME_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
export const COMMAND_LINE_PATTERN = /^[\x21-\x7E](?:[\x20-\x7E]{0,2046}[\x21-\x7E])?$/;
export const SAFE_PROSE_PATTERN =
  /^[\x20-\x7E\u00A0-\u061B\u061D-\u200D\u2010-\u2027\u202F-\u2065\u206A-\uD7FF\uE000-\u{10FFFF}]+$/u;
export const HTTPS_HOST_PATTERN = /^(?!.*\.\.)[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::[1-9][0-9]{0,4})?$/;

const DNS_LABEL_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const HTTPS_URL_AUTHORITY_PATTERN =
  /^https:\/\/([A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)(?::([1-9][0-9]{0,4}))?(?:[/?#].*)?$/;
const HOST_PORT_SPLIT_PATTERN = /^([A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)(?::([1-9][0-9]{0,4}))?$/;

export type ParameterField = "bindingRef" | "detectionId" | "connector" | "owner" | "repository" | "binding";

/** Closed rejection reasons; untrusted input text is never echoed. */
export type InstructionRejection =
  | { readonly rejected: "invalid_parameter"; readonly field: ParameterField }
  | { readonly rejected: "unsafe_text"; readonly field: string }
  | { readonly rejected: "invalid_command"; readonly index: number }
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
  /** Optional binding facts from project settings, checked against strict patterns and matched to `recipe.bindingRef`. */
  readonly binding?: BindingFacts;
  /** Structured diagnosis findings from the initial observation in `preparing`, when `unmet`. */
  readonly missing?: readonly ObservationDiagnosis[];
  /** Trusted notice placed before the goal (for example, unsupported action handover fallback or unknown initial state). */
  readonly preamble?: string;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** True when `text` is well-formed UTF-16 containing no control, line-separator or bidirectional characters. */
function isCleanText(text: string): boolean {
  return text.length > 0 && text.isWellFormed() && SAFE_PROSE_PATTERN.test(text);
}

function normalizeHostAndPort(hostname: string, port: string | undefined): string | null {
  if (hostname.length === 0 || hostname.length > 253) return null;
  const labels = hostname.split(".");
  if (!labels.every((label) => DNS_LABEL_PATTERN.test(label))) return null;
  const lower = hostname.toLowerCase();
  if (port === undefined) return lower;
  const portNum = Number(port);
  if (!Number.isSafeInteger(portNum) || portNum < 1 || portNum > 65_535) return null;
  return portNum === 443 ? lower : `${lower}:${port}`;
}

function normalizeAllowedHost(entry: string): string | null {
  if (!entry.isWellFormed() || !HTTPS_HOST_PATTERN.test(entry)) return null;
  const match = HOST_PORT_SPLIT_PATTERN.exec(entry);
  if (match === null || match[1] === undefined) return null;
  return normalizeHostAndPort(match[1], match[2]);
}

function parseHttpsUrlHost(url: string): string | null {
  if (url.length === 0 || url.length > 2048 || !isCleanText(url) || !formats.uri(url)) return null;
  const match = HTTPS_URL_AUTHORITY_PATTERN.exec(url);
  if (match === null || match[1] === undefined) return null;
  return normalizeHostAndPort(match[1], match[2]);
}

/**
 * Validates connector binding parameters from project settings before rendering, refusing whitespace,
 * quotes, path traversal and shell metacharacters without echoing rejected values.
 */
export function validateBindingParameters(binding: BindingFacts): Result<BindingFacts, InstructionRejection> {
  if (!isRecord(binding)) return err({ rejected: "invalid_parameter", field: "binding" });
  if (typeof binding.bindingRef !== "string" || !BINDING_NAME_PATTERN.test(binding.bindingRef)) {
    return err({ rejected: "invalid_parameter", field: "bindingRef" });
  }
  if (typeof binding.connector !== "string" || !CONNECTOR_NAME_PATTERN.test(binding.connector)) {
    return err({ rejected: "invalid_parameter", field: "connector" });
  }
  if (binding.owner !== undefined && (typeof binding.owner !== "string" || !OWNER_NAME_PATTERN.test(binding.owner))) {
    return err({ rejected: "invalid_parameter", field: "owner" });
  }
  if (
    binding.repository !== undefined &&
    (typeof binding.repository !== "string" || !REPOSITORY_NAME_PATTERN.test(binding.repository))
  ) {
    return err({ rejected: "invalid_parameter", field: "repository" });
  }
  if (!validateBindingFacts(binding)) {
    return err({ rejected: "invalid_parameter", field: "binding" });
  }
  return ok({
    bindingRef: binding.bindingRef,
    connector: binding.connector,
    status: binding.status,
    previousValue: binding.previousValue,
    ...(binding.valueUpdatedAt === undefined ? {} : { valueUpdatedAt: binding.valueUpdatedAt }),
    ...(binding.owner === undefined ? {} : { owner: binding.owner }),
    ...(binding.repository === undefined ? {} : { repository: binding.repository }),
  });
}

function checkRecipeProse(recipeText: RecipeText): InstructionRejection | null {
  const fields: readonly (readonly [string, string | undefined])[] = [
    ["goal", recipeText.goal],
    ["whyHuman", recipeText.whyHuman],
    ["removal", recipeText.removal],
    ["workingDirectory", recipeText.environment?.workingDirectory],
    ["reportBack", recipeText.reportBack],
  ];
  for (const [name, value] of fields) {
    if (value !== undefined && typeof value === "string" && value.length > 0 && !isCleanText(value)) {
      return { rejected: "unsafe_text", field: name };
    }
  }
  if (Array.isArray(recipeText.success)) {
    for (const item of recipeText.success) {
      if (typeof item === "string" && item.length > 0 && !isCleanText(item)) {
        return { rejected: "unsafe_text", field: "success" };
      }
    }
  }
  if (Array.isArray(recipeText.failureModes)) {
    for (const mode of recipeText.failureModes) {
      if (!isRecord(mode)) continue;
      for (const key of ["symptom", "meaning", "next"] as const) {
        const value = mode[key];
        if (typeof value === "string" && value.length > 0 && !isCleanText(value)) {
          return { rejected: "unsafe_text", field: `failureModes.${key}` };
        }
      }
    }
  }
  return null;
}

/**
 * Merges agent-supplied `HumanStepPreparation` with connector-authored `RecipeText` into structured
 * `Instructions`, failing closed on unsafe prose, shell-unsafe identifiers, malformed commands,
 * non-https links, undeclared link hosts or oversized UTF-8 payloads.
 */
export function renderInstructions(
  preparation: HumanStepPreparation,
  recipeText: RecipeText,
  options?: RenderInstructionsOptions,
): Result<Instructions, InstructionRejection> {
  if (!isRecord(preparation) || !isRecord(preparation.recipe)) {
    return err({ rejected: "invalid_preparation" });
  }
  if (typeof preparation.reason === "string" && preparation.reason.length > 0 && !isCleanText(preparation.reason)) {
    return err({ rejected: "unsafe_text", field: "reason" });
  }
  if (
    preparation.notes !== undefined &&
    typeof preparation.notes === "string" &&
    preparation.notes.length > 0 &&
    !isCleanText(preparation.notes)
  ) {
    return err({ rejected: "unsafe_text", field: "notes" });
  }

  if (typeof preparation.recipe.bindingRef !== "string" || !BINDING_NAME_PATTERN.test(preparation.recipe.bindingRef)) {
    return err({ rejected: "invalid_parameter", field: "bindingRef" });
  }
  if (
    preparation.recipe.variant === "credential_rotate" &&
    (typeof preparation.recipe.detectionId !== "string" || !BINDING_NAME_PATTERN.test(preparation.recipe.detectionId))
  ) {
    return err({ rejected: "invalid_parameter", field: "detectionId" });
  }

  if (!validateHumanStepPreparation(preparation)) {
    return err({ rejected: "invalid_preparation" });
  }
  const prepViolations = checkRules(preparation);
  if (prepViolations.some((v) => v.rule === "human-step-size")) {
    return err({ rejected: "too_large", target: "preparation" });
  }
  if (prepViolations.length > 0) {
    return err({ rejected: "invalid_preparation" });
  }

  if (options?.binding !== undefined) {
    const checkedBinding = validateBindingParameters(options.binding);
    if (!checkedBinding.ok) return checkedBinding;
    if (checkedBinding.value.bindingRef !== preparation.recipe.bindingRef) {
      return err({ rejected: "invalid_parameter", field: "binding" });
    }
  }

  if (options?.preamble !== undefined) {
    if (typeof options.preamble !== "string" || options.preamble.length === 0) {
      return err({ rejected: "invalid_instructions" });
    }
    if (!isCleanText(options.preamble)) {
      return err({ rejected: "unsafe_text", field: "preamble" });
    }
  }

  const allowedHosts = new Set<string>();
  if (options?.allowedHosts !== undefined) {
    if (!Array.isArray(options.allowedHosts)) return err({ rejected: "invalid_allowed_host" });
    for (const rawHost of options.allowedHosts) {
      if (typeof rawHost !== "string") return err({ rejected: "invalid_allowed_host" });
      const normalized = normalizeAllowedHost(rawHost);
      if (normalized === null) return err({ rejected: "invalid_allowed_host" });
      allowedHosts.add(normalized);
    }
  }

  if (options?.missing !== undefined) {
    if (
      !Array.isArray(options.missing) ||
      options.missing.length > 32 ||
      !options.missing.every((item) => validateObservationDiagnosis(item))
    ) {
      return err({ rejected: "invalid_instructions" });
    }
  }

  if (!isRecord(recipeText) || !Array.isArray(recipeText.actions) || recipeText.actions.length === 0) {
    return err({ rejected: "invalid_recipe_text" });
  }
  const proseFault = checkRecipeProse(recipeText);
  if (proseFault !== null) return err(proseFault);

  for (let i = 0; i < recipeText.actions.length; i += 1) {
    const action = recipeText.actions[i];
    if (!isRecord(action)) return err({ rejected: "invalid_recipe_text" });
    if (action.variant === "command") {
      if (typeof action.text !== "string" || !action.text.isWellFormed() || !COMMAND_LINE_PATTERN.test(action.text)) {
        return err({ rejected: "invalid_command", index: i });
      }
    } else if (action.variant === "visit") {
      if (typeof action.what === "string" && action.what.length > 0 && !isCleanText(action.what)) {
        return err({ rejected: "unsafe_text", field: "actions.what" });
      }
      if (typeof action.url !== "string") return err({ rejected: "invalid_url", index: i });
      const urlHost = parseHttpsUrlHost(action.url);
      if (urlHost === null) return err({ rejected: "invalid_url", index: i });
      if (!allowedHosts.has(urlHost)) return err({ rejected: "disallowed_host", index: i });
    } else {
      return err({ rejected: "invalid_recipe_text" });
    }
  }

  if (!validateRecipeText(recipeText)) {
    return err({ rejected: "invalid_recipe_text" });
  }

  const instructions: Instructions = {
    ...(options?.preamble === undefined ? {} : { preamble: options.preamble }),
    goal: recipeText.goal,
    whyHuman: recipeText.whyHuman,
    removal: recipeText.removal,
    environment:
      recipeText.environment.workingDirectory === undefined
        ? { kind: recipeText.environment.kind }
        : { kind: recipeText.environment.kind, workingDirectory: recipeText.environment.workingDirectory },
    actions: recipeText.actions.map((action) =>
      action.variant === "command"
        ? { variant: "command", text: action.text }
        : { variant: "visit", url: action.url, what: action.what },
    ),
    success: [...recipeText.success],
    failureModes: recipeText.failureModes.map((mode) => ({
      symptom: mode.symptom,
      meaning: mode.meaning,
      next: mode.next,
    })),
    reportBack: recipeText.reportBack,
    missing: (options?.missing ?? []).map((item) =>
      item.target === undefined ? { code: item.code } : { code: item.code, target: item.target },
    ),
    agentReason: preparation.reason,
    ...(preparation.notes === undefined ? {} : { agentNotes: preparation.notes }),
  };

  if (!validateInstructions(instructions)) {
    return err({ rejected: "invalid_instructions" });
  }
  const instructionViolations = checkRules(instructions);
  if (instructionViolations.some((v) => v.rule === "human-step-size")) {
    return err({ rejected: "too_large", target: "instructions" });
  }
  if (instructionViolations.length > 0) {
    return err({ rejected: "invalid_instructions" });
  }
  return ok(instructions);
}

/** Renders one trusted human-readable sentence from a closed `ObservationDiagnosis`. */
export function describeDiagnosis(diagnosis: ObservationDiagnosis): string {
  if (!validateObservationDiagnosis(diagnosis)) {
    throw new RangeError("invalid observation diagnosis");
  }
  const target = diagnosis.target;
  switch (diagnosis.code) {
    case "missing_binding":
      return target === undefined
        ? "The connector binding has no stored credential."
        : `Connector binding ${target} has no stored credential.`;
    case "binding_unverified":
      return target === undefined
        ? "The connector binding has not been verified yet."
        : `Connector binding ${target} has not been verified yet.`;
    case "binding_failing":
      return target === undefined
        ? "The connector binding is failing verification."
        : `Connector binding ${target} is failing verification.`;
    case "credential_not_updated":
      return target === undefined
        ? "The stored credential has not been replaced since the leak was detected."
        : `Credential for ${target} has not been replaced since the leak was detected.`;
    case "previous_value_still_valid":
      return target === undefined
        ? "The previous credential is still accepted by the external system; revoke it."
        : `The previous credential for ${target} is still accepted by the external system; revoke it.`;
    case "invalid_private_key":
      return target === undefined
        ? "The configured private key is invalid."
        : `The private key for ${target} is invalid.`;
    case "app_credentials_invalid":
      return target === undefined
        ? "The application credentials were rejected."
        : `Application credentials for ${target} were rejected.`;
    case "installation_not_found":
      return target === undefined
        ? "No application installation was found."
        : `No application installation was found for ${target}.`;
    case "installation_suspended":
      return target === undefined
        ? "The application installation is suspended."
        : `The application installation for ${target} is suspended.`;
    case "missing_permission":
      return target === undefined ? "A required permission is missing." : `Missing required permission: ${target}.`;
    case "excessive_permission":
      return target === undefined
        ? "An excessive permission is granted; remove it."
        : `Excessive permission granted: ${target}; remove it.`;
    case "repository_not_accessible":
      return target === undefined
        ? "The target repository is not accessible to the installation."
        : `Repository ${target} is not accessible to the installation.`;
    case "poc_protection_not_enforced":
      return target === undefined
        ? "Branch protection and required checks are not enforced."
        : `Branch protection and required checks are not enforced on ${target}.`;
    case "oauth_token_rejected":
      return target === undefined ? "The configured token was rejected." : `The token for ${target} was rejected.`;
    case "organization_mismatch":
      return target === undefined
        ? "The credential belongs to a different organization."
        : `The credential does not belong to expected organization ${target}.`;
    case "team_not_accessible":
      return target === undefined
        ? "The target team is not accessible with the configured credential."
        : `Team ${target} is not accessible with the configured credential.`;
    case "health_check_failed":
      return target === undefined
        ? "The connector health check failed."
        : `The connector health check failed for ${target}.`;
  }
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

function allStringsWellFormed(value: unknown): boolean {
  if (typeof value === "string") return value.isWellFormed();
  if (Array.isArray(value)) return value.every(allStringsWellFormed);
  if (isRecord(value)) return Object.values(value).every(allStringsWellFormed);
  return true;
}

/**
 * Renders one plain-text instruction message for channels without rich content. Commands appear on
 * their own lines with no prompt character, and agent prose is isolated under "From the agent:".
 */
export function instructionsText(instructions: Instructions): string {
  if (
    !validateInstructions(instructions) ||
    checkRules(instructions).length > 0 ||
    !allStringsWellFormed(instructions)
  ) {
    throw new RangeError("invalid instructions");
  }

  const lines: string[] = [];
  if (instructions.preamble !== undefined) {
    lines.push(instructions.preamble, "");
  }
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
    for (const item of instructions.missing) {
      lines.push(`- ${describeDiagnosis(item)}`);
    }
  }
  lines.push("", "Steps:");
  for (const action of instructions.actions) {
    if (action.variant === "command") {
      lines.push(action.text);
    } else {
      lines.push(`Open: ${action.url}`, `  ${action.what}`);
    }
  }
  lines.push("", "What success looks like:");
  for (const item of instructions.success) {
    lines.push(`- ${item}`);
  }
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
  if (instructions.agentNotes !== undefined) {
    lines.push(`Notes: ${instructions.agentNotes}`);
  }
  return lines.join("\n");
}
