import { describe, expect, it } from "bun:test";
import type { ShortQuestion } from "@acharapakha/factory-features/session/activities/host";
import { askShortly, askWithRetry } from "../src/bindings/session.ts";

describe("short question", () => {
  const { signal } = new AbortController();
  const question = { rules: "Rules", text: "Why?" };

  it("the agent that answered is told more in its own conversation, and nobody else answers for it", async () => {
    const asked: (string | undefined)[] = [];
    const chat = async (_program: string, { rules, continuation }: { rules: string; continuation?: string }) => {
      expect(rules).toBe("Rules");
      asked.push(continuation);
      const text = `answer ${asked.length}`;
      return { text, model: "small", usage: {}, ...(asked.length < 3 && { continuation: `talk-${asked.length}` }) };
    };
    const conversation: NonNullable<ShortQuestion["conversation"]> = {};
    const one = { program: "program", ask: async () => expect.unreachable(), chat };
    expect(await askShortly(one, { ...question, conversation }, 1000, signal)).toBe("answer 1");
    expect(await conversation.goOn?.("Hand in", 1000, signal)).toBe("answer 2");
    expect(await conversation.goOn?.("Again", 1000, signal)).toBe("answer 3");
    // The conversation is lost now.
    expect(await conversation.goOn?.("Again", 1000, signal)).toBeUndefined();
    expect(asked).toStrictEqual([undefined, "talk-1", "talk-2"]);
  });

  it("retries a failed attempt with another provider and keeps its continuation", async () => {
    const conversation: NonNullable<ShortQuestion["conversation"]> = {};
    const calls: string[] = [];
    const answer = await askWithRetry(
      [
        {
          id: "first",
          program: "first",
          ask: async () => {
            calls.push("first");
            throw new Error("private provider output");
          },
        },
        {
          id: "second",
          program: "second",
          ask: async () => expect.unreachable(),
          chat: async (_program, { continuation }) => {
            calls.push(continuation ?? "second");
            return { model: "small", usage: {}, text: "no", continuation: "second-thread" };
          },
        },
      ],
      { ...question, conversation },
      1000,
      signal,
      0,
    );
    expect(answer).toBe("no");
    expect(await conversation.goOn?.("Hand in", 1000, signal)).toBe("no");
    expect(calls).toEqual(["first", "second", "second-thread"]);
  });

  it("retries an invalid answer with the same provider and reports only the final kind", async () => {
    let calls = 0;
    const kinds: string[] = [];
    const answer = await askWithRetry(
      [
        {
          id: "one",
          program: "one",
          ask: async (_program, { onFailure }) => {
            if (++calls === 1) return "malformed";
            onFailure?.("auth");
            throw new Error("private provider output");
          },
        },
      ],
      {
        ...question,
        accept: async () => {
          throw new Error("private answer");
        },
        onFailure: (kind) => kinds.push(kind),
      },
      1000,
      signal,
    );
    expect(answer).toBeUndefined();
    expect(calls).toBe(2);
    expect(kinds).toEqual(["auth"]);
  });

  it("a program that keeps no conversation answers once", async () => {
    const conversation: NonNullable<ShortQuestion["conversation"]> = {};
    const one = { program: "program", ask: async () => "answer" };
    expect(await askShortly(one, { ...question, conversation }, 1000, signal)).toBe("answer");
    expect(conversation.goOn).toBeUndefined();
  });
});
