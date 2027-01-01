// Fetch transport shared by the generated HTTP operations.
import type { BootstrapProblem } from "../generated/types/bootstrap/BootstrapProblem.ts";
import type { VersionsResponse } from "../generated/types/bootstrap/VersionsResponse.ts";
import { validateVersionsResponse } from "../generated/validators/bootstrap.js";
import { validateCommandReceipt } from "../generated/validators/commands.js";
import { validateCommandId, validateId, validateInstant, validateRunId } from "../generated/validators/common.js";
import { validateWorkProgress, validateWorkReview } from "../generated/validators/work.js";
import { knownAnswer, type Validator } from "./answer.ts";
import { uuid } from "./formats.ts";
import { decodeProblemCore } from "./problems.ts";
import { checkRules } from "./rules.ts";
import {
  AGENT_REPORTS_HEADER,
  type AgentReport,
  ENVIRONMENT_FAILURE_HEADER,
  isConversationReport,
  progressLine,
  resumeTakenOverConversation,
  SUGGESTION_OWN_COMMITS_HEADER,
  TAKEOVER_ACTORS_HEADER,
  type TakeoverActor,
  type TakeoverDetails,
  TICKET_ENDED_TRIES_HEADER,
  TICKET_LABEL_REFUSALS_HEADER,
  TICKET_READINESS_HEADER,
  TICKET_READINESS_MAX_LENGTH,
  TRACKER_STATUS_HEADER,
  type TrackerStatus,
  WORK_FOLDER_HEADER,
  WORK_LIST_OPEN_COUNT_HEADER,
} from "./words/index.ts";

export interface ClientOptions {
  readonly baseUrl: string;
  readonly token?: string;
  /** Binds project calls and selects the receipt namespace. Omit for instance polling. */
  readonly projectId?: string;
  readonly signal?: AbortSignal;
  readonly onDeprecation?: (notice: string) => void;
  /** Runs once per call after validation, before the request is sent. A rejection, the call's deadline or its signal stops dispatch. Discovery of versions skips it. */
  readonly beforeSend?: () => Promise<void>;
}

function readReports(header: string | null): AgentReport[] {
  if (!header || header.length > 65_536) return [];
  try {
    const rows: unknown = JSON.parse(header);
    if (!Array.isArray(rows)) return [];
    return rows.filter(
      (row): row is AgentReport =>
        row &&
        validateRunId(row.runId) &&
        validateInstant(row.at) &&
        (row.line === undefined ||
          isConversationReport(row.line) ||
          (typeof row.line === "string" && progressLine(row.line))),
    );
  } catch {
    return [];
  }
}

function readTrackerStatuses(header: string | null): readonly (TrackerStatus | undefined)[] {
  if (!header || header.length > 4200) return [];
  try {
    const rows: unknown = JSON.parse(header);
    if (!Array.isArray(rows) || rows.length > 100) return [];
    return rows.map((row) => {
      if (!Array.isArray(row) || row.length !== 2) return undefined;
      const [state, readAt] = row;
      if ((state === "open" || state === "done" || state === "cancelled") && validateInstant(readAt))
        return { state, readAt };
      return undefined;
    });
  } catch {
    return [];
  }
}

function asTakeoverActor(value: unknown): TakeoverActor | undefined {
  if (!value || typeof value !== "object" || !("kind" in value)) return undefined;
  if (value.kind === "owner") return { kind: "owner" };
  if (
    value.kind === "agent" &&
    "name" in value &&
    typeof value.name === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(value.name)
  )
    return { kind: "agent", name: value.name };
}

function readTakeoverActors(header: string | null): readonly (TakeoverActor | undefined)[] {
  if (!header || header.length > 7000) return [];
  try {
    const rows: unknown = JSON.parse(header);
    return Array.isArray(rows) && rows.length <= 100 ? rows.map(asTakeoverActor) : [];
  } catch {
    return [];
  }
}

function readTakeoverDetails(value: unknown, projectId: string, itemId: string): TakeoverDetails | undefined {
  if (!value || typeof value !== "object") return;
  try {
    const {
      actor: savedActor,
      at,
      branch,
      pullRequest,
      review,
      folders: savedFolders,
    } = value as Record<string, unknown>;
    const actor = asTakeoverActor(savedActor);
    const progress = knownAnswer(validateWorkProgress, { projectId, itemId, pullRequest });
    const lastReview = review === null ? null : knownAnswer(validateWorkReview, review);
    if (
      !actor ||
      !validateInstant(at) ||
      (branch !== null && (typeof branch !== "string" || /[\p{Cc}\p{Cf}]/u.test(branch))) ||
      !progress ||
      lastReview === undefined ||
      (lastReview && (lastReview.projectId !== projectId || lastReview.itemId !== itemId)) ||
      !Array.isArray(savedFolders)
    )
      return;
    const folders: TakeoverDetails["folders"][number][] = [];
    for (const folder of savedFolders) {
      if (!folder || typeof folder !== "object") return;
      const { path, until, conversation } = folder as Record<string, unknown>;
      if (typeof path !== "string" || !path.startsWith("/") || /[\p{Cc}\p{Cf}]/u.test(path) || !validateInstant(until))
        return;
      if (conversation === undefined) folders.push({ path, until });
      else {
        if (!conversation || typeof conversation !== "object") return;
        const { program, id } = conversation as Record<string, unknown>;
        if ((program !== "claude" && program !== "codex") || typeof id !== "string" || !uuid(id)) return;
        folders.push({
          path,
          until,
          conversation: { program, id },
          resumeCommand: resumeTakenOverConversation(path, program, id),
        });
      }
    }
    return { actor, at, branch, pullRequest: progress.pullRequest, review: lastReview, folders };
  } catch {
    return;
  }
}

export interface CallOptions {
  readonly onTakeoverDetails?: (details: TakeoverDetails) => void;
  readonly onTakeoverActors?: (actors: readonly (TakeoverActor | undefined)[]) => void;
  /** Untrusted text from a failed build, only on getWorkReason. */
  readonly onEnvironmentFailure?: (lines: readonly string[]) => void;
  /** Tracker observations in response row order. A single work status has one row. Missing entries are unknown. */
  readonly onTrackerStatuses?: (statuses: readonly (TrackerStatus | undefined)[]) => void;
  /** The number of leading open rows and the total open for admission. Older servers omit these counts. */
  readonly onWorkListOpenCount?: (shown: number, total: number) => void;
  readonly onKeptFolder?: (
    path: string,
    until: string,
    conversation?: { program: "claude" | "codex"; id: string },
  ) => void;
  /** Live activity and estimates for this list or status only. Empty also on an older server. */
  readonly onAgentReports?: (reports: readonly AgentReport[]) => void;
  readonly signal?: AbortSignal;
  /** For listSuggestionWork, receives each suggestion's own-layer commit in list order when the server gives them. */
  readonly onSuggestionOwnCommits?: (commits: readonly (string | undefined)[]) => void;
  /** For getTicketQueue, receives the label refusal codes in ticket order when the server gives them. */
  readonly onTicketLabelRefusals?: (codes: string) => void;
  readonly onTicketReadiness?: (codes: string) => void;
  /** For getTicketQueue, receives how the last try of each ticket ended, in ticket order. Not called by an older server. */
  readonly onTicketEndedTries?: (codes: string) => void;
  /** Milliseconds for this call. Defaults to 30 seconds per request or two minutes for the entire poll. */
  readonly timeoutMs?: number;
}

export interface StepUpOptions extends CallOptions {
  readonly stepUp: { readonly challengeId: string; readonly proof: string };
}

export interface ApprovalDecisionOptions extends CallOptions {
  /** Supply both values only when approving a scope that requires step-up. */
  readonly stepUp?: StepUpOptions["stepUp"];
}

export const ENROLLMENT_UPLOAD = {
  schemaId: "urn:factory:settings:EnrollmentSecretUpload:1",
  mediaType: "application/octet-stream",
  maxBytes: 1_048_576,
  purposePattern: "^[a-z0-9][a-z0-9._-]{0,127}$",
  commandHeader: "Factory-Command-Id",
  revisionHeader: "Factory-Expected-Revision",
  nonceHeader: "Factory-Upload-Nonce",
} as const;

const enrollmentPurpose = new RegExp(ENROLLMENT_UPLOAD.purposePattern, "u");

function deadline(client: AbortSignal | undefined, call: CallOptions, defaultMs: number): AbortSignal {
  const ms = call.timeoutMs ?? defaultMs;
  if (!Number.isInteger(ms) || ms < 1 || ms > 2_147_483_647) throw new RangeError("Invalid timeout");
  const signals = [AbortSignal.timeout(ms)];
  if (client) signals.push(client);
  if (call.signal) signals.push(call.signal);
  return AbortSignal.any(signals);
}

export class ApiError extends Error {
  readonly problem: BootstrapProblem;
  readonly versions: VersionsResponse | undefined;
  /** `cause` says why `versions` is missing although the client asked for them. */
  constructor(problem: BootstrapProblem, versions?: VersionsResponse, cause?: unknown) {
    super(problem.title, cause === undefined ? undefined : { cause });
    this.name = "ApiError";
    this.problem = problem;
    this.versions = versions;
  }
}

export function segment(value: unknown): string {
  if (!validateId(value)) throw new TypeError("Invalid path parameter");
  return encodeURIComponent(value);
}

function hasNoStore(response: Response): boolean {
  const cacheControl = response.headers.get("Cache-Control");
  // Commas inside quoted directive values do not separate directives.
  return (
    cacheControl
      ?.replace(/"(?:[^"\\]|\\.)*(?:"|\\?$)/g, '""')
      .split(",")
      .some((directive) => directive.trim().toLowerCase() === "no-store") ?? false
  );
}

export function transport({
  baseUrl,
  token,
  projectId,
  signal: clientSignal,
  onDeprecation = console.warn,
  beforeSend,
}: ClientOptions) {
  const base = new URL(baseUrl);
  const localHttp = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if ((base.protocol !== "https:" && !localHttp) || base.username || base.password || base.search || base.hash)
    throw new TypeError("Invalid API base URL");
  let notified = false;
  function notify(response: Response, secrets: readonly string[]) {
    const date = response.headers.get("Deprecation");
    if (date && !notified) {
      const notice = `Deprecation: ${date}. Sunset: ${response.headers.get("Sunset") ?? "unknown"}`;
      if (secrets.some((secret) => notice.includes(secret))) return;
      notified = true;
      onDeprecation(notice);
    }
  }
  /** Runs the caller's hook; the call's deadline and signal hold during it. */
  async function beforeDispatch(signal: AbortSignal): Promise<void> {
    if (!beforeSend) return;
    const aborted = Promise.withResolvers<never>();
    const abort = () => aborted.reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    try {
      await Promise.race([beforeSend(), aborted.promise]);
    } finally {
      signal.removeEventListener("abort", abort);
    }
    signal.throwIfAborted();
  }

  async function request<T>(
    path: string,
    method: string,
    status: number,
    validate: Validator<T>,
    call: CallOptions = {},
    matches?: (result: T) => boolean,
    body?: unknown,
    {
      stepUp,
      attachment,
      noStore,
      schemaId,
      operation = "GetVersions",
    }: {
      stepUp?: ApprovalDecisionOptions["stepUp"];
      attachment?: boolean;
      noStore?: boolean;
      schemaId?: string;
      operation?: string;
    } = {},
  ): Promise<T> {
    const signal = deadline(clientSignal, call, 30_000);
    signal.throwIfAborted();
    const bootstrap = path === "/versions";
    const headers = new Headers({ Accept: "application/json, application/problem+json" });
    if (!bootstrap) {
      if (!token?.trim()) throw new TypeError("Invalid bearer token");
      headers.set("Authorization", `Bearer ${token}`);
    }
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const secrets: string[] = [];
    if (stepUp !== undefined) {
      const { challengeId, proof } = stepUp ?? {};
      if (!validateId(challengeId) || typeof proof !== "string" || !/^[!-~]+$/.test(proof))
        throw new TypeError("Invalid step-up credentials");
      secrets.push(challengeId, proof);
      headers.set("Factory-Challenge-Id", challengeId);
      headers.set("Factory-Step-Up", proof);
    }
    const requestBody = body === undefined ? undefined : JSON.stringify(body);
    if (!bootstrap) await beforeDispatch(signal);
    let response: Response;
    try {
      response = await fetch(base.href.replace(/\/$/, "") + path, {
        method,
        headers,
        redirect: "error",
        credentials: "omit",
        signal,
        ...(noStore ? { cache: "no-store" } : {}),
        ...(requestBody === undefined ? {} : { body: requestBody }),
      });
    } catch (error) {
      if (!stepUp) throw error;
      signal.throwIfAborted();
      throw new Error("Step-up request failed");
    }
    const media = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const failed = response.status >= 400;
    const invalid = `${failed ? "Invalid problem response" : "Invalid API response"} to ${operation}`;
    const missingAttachment = attachment && response.headers.get("Content-Disposition") !== "attachment";
    const cacheable = noStore && !hasNoStore(response);
    if (
      failed
        ? media !== "application/problem+json"
        : missingAttachment || cacheable || response.status !== status || media !== "application/json"
    ) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error(invalid);
    }
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      signal.throwIfAborted();
      throw new Error(invalid);
    }
    signal.throwIfAborted();
    if (failed) {
      const problem = decodeProblemCore(value);
      if (!problem || problem.status !== response.status || checkRules(problem).length) throw new Error(invalid);
      notify(response, secrets);
      const negotiate = !bootstrap && (problem.code === "client_too_old" || problem.code === "unsupported_version");
      // Discovery is supplementary. Keep the original upgrade hint if it fails, with that failure as its cause.
      let cause: unknown;
      const versions = negotiate
        ? await request("/versions", "GET", 200, validateVersionsResponse, { signal }).catch((error: unknown) => {
            cause = error;
            return undefined;
          })
        : undefined;
      // Running out of time here is part of that failure. The caller's own abort still wins.
      if (signal.reason?.name !== "TimeoutError") signal.throwIfAborted();
      // Even a server that echoes a security header must not put it in ApiError.
      if (stepUp) {
        const details = JSON.stringify([problem, versions, cause]);
        if (secrets.some((secret) => details.includes(JSON.stringify(secret).slice(1, -1)))) throw new Error(invalid);
      }
      throw new ApiError(problem, versions, cause);
    }
    const context = {
      ...(projectId && path.startsWith("/v1/projects/") ? { projectId } : {}),
      ...(schemaId === undefined ? {} : { schemaId }),
    };
    let handoff: unknown;
    if (method === "POST" && path.endsWith("/take-over") && value && typeof value === "object" && "receipt" in value) {
      if ("handoff" in value && hasNoStore(response)) handoff = value.handoff;
      // A complete receipt is the answer itself, whatever a newer factory adds to it. Otherwise the inner one is.
      if (!knownAnswer(validateCommandReceipt, value)) {
        value = value.receipt;
        const receipt = knownAnswer(validateCommandReceipt, value);
        if (!hasNoStore(response) || receipt?.operationName !== "TakeOverWork" || receipt.disposition !== "applied")
          throw new Error(invalid);
      }
    }
    const known = knownAnswer(validate, value);
    if (known === undefined || checkRules(known, context).length) throw new Error(invalid);
    if (matches && !matches(known)) throw new Error(`Invalid response target of ${operation}`);
    if (schemaId === "urn:factory:work:WorkReason:1" && call.onEnvironmentFailure) {
      const encoded = response.headers.get(ENVIRONMENT_FAILURE_HEADER);
      if (encoded && encoded.length <= 14_336) {
        let text: string;
        try {
          const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
          text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        } catch {
          text = "";
        }
        const lines = text.split("\n");
        if (text && lines.length <= 30 && lines.every((line) => !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(line)))
          call.onEnvironmentFailure(lines);
      }
    }
    if (
      (call.onKeptFolder || handoff !== undefined) &&
      validateCommandReceipt(known) &&
      known.operationName === "TakeOverWork" &&
      known.disposition === "applied"
    ) {
      if (handoff !== undefined) {
        const details = known.resultingRef && readTakeoverDetails(handoff, known.projectId, known.resultingRef.id);
        // The takeover is recorded, so details that can't be read are left out and refuse nothing.
        if (details) call.onTakeoverDetails?.(details);
      }
      const [until, ...entries] = response.headers.get(WORK_FOLDER_HEADER)?.split(",") ?? [];
      if (validateInstant(until)) {
        for (const [index, path] of entries.entries()) {
          if (!path.startsWith("%2F")) continue;
          const [program, id, extra] = entries[index + 1]?.split(":") ?? [];
          call.onKeptFolder?.(
            decodeURIComponent(path),
            until,
            (program === "claude" || program === "codex") && id && uuid(id) && extra === undefined
              ? { program, id }
              : undefined,
          );
        }
      }
    }
    if (
      schemaId === "urn:factory:work:WorkList:1" ||
      schemaId === "urn:factory:work:WorkListWithTicketUrls:1" ||
      schemaId === "urn:factory:work:WorkStatus:1"
    ) {
      call.onAgentReports?.(readReports(response.headers.get(AGENT_REPORTS_HEADER)));
      call.onTrackerStatuses?.(readTrackerStatuses(response.headers.get(TRACKER_STATUS_HEADER)));
      call.onTakeoverActors?.(readTakeoverActors(response.headers.get(TAKEOVER_ACTORS_HEADER)));
    }
    if (
      call.onWorkListOpenCount &&
      (schemaId === "urn:factory:work:WorkList:1" || schemaId === "urn:factory:work:WorkListWithTicketUrls:1") &&
      known &&
      typeof known === "object" &&
      "items" in known &&
      Array.isArray(known.items)
    ) {
      const counts = /^(0|[1-9][0-9]{0,2})(?:\/([1-9][0-9]{0,15}))?$/.exec(
        response.headers.get(WORK_LIST_OPEN_COUNT_HEADER) ?? "",
      );
      if (counts) {
        const shown = Number(counts[1]);
        const total = Number(counts[2] ?? counts[1]);
        if (shown <= known.items.length && Number.isSafeInteger(total) && total >= shown)
          call.onWorkListOpenCount(shown, total);
      }
    }
    if (schemaId === "urn:factory:intake:TicketQueue:1" && call.onTicketLabelRefusals) {
      const codes = response.headers.get(TICKET_LABEL_REFUSALS_HEADER);
      if (codes && /^[-cd]{1,500}$/.test(codes)) call.onTicketLabelRefusals(codes);
    }
    if (schemaId === "urn:factory:intake:TicketQueue:1" && call.onTicketReadiness) {
      const codes = response.headers.get(TICKET_READINESS_HEADER);
      if (codes && codes.length <= TICKET_READINESS_MAX_LENGTH) {
        const rows = codes.replace(/^!/, "").split(",");
        if (
          rows.length <= 500 &&
          rows.every((row) => row === "-" || (row && /^[ct]?s?(?:[rnou][0-9]{2}){0,100}$/.test(row)))
        )
          call.onTicketReadiness(codes);
      }
    }
    if (schemaId === "urn:factory:intake:TicketQueue:1" && call.onTicketEndedTries) {
      const codes = response.headers.get(TICKET_ENDED_TRIES_HEADER);
      if (codes && /^[-dcf]{1,500}$/.test(codes)) call.onTicketEndedTries(codes);
    }
    if (schemaId === "urn:factory:work:SuggestionWorkList:1" && call.onSuggestionOwnCommits) {
      const commits = response.headers.get(SUGGESTION_OWN_COMMITS_HEADER);
      if (commits) {
        const parts = commits.split(",");
        if (parts.length <= 500 && parts.every((part) => part === "" || /^[0-9a-f]{40,64}$/.test(part)))
          call.onSuggestionOwnCommits(parts.map((part) => part || undefined));
      }
    }
    notify(response, secrets);
    // As it came, with every new field: a digest over a part of it covers those, too.
    return value as T;
  }
  async function uploadEnrollmentSecret(
    enrollmentId: string,
    purpose: string,
    bytes: Uint8Array,
    commandId: string,
    expectedRevision: number,
    nonce: string,
    call: CallOptions = {},
  ) {
    if (
      base.protocol !== "https:" ||
      base.pathname !== "/" ||
      !token?.trim() ||
      typeof purpose !== "string" ||
      !enrollmentPurpose.test(purpose) ||
      !(bytes instanceof Uint8Array) ||
      bytes.byteLength < 1 ||
      bytes.byteLength > ENROLLMENT_UPLOAD.maxBytes ||
      !validateCommandId(commandId) ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 ||
      typeof nonce !== "string" ||
      !/^[!-~]+$/.test(nonce)
    )
      throw new TypeError("Invalid enrollment upload");
    const path = `/v1/projects/${segment(projectId)}/enrollments/${segment(enrollmentId)}/secrets/${encodeURIComponent(purpose)}`;
    const signal = deadline(clientSignal, call, 30_000);
    const body = new Uint8Array(bytes);
    try {
      await beforeDispatch(signal);
    } catch (error) {
      body.fill(0);
      throw error;
    }
    try {
      signal.throwIfAborted();
      const response = await fetch(new URL(path, base), {
        method: "POST",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          "Content-Type": ENROLLMENT_UPLOAD.mediaType,
          [ENROLLMENT_UPLOAD.commandHeader]: commandId,
          [ENROLLMENT_UPLOAD.revisionHeader]: String(expectedRevision),
          [ENROLLMENT_UPLOAD.nonceHeader]: nonce,
        },
        redirect: "error",
        credentials: "omit",
        signal,
        body,
      });
      const media = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      if (response.status !== 202 || media !== "application/json") {
        void response.body?.cancel().catch(() => undefined);
        throw new Error();
      }
      const answer: unknown = await response.json();
      signal.throwIfAborted();
      const result = knownAnswer(validateCommandReceipt, answer);
      if (
        !result ||
        result.projectId !== projectId ||
        result.commandId !== commandId ||
        result.operationName !== "UploadEnrollmentSecret" ||
        result.originalSchemaId !== ENROLLMENT_UPLOAD.schemaId ||
        checkRules(result).length ||
        JSON.stringify(answer).includes(JSON.stringify(nonce).slice(1, -1))
      )
        throw new Error();
      return answer as typeof result;
    } catch {
      // The upload is single use. Recover its state by command ID, including after an interrupted request.
      throw new Error("Enrollment upload failed");
    } finally {
      body.fill(0);
    }
  }
  return { request, uploadEnrollmentSecret };
}

export function pause(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function poll<T extends { disposition: string }>(
  read: (signal: AbortSignal) => Promise<T>,
  clientSignal: AbortSignal | undefined,
  call: CallOptions = {},
): Promise<T> {
  const signal = deadline(clientSignal, call, 120_000);
  for (;;) {
    signal.throwIfAborted();
    const receipt = await read(signal);
    signal.throwIfAborted();
    if (receipt.disposition !== "accepted") return receipt;
    await pause(500, signal);
  }
}
