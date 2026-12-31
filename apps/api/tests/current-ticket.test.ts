import { expect, it } from "bun:test";
import { validateItemId } from "@acharapakha/factory-contracts";
import { liveAnswers } from "@acharapakha/factory-features/session/activities/host";
import { hostStore, serveHostQuestions } from "@acharapakha/factory-features/session/api";
import type { readItemIntake } from "@acharapakha/factory-platform-db";
import { currentTicket } from "../src/bindings/intake.ts";
import { admission } from "./fixtures/admission.ts";

type Intake = NonNullable<Awaited<ReturnType<typeof readItemIntake>>>;

async function setup(change: { connector?: string; id?: string; workType?: string } = {}) {
  const { source } = await admission();
  const { projectId, connectorInstanceId } = source.project;
  const project = { ...source.project, allowedTeamIds: ["team-1", "team-2"] };
  const first = await source.reader.getIssue({ kind: "identifier", identifier: "EX-1" });
  if (!first.ok) expect.unreachable();
  const issue = first.value;
  const tracker = {
    identifier: "EX-1",
    teamId: "team-1",
    description: "The words of the start",
    archived: false,
    answers: true,
  };
  const asked: unknown[] = [];
  const reader = {
    // Like Linear's reader, it gives no answer to a key that the ticket no longer has.
    async getIssue(ref: Parameters<typeof source.reader.getIssue>[0]) {
      asked.push(ref);
      const { answers, ...now } = tracker;
      if (!answers) return { ok: false, error: { kind: "unavailable", statusCode: null, reason: "away" } } as const;
      if (ref.kind === "identifier" && ref.identifier !== now.identifier)
        return { ok: false, error: { kind: "malformed_payload", reason: "the answer is for another ticket" } } as const;
      return { ok: true, value: { ...issue, ...now, state: { ...issue.state, teamId: now.teamId } } } as const;
    },
  };
  const intake = {
    record: {
      sourceObject: {
        connectorInstanceId: change.connector ?? connectorInstanceId,
        sourceObjectId: change.id ?? "id-EX-1",
      },
    },
    ticket: { identifier: "EX-1" },
    workType: change.workType ?? "ticket_without_validation",
  } as Intake;
  const store = hostStore({
    db: { resolveScope: async () => ({ ok: true, value: { projectId } }) },
    principal: { instanceId: "local", actorId: "api", kind: "service" },
    projectId,
    ticket: (context, id) =>
      currentTicket(
        context,
        id,
        async () => ({ ...source, project, reader }),
        async () => intake,
      ),
  });
  const itemId = "item-1";
  if (!validateItemId(itemId)) expect.unreachable();
  const key = "k".repeat(43);
  const server = await serveHostQuestions(new Map([[projectId, store]]), key);
  const { ticket } = liveAnswers({ url: server.url, key, projectId });
  return { tracker, asked, read: () => ticket({ projectId, itemId }), close: server.close };
}

// Why: the one new try after a refusal must use an owner's correction, so nothing kept from the start may answer.
it("the current ticket comes from the tracker each time, with untrusted labels", async () => {
  const { tracker, read, close } = await setup();
  try {
    expect((await read())?.text).toContain("The words of the start");
    tracker.description = "The words of the edit";
    const current = await read();
    expect(current?.text).toStartWith("Implement the ticket.");
    expect(current?.text).toContain("The words of the edit");
    expect(current?.text).not.toContain("The words of the start");
    expect(current?.labels).toMatchObject({ untrusted: true, sensitive: false });

    // The earlier text must never pass for the current one.
    tracker.answers = false;
    await expect(read()).rejects.toThrow("no_live_answer");
    Object.assign(tracker, { answers: true, archived: true });
    await expect(read()).rejects.toThrow("no_live_answer");
    tracker.archived = false;
    expect((await read())?.text).toContain("The words of the edit");
  } finally {
    await close();
  }
});

// Why: a move to another team gives the ticket a new key. It is still the same ticket, and its correction must arrive.
it("a ticket that moved to another allowed team is read under its new key", async () => {
  const { tracker, asked, read, close } = await setup();
  try {
    Object.assign(tracker, { identifier: "NEW-7", teamId: "team-2", description: "The words of the edit" });
    const text = (await read())?.text;
    expect(text).toContain("The words of the edit");
    expect(text).toContain('"identifier":"NEW-7"');
    expect(asked).toEqual([{ kind: "id", id: "id-EX-1" }]);

    tracker.teamId = "team-of-another-project";
    await expect(read()).rejects.toThrow("no_live_answer");
  } finally {
    await close();
  }
});

it("another ticket or tracker is no answer, and the factory's own work has no ticket", async () => {
  for (const [change, answer] of [
    [{ id: "id-EX-2" }, "refused"],
    [{ connector: "another-tracker" }, "refused"],
    [{ workType: "withdrawn" }, "refused"],
    [{ connector: "factory-retro" }, null],
    [{ connector: "factory-suggestion" }, null],
    [{ connector: "factory-repair" }, null],
  ] as const) {
    const { asked, read, close } = await setup(change);
    try {
      expect<unknown>(await read().catch(() => "refused")).toBe(answer);
      if (answer === null) expect(asked).toEqual([]);
    } finally {
      await close();
    }
  }
});

it("research keeps its own instruction", async () => {
  const { read, close } = await setup({ workType: "research" });
  try {
    expect((await read())?.text).toStartWith("Research the ticket without changing anything.");
  } finally {
    await close();
  }
});
