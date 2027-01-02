import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { type ActorRef, validateLogicalTurn, validateProjectId } from "@acharapakha/factory-contracts";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { compile, joinLabels } from "@acharapakha/factory-domain/policy";
import { decideTurnSpend, type ModelPrice } from "@acharapakha/factory-domain/usage";
import {
  checkRunTokenBinding,
  checkWriterRemarks,
  hasOpenItems,
  type openRepositories,
  type ProjectContext,
  readEndedRuns,
  readHandoffs,
  readMailbox,
  readPresentation,
  readRunEvidence,
  readRunSettings,
  readRunState,
  readSettingsLayer,
  readTicketPlace,
  readTurn,
  readTurnAllowance,
  readTurnOrigin,
  recordRunConversation,
  recordTurnTiming,
  recordTurnUsage,
  StorageRefusal,
  saveQuestion,
} from "@acharapakha/factory-platform-db";
import {
  ask,
  asksTracker,
  HOST_KEY,
  HOST_PATH,
  type HostQuestions,
  MAX_BYTES,
  readJson,
  SPLIT_ANSWER_MS,
} from "../questions.ts";
import type { Execution } from "../samples.ts";
import { type activityBuffer, isCurrent } from "./activity.ts";
import type { outputBuffer } from "./output.ts";

export { handIn } from "../handoff.ts";
export {
  areSplitParts,
  checkedProfile,
  type HostQuestions,
  isRoundScopeDecision,
  profileCheck,
  type StoredPolicy,
} from "../questions.ts";
export { activityBuffer, readRunActivity } from "./activity.ts";
export { findHandoffs } from "./handoffs.ts";
export { outputBuffer, readAgentStatus, readRunCommand, readRunOutput } from "./output.ts";
export {
  quoteRetroData,
  type Recorded,
  type RetroItem,
  type RetroNumbers,
  type RetroOwn,
  readRetroNumbers,
  readRetroObjective,
  readSuggestionWork,
  retroNumbers,
  retroObjective,
  retroSuggestions,
  shippedSummary,
} from "./retro.ts";
export { itemRunSpend, projectSpend } from "./spend.ts";
export { divideTiming, type TimedItem, workTiming } from "./timing.ts";

export const CANCELLED_WORK_MS = 7 * 86_400_000;

export interface HostStoreOptions {
  readonly db: Pick<ReturnType<typeof openRepositories>, "resolveScope">;
  readonly output?: ReturnType<typeof outputBuffer>;
  readonly activity?: ReturnType<typeof activityBuffer>;
  readonly observations?: HostStoreOptions["db"];
  /** The service identity that opens a project. */
  readonly principal: ActorRef;
  /** The runner's project. A question about another one is refused. */
  readonly projectId: string;
  /** The registered prices. Without them the store doesn't answer whether a turn may go on spending. */
  readonly modelPrices?: readonly ModelPrice[];
  readonly split?: (
    context: ProjectContext,
    itemId: string,
    question: Parameters<NonNullable<HostQuestions["split"]>>[0],
  ) => Promise<boolean[]>;
  readonly pendingSplit?: (
    context: ProjectContext,
    itemId: string,
    sensitive: boolean,
  ) => ReturnType<NonNullable<HostQuestions["pendingSplit"]>>;
  readonly checked?: HostQuestions["checked"];
  readonly roundScope?: (context: ProjectContext, itemId: string, decision?: string) => Promise<string | null>;
  readonly ticket?: (context: ProjectContext, itemId: string) => ReturnType<NonNullable<HostQuestions["ticket"]>>;
}

/**
 * Answers the session host's questions from PostgreSQL. Live answers first check the current attempt.
 * Conversation and usage reports can arrive after their attempt ends. Observations can use a separate pool.
 */
export function hostStore({
  db,
  principal,
  projectId: served,
  checked,
  modelPrices,
  split,
  pendingSplit,
  roundScope,
  ticket,
  activity,
  output,
  observations = db,
}: HostStoreOptions): HostQuestions {
  async function scopeOf(projectId: string, store = db) {
    if (projectId !== served) throw new StorageRefusal("scope_mismatch");
    const scope = await store.resolveScope(principal, projectId);
    if (!scope.ok) throw new StorageRefusal("scope_mismatch");
    return scope.value;
  }
  async function requireCurrent(update: Execution) {
    const scope = await scopeOf(update.logicalTurn.projectId, observations);
    if (!isCurrent(await readRunState(scope, update.fence.runId), update))
      throw new StorageRefusal("attempt_superseded");
    return scope;
  }
  return {
    binding: async (request) => checkRunTokenBinding(await scopeOf(request.projectId), request),
    original: async (request) => {
      if (request.logicalTurn.projectId !== served) throw new StorageRefusal("scope_mismatch");
      return readTurnOrigin(await scopeOf(request.projectId), request);
    },
    async policy({ logicalTurn, fence }) {
      const { projectId } = logicalTurn;
      const context = await scopeOf(projectId);
      // A live fence alone would also name a turn that is not its own.
      await readPresentation(context, { logicalTurn, fence });
      const { itemId, values } = await readRunSettings(context, fence);
      // The session keeps the settings it began with. This adds what the project has protected since.
      const layer = await readSettingsLayer(context, { layer: "project", subjectId: projectId });
      const added = layer?.values["policy.protected_paths"] ?? [];
      return {
        protectedPaths: [...compile(values, { hardDeny: [], protectedPaths: added }).protectedPaths],
        labels: await readRunEvidence(context, fence, ({ labels }) => ({ value: labels, labels })),
        branch: `factory/${itemId}`,
      };
    },
    async turn({ logicalTurn, fence, possiblySeen }) {
      const stored = await readPresentation(await scopeOf(logicalTurn.projectId), { logicalTurn, fence });
      return { logicalTurn, fence, ...stored, possiblySeen: stored.possiblySeen || possiblySeen };
    },
    async recordConversation({ execution: { logicalTurn, fence }, decision }) {
      await recordRunConversation(await scopeOf(logicalTurn.projectId), { logicalTurn, fence }, decision);
      return true;
    },
    async committedRound({ execution: { logicalTurn, fence }, sequence, checkpointId }) {
      if (sequence >= logicalTurn.logicalTurnSeq) return false;
      const context = await scopeOf(logicalTurn.projectId);
      await readPresentation(context, { logicalTurn, fence });
      const earlier = { ...logicalTurn, logicalTurnSeq: sequence };
      if (!validateLogicalTurn(earlier)) return false;
      const committed = await readTurn(context, { logicalTurn: earlier, checkpointId });
      return committed.turnOutcome === "result";
    },
    async remarks({ execution: { logicalTurn, fence }, reached }) {
      return checkWriterRemarks(await scopeOf(logicalTurn.projectId), { logicalTurn, fence }, reached === true);
    },
    async handoffs({ execution: { logicalTurn, fence }, handoffIds }) {
      const context = await scopeOf(logicalTurn.projectId);
      await readPresentation(context, { logicalTurn, fence });
      return (await readHandoffs(context, handoffIds)).map(({ record }) => ({ ...record, facts: {} }));
    },
    async keepQuestion({ execution: { logicalTurn, fence }, question, running }) {
      await saveQuestion(await scopeOf(logicalTurn.projectId), { logicalTurn, fence }, question, running === true, {
        joinLabels,
      });
      return true;
    },
    async staged({ logicalTurn, fence }) {
      const { staged, question } = await readMailbox(await scopeOf(logicalTurn.projectId), { logicalTurn, fence });
      if (question) return { question };
      return staged.map(({ requestIdentity }) => requestIdentity);
    },
    ...(modelPrices && {
      async allowance({ execution: { logicalTurn, fence }, used }) {
        const context = await scopeOf(logicalTurn.projectId);
        return readTurnAllowance(context, { logicalTurn, fence }, used ?? null, (proposal, spent) =>
          decideTurnSpend(proposal, spent, modelPrices),
        );
      },
    }),
    ...(checked && {
      async checked(question) {
        await scopeOf(question.projectId);
        return checked(question);
      },
    }),
    ...(roundScope && {
      async roundScope({ execution: { logicalTurn, fence }, decision }) {
        const context = await scopeOf(logicalTurn.projectId);
        await readPresentation(context, { logicalTurn, fence });
        const { itemId } = await readRunSettings(context, fence);
        if (decision !== undefined) {
          const labels = await readRunEvidence(context, fence, ({ labels }) => ({ value: labels, labels }));
          if (labels.sensitive) return null;
        }
        return roundScope(context, itemId, decision);
      },
    }),
    ...(ticket && {
      ticket: async ({ projectId, itemId }) => ticket(await scopeOf(projectId), itemId),
    }),
    place: async ({ projectId, itemId }) => (await readTicketPlace(await scopeOf(projectId), itemId)) ?? null,
    async pendingSplit({ execution: { logicalTurn, fence } }) {
      const context = await scopeOf(logicalTurn.projectId);
      await readPresentation(context, { logicalTurn, fence });
      if (!pendingSplit) return { missing: [] };
      const { itemId } = await readRunSettings(context, fence);
      const labels = await readRunEvidence(context, fence, ({ labels }) => ({ value: labels, labels }));
      return pendingSplit(context, itemId, labels.sensitive);
    },
    ...(split && {
      async split(question) {
        const { logicalTurn, fence } = question.execution;
        const context = await scopeOf(logicalTurn.projectId);
        await readPresentation(context, { logicalTurn, fence });
        const { itemId } = await readRunSettings(context, fence);
        const labels = await readRunEvidence(context, fence, ({ labels }) => ({ value: labels, labels }));
        if (labels.sensitive) return question.parts.map(() => false);
        return split(context, itemId, question);
      },
    }),
    ended: async ({ projectId, runIds, kept }) => {
      const cutoff = kept ? new Date(Date.now() - CANCELLED_WORK_MS) : undefined;
      const ended = await readEndedRuns(await scopeOf(projectId), runIds, cutoff);
      for (const runId of ended) output?.keep(projectId, runId, null);
      return ended;
    },
    open: async ({ projectId }) => hasOpenItems(await scopeOf(projectId)),
    ...(activity && {
      async activity(update) {
        const received = performance.now();
        await requireCurrent(update);
        activity.publish(update, received);
        return true;
      },
    }),
    ...(output && {
      async output(update) {
        const scope = await requireCurrent(update);
        output.publish(update);
        const check = output.nextRun(scope.projectId);
        if (check && check !== update.fence.runId) {
          await readRunState(scope, check).then(
            (run) => output.keep(scope.projectId, check, run?.turn && isCurrent(run, run.turn) ? run.turn : null),
            () => {},
          );
        }
        return true;
      },
    }),
    async timing(sample) {
      const scope = await scopeOf(sample.logicalTurn.projectId, observations);
      try {
        await recordTurnTiming(scope, sample);
      } finally {
        output?.end(sample);
      }
      return true;
    },
    async used(usage) {
      await recordTurnUsage(await scopeOf(served), usage);
      return true;
    },
  };
}

const ADDRESS = "127.0.0.1";
/** Longest for the headers, for the whole request, and for an answer of the store. */
const LIMITS = { headers: 5_000, request: 10_000, answer: 10_000 };

function isHostMap(
  hosts: HostQuestions | ReadonlyMap<string, HostQuestions>,
): hosts is ReadonlyMap<string, HostQuestions> {
  return hosts instanceof Map || ("get" in hosts && "entries" in hosts && "size" in hosts);
}

/**
 * Serves the questions on IPv4 loopback to the one caller that knows `key`. When a map of projects is given, each
 * project is answered under `/host/v1/projects/<projectId>/<question>`, and the unprefixed `/host/v1/<question>`
 * path stays open only when a single project is served. A map supplier is called once per question.
 * A refusal carries a code of the store or nothing, since a database message can quote stored values.
 */
export async function serveHostQuestions(
  hosts: HostQuestions | ReadonlyMap<string, HostQuestions> | (() => ReadonlyMap<string, HostQuestions>),
  key: string,
  port = 0,
  limits = LIMITS,
) {
  if (!HOST_KEY.test(key)) throw new Error("The runner's key is not valid");
  const expected = Buffer.from(digestBytes(Buffer.from(key)));
  let projects: (() => ReadonlyMap<string, HostQuestions>) | undefined;
  let single: HostQuestions | undefined;
  if (typeof hosts === "function") projects = hosts;
  else if (isHostMap(hosts)) {
    if (hosts.size === 0) throw new Error("At least one project is required");
    const fixed = new Map(hosts);
    for (const projectId of fixed.keys())
      if (!validateProjectId(projectId)) throw new Error("The runner's project ID is not valid");
    projects = () => fixed;
  } else single = hosts;

  function route(path: string): { host: HostQuestions; projectId?: string; question: string } | undefined {
    if (!path) return undefined;
    const byProject = projects?.();
    if (!path.includes("/")) {
      if (single) return { host: single, question: path };
      if (byProject?.size !== 1) return undefined;
      const [first] = byProject;
      return first && validateProjectId(first[0]) ? { projectId: first[0], host: first[1], question: path } : undefined;
    }
    if (!byProject) return undefined;
    const parts = path.split("/");
    if (parts.length !== 3 || parts[0] !== "projects") return undefined;
    const [, projectId, question] = parts;
    if (!projectId || !question || !validateProjectId(projectId)) return undefined;
    const host = byProject.get(projectId);
    return host ? { host, projectId, question } : undefined;
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const reply = (status: number, body?: object) => {
      const text = body && JSON.stringify(body);
      // The caller would refuse it too, but only after it had been sent.
      if (text && Buffer.byteLength(text) > MAX_BYTES) throw new Error("The answer is too large");
      // An upload that was not read to its end can't share its connection with another question.
      if (!request.complete) response.setHeader("connection", "close");
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(text);
    };
    const { headers, headersDistinct } = request;
    // A second `Host` is dropped from `headers`, so each value is looked at here.
    const [name, another] = headersDistinct.host ?? [];
    if (headersDistinct.origin || another !== undefined || name !== `${ADDRESS}:${request.socket.localPort}`)
      return reply(403);
    const presented = /^Bearer (\S+)$/.exec(headers.authorization ?? "")?.[1] ?? "";
    if (!timingSafeEqual(Buffer.from(digestBytes(Buffer.from(presented))), expected)) return reply(401);
    if (request.method !== "POST" || !request.url?.startsWith(HOST_PATH)) return reply(404);
    if (Number(headers["content-length"]) > MAX_BYTES) return reply(413);
    const body = await readJson(request);
    const target = route(request.url.slice(HOST_PATH.length));
    if (!target) return reply(404);
    const answer = ask(target.host, target.question, body, target.projectId);
    if (!answer) return reply(400);
    const late = Promise.withResolvers<never>();
    const timer = setTimeout(
      () => late.reject(new Error("The store did not answer in time")),
      asksTracker(target.question) && limits === LIMITS ? SPLIT_ANSWER_MS : limits.answer,
    );
    try {
      // JSON has no `undefined`, so a turn without a batch is sent as `null`. A lost answer can't be mistaken for it.
      const value = await Promise.race([answer, late.promise]);
      reply(200, { answer: value ?? null });
    } catch (error) {
      if (error instanceof StorageRefusal) reply(409, { code: error.code });
      else reply(503);
    } finally {
      clearTimeout(timer);
    }
  }

  const server = createServer({
    headersTimeout: limits.headers,
    requestTimeout: limits.request,
    connectionsCheckingInterval: 1_000,
  });
  server.on("request", (request, response) => {
    handle(request, response).catch(() => response.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, ADDRESS, resolve);
  });
  const bound = server.address();
  if (!bound || typeof bound === "string") throw new Error("No address for the runner's questions");
  return {
    url: `http://${ADDRESS}:${bound.port}`,
    async close() {
      const closed = Promise.withResolvers<void>();
      server.close(() => closed.resolve());
      server.closeAllConnections();
      await closed.promise;
    },
  };
}
