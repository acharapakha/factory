// Whether the installed program is signed in, asked from a stand-in. The real program is never started here.

import { describe, expect, it, jest } from "bun:test";
import { askClaude, readClaudeAccount } from "@acharapakha/factory-connectors/runtime-claude";

const ADDRESS = "someone@example.com";
const SIGNED_IN = { loggedIn: true, authMethod: "claude.ai", email: ADDRESS, subscriptionType: "max" };
type Run = NonNullable<Parameters<typeof readClaudeAccount>[2]>;

function program(stdout: string, exit = 0, hangs = false) {
  const commands: Parameters<Run>[0][] = [];
  let running = false;
  const run: Run = async (command, timeout, maxBytes) => {
    commands.push(command);
    running = true;
    try {
      if (Buffer.byteLength(stdout) > maxBytes) return { code: null, stdout: "", stopped: "output_limit" };
      if (hangs) {
        await new Promise<void>((done) => setTimeout(done, timeout));
        return { code: null, stdout: "", stopped: "timeout" };
      }
      return { code: exit, stdout };
    } finally {
      running = false;
    }
  };
  return { run, commands, running: () => running };
}

const account = (fake: ReturnType<typeof program>, timeout?: number) => readClaudeAccount("/claude", timeout, fake.run);

describe("account", () => {
  it("a signed-in program gives the two kinds and no other field, its address least of all", async () => {
    const path = program(JSON.stringify({ ...SIGNED_IN, orgName: "Example" }, null, 2));
    expect(await account(path)).toStrictEqual({
      state: "signed_in",
      loginKind: "claude.ai",
      subscriptionKind: "max",
    });
    expect(path.commands.map(({ args }) => args)).toStrictEqual([["auth", "status"]]);
  });

  it("a kind that is missing or isn't a short name is left out", async () => {
    const path = program(JSON.stringify({ loggedIn: true, email: ADDRESS, authMethod: `key of ${ADDRESS}` }));
    expect(await account(path)).toStrictEqual({ state: "signed_in" });
  });

  it("a login without an address is signed in", async () => {
    const path = program(JSON.stringify({ ...SIGNED_IN, email: undefined }));
    expect(await account(path)).toStrictEqual({
      state: "signed_in",
      loginKind: "claude.ai",
      subscriptionKind: "max",
    });
  });

  it("a signed-out program is signed out, also when it ends with an error code", async () => {
    expect(await account(program('{"loggedIn":false,"authMethod":"none"}', 1))).toStrictEqual({
      state: "signed_out",
    });
  });

  // Why: "signed out" would ask a person to sign in again, and an error that quotes the answer would leak the address.
  for (const [name, text] of [
    ["no sign-in state", JSON.stringify({ ...SIGNED_IN, loggedIn: "true" })],
    ["text that isn't JSON", `Signed in as ${ADDRESS}`],
    ["JSON of another form", JSON.stringify([SIGNED_IN])],
    ["no answer", ""],
  ] as const)
    it(`${name} is unreadable`, async () => {
      expect(await account(program(text))).toStrictEqual({ state: "unreadable", reason: "answer_invalid" });
    });

  it("too much output is unreadable", async () => {
    const path = program(JSON.stringify({ ...SIGNED_IN, more: "x".repeat(64 * 1024) }));
    expect(await account(path)).toStrictEqual({ state: "unreadable", reason: "output_limit" });
  });

  it("a program that hangs after its answer is ended and unreadable", async () => {
    jest.useFakeTimers();
    try {
      const fake = program(JSON.stringify(SIGNED_IN), 0, true);
      const reading = account(fake, 3_000);
      jest.advanceTimersByTime(2_999);
      expect(fake.running()).toBe(true);
      jest.advanceTimersByTime(1);
      expect(await reading).toStrictEqual({ state: "unreadable", reason: "timeout" });
      expect(fake.running()).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("a program that isn't there or whose interpreter is missing can't be started", async () => {
    const failed = { state: "unreadable", reason: "launch_failed" } as const;
    const missing: Run = async () => {
      throw Object.assign(new Error("missing program"), { code: "ENOENT" });
    };
    expect(await readClaudeAccount("/none", undefined, missing)).toStrictEqual(failed);
    expect(await account(program("", 1))).toStrictEqual(failed);
  });

  // Why: the text holds a stranger's ticket and code, so the model must have nothing to act with.
  it("a question goes to the program without tools or settings, and only a good end gives an answer", async () => {
    const ask = (fake: ReturnType<typeof program>, ms = 10_000) =>
      askClaude("/claude", { rules: "Say yes or no.", text: "A question" }, ms, new AbortController().signal, fake.run);
    const fake = program("no");
    expect(await ask(fake)).toBe("no");
    const [command] = fake.commands;
    const asked = command?.args.join(" ") ?? "";
    for (const part of ["--print", "--tools  --strict-mcp-config --setting-sources  --", "--no-session-persistence"])
      if (!asked.includes(part)) expect.unreachable(part);
    expect(command?.input).toBe("A question");
    expect(await ask(program("no", 1))).toBe(undefined);
    jest.useFakeTimers();
    try {
      const answer = ask(program("no", 0, true), 500);
      jest.advanceTimersByTime(500);
      expect(await answer).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });
});
