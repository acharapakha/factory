import {
  type BindRunTokenRequest,
  type JournalRequest,
  type Labels,
  type RequestIdentity,
  type TurnExecution,
  validateBindRunTokenRequest,
  validateContract,
  validateDigest,
  validateJournalRequest,
  validateLabels,
  validateTurnExecution,
} from "@acharapakha/factory-contracts";

/** What a push of this run must respect. Lists the store can't answer are not in it. */
export interface StoredPolicy {
  readonly protectedPaths: string[];
  readonly labels: Labels;
  readonly branch: string;
}
export type TurnOrigin = Pick<TurnExecution, "batchId" | "turnContentDigest">;
/** What the session host may ask about a run that must still be the live one. */
export interface HostQuestions {
  binding(request: BindRunTokenRequest): Promise<"bound" | "unbound" | "attempt_superseded">;
  /** What the named attempt was given to run, or `undefined` when it held the turn and was never given a batch. */
  original(request: JournalRequest): Promise<TurnOrigin | undefined>;
  policy(execution: TurnExecution): Promise<StoredPolicy>;
  /** The messages the turn has staged. */
  staged(execution: TurnExecution): Promise<RequestIdentity[]>;
}

export const HOST_KEY = /^[A-Za-z0-9_-]{43,512}$/;
export const HOST_PATH = "/host/v1/";
/** A turn's execution lists its deliveries, which is the largest part of a question. */
export const MAX_QUESTION_BYTES = 256 * 1024;

const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isIdentity = (value: unknown): value is RequestIdentity =>
  validateContract("urn:factory:common:RequestIdentity:1", value).ok;

export const answers = {
  binding: (value: unknown): value is "bound" | "unbound" | "attempt_superseded" =>
    value === "bound" || value === "unbound" || value === "attempt_superseded",
  original: (value: unknown): value is TurnOrigin | null =>
    value === null ||
    (isObject(value) &&
      "batchId" in value &&
      typeof value.batchId === "string" &&
      value.batchId !== "" &&
      "turnContentDigest" in value &&
      validateDigest(value.turnContentDigest)),
  policy: (value: unknown): value is StoredPolicy =>
    isObject(value) &&
    "protectedPaths" in value &&
    isList(value.protectedPaths) &&
    value.protectedPaths.length > 0 &&
    value.protectedPaths.every((path) => typeof path === "string" && path !== "") &&
    "labels" in value &&
    validateLabels(value.labels) &&
    "branch" in value &&
    typeof value.branch === "string",
  staged: (value: unknown): value is RequestIdentity[] => isList(value) && value.every(isIdentity),
};

/** Answers one question, or `undefined` for a question that doesn't exist or isn't well formed. */
export function ask(host: HostQuestions, name: string, question: unknown): Promise<unknown> | undefined {
  if (name === "binding") return validateBindRunTokenRequest(question) ? host.binding(question) : undefined;
  if (name === "original") return validateJournalRequest(question) ? host.original(question) : undefined;
  if (!validateTurnExecution(question)) return undefined;
  if (name === "policy") return host.policy(question);
  return name === "staged" ? host.staged(question) : undefined;
}
