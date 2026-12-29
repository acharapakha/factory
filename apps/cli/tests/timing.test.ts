import { afterEach, describe, expect, it } from "bun:test";
import { closeCliFixtures } from "./cli-fixture.ts";
import { setup } from "./scenario.ts";

const minutes = (count: number) => count * 60_000;
const timing = {
  projectId: "proj-1",
  itemId: "item-1",
  startedAt: "2026-01-02T03:00:00.000Z",
  endedAt: "2026-01-02T03:42:00.000Z",
  status: "delivered",
  totalMs: minutes(42),
  buckets: [
    { kind: "slot", ms: minutes(1) },
    { kind: "preparation", ms: minutes(2) },
    { kind: "model", ms: minutes(20) },
    { kind: "tool", ms: minutes(9) },
    { kind: "other", ms: minutes(10) },
  ],
  toolCalls: 3,
  coverage: "partial",
  gaps: ["missing_sample"],
};

async function status(answer: Parameters<typeof setup>[2]) {
  const { run } = await setup("closed", undefined, answer);
  const text = await run("status", "item-1");
  expect(text.status, text.stderr).toBe(0);
  const json = await run("status", "item-1", "--json");
  expect(json.status, json.stderr).toBe(0);
  return { text: text.stdout, data: JSON.parse(json.stdout) };
}

const told = (lines: readonly string[]) => `\n${lines.join("\n")}\n`;

describe("timing", () => {
  afterEach(closeCliFixtures);

  // Why: Elapsed time needs to be attributed to the stages that consumed it.
  it("status says where the time of a ticket went", async () => {
    const { text, data } = await status(timing);
    const expected = told([
      "Time: 42 min",
      "  Waiting for a free place: 1 min",
      "  Preparing: 2 min",
      "  Agent: about 20 min",
      "  Its tools: 9 min",
      "  Waiting for you: Not measured",
      "  Checks: Not measured",
      "  Everything else: 10 min",
      "Some of the time could not be assigned, because not every step was recorded.",
    ]);
    if (!text.includes(expected)) expect.unreachable(text);
    expect(data.timing).toStrictEqual(timing);
  });

  // Why: A measured zero differs from an interval nobody measured.
  it("a measured zero is none, and a kind that this program doesn't know is everything else", async () => {
    const { text } = await status({
      ...timing,
      endedAt: null,
      status: "running",
      buckets: [
        { kind: "slot", ms: 0 },
        { kind: "approval", ms: 30_000 },
        { kind: "review_queue", ms: minutes(32) },
        { kind: "other", ms: minutes(10) - 30_000 },
      ],
      gaps: [],
    });
    expect(text).toMatch(/^Time so far: 42 min\n {2}Waiting for a free place: None\n {2}Preparing: Not measured$/m);
    expect(text).toMatch(/^ {2}Agent: Not measured$/m);
    expect(text).toMatch(/^ {2}Waiting for you: less than a minute$/m);
    expect(text).toMatch(/^ {2}Everything else: 41 min$/m);
    expect(text).not.toMatch(/could not be assigned/);
  });

  // Why: A missing end time cannot establish a completed duration.
  it("status names an end that was never recorded and a division that wasn't measured", async () => {
    const unended = { ...timing, endedAt: null, totalMs: null };
    const buckets = [...timing.buckets.slice(0, -1), { kind: "other", ms: null }];
    const { text } = await status({ ...unended, buckets });
    expect(text).toMatch(/^Time: Unknown\. The end was not recorded\.$/m);
    expect(text).toMatch(/^ {2}Everything else: Unknown$/m);

    const none = { ...timing, buckets: [{ kind: "other", ms: minutes(42) }], toolCalls: 0, coverage: "none" };
    const undivided = (await status(none)).text;
    if (!undivided.includes(told(["Time: 42 min", "How it divides was not recorded."]))) expect.unreachable(undivided);
    expect(undivided).not.toMatch(/Not measured|Everything else|could not be assigned/);
  });

  // Why: A failed timing read must not hide the status itself.
  it("without the read, after a refusal or a lost connection the rest of status stands", async () => {
    const old = await status(undefined);
    expect(old.text).not.toMatch(/^Time/m);
    if (old.data.timing !== null) expect.unreachable();
    for (const answer of [null, "lost"] as const) {
      const read = await status(answer);
      expect(read.text.replace(/\d+ days/g, "")).toBe(old.text.replace(/\d+ days/g, ""));
      expect(read.data).toStrictEqual(old.data);
    }
  });
});
