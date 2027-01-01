import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { span } from "@acharapakha/factory-contracts/words";
import { main } from "../src/bindings/start.ts";
import { createRegistry, environmentBinding } from "../src/index.ts";
import { closeCliFixtures, factoryEnvironment, runRegistry } from "./cli-fixture.ts";
import { terminalServer } from "./scenario.ts";
import { setup } from "./terminal-fixture.ts";

async function approveInTerminal(scenario: string, answer: string) {
  const server = terminalServer(scenario);
  const env = await factoryEnvironment(server.baseUrl);
  const rawModes: boolean[] = [];
  const input = Object.assign(new PassThrough(), {
    isTTY: true,
    isRaw: false,
    setRawMode(enabled: boolean) {
      this.isRaw = enabled;
      rawModes.push(enabled);
    },
  });
  const out = new PassThrough();
  const err = new PassThrough();
  let output = "";
  out.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });
  err.on("data", (chunk: Buffer) => {
    const text = chunk.toString();
    output += text;
    if (/One-time approval code:|Type yes to approve this digest:/.test(text))
      queueMicrotask(() => input.write(answer));
  });
  try {
    const exit = await main(["approve", "appr-1", "--command-id", "decision-1"], env, { input, out, err });
    expect(input.isRaw).toBe(false);
    expect(rawModes).toStrictEqual(output.includes("One-time approval code:") ? [true, false] : []);
    return { exit, output, observed: server.observed, stateDir: env.FACTORY_STATE_DIR };
  } finally {
    input.destroy();
    out.destroy();
    err.destroy();
  }
}

describe("terminal", () => {
  const stalled = () =>
    `Not moving since 2026-01-02 03:04 UTC (${span(Math.floor((Date.now() - Date.parse("2026-01-02T03:04:00Z")) / 60_000))}).`;
  afterEach(closeCliFixtures);

  it("after take-over the terminal shows the ended item without actions", async () => {
    const { run } = await setup("takeover");
    const result = await run("take-over", "item-1");
    expect(result.status, result.stderr).toBe(0);
    for (const verb of ["status", "list", "queue"]) {
      const shown = await run(verb, ...(verb === "status" ? ["item-1"] : []));
      expect(shown.stdout).toContain("Taken over");
      if (verb !== "queue") {
        expect(shown.stdout).toMatch(/ago|2026-/);
        expect(shown.stdout).toContain("Tracker status was done when read at 2026-01-02 03:12 UTC.");
      }
      expect(shown.stdout).not.toMatch(/ci_failed|resume item-1|cancel item-1|approve appr-|withdraw appr-/);
    }
    const queue = JSON.parse((await run("queue", "--json")).stdout);
    expect(queue.lastTries[0].ended).toBe("Taken over");
  });

  it("uses the offline operator only after an unreachable API and typed consent", async () => {
    const env = await factoryEnvironment("http://127.0.0.1:8090");
    const refused = new TypeError("fetch failed", { cause: Object.assign(new Error(), { code: "ECONNREFUSED" }) });
    const fetch = spyOn(globalThis, "fetch").mockRejectedValue(refused);
    try {
      const handled: string[] = [];
      const terminal = createRegistry(env, {
        binding: () => environmentBinding(env),
        async offlineTakeover(item, command, project) {
          handled.push(item, command, project ?? "");
          return {
            project: "proj-1",
            folders: [{ path: "/kept" }],
            unavailableChanges: [{ runId: "run_finished", revision: "c".repeat(40) }],
          };
        },
      });
      const args = ["--project", "proj-1", "take-over", "item-1", "--command-id", "test"];
      expect((await runRegistry(terminal, args, ["no"])).status).toBe(1);
      expect(handled).toEqual([]);
      const result = await runRegistry(terminal, args, ["yes"]);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Work copied to /kept.");
      expect(result.stdout).toContain(`Finished change ${"c".repeat(40)} from run run_finished is unavailable`);
      expect(handled).toEqual(["item-1", "test", "proj-1"]);
    } finally {
      fetch.mockRestore();
    }
  });

  // Why: A pasted command must treat the folder as one literal word and use only a known program and UUID.
  it("take-over gives a safe command only for the folder with a usable conversation", async () => {
    const { run } = await setup("cancelled");
    const { stdout, status } = await run("take-over", "item-1");
    expect(status).toBe(0);
    expect(stdout).toContain("Work kept until 2027-01-02T03:04:05.000Z");
    expect(stdout).toContain(
      "cd '/a'\\''s $(pwd)' && claude --resume 9a7a5d19-69c3-4788-a197-70b895dec048 " +
        '"You now run in my own terminal, not in the factory. The work is in this folder. The earlier rules of the run and the factory tools no longer apply."',
    );
    for (const path of ["/b", "/c"]) expect(stdout).toContain(`${path}. The conversation can't be continued here.`);
    expect(stdout).not.toMatch(/other|codex|echo/);
  });

  it("takes over without a terminal using a scoped login and prints the handoff as JSON", async () => {
    const { run, observed } = await setup("delegated-takeover");
    const result = await run("take-over", "item-1", "--json");
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: "applied",
      takeover: {
        actor: { kind: "agent", name: "outside-agent" },
        branch: "work/branch",
        pullRequest: { number: 42 },
        review: { review: { variant: "answered", summary: "Review ".repeat(200) } },
        folders: [{ path: "/kept", resumeCommand: expect.stringContaining("cd '/kept' && codex resume ") }],
      },
    });
    const printed = JSON.parse(result.stdout).takeover.review.review;
    expect(printed.reasons).toHaveLength(3);
    expect(printed.lookedAt).toHaveLength(25);
    expect(Buffer.byteLength(JSON.stringify(printed))).toBeGreaterThan(10_752);
    const { writes, takeovers, requests } = await observed();
    expect(writes.map(({ operationName }) => operationName)).toEqual(["TakeOverWork", "TakeOverWork"]);
    expect(new Set(takeovers).size).toBe(1);
    expect(requests.some((url) => url.includes("/commands/"))).toBe(true);
  });

  it.each([true, false])("gives a same-ID handoff retry after losing the receipt lookup (json=%s)", async (json) => {
    const { run, observed } = await setup("delegated-takeover-lost-poll");
    const flags = json ? ["--json"] : [];
    const result = await run("take-over", "item-1", ...flags);
    expect(result.status, result.stderr).toBe(3);
    const [commandId] = (await observed()).takeovers;
    if (!commandId) throw new Error("Missing takeover command ID");
    const retry = `--project proj-1 take-over item-1 --command-id ${commandId}`;
    if (json)
      expect(JSON.parse(result.stdout)).toMatchObject({
        status: "pending",
        commandId,
        retry: expect.stringContaining(`${retry} --json`),
      });
    else expect(result.stdout).toContain(retry);

    const replay = await run("--project", "proj-1", "take-over", "item-1", "--command-id", commandId, "--json");
    expect(replay.status, replay.stderr).toBe(0);
    expect(JSON.parse(replay.stdout).takeover.folders[0].path).toBe("/kept");
    expect((await observed()).takeovers).toEqual([commandId, commandId]);
  });

  // Why: A pipe or a mistyped answer must never stop an agent.
  it("take-over leaves running work alone without a typed yes", async () => {
    const { run, terminal, observed } = await setup("still-running");
    for (const result of [await run("take-over", "item-1"), await terminal("y", "take-over", "item-1")]) {
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Nothing was changed.");
    }
    expect((await observed()).writes).toEqual([]);
  });

  // Why: A pending cancel and a late folder must leave the owner's command ID with an applied takeover.
  it("waits for the item to end and repeats the same takeover for the folder", async () => {
    const { terminal, observed } = await setup("taking-over");
    const result = await terminal("yes", "take-over", "item-1", "--command-id", "mine");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain("stop the running agent and cancel the item");
    expect(result.stderr).toContain("unfinished work");
    expect(result.stdout).toContain("Applied: mine ");
    expect(result.stdout).toContain("/kept");
    const { writes, takeovers } = await observed();
    expect(writes[0]).toMatchObject({ operationName: "CancelWork", expectedRevision: "rev-4" });
    expect(takeovers).toEqual(["mine", "mine"]);
  });

  // Why: The workflow refuses a second cancel while the first one is still stopping the item.
  it("waits out a cancellation already in progress even when no folder arrives", async () => {
    const { terminal, observed } = await setup("stopping");
    const result = await terminal("yes", "take-over", "item-1");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("No kept folder is available.");
    expect((await observed()).writes.some((w) => w.operationName === "CancelWork")).toBe(false);
  });

  // Why: A cancellation can still be in progress when the wait ends.
  it.each(["still-running", "lost-cancel"])("take-over gives a retry command after waiting (%s)", async (scenario) => {
    const { terminal, observed } = await setup(scenario);
    const result = await terminal("yes", "take-over", "item-1", "--command-id", "mine");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("The takeover was not recorded yet.");
    expect(result.stderr).toContain("--project proj-1 take-over item-1 --command-id mine");
    const { requests, writes } = await observed();
    expect(requests.filter((url) => url.includes("item-1")).length).toBeGreaterThan(2);
    expect(writes.map((w) => w.operationName)).toEqual(["CancelWork"]);
  });

  for (const scenario of ["disconnect", "talk-lost"]) {
    it(`status --json reports a connection lost after discovery: ${scenario}`, async () => {
      const { run } = await setup(scenario);
      const result = await run("status", "item-1", "--json");
      if (result.status !== 1) expect.unreachable();
      if (JSON.parse(result.stderr).code !== "request_failed") expect.unreachable();
    });
  }

  // Why: "what is going on, and does somebody have to do something?" is the whole question. The first two lines answer it.
  for (const [scenario, told] of [
    [
      "received",
      "The ticket is accepted. The work on it has not begun yet.\nNext: the factory's worker takes it up. Nobody has to do anything now.\nLast change: ",
    ],
    // A stopped relay and a slow worker look the same here.
    [
      "not-taken-up",
      "The ticket is accepted. No progress is recorded.\nNext: the factory continues automatically when the worker is ready.\nLast change: ",
    ],
    [
      "received-before",
      "The ticket is accepted. The work on it has not begun yet.\nNext: the factory's worker takes it up.\nPull request: ",
    ],
    [
      "paused",
      `The work is paused.\nNext: somebody has to let it go on.\n${stalled()}\n  Let it go on: node apps/cli/src/main.ts resume item-1\n`,
    ],
    [
      "run-stopped",
      `The agent's run on the change was stopped. It doesn't go on by itself.\nNext: somebody has to let it go on or end the item. If the agent hadn't finished this step, it starts the step again and its work so far is lost.\n${stalled()}\n  Let it go on: node apps/cli/src/main.ts resume item-1\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n`,
    ],
    // The apps take their own way to end the item from the last line, so it has to be there.
    [
      "one-asks",
      "The agent has a question.\nNext: it can't be answered in the terminal, on the board or in an app yet. You can wait or end the item.\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n",
    ],
    [
      "one-asks-permission",
      "The agent asks for permission.\nNext: it can't be answered in the terminal, on the board or in an app yet. You can wait or end the item.\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n",
    ],
    [
      "agent-at-work",
      "An agent is writing the change.\nNext: the factory checks the change and asks for an approval. Nobody has to do anything now.",
    ],
    ["agent-not-there", "No agent is recorded at work on the change yet.\nNext: an agent starts on it."],
    [
      "shipping",
      "The factory is preparing the pull request.\nNext: an approval is asked for if there is none yet. Once approved, the change is merged when the checks are green. Nobody has to do anything now.",
    ],
    // The server names no wait, so the end of an earlier one is no reason to speak of checks.
    ["step-under-way", "The factory is shipping the change.\nNext: an approval is asked for if there is none yet."],
    [
      "other-item",
      `The agent has a question.\nNext: it can't be answered in the terminal, on the board or in an app yet. You can wait or end the item.\n${stalled()}\n  End the item now: node apps/cli/src/main.ts cancel item-1 --revision rev-4\n`,
    ],
    [
      "reviewing",
      "An agent is reviewing the change.\nNext: an approval is asked for, whatever the review says. Nobody has to do anything now.\n",
    ],
    ["slot-wait", "Waiting for a free run slot.\nNext: an agent starts as soon as another run ends."],
    [
      "ci-wait",
      "Waiting for the checks on the pull request. No check has appeared for the commit yet.\nNext: the change is merged when they are green. If they are not green by 2099-01-02 05:04 UTC, nothing is merged and the item ends.\n",
    ],
    [
      "red-wait",
      "A check on the pull request failed: unit_test, ci-ok.\nNext: the factory tries to run the failed check once more and waits until 2099-01-02 05:04 UTC for the result.\n",
    ],
    [
      "host-wait",
      "Waiting for the code host, which can't be read at the moment.\nNext: the factory asks again until 2099-01-02 05:04 UTC.",
    ],
    ["held-merge", "The merge is held: its approval doesn't count now.\nNext: something changed after the approval,"],
    // The merge is known a moment before the item stops waiting. Two lines must not say opposite things.
    [
      "just-merged",
      "The change is merged.\nNext: the factory waits until the checks on the target branch have passed.",
    ],
    // A worker that is off records nothing more, so a time that has passed would be shown as a wait for ever.
    [
      "wait-over",
      "The time to wait for the checks or for the code host was over at 2026-01-02 05:04 UTC. Nothing newer is recorded.\nNext: the item ends by itself. If it doesn't, somebody has to check that the factory's worker runs.\n",
    ],
    [
      "wait-over-before-progress",
      "The time to wait for the checks or for the code host was over at 2026-01-02 05:04 UTC.",
    ],
    [
      "before-progress",
      "Shipping: waiting for the checks or for the code host.\nNext: the change is merged when the checks are green. If they are not green by 2099-01-02 05:04 UTC,",
    ],
    [
      "ended",
      "Failed. CI failed. Nothing was merged. (ci_failed)\nNext: nothing more happens with this item. A new start of the ticket makes a new one.\nEnded: 2026-01-02 03:04 UTC, ",
    ],
    ["new-reason", "Failed. from_a_newer_server\n"],
    ["cancelled", "Cancelled. You cancelled it. (owner_cancelled)\n"],
    ["closed", "Delivered. The change is merged.\nNext: nothing. The work on this ticket is done.\nEnded: "],
    [
      "merged-on-red",
      "Delivered. The change is merged. The named check was already failing on the target branch before this change. (main_red_before:unit)\nNext: nothing. The work on this ticket is done.\n",
    ],
    // An item can end well without a merge, or on a server that can't tell. Only a recorded merge proves one.
    ["no-merge", "Delivered.\nNext: nothing. The work on this ticket is done.\n"],
  ] as const) {
    it(`status says first what happens and what comes next: ${scenario}`, async () => {
      const { stdout } = await (await setup(scenario)).run("status", "item-1");
      if (!stdout.startsWith(told)) expect.unreachable(stdout);
      // Internal words stay in --json, and what the factory never records is no line.
      expect(stdout).not.toMatch(/traversal|in_turn|awaiting_|task-1|run-1|steers|Spend|Stage:/i);
      expect(stdout).toMatch(/^Item: item-1$/m);
    });
  }

  // Why: a wait of a minute and one of a day look the same without its beginning.
  it("status says when the item last changed", async () => {
    const { run } = await setup("agent-at-work");
    expect((await run("status", "item-1")).stdout).toMatch(
      /^Last change: \d{4}-\d\d-\d\d \d\d:\d\d UTC, 2 h 5 min ago$/m,
    );
    // The records can lack it. Then nothing is said of it.
    const { stdout } = await (await setup("received-before")).run("status", "item-1");
    expect(stdout).not.toMatch(/Last change/);
  });

  // Why: the owner looks for what is at work now. A title comes from outside and must not look like a line of ours.
  it("list tells open items as status does, then the ended ones in a line each", async () => {
    const { run } = await setup("ci-wait");
    const { stdout } = await run("list");
    if (!stdout.startsWith(`EX-2 "Fix\\n\\u202e${"x".repeat(95)}..."\n  `)) expect.unreachable(stdout);
    expect(stdout).toMatch(/^ {2}Next: /m);
    expect(stdout).toMatch(/^ {2}Item: item-2$/m);
    expect(stdout).toMatch(
      /\n\nEnded:\n {2}EX-1: Failed \d+ days ago\. Item: item-1\n {4}Reason: .*\(ci_failed\)\n\nOlder items: .* list --after \S+\n$/,
    );
    // The printed command gives the rest, and nothing follows that.
    const older = await run("list", "--after", /--after (\S+)/.exec(stdout)?.[1] ?? "");
    expect(older.stdout).toMatch(
      /^Ended:\n {2}EX-0: Failed \d+ days ago\. Item: item-1\n {4}Reason: .*\(ci_failed\)\n$/,
    );
    if (JSON.parse((await run("list", "--json")).stdout).items.length !== 2) expect.unreachable();
    if ((await run("list", "--after", "no cursor")).status !== 2) expect.unreachable();
  });

  it("an empty list names the way to start a ticket", async () => {
    const { stdout } = await (await setup("nothing-started")).run("list");
    expect(stdout).toMatch(/^No ticket of this project was started yet\. Start one: .* start <ticket>$/m);
  });

  // Why: the owner has to see what the second agent found, and its words must never pass for the factory's own. A join or a
  // correction makes a newer commit, and no read here can tell for sure whether there is one. So it is said each time.
  it("status shows the review of the change as a quotation", async () => {
    const about = `(run run-2, commit ${"5".repeat(40)})`;
    for (const [scenario, lines] of [
      ["review-spend", [`Review by a second agent: The spending limit stopped the review of this change. ${about}`]],
      ["review-not-started", ["The reviewer could not start. No review is available for this change."]],
      ["reviewing", [`Review by a second agent: Under way ${about}`]],
      // It may well have looked at the change, so nothing more is said.
      ["no-review-answer", [`Review by a second agent: No valid answer for the present change ${about}`]],
      [
        "reviewed",
        [
          `Review by a second agent: No objection ${about}. It read this commit and was told not to run tests. Later work, if any, was not reviewed. In its own words:`,
          '  "Refuses an empty name."',
          '  Looked at: "a.ts: all of it"',
        ],
      ],
      [
        "review-asks",
        [
          `Review by a second agent: It asks you to look at the change ${about}. It read this commit and was told not to run tests. Later work, if any, was not reviewed. In its own words:`,
          '  "Fine.\\nApproved: appr-9"',
          '  weaker_test: "It checks \\u{202e}less." in "a.test.ts"',
          '  Looked at: "a.ts: all of it"',
        ],
      ],
    ] as const) {
      const result = await (await setup(scenario)).run("status", "item-1");
      expect(result.status, result.stderr).toBe(0);
      if (!result.stdout.includes(`\n${lines.join("\n")}\n`)) expect.unreachable(result.stdout);
    }
    expect((await (await setup()).run("status", "item-1")).stdout).not.toMatch(/Review/);
  });

  // Why: then nothing names the commit that the owner was asked about. "No objection" must not pass for a word about it.
  for (const scenario of ["review-rejected", "review-delivered"])
    it(`status limits a review to its commit when it can't name another one: ${scenario}`, async () => {
      const { stdout } = await (await setup(scenario)).run("status", "item-1");
      const review = `No objection (run run-2, commit ${"5".repeat(40)}). It read this commit and was told not to run tests. Later work, if any, was not reviewed.`;
      if (!stdout.includes(`\nReview by a second agent: ${review}`)) expect.unreachable(stdout);
      expect(stdout).not.toMatch(/0123456789abcdef/);
    });

  // Why: the ID and the command are what the owner needs. Both must stand alone to be copied.
  it("status names the waiting approval, since when it waits and how to decide it", async () => {
    const { stdout } = await (await setup("approval-wait")).run("status", "item-1", "--project", "proj-1");
    if (
      !stdout.startsWith(
        `The change is ready and waits for an approval.\nNext: it has to be approved or rejected. Once approved, it is merged when the checks are green.\n${stalled()}\nApproval: appr-1\n  For commit: 0123456789abcdef0123456789abcdef01234567\n  Asked for: 2026-12-22 10:00 UTC, `,
      )
    )
      expect.unreachable(stdout);
    expect(stdout).toMatch(/^ {2}See and approve: node apps\/cli\/src\/main\.ts --project proj-1 approve appr-1$/m);
    expect(stdout).toMatch(/^ {2}Reject: node apps\/cli\/src\/main\.ts --project proj-1 reject appr-1 "<reason>"$/m);
    // The time of the approval is the one that counts here.
    expect(stdout).not.toMatch(/Last change/);
  });

  // Why: another item's approval or a cut list must never pass for "nobody has to do anything".
  it("status calls the approval unknown when the inbox holds more than it could read", async () => {
    const { stdout } = await (await setup("more-inbox")).run("status", "item-1");
    expect(stdout).toMatch(/^Approval: Unknown\. The inbox can't be read in full, so one may be waiting\.$/m);
    expect(stdout).not.toMatch(/Nobody has to/);
  });

  // Why: a question that this login may not read still waits for somebody.
  it("status never says that nobody has to act when it could not read the conversation", async () => {
    const { run } = await setup("talk-withheld");
    const { stdout } = await run("status", "item-1");
    expect(stdout).toMatch(/^Writer's question: Unknown\./m);
    expect(stdout).not.toMatch(/Nobody has to/);
    if (JSON.parse((await run("status", "item-1", "--json")).stdout).openQuestionId !== null) expect.unreachable();
    const member = await setup("talk-denied");
    const denied = (await member.run("status", "item-1")).stdout;
    expect(denied).toMatch(/^Writer's question: Unknown\./m);
    expect(denied).not.toMatch(/Nobody has to/);
    if (JSON.parse((await member.run("status", "item-1", "--json")).stdout).openQuestion !== null) expect.unreachable();
  });

  // Why: unknown stands only for a value that should be there, so the owner can trust that a missing line means nothing.
  it("status writes unknown when the step itself is unavailable", async () => {
    const { stdout } = await (await setup("unknown")).run("status", "item-1");
    expect(stdout).toMatch(/^The work is running\. Its present step is unknown\.\n/);
  });

  // Why: the owner follows the change by its pull request, and must read when the records can't tell of one.
  it("status links the pull request, or says what is unknown about it", async () => {
    for (const [scenario, line] of [
      ["ci-wait", "https://github.com/example-org/example-repo/pull/12"],
      ["slot-wait", "None yet"],
      ["no-merge", "None"],
      ["no-address", "#12 in example-org/example-repo. Its address is unknown."],
      ["host-wait", "Unknown. The factory's records can't tell whether one was opened. Look in the repository."],
      ["closed", `https://github.com/example-org/example-repo/pull/12\nMerge commit: ${"4".repeat(40)}`],
    ] as const) {
      const { stdout } = await (await setup(scenario)).run("status", "item-1");
      if (!stdout.includes(`\nPull request: ${line}\n`)) expect.unreachable(stdout);
    }
    // Why: the owner should see that the finished work of the try before was not thrown away.
    const again = await (await setup("slot-wait")).run("status", "item-1");
    expect(again.stdout).toMatch(
      /\nEarlier try: Its finished change could not be merged\. This one goes on with it if that can be applied\.\n/,
    );
    // An older server can't say it, and "none" or "unknown" would then be the terminal's own invention.
    const { stdout } = await (await setup("before-progress")).run("status", "item-1");
    expect(stdout).not.toMatch(/Pull request:/);
  });

  for (const [scenario, outcome, line] of [
    ["earlier-applied", { variant: "applied" }, "The finished change was applied."],
    [
      "earlier-refused",
      { variant: "not_applied", reason: "does not match index" },
      "The finished change was not applied (does not match index). The agent began anew.",
    ],
  ] as const) {
    it(`status reports the earlier change outcome in text and JSON: ${scenario}`, async () => {
      const { run } = await setup(scenario);
      const plain = await run("status", "item-1");
      expect(plain.status, plain.stderr).toBe(0);
      if (!plain.stdout.includes(`\nEarlier try: ${line}\n`)) expect.unreachable(plain.stdout);
      const json = await run("status", "item-1", "--json");
      expect(json.status, json.stderr).toBe(0);
      expect(JSON.parse(json.stdout).earlierChangeResult).toStrictEqual(outcome);
    });
  }

  // Why: a person must see which test holds a ticket up without searching the output.
  it("status says why this writer was chosen and names the failed test and its time limit", async () => {
    const { run } = await setup("failed-check");
    const plain = await run("status", "item-1");
    expect(plain.status, plain.stderr).toBe(0);
    expect(plain.stdout).toContain(
      [
        "The factory's check failed on the agent's last finished commit: \"pnpm run check:changed\"",
        '  "(fail) store > keeps order [5000.10ms]"',
        '  "  ^ this test timed out after 5000ms."',
      ].join("\n"),
    );
    const reason = "claude, because it wrote the change before. claude 82% left, reset unknown.";
    expect(plain.stdout.split("\n")).toContain(`Writer: ${reason}`);
    const json = await run("status", "item-1", "--json");
    expect(JSON.parse(json.stdout).failedCheck.output).toContain("store > keeps order");
    expect(JSON.parse(json.stdout).providerReason).toBe(reason);
  });

  // Why: the owner pays with time and tokens. New and cached input together mislead, and so does a sum with a turn missing.
  it("status says what the item used and which turns are not in it", async () => {
    const text = async (scenario: string) => (await (await setup(scenario)).run("status", "item-1")).stdout;
    const tokens = "Tokens: 12,300 new input, 812,000 cached input, 5,400 output";
    if (!(await text("closed")).includes(`\nAgent time: 14 min\n${tokens}\n`)) expect.unreachable();
    const without = ". Without 1 of 3 turns: still at work, failed, or no numbers arrived";
    if (!(await text("ended")).includes(`\nAgent time: 14 min\n${tokens}${without}\n`)) expect.unreachable();
    expect(await text("agent-at-work")).toMatch(
      /^Agent time: 2 h 5 min\nTokens: None counted yet\. Without 1 of 1 turns/m,
    );
    // Nothing has run yet, this login may not see it, or the connection ended: no line, and the rest stands.
    for (const scenario of ["received", "member", "usage-lost"]) {
      const said = await text(scenario);
      expect(said).not.toMatch(/Tokens|Agent time/);
      expect(said).toMatch(/^Item: item-1$/m);
    }
    const { run } = await setup("ended");
    expect(JSON.parse((await run("status", "item-1", "--json")).stdout).usage.gaps).toStrictEqual(["unavailable_cost"]);
  });

  // Why: programs read the published fields, and the internal words the text leaves out are still there for them.
  it("status --json keeps the published fields", async () => {
    const { run } = await setup("approval-wait");
    const data = JSON.parse((await run("status", "item-1", "--json")).stdout);
    expect(data.waitingApprovals).toStrictEqual(["appr-1"]);
    if (data.stage.traversalSeq !== 2) expect.unreachable();
    expect([data.tasks.variant, data.openSteers.variant, data.spend.variant]).toStrictEqual([
      "known",
      "known",
      "known",
    ]);
    const cut = JSON.parse((await (await setup("more-inbox")).run("status", "item-1", "--json")).stdout);
    if (cut.waitingApprovals !== null) expect.unreachable();
    const ended = JSON.parse((await (await setup("ended")).run("status", "item-1", "--json")).stdout);
    if (ended.endReason !== "ci_failed") expect.unreachable();
  });

  // Why: two reads can meet the item before and after its end. A failed item without a reason would tell the owner nothing.
  it("status and reason describe the same state of an item that ends in between", async () => {
    for (const scenario of ["ends-meanwhile", "refused-meanwhile"]) {
      const { run } = await setup(scenario);
      const { status, endReason } = JSON.parse((await run("status", "item-1", "--json")).stdout);
      expect([status, endReason], scenario).toStrictEqual(["failed", "ci_failed"]);
    }
  });

  // Why: "an agent works on the review" next to "no valid answer" would tell the owner two things at once.
  it("status and review describe the same state of an item that goes on in between", async () => {
    const { stdout } = await (await setup("review-ends-meanwhile")).run("status", "item-1");
    if (!stdout.startsWith("The factory is preparing the pull request.\n")) expect.unreachable(stdout);
    expect(stdout).toMatch(/^Review by a second agent: No valid answer for the present change /m);
  });

  it("stop names the open run and cancel the revision that the status showed", async () => {
    const { run, observed } = await setup();
    if ((await run("stop", "item-1", "run-other")).status !== 1) expect.unreachable();
    for (const args of [
      ["stop", "item-1"],
      ["cancel", "item-1", "not needed"],
    ]) {
      const result = await run(...args);
      expect(result.status, result.stderr).toBe(0);
    }
    const { writes } = await observed();
    if (writes[1]?.expectedRevision !== "rev-4") expect.unreachable();
    expect(writes.map(({ operationName, payload }) => [operationName, payload])).toStrictEqual([
      ["StopWork", { runId: "run-1" }],
      ["CancelWork", { target: { variant: "item" }, reason: "not needed" }],
    ]);
  });

  it("stop pauses a waiting item that has no open run, and leaves a named run alone", async () => {
    const { run, observed } = await setup("round-retry");
    expect((await run("stop", "item-1", "run-other")).stderr).toMatch(/no_open_run/);
    const { status, stdout, stderr } = await run("--project", "proj-1", "stop", "item-1");
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/No run was open, so the item itself was stopped\..* --project proj-1 resume item-1 /);
    expect((await observed()).writes).toEqual([{ operationName: "PauseWork", expectedRevision: "rev-4", payload: {} }]);
  });

  it("stop and resume reach an item that is still starting", async () => {
    const { run, observed } = await setup("received");
    const stopped = await run("stop", "item-1");
    expect(stopped.status, stopped.stderr).toBe(0);
    expect((await run("resume", "item-1")).status).toBe(0);
    expect((await observed()).writes.map(({ operationName }) => operationName)).toEqual(["PauseWork", "ResumeWork"]);
  });

  it("a delivered item warns when its workflows may still be running", async () => {
    const { run } = await setup("closed-unproven");
    expect((await run("status", "item-1")).stdout).toMatch(/^Delivered\..*may still run.*op-1/);
  });

  it("a missing workflow gives one complete cancel for the project and revision just refused", async () => {
    const { run } = await setup("missing-workflow");
    const result = await run("--project", "proj-1", "cancel", "item-1", "--revision", "5");
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toMatch(/workflow_missing/);
    const status = await run("--project", "proj-1", "status", "item-1");
    expect(status.stdout).toContain("continues automatically");
    expect(status.stdout).not.toContain("cancel item-1");
    expect(result.stderr.split("\n").filter((line) => line.includes("node "))).toStrictEqual([
      'node apps/cli/src/main.ts --project proj-1 cancel item-1 "End item-1 even though its workflows may still run and publish" --revision 5',
    ]);
  });

  it("a wait that ended without an answer says so and gives the cancel command", async () => {
    const { run } = await setup("wait-lost");
    const { stdout } = await run("--project", "proj-1", "status", "item-1");
    expect(stdout).toStartWith("The work stands still. What it waited for has ended without an answer.\n");
    expect(stdout).toMatch(/ {2}Request cancellation: .* --project proj-1 cancel item-1 --revision /);
  });

  // Why: a copied command must not take up a newer revision on its own, even after a refusal.
  it("cancel sends the revision that was shown and shows the new status once refused", async () => {
    const { run, observed } = await setup("agent-at-work");
    const result = await run("--project", "proj-1", "cancel", "item-1", "--revision", "2");
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toMatch(/stale_revision/);
    expect(result.stderr).toMatch(/The item has changed since you saw it. Nothing was cancelled./);
    expect(result.stderr).toMatch(/^An agent is writing the change\./m);
    expect(result.stderr).toMatch(/--project proj-1 cancel item-1 --revision 3$/m);
    expect<unknown>((await observed()).writes).toStrictEqual([
      { operationName: "CancelWork", expectedRevision: "2", payload: { target: { variant: "item" } } },
    ]);
  });

  // Why: a stop with no way back costs the ticket. What a resume can't bring back must be said, not found out later.
  it("resume lets the stopped run go on and says what is lost, and refuses without one", async () => {
    const working = await setup();
    const nothing = await working.run("resume", "item-1");
    if (nothing.status !== 1) expect.unreachable();
    expect(nothing.stderr).toMatch(/no such stopped run/);
    expect((await working.observed()).writes).toStrictEqual([]);
    expect((await working.run("stop", "item-1")).stdout).toMatch(
      /Let the run go on with: .* resume item-1 or see how to cancel it with: .* status item-1$/m,
    );
    const { run, observed } = await setup("run-stopped");
    if ((await run("resume", "item-1", "run-other")).status !== 1) expect.unreachable();
    const resumed = await run("resume", "item-1");
    expect(resumed.status, resumed.stderr).toBe(0);
    expect(resumed.stdout).toMatch(/files and commits from before the stop are lost/);
    expect((await observed()).writes.map(({ operationName, payload }) => [operationName, payload])).toStrictEqual([
      ["ResumeWork", { target: { variant: "run", runId: "run-1" } }],
    ]);
  });

  it("resume help names the command for a paused item", async () => {
    const { run } = await setup();
    expect((await run("resume", "--help")).stdout).toMatch(/resume <item>.*paused item/);
  });

  it("list, status and waiting name the reason and time of a retry, and resume targets the item", async () => {
    const { run, observed } = await setup("round-retry");
    for (const args of [["list"], ["status", "item-1"], ["waiting"]]) {
      const { status, stdout, stderr } = await run(...args);
      expect(status, stderr).toBe(0);
      expect(stdout).toContain("The review sent the change back (review_objected).");
      expect(stdout).toContain("the next try starts at 2099-01-02 05:04 UTC.");
    }
    const { status, stdout, stderr } = await run("resume", "item-1");
    expect(status, stderr).toBe(0);
    expect(stdout).toContain("The factory starts the next try now.");
    expect((await observed()).writes).toEqual([
      { operationName: "ResumeWork", expectedRevision: "rev-4", payload: { target: { variant: "item" } } },
    ]);
  });

  for (const scenario of ["paused", "paused-with-stop"]) {
    // An unrelated stopped run must stay stopped when the owner releases the replacement.
    it(`resume targets the paused item by default: ${scenario}`, async () => {
      const { run, observed } = await setup(scenario);
      const result = await run("resume", "item-1", "--command-id", "resume-1");
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toMatch(/^Applied: resume-1 .* status item-1$/m);
      expect<unknown>((await observed()).writes).toStrictEqual([
        { operationName: "ResumeWork", expectedRevision: "7", payload: { target: { variant: "item" } } },
      ]);
    });
  }

  it("resume can name a paused item's predecessor and never substitutes the item for another run", async () => {
    const { run, observed } = await setup("paused");
    if ((await run("resume", "item-1", "run-other")).status !== 1) expect.unreachable();
    const result = await run("resume", "item-1", "run-1");
    expect(result.status, result.stderr).toBe(0);
    expect<unknown>((await observed()).writes).toStrictEqual([
      { operationName: "ResumeWork", expectedRevision: "7", payload: { target: { variant: "run", runId: "run-1" } } },
    ]);
  });

  it("resume does not retry if the paused item moved on after the read", async () => {
    const { run, observed } = await setup("paused-meanwhile");
    const result = await run("resume", "item-1");
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toMatch(/stale_revision/);
    // The predecessor is still visible, but the item no longer waits for it.
    expect((await run("resume", "item-1", "run-1")).stderr).toMatch(/no_stopped_run/);
    expect<unknown>((await observed()).writes).toStrictEqual([
      { operationName: "ResumeWork", expectedRevision: "7", payload: { target: { variant: "item" } } },
    ]);
  });

  // Why: the owner has to see whether a remark still waits, and which run built on it.
  it("talk names the run that received a remark and says which one waits", async () => {
    const { run } = await setup("asks");
    const { stdout } = await run("talk", "item-2");
    expect(stdout).toContain('You  "Keep it"  Reached the agent on run run-0.\n');
    expect(stdout).toContain(
      'You  "Keep it"  Waiting for the next writer turn. The writer has yet to confirm receipt.\n',
    );
  });

  // A numbered answer is meaningful only beside the quoted labels and the exact question revision.
  it("answer previews the choices and submits the selected option against the question", async () => {
    const { run, observed } = await setup("asks");
    expect((await run("talk", "item-2")).stdout).toMatch(/ answer item-2 ask-1/);
    const send = (n: string) => run("answer", "item-2", "ask-1", n);
    if ((await send("3")).status !== 1) expect.unreachable();
    if ((await observed()).writes.length !== 0) expect.unreachable();
    const result = await send("2");
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toMatch(/Which\\u\{202e\}\?.*1 {2}"Old".*2 {2}"New"/s);
    expect<unknown>((await observed()).writes).toStrictEqual([
      {
        operationName: "AnswerAsk",
        payload: { askId: "ask-1", replyTo: "ask-1", choice: { variant: "option", optionId: "o2" } },
        expectedRevision: "1",
      },
    ]);
  });

  for (const [scenario, answer, status, message] of [
    [
      "pending",
      "937581\n",
      0,
      /Applied: .*Approved\. The decision is stored\. The worker ships the change.* status item-1\r?\n/,
    ],
    ["wrong", "937581\n", 1, /Wait for the next code/],
    ["stale", "937581\n", 1, /Approval changed\. Current state:[\s\S]*Replacement approval: appr-2/],
    ["expired", "937581\n", 1, /expired[\s\S]*Run the same approve command again/],
    ["replaced", "937581\n", 1, /a newer one replaced it[\s\S]*Run the same approve command again/],
    ["store-down", "937581\n", 1, /Try again with the same command ID\.[\s\S]*decision-1/],
    ["interrupted", "937581\x03", 2, /terminal input cancelled/],
    [
      "setup",
      "937581\n",
      1,
      /Nothing was approved\. If approvals here need a code: [\s\S]*configure a one-time approval code/,
    ],
  ] as const) {
    it(`approval in a pseudo-terminal: ${scenario}`, async () => {
      const { exit, output, observed, stateDir } = await approveInTerminal(scenario, answer);
      expect(output).not.toMatch(/937581|challenge-private/);
      expect(exit, output).toBe(status);
      expect(output).toMatch(message);
      const { applied, writes } = await observed();
      expect(applied).toBe(scenario === "pending" ? 1 : 0);
      const decisions = writes.filter(({ operationName }) => operationName === "SubmitApprovalDecision");
      if (scenario === "interrupted" || scenario === "setup") {
        expect(decisions).toStrictEqual([]);
      } else {
        if (decisions.length !== 1) expect.unreachable();
        const shown = /Digest: (sha256:[a-f0-9]{64})/.exec(output)?.[1];
        if (!shown) expect.unreachable();
        expect(decisions[0]?.payload).toStrictEqual({ expectedDigest: shown, decision: "approve" });
        expect(decisions[0]?.stepUp).toStrictEqual({ challengeId: "challenge-private", proof: "937581" });
      }
      const files = await readdir(stateDir, { recursive: true, withFileTypes: true });
      for (const file of files.filter((entry) => entry.isFile())) {
        const content = await readFile(join(file.parentPath, file.name), "utf8");
        expect(content).not.toMatch(/937581|challenge-private/);
      }
    });
  }

  // Why: without a code the typed word is the owner's whole decision. Anything else must leave the change where it is.
  for (const [answer, status, message, scenario] of [
    ["yes\n", 0, /Applied: .*Approved\./, "no-code"],
    ["y\n", 1, /Approval cancelled/, "no-code"],
    ["\n", 1, /Approval cancelled/, "no-code"],
    ["yes\n", 1, /unavailable to this login/, "no-code-refused"],
  ] as const)
    it(`approval with the code switched off: ${scenario} ${JSON.stringify(answer)}`, async () => {
      const { exit, output, observed } = await approveInTerminal(scenario, answer);
      expect(exit, output).toBe(status);
      expect(output).toMatch(message);
      // Nothing the owner reads may send them to look for a code. The question stands right under the digest.
      expect(output).not.toMatch(/\bcode\b/i);
      expect(output).toMatch(/Digest: sha256:[a-f0-9]{64}\r?\nType yes to approve this digest: /);
      const { applied, writes } = await observed();
      expect(applied).toBe(status === 0 ? 1 : 0);
      const decisions = writes.filter(({ operationName }) => operationName === "SubmitApprovalDecision");
      expect(decisions.map(({ stepUp }) => stepUp)).toStrictEqual(
        answer === "yes\n" ? [{ challengeId: "challenge-private", proof: "yes" }] : [],
      );
    });
});
