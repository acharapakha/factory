import { findModels, loadOwnProviders, PROVIDERS } from "@acharapakha/factory-connectors/providers";
import {
  type ChangeSummary,
  type ItemId,
  validateAskTicket,
  validateId,
  validateItemId,
} from "@acharapakha/factory-contracts";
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
import { sensitiveChange } from "@acharapakha/factory-features/session/activities";
import {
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

async function changeAccess(read: Reads, itemId: ItemId) {
  const records = (await read.shipRecords("joined", itemId)) as Parameters<typeof shippedSummary>[3];
  const joins = records.filter((j) => j.result?.variant === "joined");
  async function withheld(head: string, summary: ChangeSummary | null) {
    if (summary?.labels.sensitive || (summary && summary.headRevision !== head)) return true;
    // A join has no writer run. Its original writer's summary starts the chain of earlier labels.
    let from: string | undefined;
    for (const { result, joined } of joins) {
      if (result?.headRevision !== head && joined?.headRevision !== head) continue;
      if (!summary || result?.headRevision !== head || joined?.headRevision !== head) return true;
      if (!validateId(joined.from) || joined.from === head || (from && from !== joined.from)) return true;
      from = joined.from;
    }
    if (!summary) return false; // A review can be of a report without a change.
    const writer = from ? await read.changeSummary(itemId, from) : summary;
    if (!writer || (from && writer.headRevision !== from)) return true;
    return sensitiveChange(read, itemId, writer.headRevision, writer.labels).catch(() => true);
  }
  return { joins, withheld };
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
  const { starts, latest, change, withheld, runs, ci, takenOver } = await readTogether(ctx, async (read) => {
    const starts = await read.ticketStarts(id);
    const latest = starts?.at(-1)?.itemId;
    const work = latest && (await read.work(latest));
    if (!starts || !latest || !work?.intake) throw new Error("Missing ticket");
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
    const approvalId = takenOver ? undefined : await read.latestApprovalId(latest);
    const approval = approvalId && (await read.approval(approvalId));
    add("state", "Work status", {
      status,
      stage,
      lastTransitionAt,
      ...reasonOf(ctx, latest, work),
      ...progressOf(ctx, latest, work, outside),
      round: work.traversal?.round,
      roundHistory: work.traversal?.roundHistory,
      approval: approval ? approval.state.tag : undefined,
      unansweredQuestions: takenOver ? undefined : (await read.openQuestions(latest)).length,
    });
    if (approval && approval.state.tag === "pending") {
      const why = (await approvalCard(read, approval, programs, paths ?? [])).text.split("\n")[0];
      add("approval", "Awaiting approval", { actions: approval.state.scope.steps.map((s) => s.action), why });
    }
    const current = await changeAccess(read, latest);
    for (const { ticket, itemId } of starts) {
      const access = itemId === latest ? current : await changeAccess(read, itemId);
      const rounds = Map.groupBy(await read.reviews(itemId), (review) => review.traversalId);
      for (const [i, reviewers] of [...rounds.values()].entries()) {
        for (const [j, { runId, answer }] of reviewers.entries()) {
          const label = `Try ${ticket?.tryNumber}, review ${i + 1}${reviewers.length > 1 ? `, reviewer ${j + 1}` : ""}`;
          const key = `r${ticket?.tryNumber}.${i + 1}${reviewers.length > 1 ? `.${j + 1}` : ""}`;
          const labels = await read.reviewLabels(runId);
          const snapshot = await read.changeSummary(itemId, answer.headRevision);
          if (!labels || labels.sensitive || (await access.withheld(answer.headRevision, snapshot))) {
            add(key, label, "[withheld]");
            continue;
          }
          const run = spend?.runs.find((r) => r.runId === runId);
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
    const change = work.item && (await shippedSummary(read, latest, work.item.route, current.joins));
    let withheld = change && (await current.withheld(change.headRevision, change));
    // A live writer can already see its start before it has a finished change of its own.
    if (!change && runner && !takenOver)
      for (const { runId, phase } of work.runs) {
        if (phase !== "in_turn") continue;
        const head = (await read.runStart(runId))?.headRevision ?? work.traversal?.round?.headRevision;
        if (head) {
          const summary = await read.changeSummary(latest, head);
          withheld ||= !summary || (await current.withheld(head, summary));
        } else if (work.traversal?.stageId === "review" && current.joins.length) withheld = true;
      }
    const ci = readChecks((await read.itemEffects([latest])).get(latest));
    return { starts, latest, change, withheld, ci, runs: work.runs, takenOver };
  });
  if (!takenOver && !withheld) {
    const step = (await ownerStep(ctx, { itemId: latest }))?.view;
    if (step?.instructions) {
      const { goal, whyHuman, agentReason } = step.instructions;
      add("human", "Owner step", { state: step.state, goal, whyHuman, agentReason });
    }
    const thread = await writerConversation(ctx, latest).catch(() => undefined);
    for (const q of thread?.entries ?? [])
      if (q.variant === "question" && q.state === "open") add(`q${q.sequence}`, "Awaiting owner answer", q, q.openedAt);
  }
  const repeat = ["state"];
  for (const start of starts) {
    const n = start.ticket?.tryNumber;
    for (const { number, log, ...request } of await readTicketReturns(ctx, start.itemId)) {
      const label = `Try ${n}, return ${number}`;
      const { head } = request;
      if (
        head &&
        (log || request.text) &&
        (await readTogether(ctx, async (read) => {
          const access = await changeAccess(read, start.itemId);
          const summary = await read.changeSummary(start.itemId, head);
          return !summary || access.withheld(head, summary);
        }))
      ) {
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
  if (ci) add("ci", "CI checks", ci, ci.at);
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
  if (runner && !takenOver && !withheld)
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
          )
            .then(({ turn, session }) => store.complete(turn, session))
            .catch(() => {
              /* A lost write expires at the stored deadline. */
            });
        return receipt;
      },
    ],
  ];
}
