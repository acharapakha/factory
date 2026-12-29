// Entry ".": generated types and one `validate<Name>` per schema, the settings key metadata, the
// hand-written generics, the cross-field rules that run after a schema check, and the string
// formats the validators use.
import { dateTime } from "./formats.ts";

export const QUESTION_TOOL = "pipeline_ask";
export const QUESTION_DENY = `tool:${QUESTION_TOOL}`;

export * from "../generated/index.ts";
export * from "../generated/settings/keys.ts";
export {
  ActivityContractError,
  type ActivityContractErrorCode,
  type ActivityHandler,
  type ImplementedActivity,
  implementActivity,
  registerActivities,
} from "./activity.ts";
export { buildAttachCommand } from "./attach.ts";
export { default as formats } from "./formats.ts";
export type { Command, Content, FactEvent, MachineCommand, MachineFactEvent } from "./generics.ts";
export {
  HUMAN_STEP_RECIPES,
  type HumanStepCapability,
  type HumanStepRecipeMeta,
  type HumanStepRecipeName,
  type SetupGuide,
} from "./human-desk.ts";
export { foldLiteralRoot, foldPath, foldPlainPath, unsupportedGlobSyntax } from "./policy/paths.ts";
export { type ClientPrincipal, OWNER_CHANNELS, validateClientPrincipal } from "./principal.ts";
export { decodeProblemCore, HTTP_STATUS, type KnownProblemCode, problemType } from "./problems.ts";
export {
  checkAcceptedRevisionLabels,
  checkGateVerdict,
  checkRules,
  checkSessionProbeResult,
  checkStagedAdoption,
  checkUsageCorrections,
  PROJECT_PROBLEMS,
  RULE_REPORT_CAP,
  RULES,
  type RuleContext,
  type RuleMeter,
  type RuleName,
  type RuleViolation,
} from "./rules.ts";
export { settingsApplyPoint } from "./settings.ts";
export {
  compareDurations,
  compareSettings,
  isOrderedSettingsKey,
  isWidenableSettingsKey,
  type OrderedSettingsKey,
  type SettingsComparison,
  type SettingsConflict,
} from "./settings-order.ts";
export { checkSignal, SignalContractError } from "./signal.ts";
export {
  type ContractValidationResult,
  type RegisteredSchemaId,
  type ServedToolName,
  toolCatalogue,
  validateContract,
  validateToolInput,
  validateToolOutput,
} from "./validate.ts";

/** Convert a canonical wire instant to whole UTC milliseconds. */
export function epochMilliseconds(value: string): number | undefined {
  return dateTime(value) ? Date.parse(value) : undefined;
}

/** Largest count accepted in one turn usage report. */
export const MAX_TURN_USAGE_COUNT = 1e10;

export { checkPackNumber, checkWorkTypePackRules } from "./rules-pack.ts";
