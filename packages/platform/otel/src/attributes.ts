// The attribute allowlist. Every exported span and log attribute must be one of these keys and pass its
// key's check; anything else is stripped before export. Identity values are checked with the contract's own
// validators, GenAI keys follow the OpenTelemetry GenAI semantic conventions.

import {
  type Digest,
  HTTP_STATUS,
  type Id,
  validateDigest,
  validateId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import type {
  AssignmentId,
  AttemptId,
  CommandId,
  ItemId,
  ProjectId,
  RunId,
  TurnSeq,
} from "@acharapakha/factory-contracts/kernel";
import {
  EVIDENCE_OUTCOMES,
  type EvidenceOutcome,
  GEN_AI_AGENT_NAMES,
  GEN_AI_OPERATION_NAMES,
  GEN_AI_PROVIDER_NAMES,
  type GenAiAgentName,
  type GenAiOperationName,
  type TelemetryErrorCode,
} from "./names.ts";

export type AttributeValue = string | number | boolean;
export type Check = (value: unknown) => boolean;

/** The identities a span or log carries. `projectId` is always present: `machine` for machine-scoped work. */
export interface IdentityAttrs {
  readonly projectId: ProjectId | "machine";
  readonly itemId?: ItemId;
  readonly stageTraversalId?: Id;
  readonly assignmentId?: AssignmentId;
  readonly runId?: RunId;
  readonly attemptId?: AttemptId;
  readonly attemptGeneration?: number;
  readonly logicalTurnSeq?: TurnSeq;
  readonly operationKey?: string;
  readonly stepId?: Id;
  readonly evidenceId?: Id;
  readonly evidenceOutcome?: EvidenceOutcome;
  readonly requestId?: Id;
  readonly commandId?: CommandId;
  readonly itemManifestId?: Id;
  readonly assemblyDigest?: Digest;
  readonly labelU?: boolean;
  readonly labelS?: boolean;
}

export interface GenAiSpanAttrs extends IdentityAttrs {
  readonly operationName: GenAiOperationName;
  readonly providerName?: string;
  /** A model identifier, such as `claude-opus-4`. */
  readonly requestModel: string;
  readonly agentName?: GenAiAgentName;
  /** The published MCP catalogue has no active tools yet. */
  readonly toolName?: never;
}

export interface GenAiUsageResult {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cacheReadInputTokens?: number;
  readonly cacheCreationInputTokens?: number;
  readonly responseModel?: string;
  readonly errorType?: TelemetryErrorCode;
}

/** The attributes a log record carries: its identities and, for a failure, its error code. */
export interface LogAttrs extends IdentityAttrs {
  readonly errorType?: TelemetryErrorCode;
}

const SERVING_BUILD = /^[A-Za-z0-9._+-]{1,64}$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const oneOf =
  (values: readonly string[]): Check =>
  (value) =>
    typeof value === "string" && values.includes(value);
const matches =
  (pattern: RegExp): Check =>
  (value) =>
    typeof value === "string" && pattern.test(value);
const count: Check = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const flag: Check = (value) => typeof value === "boolean";
const id: Check = (value) => validateId(value);
const project: Check = (value) => value === "machine" || validateProjectId(value);
const errorCode: Check = (value) => typeof value === "string" && Object.hasOwn(HTTP_STATUS, value);

export const isServingBuild = matches(SERVING_BUILD);
export const isModelId = matches(MODEL_ID);

/** Every key a span or log attribute may have, with its check. */
export const ALLOWED_ATTRIBUTES: Readonly<Record<string, Check>> = {
  "factory.project_id": project,
  "factory.serving_build": isServingBuild,
  "factory.item_id": id,
  "factory.stage_traversal_id": id,
  "factory.assignment_id": id,
  "factory.run_id": id,
  "factory.attempt_id": id,
  "factory.attempt_generation": count,
  "factory.logical_turn_seq": count,
  "factory.operation_key": id,
  "factory.step_id": id,
  "factory.evidence_id": id,
  "factory.evidence_outcome": oneOf(EVIDENCE_OUTCOMES),
  "factory.request_id": id,
  "factory.command_id": id,
  "factory.item_manifest_id": id,
  "factory.assembly_digest": (value) => validateDigest(value),
  "factory.label_u": flag,
  "factory.label_s": flag,
  "temporal.workflow_id": id,
  "temporal.run_id": id,
  "temporal.activity_id": id,
  "gen_ai.operation.name": oneOf(GEN_AI_OPERATION_NAMES),
  "gen_ai.provider.name": oneOf(GEN_AI_PROVIDER_NAMES),
  "gen_ai.request.model": isModelId,
  "gen_ai.response.model": isModelId,
  "gen_ai.usage.input_tokens": count,
  "gen_ai.usage.output_tokens": count,
  "gen_ai.usage.cache_read.input_tokens": count,
  "gen_ai.usage.cache_creation.input_tokens": count,
  "gen_ai.agent.name": oneOf(GEN_AI_AGENT_NAMES),
  "gen_ai.conversation.id": id,
  "gen_ai.tool.name": () => false,
  "error.type": errorCode,
};

/** Checks one attribute against the allowlist. */
export function allowed(key: string, value: unknown, traceProviderNames?: readonly string[]): value is AttributeValue {
  if (key === "gen_ai.provider.name" && traceProviderNames)
    return typeof value === "string" && traceProviderNames.includes(value);
  const check = Object.hasOwn(ALLOWED_ATTRIBUTES, key) ? ALLOWED_ATTRIBUTES[key] : undefined;
  return check?.(value) ?? false;
}

const IDENTITY_KEYS: { readonly [K in keyof Required<IdentityAttrs>]: string } = {
  projectId: "factory.project_id",
  itemId: "factory.item_id",
  stageTraversalId: "factory.stage_traversal_id",
  assignmentId: "factory.assignment_id",
  runId: "factory.run_id",
  attemptId: "factory.attempt_id",
  attemptGeneration: "factory.attempt_generation",
  logicalTurnSeq: "factory.logical_turn_seq",
  operationKey: "factory.operation_key",
  stepId: "factory.step_id",
  evidenceId: "factory.evidence_id",
  evidenceOutcome: "factory.evidence_outcome",
  requestId: "factory.request_id",
  commandId: "factory.command_id",
  itemManifestId: "factory.item_manifest_id",
  assemblyDigest: "factory.assembly_digest",
  labelU: "factory.label_u",
  labelS: "factory.label_s",
};

/** The identity attributes under their exported keys. Values are checked at export, not here. */
export function identityAttributes(attrs: IdentityAttrs): Record<string, AttributeValue> {
  const out: Record<string, AttributeValue> = {};
  for (const [field, key] of Object.entries(IDENTITY_KEYS)) {
    const value: unknown = Reflect.get(attrs, field);
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") out[key] = value;
  }
  return out;
}
