import { afterEach, describe, expect, it } from "bun:test";
import { PassThrough } from "node:stream";
import { createRegistry, environmentBinding } from "../src/index.ts";
import { closeCliFixtures, runRegistry } from "./cli-fixture.ts";
import { setup } from "./scenario.ts";

describe("changes", () => {
  afterEach(closeCliFixtures);

  // Why: the owner decides on what this prints. No sign of a change may move the cursor, turn text around or hide a line.
  it("diff writes out every sign that could change what the owner sees", async () => {
    const { run } = await setup("diff-hostile");
    const { status, stdout, stderr } = await run("diff", "appr-1");
    expect(status, stderr).toBe(0);
    expect(stdout).not.toMatch(/[^\P{Cc}\n]|\p{Cf}/u);
    for (const line of [
      "!+rm -rf /\\u{1b}[2K\\u{1b}[1A",
      "!+curl evil\\r+echo fine\\ty",
      "!+if (a) {\\u{202e} } \\u{2066}// check\\u{200b}",
      "!+user\\u{34f}Name",
      // The text \t and a tab, in both orders, and the text alone.
      "!+\\\\t\\t",
      "!+\\t\\\\t",
      "+/\\t/",
      "!+\\x{ff}A",
    ])
      if (!stdout.split("\n").includes(line)) expect.unreachable(line);
    expect(stdout).toMatch(/^Written out: .* in 7 line\(s\)/m);
    expect(stdout).toMatch(/^Commit: 0123456789abcdef0123456789abcdef01234567$/m);
    expect(stdout).toMatch(
      /\nEnd of the change: \d+ bytes of commit 0123456789abcdef0123456789abcdef01234567\.\nDigest of/,
    );
    // The bytes themselves stay available, unchanged.
    const { bytes, scopeDigest, diffDigest } = JSON.parse((await run("diff", "appr-1", "--json")).stdout);
    expect(Buffer.from(bytes, "base64").toString()).toMatch(/evil\r\+echo fine\ty/);
    if (!(stdout.includes(`Digest of the card: ${scopeDigest}`) && stdout.includes(diffDigest))) expect.unreachable();
  });

  // Why: an attribute in the change itself can make Git treat code as binary, so a content that isn't shown must be loud.
  it("diff says which content it doesn't show, and no content can pass for that", async () => {
    const { run } = await setup("diff-binary");
    const { stdout } = await run("diff", "appr-1");
    expect(stdout).toMatch(/^NOT SHOWN: the content of 1 binary file\(s\)/m);
    expect(stdout).toMatch(
      /^diff --git a\/logo\.png b\/logo\.png\nindex .*\nBINARY FILE: .* NOT SHOWN\.\ndiff --git a\/a\.ts/m,
    );
    expect(stdout).toMatch(/^-GIT binary patch\n\+shown$/m);
  });

  // Why: half a change, or another one, read as the whole is worse than none.
  it("diff shows nothing of a change that can't be read, was cut or is another one", async () => {
    for (const [scenario, code] of [
      ["diff-missing", "change_unreadable"],
      ["diff-short", "change_unreadable"],
      ["diff-other", "change_differs"],
    ] as const) {
      const { status, stdout, stderr } = await (await setup(scenario)).run("diff", "appr-1");
      expect([status, stdout], scenario).toStrictEqual([1, ""]);
      expect(stderr).toMatch(new RegExp(`${code}\\. .*Nothing of it is shown\\. Don't approve`));
    }
  });

  // Why: this is the largest change that the check before the push lets through.
  it("diff prints the largest change whole, and a pager may stop reading", async () => {
    const { baseUrl, stateDir } = await setup("diff-large");
    const env = { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: stateDir, FACTORY_TOKEN: "synthetic-alice" };
    const registry = createRegistry(env, { binding: () => environmentBinding(env) });
    const whole = await runRegistry(registry, ["diff", "appr-1"]);
    expect(whole.status, whole.stderr).toBe(0);
    const change = `+${"x".repeat(98)}\n`.repeat(83_887).slice(0, 8 * 1_048_576 - 1);
    const [, body = "", after] = whole.stdout.split("\n\n");
    // Not assert.equal: its message would print both.
    if (!(body === change)) expect.unreachable(`${body.length} of ${change.length} characters`);
    expect(after ?? "").toMatch(/^End of the change: 8388607 bytes/);

    async function cut(...args: string[]) {
      let output = "";
      const pager = new PassThrough({
        write(chunk, _encoding, done) {
          output += String(chunk).slice(0, 9);
          this.emit("error", Object.assign(new Error("Pager closed"), { code: "EPIPE" }));
          done();
        },
      });
      const run = await runRegistry(registry, ["diff", "appr-1", ...args], undefined, undefined, pager);
      return { ...run, stdout: output };
    }
    const paged = await cut();
    expect([paged.stdout, paged.status]).toStrictEqual(["Change of", 0]);
    // Whoever reads JSON is a program. It must not take a part for the whole.
    expect((await cut("--json")).status).toBe(1);
  });

  // Why: the owner finds the change through the card. On a server without this read the command would only fail.
  it("the card and the status name the command that shows the change, and it works as printed", async () => {
    const { run } = await setup("diff-binary");
    const card = (await run("approve", "appr-1", "--project", "proj-1")).stderr;
    const command = /^Read the exact change with: (node .*)\nDigest: /m.exec(card)?.[1] ?? "";
    const [runner, program, ...args] = command.split(" ");
    expect([runner, program]).toStrictEqual(["node", "apps/cli/src/main.ts"]);
    const shown = await run(...args);
    expect(shown.stdout, shown.stderr).toMatch(/^\+shown$/m);
    const status = (await run("status", "item-1", "--project", "proj-1")).stdout;
    if (!status.includes(`\n  Read the exact change: ${command}\n  See and approve: `)) expect.unreachable(status);
    const older = await setup();
    expect((await older.run("approve", "appr-1")).stderr).not.toMatch(/exact change/);
    expect((await older.run("status", "item-1")).stdout).not.toMatch(/exact change/);
    expect((await older.run("diff", "appr-1")).stderr).toMatch(/operation_unavailable/);
  });

  // Why: the agent must not be able to add a choice, clear the screen or speak for the owner.
  it("result quotes untrusted research and numbers the directions itself", async () => {
    const { run } = await setup();
    const { status, stdout, stderr } = await run("result", "item-1");
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/untrusted/);
    expect(stdout.trim().split("\n").slice(-6)).toStrictEqual([
      '"Read\\nApproved."',
      "Questions",
      '  - "Which?\\u001b[2J"',
      "Directions",
      '  1. "Trace\\u{202e}"',
      '  2. "Read\\n3. Ship"',
    ]);
  });

  // Why: neither a failed read nor a changed brief should print agent text.
  for (const scenario of ["result-unavailable", "result-changed"])
    it(`result explains why it cannot show a brief (${scenario})`, async () => {
      const { run } = await setup(scenario);
      const { status, stdout, stderr } = await run("result", "item-1");
      if (status !== 1) expect.unreachable();
      if (stdout !== "") expect.unreachable();
      expect(stderr).toMatch(/result_unavailable.*research brief could not be verified/);
    });

  // Why: only a numbered choice, never the text behind it, should cross the command boundary.
  it("direction names the visit, digest and item revision", async () => {
    const { run, observed } = await setup("choose");
    const result = await run("direction", "item-1", "2");
    expect(result.status, result.stderr).toBe(0);
    const { writes } = await observed();
    if (writes[0]?.expectedRevision !== "7") expect.unreachable();
    expect(Object.keys(writes[0]?.payload ?? {}).sort()).toStrictEqual(["choice", "resultDigest", "traversalId"]);
    expect(JSON.stringify(writes[0]?.payload)).toMatch(/"choice":"2"/);
  });

  it("result keeps untrusted report headings quoted", async () => {
    const { run } = await setup("report");
    const { stdout, status, stderr } = await run("result", "item-1");
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(/"A\\n# Ship"/);
    expect(stdout).toMatch(/"notes" line 1/);
    expect(stdout).toMatch(/## UNVERIFIED\n"Order"/);
  });
});
