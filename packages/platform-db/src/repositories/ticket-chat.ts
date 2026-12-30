import { type ItemId, type TicketChat, validateAskTicket } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { ProjectContext } from "../bindings.ts";
import { byItem } from "../statements/citations.ts";
import { serialize } from "../statements/effects.ts";
import { itemEvidence, maxItemEvidence } from "../statements/run-evidence.ts";
import { returns } from "../statements/ship.ts";
import { clock } from "../statements/step-up.ts";
import { type ChatSession, type ChatTurn, finish, history, insert } from "../statements/ticket-chat.ts";
import { repository } from "./activity.ts";
import { intakeOf } from "./intakes.ts";
import { type CommandRequest, disposeCommand } from "./receipts.ts";
import { invalid } from "./refusal.ts";

export type { ChatSession, ChatTurn };
export async function ticketChatStore(ctx: ProjectContext, itemId: ItemId) {
  const { run, owner, ownerChannel } = repository(ctx);
  if (!owner || !ownerChannel) return;
  const intake = await run((tx) => intakeOf(tx, itemId));
  if (!intake?.tryNumber) return;
  const { projectId } = ctx;
  const { connectorInstanceId, sourceObjectId } = intake.record.sourceObject;
  const ticket = digest([projectId, connectorInstanceId, sourceObjectId]);
  return {
    async read(): Promise<Omit<TicketChat, "ticketUsd">> {
      const turns = await run(async (tx) => (await tx.query(history, ticket)).map((r) => r.turn));
      const last = turns.at(-1);
      const usage = turns.flatMap((t) => t.usage);
      const pricedUsd = usage.some((u) => u.pricedUsd === null)
        ? null
        : usage.reduce((sum, u) => sum + (u.pricedUsd ?? 0), 0);
      return {
        projectId,
        itemId,
        turns,
        pricedUsd,
        state: last?.failure ? "failed" : last && !last.answer ? "answering" : "idle",
      };
    },
    async begin(request: CommandRequest) {
      const { payload } = request;
      if (request.operationName !== "AskTicket" || request.target !== itemId || !validateAskTicket(payload))
        invalid("Invalid question");
      let started: { turn: ChatTurn; prior: ChatTurn[]; session: ChatSession | null } | undefined;
      const receipt = await disposeCommand(ctx, request, async (tx, id) => {
        await tx.query(serialize, projectId, ticket);
        const rows = await tx.query(history, ticket);
        const last = rows.at(-1);
        if (last && !last.turn.answer && !last.turn.failure)
          return {
            variant: "declined",
            decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: "already_answering" } },
          };
        const [now] = await tx.query(clock);
        if (now === undefined) invalid("Missing database time");
        const turn = {
          id,
          at: new Date(now).toISOString(),
          question: payload.text,
          answer: null,
          failure: null,
          sources: [],
          usage: [],
        };
        await tx.query(insert, projectId, ticket, rows.length + 1, id, now + 30000, JSON.stringify(turn));
        started = { turn, prior: rows.map((r) => r.turn), session: last?.session ?? null };
        return {
          variant: "applied",
          resultingRef: {
            projectId,
            kind: "ticket_question",
            id,
            schemaId: request.originalSchemaId,
            labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
            provenanceRef: id,
          },
        };
      });
      return { receipt, started };
    },
    async complete({ id, answer, failure, sources, usage }: ChatTurn, session: ChatSession | null) {
      await run((tx) =>
        tx.query(finish, ticket, id, JSON.stringify({ answer, failure, sources, usage }), JSON.stringify(session)),
      );
    },
  };
}

// Keep the return number with the owner's words or the failed check's stored extract.
export async function readTicketReturns(ctx: ProjectContext, id: ItemId) {
  const { snapshot, owner, ownerChannel } = repository(ctx);
  if (!owner || !ownerChannel) return [];
  return snapshot(async (tx) => {
    const rows = await tx.query(returns, id);
    const notes = rows.some((r) => r.kind === "sent_back") ? await tx.query(byItem, id, true) : [];
    const artifacts = rows.some((r) => r.kind === "automatic_return")
      ? (await tx.query(itemEvidence, id, maxItemEvidence))[0]?.content?.artifacts
      : [];
    return rows.map(({ number, kind, body }) => {
      const note = notes.find(
        (c) => c.itemId === id && c.projectId === ctx.projectId && c.citationId === body.citationRef,
      );
      const text = kind === "sent_back" && note && !note.labels.sensitive ? note.text : undefined;
      const match = artifacts?.find((a) => a.id === body.artifactId && a.digest === body.digest);
      const log =
        kind === "automatic_return" && match?.mediaKind === "stage_finding" && !match.labels.sensitive
          ? match.digest
          : undefined;
      const head = typeof body.headRevision === "string" ? body.headRevision : undefined;
      return { number, kind, head, text, log };
    });
  });
}
