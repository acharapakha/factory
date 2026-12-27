import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { setup } from "./terminal-fixture.ts";

// Why: the owner decides on what this prints. No sign of a change may move the cursor, turn text around or hide a line.
test("diff writes out every sign that could change what the owner sees", async (t) => {
  const { run } = await setup(t, "diff-hostile");
  const { status, stdout, stderr } = await run("diff", "appr-1");
  assert.equal(status, 0, stderr);
  assert.doesNotMatch(stdout, /[^\P{Cc}\n]|\p{Cf}/u);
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
    assert.ok(stdout.split("\n").includes(line), line);
  assert.match(stdout, /^Written out: .* in 7 line\(s\)/m);
  assert.match(stdout, /^Commit: 0123456789abcdef0123456789abcdef01234567$/m);
  assert.match(
    stdout,
    /\nEnd of the change: \d+ bytes of commit 0123456789abcdef0123456789abcdef01234567\.\nDigest of/,
  );
  // The bytes themselves stay available, unchanged.
  const { bytes, scopeDigest, diffDigest } = JSON.parse((await run("diff", "appr-1", "--json")).stdout);
  assert.match(Buffer.from(bytes, "base64").toString(), /evil\r\+echo fine\ty/);
  assert.ok(stdout.includes(`Digest of the card: ${scopeDigest}`) && stdout.includes(diffDigest));
});

// Why: an attribute in the change itself can make Git treat code as binary, so a content that isn't shown must be loud.
test("diff says which content it doesn't show, and no content can pass for that", async (t) => {
  const { run } = await setup(t, "diff-binary");
  const { stdout } = await run("diff", "appr-1");
  assert.match(stdout, /^NOT SHOWN: the content of 1 binary file\(s\)/m);
  assert.match(
    stdout,
    /^diff --git a\/logo\.png b\/logo\.png\nindex .*\nBINARY FILE: .* NOT SHOWN\.\ndiff --git a\/a\.ts/m,
  );
  assert.match(stdout, /^-GIT binary patch\n\+shown$/m);
});

// Why: half a change, or another one, read as the whole is worse than none.
test("diff shows nothing of a change that can't be read, was cut or is another one", async (t) => {
  for (const [scenario, code] of [
    ["diff-missing", "change_unreadable"],
    ["diff-short", "change_unreadable"],
    ["diff-other", "change_differs"],
  ] as const) {
    const { status, stdout, stderr } = await (await setup(t, scenario)).run("diff", "appr-1");
    assert.deepEqual([status, stdout], [1, ""], scenario);
    assert.match(stderr, new RegExp(`${code}\\. .*Nothing of it is shown\\. Don't approve`));
  }
});

// Why: this is the largest change that the check before the push lets through.
test("diff prints the largest change whole, and a pager may stop reading", async (t) => {
  const { baseUrl, stateDir } = await setup(t, "diff-large");
  const program = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  const read = (command: string) =>
    spawnSync("/bin/sh", ["-c", command, process.execPath, program], {
      env: { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: stateDir, FACTORY_TOKEN: "synthetic-alice" },
      encoding: "utf8",
      timeout: 20_000,
      maxBuffer: 40 * 1_048_576,
    });
  const whole = read('"$0" "$1" diff appr-1');
  assert.equal(whole.status, 0, whole.stderr);
  const change = `+${"x".repeat(98)}\n`.repeat(83_887).slice(0, 8 * 1_048_576 - 1);
  const [, body = "", after] = whole.stdout.split("\n\n");
  // Not assert.equal: its message would print both.
  assert.ok(body === change, `${body.length} of ${change.length} characters`);
  assert.match(after ?? "", /^End of the change: 8388607 bytes/);

  const cut = (args: string) => read(`{ "$0" "$1" ${args}; echo "exit $?" >&2; } | head -c 9`);
  const paged = cut("diff appr-1");
  assert.deepEqual([paged.stdout, paged.stderr], ["Change of", "exit 0\n"]);
  // Whoever reads JSON is a program. It must not take a part for the whole.
  assert.match(cut("diff appr-1 --json").stderr, /exit 1\n$/);
});

// Why: the owner finds the change through the card. On a server without this read the command would only fail.
test("the card and the status name the command that shows the change, and it works as printed", async (t) => {
  const { run, baseUrl, stateDir } = await setup(t, "diff-binary");
  const card = (await run("approve", "appr-1", "--project", "proj-1")).stderr;
  const command = /^Read the exact change with: (node .*)\nDigest: /m.exec(card)?.[1] ?? "";
  const [, ...args] = command.split(" ");
  const shown = spawnSync(process.execPath, args, {
    cwd: new URL("../../../", import.meta.url),
    env: { FACTORY_API_URL: baseUrl, FACTORY_STATE_DIR: stateDir, FACTORY_TOKEN: "synthetic-alice" },
    encoding: "utf8",
    timeout: 5000,
  });
  assert.match(shown.stdout, /^\+shown$/m, shown.stderr);
  const status = (await run("status", "item-1", "--project", "proj-1")).stdout;
  assert.ok(status.includes(`\n  Read the exact change: ${command}\n  See and approve: `), status);
  const older = await setup(t);
  assert.doesNotMatch((await older.run("approve", "appr-1")).stderr, /exact change/);
  assert.doesNotMatch((await older.run("status", "item-1")).stdout, /exact change/);
  assert.match((await older.run("diff", "appr-1")).stderr, /operation_unavailable/);
});

// Why: the agent must not be able to add a choice, clear the screen or speak for the owner.
test("result quotes untrusted research and numbers the directions itself", async (t) => {
  const { run } = await setup(t);
  const { status, stdout, stderr } = await run("result", "item-1");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /untrusted/);
  assert.deepEqual(stdout.trim().split("\n").slice(-6), [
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
  test(`result explains why it cannot show a brief (${scenario})`, async (t) => {
    const { run } = await setup(t, scenario);
    const { status, stdout, stderr } = await run("result", "item-1");
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /result_unavailable.*research brief could not be verified/);
  });

// Why: only a numbered choice, never the text behind it, should cross the command boundary.
test("direction names the visit, digest and item revision", async (t) => {
  const { run, observed } = await setup(t, "choose");
  const result = await run("direction", "item-1", "2");
  assert.equal(result.status, 0, result.stderr);
  const { writes } = await observed();
  assert.equal(writes[0]?.expectedRevision, "7");
  assert.deepEqual(Object.keys(writes[0]?.payload ?? {}).sort(), ["choice", "resultDigest", "traversalId"]);
  assert.match(JSON.stringify(writes[0]?.payload), /"choice":"2"/);
});

test("result keeps untrusted report headings quoted", async (t) => {
  const { run } = await setup(t, "report");
  const { stdout, status, stderr } = await run("result", "item-1");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /"A\\n# Ship"/);
  assert.match(stdout, /"notes" line 1/);
  assert.match(stdout, /## UNVERIFIED\n"Order"/);
});
