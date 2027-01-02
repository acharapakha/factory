import {
  type BindRunTokenRequest,
  type Digest,
  type HandoffRecord,
  type ItemId,
  type JournalRequest,
  type Labels,
  MAX_TURN_USAGE_COUNT,
  type ProjectId,
  type RequestIdentity,
  type RunConversation,
  type RunId,
  type SessionProbeRequest,
  type TurnExecution,
  type TurnHandoffs,
  validateBindRunTokenRequest,
  validateContract,
  validateDigest,
  validateHandoffRecord,
  validateId,
  validateItemId,
  validateJournalRequest,
  validateLabels,
  validateProjectId,
  validateRunConversation,
  validateRunId,
  validateTurnExecution,
  validateTurnHandoffs,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { type ActivityBatch, isActivity, isOutput, isTiming, type OutputSample, type TimingSample } from "./samples.ts";

/** Identical programs can have separate checks, even for the same model. */
export function profileCheck(
  profileId: string,
  pins: Pick<SessionProbeRequest, "provider" | "adapterVersion" | "configDigest" | "cliVersion" | "cliDigest">,
) {
  return digest([profileId, pins.provider, pins.adapterVersion, pins.configDigest, pins.cliVersion, pins.cliDigest]);
}

/** Admission checks the configured model and CLI against the runner's current isolation pass. */
export function checkedProfile(
  profileId: string,
  profile: { provider: string; model: string; effort: string },
  pins: Pick<SessionProbeRequest, "cliVersion" | "cliDigest">,
) {
  return digest([profileId, profile.provider, profile.model, profile.effort, pins.cliVersion, pins.cliDigest]);
}

interface ProfileChecks extends ProjectQuestion {
  readonly runnerStart: number;
  readonly sequence: number;
  readonly passed: readonly Digest[];
}

/** What a push of this run must respect. Lists the store can't answer are not in it. */
export interface StoredPolicy {
  readonly protectedPaths: string[];
  readonly labels: Labels;
  readonly branch: string;
}
export type TurnOrigin = Pick<TurnExecution, "batchId" | "turnContentDigest">;
/** At most `MAX_RUNS` runs of one project. */
export interface RunsQuestion {
  /** For parked work, exclude cancellations still within the owner’s retention period. */
  readonly kept?: true;
  readonly projectId: ProjectId;
  readonly runIds: readonly RunId[];
}
export interface ProjectQuestion {
  readonly projectId: ProjectId;
}
export interface ItemQuestion extends ProjectQuestion {
  readonly itemId: ItemId;
}
/** The owner's choice for one ticket: in the sandbox, or on this computer with what the owner confirmed. */
export type TicketPlace =
  | { readonly place: "sandbox" }
  | {
      readonly place: "machine";
      readonly readable: readonly string[];
      readonly commands: Readonly<Partial<Record<"install" | "build" | "test", string>>>;
    };
interface CurrentTicket {
  readonly text: string;
  readonly labels: Labels;
}
/** Numbers and the run's ID. Nothing of what was said or done in the turn. */
export interface TurnUsed {
  readonly runId: RunId;
  /** Which attempt of the run it was. */
  readonly generation: number;
  readonly turn: number;
  readonly newInputTokens: number;
  /** Included in new input. Omitted when the program cannot give the split. */
  readonly cacheWriteTokens?: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  /** The program reported an upper bound that can include earlier turns. */
  readonly atMost?: true;
}
export const MAX_RUNS = 100;
export interface SplitPart {
  readonly title: string;
  readonly text: string;
}

export function areSplitParts(value: unknown): value is SplitPart[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (part: unknown) =>
        isObject(part) &&
        Object.keys(part).length === 2 &&
        "title" in part &&
        typeof part.title === "string" &&
        part.title.trim().length > 0 &&
        part.title.length <= 200 &&
        part.title.isWellFormed() &&
        !/\p{Cc}/u.test(part.title) &&
        "text" in part &&
        typeof part.text === "string" &&
        part.text.trim().length > 0 &&
        part.text.length <= 1500 &&
        part.text.isWellFormed() &&
        !part.text.includes("\0"),
    )
  );
}

/** `used` is left out if the program gave no usable numbers. */
interface AllowanceQuestion {
  readonly execution: TurnExecution;
  readonly used?: TurnUsed;
}
type Allowance = "allow" | "spend_limit" | "spend_unknown";

export type SplitStatus = { missing: string[] } | { parts: readonly SplitPart[] } | null;

interface RoundSplit {
  readonly execution: TurnExecution;
  readonly round: number;
  readonly parts: readonly SplitPart[];
}

export function isRoundScopeDecision(value: unknown): value is `## Required\n${string}` {
  return (
    typeof value === "string" &&
    value.length <= 4000 &&
    value.isWellFormed() &&
    !value.includes("\0") &&
    !/[<>[\]\r]|https?:\/\/|www\./i.test(value) &&
    /^## Required\n.+\n## Objections to address\n.+\n## Outside scope\n.+$/s.test(value)
  );
}

export function needsRoundScope(history: { ends: readonly { reason: string }[] } | undefined) {
  return (history?.ends.filter(({ reason }) => reason === "review_objection").length ?? 0) >= 3;
}

interface HandoffsQuestion {
  readonly execution: TurnExecution;
  readonly handoffIds: readonly string[];
}
/** `running` comes before the answer. It counts only if nothing else is stored in time. */
interface KeptQuestion {
  readonly execution: TurnExecution;
  readonly question: TurnHandoffs["questions"][number];
  readonly running?: true;
}

/** What the session host may ask. */
export interface HostQuestions {
  binding(request: BindRunTokenRequest): Promise<"bound" | "unbound" | "attempt_superseded">;
  /** What the named attempt was given to run, or `undefined` when it held the turn and was never given a batch. */
  original(request: JournalRequest): Promise<TurnOrigin | undefined>;
  committedRound?(question: { execution: TurnExecution; sequence: number; checkpointId: string }): Promise<boolean>;
  recordConversation?(question: { execution: TurnExecution; decision: NonNullable<RunConversation> }): Promise<true>;
  policy(execution: TurnExecution): Promise<StoredPolicy>;
  /**
   * The execution that is stored for the live attempt's turn. The caller compares it with the one it got. Only
   * `possiblySeen` can come from the question: the workflow may know of a disclosure that storage doesn't.
   */
  turn(execution: TurnExecution): Promise<TurnExecution>;
  /** Whether another direct remark waits, and optionally acknowledge the remarks in this invocation. */
  remarks?(question: { execution: TurnExecution; reached?: true }): Promise<boolean>;
  /** Those of the handoffs that were not removed or replaced since the turn was composed. */
  handoffs?(question: HandoffsQuestion): Promise<HandoffRecord[]>;
  /** Stores the handoff of a short question of the turn, also when its run has been stopped since. */
  keepQuestion?(question: KeptQuestion): Promise<true>;
  /** The messages the turn has staged. */
  staged(execution: TurnExecution): Promise<RequestIdentity[] | { question: RequestIdentity }>;
  /** Whether the live turn may start its program once more after it used this much. */
  allowance?(question: AllowanceQuestion): Promise<Allowance>;
  split?(question: RoundSplit): Promise<boolean[]>;
  /** Remaining unconfirmed titles or the scope of a confirmed split. */
  pendingSplit?(question: { execution: TurnExecution }): Promise<SplitStatus>;
  roundScope?(question: { execution: TurnExecution; decision?: string }): Promise<string | null>;
  /** The task text of the item's ticket as its tracker has it now, or null for work without a ticket. */
  ticket?(question: ItemQuestion): Promise<CurrentTicket | null>;
  /** Where the owner's choice puts the item's work, or null when the project file says it. */
  place?(question: ItemQuestion): Promise<TicketPlace | null>;
  output?(question: OutputSample): Promise<true>;
  activity?(question: ActivityBatch): Promise<true>;
  timing?(question: TimingSample): Promise<true>;
  /** Replace the checks held in memory for new starts. */
  checked?(question: ProfileChecks): Promise<true>;
  /** Those of the runs whose item has ended, so nothing will read what they left on the host. */
  ended(question: RunsQuestion): Promise<readonly RunId[]>;
  /** Whether a started ticket of the project has not ended yet. */
  open(question: ProjectQuestion): Promise<boolean>;
  /** Stores what an attempt at a turn used. The first numbers stay. */
  used(question: TurnUsed): Promise<true>;
}

export const HOST_KEY = /^[A-Za-z0-9_-]{43,512}$/;
export const HOST_PATH = "/host/v1/";
export const hostProjectPath = (projectId: string) => `${HOST_PATH}projects/${projectId}/`;
/** For a question and for an answer. A turn's execution lists its deliveries, which is the largest part of one. */
export const MAX_BYTES = 256 * 1024;
export const SPLIT_ANSWER_MS = 110_000;
/** These wait for the tracker. */
export const asksTracker = (name: string) =>
  name === "split" || name === "pendingSplit" || name === "roundScope" || name === "ticket";

/** The JSON of a body, or `undefined` when it is too long, no UTF-8 or no JSON. */
export async function readJson(body: AsyncIterable<unknown>): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    if (!(chunk instanceof Uint8Array)) return undefined;
    size += chunk.length;
    if (size > MAX_BYTES) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    return undefined;
  }
}

const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isText = (value: unknown) => typeof value === "string" && value !== "";
const isIdentity = (value: unknown): value is RequestIdentity =>
  validateContract("urn:factory:common:RequestIdentity:1", value).ok;

const areRuns = (value: unknown): value is RunId[] =>
  isList(value) && value.length <= MAX_RUNS && value.every(validateRunId);
const asksForRuns = (value: unknown): value is RunsQuestion =>
  isObject(value) &&
  ("kept" in value ? value.kept === true && Object.keys(value).length === 3 : Object.keys(value).length === 2) &&
  "projectId" in value &&
  validateProjectId(value.projectId) &&
  "runIds" in value &&
  areRuns(value.runIds);

const asksForProject = (value: unknown): value is ProjectQuestion =>
  isObject(value) && Object.keys(value).length === 1 && "projectId" in value && validateProjectId(value.projectId);

const asksForItem = (value: unknown): value is ItemQuestion =>
  isObject(value) &&
  Object.keys(value).length === 2 &&
  "projectId" in value &&
  validateProjectId(value.projectId) &&
  "itemId" in value &&
  validateItemId(value.itemId);

const positiveInteger = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const reportsChecks = (value: unknown): value is ProfileChecks =>
  isObject(value) &&
  Object.keys(value).length === 4 &&
  "projectId" in value &&
  validateProjectId(value.projectId) &&
  "runnerStart" in value &&
  positiveInteger(value.runnerStart) &&
  "sequence" in value &&
  positiveInteger(value.sequence) &&
  "passed" in value &&
  isList(value.passed) &&
  value.passed.every(validateDigest);

const COUNTS = ["generation", "turn", "newInputTokens", "cachedInputTokens", "outputTokens"];
export const isUsage = (value: unknown): value is TurnUsed => {
  if (!isObject(value)) return false;
  const { runId, cacheWriteTokens, atMost, ...counts } = Object.fromEntries(Object.entries(value));
  return (
    validateRunId(runId) &&
    (atMost === undefined || atMost === true) &&
    Object.keys(counts).length === COUNTS.length &&
    COUNTS.every(
      (name) =>
        Number.isSafeInteger(counts[name]) && Number(counts[name]) >= 0 && Number(counts[name]) <= MAX_TURN_USAGE_COUNT,
    ) &&
    (cacheWriteTokens === undefined ||
      (Number.isSafeInteger(cacheWriteTokens) &&
        Number(cacheWriteTokens) >= 0 &&
        Number(cacheWriteTokens) <= Number(counts.newInputTokens)))
  );
};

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
  turn: validateTurnExecution,
  staged: (value: unknown): value is RequestIdentity[] | { question: RequestIdentity } =>
    (isList(value) && value.every(isIdentity)) ||
    (isObject(value) && "question" in value && isIdentity(value.question)),
  ended: areRuns,
  handoffs: (value: unknown): value is HandoffRecord[] => isList(value) && value.every(validateHandoffRecord),
  open: (value: unknown): value is boolean => typeof value === "boolean",
  allowance: (value: unknown): value is Allowance =>
    value === "allow" || value === "spend_limit" || value === "spend_unknown",
  split: (value: unknown): value is boolean[] => isList(value) && value.every((part) => typeof part === "boolean"),
  pendingSplit: (value: unknown): value is SplitStatus =>
    value === null ||
    (isObject(value) &&
      Object.keys(value).length === 1 &&
      (("parts" in value && areSplitParts(value.parts)) ||
        ("missing" in value &&
          isList(value.missing) &&
          value.missing.every(
            (title) =>
              typeof title === "string" &&
              title.trim().length > 0 &&
              title.length <= 200 &&
              title.isWellFormed() &&
              !/\p{Cc}/u.test(title),
          )))),
  roundScope: (value: unknown): value is string | null => value === null || isRoundScopeDecision(value),
  ticket: (value: unknown): value is CurrentTicket | null =>
    value === null ||
    (isObject(value) &&
      "text" in value &&
      typeof value.text === "string" &&
      value.text.trim() !== "" &&
      "labels" in value &&
      validateLabels(value.labels) &&
      value.labels.untrusted),
  place: (value: unknown): value is TicketPlace | null =>
    value === null ||
    (isObject(value) &&
      "place" in value &&
      (value.place === "sandbox" ||
        (value.place === "machine" &&
          "readable" in value &&
          isList(value.readable) &&
          value.readable.every(isText) &&
          "commands" in value &&
          isObject(value.commands) &&
          Object.entries(value.commands).every(
            ([name, command]) => ["install", "build", "test"].includes(name) && isText(command),
          )))),
  accepted: (value: unknown): value is true => value === true,
};

/** Answers one question, or `undefined` for a question that doesn't exist, isn't well formed or names another project. */
export function ask(
  host: HostQuestions,
  name: string,
  question: unknown,
  projectId?: string,
): Promise<unknown> | undefined {
  const matches = (actual: string) => projectId === undefined || actual === projectId;
  if (name === "binding")
    return validateBindRunTokenRequest(question) && matches(question.projectId) ? host.binding(question) : undefined;
  if (name === "original")
    return validateJournalRequest(question) &&
      question.projectId === question.logicalTurn.projectId &&
      matches(question.projectId)
      ? host.original(question)
      : undefined;
  if (name === "ended") return asksForRuns(question) && matches(question.projectId) ? host.ended(question) : undefined;
  if (name === "checked")
    return reportsChecks(question) && matches(question.projectId) ? host.checked?.(question) : undefined;
  if (name === "open") return asksForProject(question) && matches(question.projectId) ? host.open(question) : undefined;
  if (name === "ticket")
    return asksForItem(question) && matches(question.projectId) ? host.ticket?.(question) : undefined;
  if (name === "place")
    return asksForItem(question) && matches(question.projectId) ? host.place?.(question) : undefined;
  if (name === "output")
    return isOutput(question) && matches(question.logicalTurn.projectId) ? host.output?.(question) : undefined;
  if (name === "activity")
    return isActivity(question) && matches(question.logicalTurn.projectId) ? host.activity?.(question) : undefined;
  if (name === "timing")
    return isTiming(question) && matches(question.logicalTurn.projectId) ? host.timing?.(question) : undefined;
  if (name === "allowance") {
    if (
      !isObject(question) ||
      !("execution" in question) ||
      !validateTurnExecution(question.execution) ||
      !matches(question.execution.logicalTurn.projectId)
    )
      return undefined;
    const { execution } = question;
    if (!("used" in question)) return Object.keys(question).length === 1 ? host.allowance?.({ execution }) : undefined;
    const { used } = question;
    return Object.keys(question).length === 2 &&
      isUsage(used) &&
      used.runId === execution.fence.runId &&
      used.generation === execution.fence.generation &&
      used.turn === execution.logicalTurn.logicalTurnSeq
      ? host.allowance?.({ execution, used })
      : undefined;
  }
  if (name === "remarks")
    return isObject(question) &&
      "execution" in question &&
      validateTurnExecution(question.execution) &&
      matches(question.execution.logicalTurn.projectId) &&
      ("reached" in question
        ? question.reached === true && Object.keys(question).length === 2
        : Object.keys(question).length === 1)
      ? host.remarks?.({ execution: question.execution, ...("reached" in question && { reached: true }) })
      : undefined;
  if (name === "recordConversation")
    return isObject(question) &&
      Object.keys(question).length === 2 &&
      "execution" in question &&
      validateTurnExecution(question.execution) &&
      matches(question.execution.logicalTurn.projectId) &&
      "decision" in question &&
      question.decision !== null &&
      validateRunConversation(question.decision)
      ? host.recordConversation?.({ execution: question.execution, decision: question.decision })
      : undefined;
  if (name === "committedRound")
    return isObject(question) &&
      Object.keys(question).length === 3 &&
      "execution" in question &&
      validateTurnExecution(question.execution) &&
      matches(question.execution.logicalTurn.projectId) &&
      "sequence" in question &&
      typeof question.sequence === "number" &&
      positiveInteger(question.sequence) &&
      "checkpointId" in question &&
      typeof question.checkpointId === "string" &&
      /^checkpoint-[a-f0-9]{64}$/.test(question.checkpointId)
      ? host.committedRound?.({
          execution: question.execution,
          sequence: question.sequence,
          checkpointId: question.checkpointId,
        })
      : undefined;
  if (name === "handoffs")
    return isObject(question) &&
      Object.keys(question).length === 2 &&
      "execution" in question &&
      validateTurnExecution(question.execution) &&
      matches(question.execution.logicalTurn.projectId) &&
      "handoffIds" in question &&
      isList(question.handoffIds) &&
      question.handoffIds.length <= 20 &&
      question.handoffIds.every(validateId)
      ? host.handoffs?.({ execution: question.execution, handoffIds: question.handoffIds })
      : undefined;
  if (name === "keepQuestion") {
    if (
      !isObject(question) ||
      !("execution" in question) ||
      !validateTurnExecution(question.execution) ||
      !matches(question.execution.logicalTurn.projectId) ||
      !("question" in question) ||
      ("running" in question ? question.running !== true : false) ||
      Object.keys(question).length !== ("running" in question ? 3 : 2)
    )
      return undefined;
    const handoffs: unknown = { programStart: "start", questions: [question.question] };
    const [kept] = validateTurnHandoffs(handoffs) ? handoffs.questions : [];
    return (
      kept &&
      host.keepQuestion?.({
        execution: question.execution,
        question: kept,
        ...("running" in question && { running: true }),
      })
    );
  }
  if (name === "split")
    return isObject(question) &&
      Object.keys(question).length === 3 &&
      "execution" in question &&
      validateTurnExecution(question.execution) &&
      matches(question.execution.logicalTurn.projectId) &&
      "round" in question &&
      typeof question.round === "number" &&
      positiveInteger(question.round) &&
      question.round % 3 === 0 &&
      "parts" in question &&
      areSplitParts(question.parts)
      ? host.split?.({ execution: question.execution, round: question.round, parts: question.parts })
      : undefined;
  if (name === "pendingSplit")
    return isObject(question) &&
      Object.keys(question).length === 1 &&
      "execution" in question &&
      validateTurnExecution(question.execution) &&
      matches(question.execution.logicalTurn.projectId)
      ? host.pendingSplit?.({ execution: question.execution })
      : undefined;
  if (name === "roundScope") {
    if (
      !isObject(question) ||
      !("execution" in question) ||
      !validateTurnExecution(question.execution) ||
      !matches(question.execution.logicalTurn.projectId)
    )
      return undefined;
    const { execution } = question;
    if ("decision" in question)
      return Object.keys(question).length === 2 && isRoundScopeDecision(question.decision)
        ? host.roundScope?.({ execution, decision: question.decision })
        : undefined;
    return Object.keys(question).length === 1 ? host.roundScope?.({ execution }) : undefined;
  }
  if (name === "used") return isUsage(question) ? host.used(question) : undefined;
  if (!validateTurnExecution(question) || !matches(question.logicalTurn.projectId)) return undefined;
  if (name === "policy") return host.policy(question);
  if (name === "turn") return host.turn(question);
  return name === "staged" ? host.staged(question) : undefined;
}
