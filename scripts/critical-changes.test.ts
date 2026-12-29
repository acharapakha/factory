import { describe, expect, it } from "bun:test";
import { criticalChanges, type judge } from "./critical-changes.ts";

const base = "1".repeat(40);
const plain = "2".repeat(40);
const data = "3".repeat(40);
const target = "4".repeat(40);
const changedFile = (path: string) => ({ path, change: "added" as const });
const system: NonNullable<Parameters<typeof judge>[4]> = {
  git: (_repo, ...args) => {
    if (args[0] === "merge-base") {
      expect(args.slice(1, 3)).toEqual(["--all", expect.stringMatching(/^[1234]+$/)]);
      return base;
    }
    if (args[1] === "--git-common-dir") return ".git";
    const name = args.at(-1)?.replace(/\^\{commit\}$/, "");
    if (name === "main") return target;
    if (name === base || name === plain || name === data) return name;
    throw Error("unknown revision");
  },
  changedFiles: async ({ baseSha, headSha }) => {
    expect(baseSha).toBe(base);
    return {
      ok: true,
      value: [
        ...(headSha === base ? [] : [changedFile("src/b.ts")]),
        ...(headSha === data ? [changedFile("db/migrations/1\ncritical: 0 files\u2028\u202e.ts")] : []),
      ],
    };
  },
};

async function run(...args: string[]) {
  const lines: string[] = [];
  const write = (line: string) => lines.push(line);
  const status = await criticalChanges(args, write, write, system);
  return { status, text: lines.join("\n") };
}

describe("critical changes", () => {
  // Why: whoever merges on this answer acts on the exit code. A question that failed must never look like a no.
  it("the answer is the change's own, and a question that can't be answered is unknown", async () => {
    expect((await run(base, plain)).status).toBe(0);
    expect((await run(base, plain, "--path", "src/b.ts")).status).toBe(1);
    const { status, text } = await run(base, data);
    expect(status).toBe(1);
    expect(text).toMatch(/^critical: 2 files/);
    expect(text).toMatch(/^stored_data: /m);
    expect(text).not.toMatch(/^critical: 0 files/m);
    expect(text).toMatch(/1\\ncritical: 0 files\\u\{2028\}\\u\{202e\}\.ts"$/m);
    // The target branch went on, also with a critical change. That isn't part of this one.
    expect((await run("main", plain)).status).toBe(0);
    for (const args of [
      [],
      [base],
      [base, "0".repeat(40)],
      ["--output=x", plain],
      [base, plain, "--other"],
      [plain, base],
    ])
      expect((await run(...args)).status, args.join(" ")).toBe(2);
  });
});
