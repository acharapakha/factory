import { describe, expect, it } from "bun:test";
import type { Handoff } from "@acharapakha/factory-contracts";
import { answerTicket, type ChatChoice } from "../src/api/index.ts";

const turn = { id: "ask", at: "2026-01-01T00:00:00.000Z", question: "Why?", answer: null, failure: null };
const reply = JSON.stringify({ answer: "It waits.", sources: [{ id: "state", quote: "waits" }] });
const handoff: Handoff = { typeOfWork: "question", result: "done", smooth: "yes" };
const fact = { id: "state", label: "State", at: turn.at, text: "It waits for the owner" };

async function answered(handIn: Parameters<typeof answerTicket>[4]) {
  const asked: (string | undefined)[] = [];
  const choice: ChatChoice = {
    provider: "local",
    model: "small",
    program: "program",
    binding: "binding",
    prices: [],
    chat: async (_program, { continuation }) => {
      asked.push(continuation);
      return { text: reply, continuation: `talk-${asked.length}`, model: "small", usage: {} };
    },
  };
  const ended = await answerTicket(
    { turn: { ...turn, sources: [], usage: [] }, prior: [], session: null },
    async () => [choice],
    async () => ({ facts: [fact], lookups: [], repeat: [] }),
    async () => true,
    handIn,
  );
  return { ...ended, asked };
}

describe("ticket chat", () => {
  it("the agent hands in after its answer in the same conversation, which goes on from there", async () => {
    const ended = await answered(async (ask) => ((await ask("Hand in")) ? handoff : undefined));
    expect(ended).toMatchObject({ turn: { answer: "It waits.", failure: null }, handoff });
    expect(ended.asked).toStrictEqual([undefined, "talk-1"]);
    expect(ended.session?.continuation).toBe("talk-2");
    expect(ended.turn.usage).toHaveLength(2);
  });

  it("an answer counts without a handoff", async () => {
    const ended = await answered(async () => Promise.reject(new Error("late")));
    expect(ended).toMatchObject({ turn: { answer: "It waits.", failure: null } });
    expect(ended.handoff).toBeUndefined();
  });
});
