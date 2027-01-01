import { findModels, loadOwnProviders, PROVIDERS } from "@acharapakha/factory-connectors/providers";
import { type ItemId, validateAskTicket, validateItemId } from "@acharapakha/factory-contracts";
import { readChecks } from "@acharapakha/factory-features/broker/api";
import {
  answerTicket,
  approvalCard,
  type ChatChoice,
  type TicketFact,
  writerConversation,
} from "@acharapakha/factory-features/human-desk/api";
import { usedProviders } from "@acharapakha/factory-features/projects/api";
import { allowance } from "@acharapakha/factory-features/scheduling/activities";
import {
  handIn,
  itemRunSpend,
  readRunActivity,
  readRunOutput,
  shippedSummary,
  workTiming,
} from "@acharapakha/factory-features/session/api";
import {
  isProjectActive,
  ownerStep,
  type ProjectContext,
  type Reads,
  readCapacityPools,
  readProjectSetup,
  readQuotaAccount,
  readTicketReturns,
  readTogether,
  ticketChatStore,
} from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";
import type { runnerSettings } from "./runner.ts";
import { runPrices } from "./spend.ts";
import { outsideOf, progressOf, reasonOf, statusOf } from "./work.ts";

export type { ChatChoice };

type Runner = ReturnType<typeof runnerSettings>;
type Choices = (ctx: ProjectContext, signal: AbortSignal) => Promise<ChatChoice[]>;

export const chatChoices =
  (env: NodeJS.ProcessEnv): Choices =>
  async (ctx, signal) => {
    const setup = await readProjectSetup(ctx);
    if (!setup?.snapshot) return [];
    const { values } = setup.snapshot;
    const profiles = values["user.model_profiles.{id}"];
    const roles = values["project.bindings.{role}"];
    const enabled = usedProviders(roles, profiles);
    const providers = [...PROVIDERS, ...(await loadOwnProviders(env.FACTORY_OWN_ROOT, () => {}))].filter(
      (p) => p.chat && enabled.has(p.id),
    );
    const found = await findModels({
      env,
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      providers,
      report: () => {},
    });
    const choices: ChatChoice[] = [];
    for (const { id, program, models } of found) {
      const connector = providers.find((p) => p.id === id);
      const profile = Object.values(roles)
        .flatMap((r) => r.chain)
        .find((key) => profiles[key]?.provider === id);
      if (!profile || !connector?.chat) continue;
      const [account] = await readCapacityPools(ctx, profile);
      if (!account || account.provider !== id) continue;
      const { providerAccountRef } = account;
      if (allowance(await readQuotaAccount(ctx, { provider: id, providerAccountRef }), new Date().toISOString()).block)
        continue;
      for (const m of models)
        if (m.tier === "fast" && !m.beyondPlan)
          choices.push({
            program,
            provider: id,
            model: m.model,
            binding: setup.digest,
            chat: connector.chat.bind(connector),
            prices: connector.prices?.models ?? [],
          });
    }
    return choices;
  };

type Returns = Awaited<ReturnType<typeof readTicketReturns>>;

// Any writer, reviewer or owner can quote any change of the item. Return the joins for
// shipping, or null to withhold the item's text. Before the first change the list is empty.
async function readableChanges(read: Reads, itemId: ItemId, returns: Returns, round?: string) {
  const changes = await read.itemChangeLabels(itemId);
  if (changes.some(({ labels }) => labels?.sensitive !== false)) return null;
  const heads = new Set(changes.map(({ head }) => head));
  if (round && !heads.has(round)) return null;
  if (returns.some(({ head }) => head !== undefined && !heads.has(head))) return null;
  const records = (await read.shipRecords("joined", itemId)) as Parameters<typeof shippedSummary>[3];
  const joins = [];
  const sources = new Map<string, string>();
  for (const record of records) {
    const { result, joined } = record;
    if (result?.variant === "refused" || result?.variant === "unmoved") continue;
    if (result?.variant !== "joined") return null;
    const head = result.headRevision;
    const from = joined?.from;
    if (!head || joined?.headRevision !== head || !from || from === head || !heads.has(head) || !heads.has(from))
      return null;
    if (sources.has(head) && sources.get(head) !== from) return null;
    sources.set(head, from);
    joins.push(record);
  }
  return joins;
}

type Files = Pick<ArtifactStore, "get" | "has">;
async function ticketFacts(
  ctx: ProjectContext,
  id: ItemId,
  files: Files | undefined,
  runner: Runner,
  paths?: readonly string[],
) {
  const lookups: { label: string; read(): Promise<string | undefined> }[] = [];
  async function artifact(digest: string) {
    const data = await files?.get(ctx.projectId, digest);
    return data?.ok ? Buffer.from(data.value).toString("utf8") : undefined;
  }
  const short = (s: string) => (s.length <= 240 ? s : `${s.slice(0, 240).toWellFormed()}… [cut]`);
  const programs = paths !== undefined && (await isProjectActive(ctx));
  const facts: TicketFact[] = [];
  const now = new Date().toISOString();
  function add(id: string, label: string, value: unknown, at = now, scan?: string[]) {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    facts.push({ id, label, at, text, ...(scan && { scan }) });
  }
  const spend = await itemRunSpend(ctx, id, runPrices);
  const starts = await readTogether(ctx, (read) => read.ticketStarts(id));
  const latest = starts?.at(-1)?.itemId;
  if (!starts || !latest) throw new Error("Missing ticket");
  // Check labels after fetching posted text so that the snapshot covers its authors' changes.
  const step = (await ownerStep(ctx, { itemId: latest }))?.view;
  const thread = await writerConversation(ctx, latest).catch(() => undefined);
  const returns = new Map<ItemId, Returns>();
  for (const { itemId } of starts) returns.set(itemId, await readTicketReturns(ctx, itemId));
  const { change, withheldItems, withheld, runs, ci, takenOver, openIds } = await readTogether(ctx, async (read) => {
    const work = await read.work(latest);
    if (!work?.intake) throw new Error("Missing ticket");
    const withheldItems = new Set<ItemId>();
    let change = null;
    for (const [itemId, requests] of returns) {
      const round = itemId === latest ? work.traversal?.round?.headRevision : undefined;
      const joins = await readableChanges(read, itemId, requests, round).catch(() => null);
      if (!joins) withheldItems.add(itemId);
      else if (itemId === latest && work.item) change = await shippedSummary(read, latest, work.item.route, joins);
    }
    const withheld = withheldItems.has(latest);
    const { ticket, record } = work.intake;
    add(
      "ticket",
      "Ticket",
      ticket.objective.labels.sensitive
        ? "[withheld]"
        : [ticket.identifier, ticket.title, ticket.objective.text].filter(Boolean).join("\n"),
      record.sourceEvent.observedAt,
    );
    const outside = (await outsideOf(read, [latest]))(latest);
    const { status, stage, lastTransitionAt } = statusOf(ctx, latest, work);
    const takenOver = status === "taken_over";
    const openIds = takenOver ? undefined : await read.openQuestions(latest);
    const approvalId = takenOver ? undefined : await read.latestApprovalId(latest);
    const approval = approvalId ? await read.approval(approvalId) : null;
    const reason = reasonOf(ctx, latest, work, outside);
    const progress = progressOf(ctx, latest, work, outside);
    add("state", "Work status", {
      status,
      stage,
      lastTransitionAt,
      ...(withheld
        ? {
            itemId: latest,
            ciWaitUntil: reason.ciWaitUntil,
            waitsFor: progress.waitsFor?.kind,
            rounds: work.traversal?.roundHistory?.count,
          }
        : { ...reason, ...progress, round: work.traversal?.round, roundHistory: work.traversal?.roundHistory }),
      approval: approval?.state.tag,
      unansweredQuestions: openIds?.length,
    });
    if (!withheld && approval?.state.tag === "pending") {
      const why = (await approvalCard(read, approval, programs, paths ?? [])).text.split("\n")[0];
      add("approval", "Awaiting approval", { actions: approval.state.scope.steps.map((s) => s.action), why });
    }
    for (const { ticket, itemId } of starts) {
      const rounds = Map.groupBy(await read.reviews(itemId), (review) => review.traversalId);
      for (const [i, reviewers] of [...rounds.values()].entries()) {
        for (const [j, { runId, answer }] of reviewers.entries()) {
          const label = `Try ${ticket?.tryNumber}, review ${i + 1}${reviewers.length > 1 ? `, reviewer ${j + 1}` : ""}`;
          const key = `r${ticket?.tryNumber}.${i + 1}${reviewers.length > 1 ? `.${j + 1}` : ""}`;
          if (withheldItems.has(itemId) || (await read.reviewLabels(runId))?.sensitive !== false) {
            add(key, label, "[withheld]");
            continue;
          }
          const run = spend?.runs.find((r) => r.runId === runId);
          const snapshot = await read.changeSummary(itemId, answer.headRevision);
          const size =
            snapshot && !snapshot.truncated
              ? {
                  files: snapshot.files.length,
                  added: snapshot.files.reduce((n, f) => n + f.additions, 0),
                  deleted: snapshot.files.reduce((n, f) => n + f.deletions, 0),
                }
              : null;
          const { headRevision, summary, reasons, answer: verdict } = answer;
          const asked = reasons.map((r) => r.text).join("\n");
          const review = { verdict, size, reviewer: run?.program, focus: run?.purpose, headRevision };
          const brief = { ...review, summary: short(summary), asked: short(asked) };
          add(key, label, brief, run?.endedAt ?? now, [summary, asked]);
          lookups.push({ label, read: async () => JSON.stringify(answer) });
        }
      }
    }
    const ci = readChecks((await read.itemEffects([latest])).get(latest));
    return { change, withheldItems, withheld, ci, runs: work.runs, takenOver, openIds };
  });
  const live = !takenOver && !withheld;
  if (live) {
    if (step?.instructions) {
      const { goal, whyHuman, agentReason } = step.instructions;
      add("human", "Owner step", { state: step.state, goal, whyHuman, agentReason });
    }
    for (const q of thread?.entries ?? [])
      if (q.variant === "question" && openIds?.includes(q.id))
        add(`q${q.sequence}`, "Awaiting owner answer", q, q.openedAt);
  }
  const repeat = ["state"];
  for (const start of starts) {
    const n = start.ticket?.tryNumber;
    for (const { number, log, ...request } of returns.get(start.itemId) ?? []) {
      const label = `Try ${n}, return ${number}`;
      if (withheldItems.has(start.itemId)) {
        add(`back${n}.${number}`, label, "[withheld]");
        continue;
      }
      add(`back${n}.${number}`, label, request);
      const found = log && (await files?.has(ctx.projectId, log));
      if (log && found?.ok && found.value) lookups.push({ label: `${label} failed CI log`, read: () => artifact(log) });
    }
    const timing = await workTiming(ctx, start.itemId);
    if (timing) {
      const timingId = `t${n}`;
      add(timingId, `Time for try ${n}`, timing, timing.endedAt ?? now);
      if (start.itemId === latest) repeat.push(timingId);
    }
  }
  if (ci) add("ci", "CI checks", withheld ? { overall: ci.overall, count: ci.entries.length } : ci, ci.at);
  if (spend) add("price", "Total work cost", spend.total);
  for (const [i, { tryNumber, purpose, program, result, pricedUsd, atMost, unpriced, endedAt }] of (
    spend?.runs ?? []
  ).entries())
    add(`p${i}`, `Try ${tryNumber}, ${purpose} cost`, { program, result, pricedUsd, atMost, unpriced }, endedAt ?? now);
  if (withheld) add("files", "Sealed change", "[withheld]");
  else if (change) {
    const { headRevision, files: stats, truncated, diffDigest, checks } = change;
    for (const [i, { output, ...check }] of (checks ?? []).entries()) {
      const label = `Sandbox check ${i + 1}`;
      add(`check${i}`, label, check);
      if (output && check.end.variant === "exited" && check.end.exitCode !== 0)
        lookups.push({ label: `${label} log`, read: async () => output });
    }
    const list = stats.map(
      ({ path, additions, deletions, binary }, i) =>
        `${i + 1} ${JSON.stringify(path)} ${binary ? "binary" : `+${additions} -${deletions}`}`,
    );
    add("files", "Sealed change", [headRevision, ...list, ...(truncated ? ["[cut]"] : [])].join("\n"));
    // Git emits stats and patches in order. A type change has two patches with the same header.
    let patches: string[][] | undefined;
    const present = files && (await files.has(ctx.projectId, diffDigest));
    if (present?.ok && present.value)
      for (const [i, file] of stats.entries()) {
        if (file.binary) continue;
        lookups.push({
          label: `Diff of file ${i + 1}`,
          async read() {
            if (!patches) {
              const parts = (await artifact(diffDigest))?.split(/\n(?=diff --git )/) ?? [];
              patches = [...Map.groupBy(parts, (p) => p.slice(0, p.indexOf("\n"))).values()];
            }
            return patches[i]?.join("\n");
          },
        });
      }
  }
  if (runner && live)
    for (const [i, { runId, phase }] of runs.entries()) {
      if (phase !== "in_turn") continue;
      const activity = await readRunActivity(ctx, runId, runner.activity);
      const output = await readRunOutput(ctx, runId, runner.output);
      const label = `Current agent ${i + 1}`;
      if (output?.messages.length)
        lookups.push({
          label: `${label} output (newest first)`,
          async read() {
            const live = await readRunOutput(ctx, runId, runner.output);
            const messages = live?.messages.map((m) => m.text);
            return messages?.reverse().join("\n");
          },
        });
      const latest = activity?.rows.at(-1),
        freshness = activity?.freshness;
      const recent = output?.messages.slice(-3).map((m) => m.text);
      const lastLines = recent?.join("\n").trimEnd().split("\n").slice(-3).join("\n");
      add(`a${i}`, label, { runId, phase, freshness, latest, state: output?.state, lastLines }, activity?.asOf);
    }
  return { facts, lookups, repeat };
}

export function ticketChatBindings(
  db: Repositories,
  build: string,
  choices: Choices,
  files?: Files,
  runner?: Runner,
  programPaths?: (id: ProjectContext["projectId"]) => readonly string[] | undefined,
): Binding[] {
  return [
    [
      "GetTicketChat",
      async (caller, _, { projectId, id }) => {
        const ctx = await openForOwner(db, caller, projectId);
        if (!ctx || !validateItemId(id)) return;
        return (await ticketChatStore(ctx, id))?.read();
      },
    ],
    [
      "AskTicket",
      async (caller, input, { projectId, id }, _, check, clean) => {
        const ctx = await openForOwner(db, caller, projectId);
        if (!ctx || !validateItemId(id) || !check || !clean) return;
        const store = await ticketChatStore(ctx, id);
        if (!store) return;
        await check();
        const cmd = readCommand(input);
        if (!validateAskTicket(cmd.payload) || !cmd.payload.text.trim() || cmd.expectedRevision !== undefined)
          throw new OperationProblem("invalid_request");
        const request = commandRequest("AskTicket", id, cmd, { text: cmd.payload.text }, build);
        const { started, receipt } = await storeCommand(store.begin(request));
        if (started)
          void answerTicket(
            started,
            (signal) => choices(ctx, signal),
            () => ticketFacts(ctx, id, files, runner, programPaths?.(ctx.projectId)),
            clean,
            handIn,
          )
            .then(({ turn, session, handoff }) => store.complete(turn, session, handoff))
            .catch(() => {
              /* A lost write expires at the stored deadline. */
            });
        return receipt;
      },
    ],
  ];
}
