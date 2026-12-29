// The guide's example is a connector that the check passes, from a folder outside the repository, as a user has it.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { open } from "../guide/work-source/conformance.ts";

const temporary = mkdtempSync(join(tmpdir(), "guide-"));
const folder = join(temporary, "connector-example");
after(() => rmSync(temporary, { recursive: true, force: true }));

test("the example work-source connector passes the check", () => {
  cpSync(join(import.meta.dirname, "../guide/work-source"), folder, { recursive: true });
  // Without the test runner's variable, the script's own report is plain text, as in a shell.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const script = join(import.meta.dirname, "../scripts/check-connector.ts");
  const run = spawnSync(process.execPath, [script, "work-source", folder], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

const NO_SECRETS = {
  clientId: "",
  clientSecret: "",
  webhookSecret: "",
  accessToken: "",
  binarySecret: new Uint8Array(),
};

// Every own connector starts as a copy of the example, and the suite has no case for these.
async function twoTickets() {
  const { source, seedIssue, inScopeTeamId, mutationDispatchCount } = await open(NO_SECRETS);
  const seed = () => seedIssue({ teamId: inScopeTeamId, title: "Before", description: "Text" });
  const [approved, other] = [(await seed()).id, (await seed()).id];
  const title = async (id: string) => {
    const read = await source.getIssue({ kind: "id", id });
    return read.ok && read.value.title;
  };
  const render = (issueId: string, targetRef = approved) =>
    source.render(
      { effectClass: "work_source_update_issue", targetRef },
      { kind: "update_issue", issueId, title: "After" },
      { untrusted: false, sensitive: false },
    );
  const rendered = render(approved);
  assert.ok(rendered.ok);
  return { source, approved, other, title, render, rendered: rendered.value, writes: mutationDispatchCount };
}

test("the example renders and writes nothing for another target or effect than the approved one", async () => {
  const { source, other, render, rendered, writes } = await twoTickets();
  const refused = { ok: false, error: { kind: "invalid_input" } };
  assert.partialDeepStrictEqual(render(other), refused);
  const elsewhere = render(other, other);
  assert.ok(elsewhere.ok);
  for (const changed of [
    { ...elsewhere.value, targetRef: rendered.targetRef },
    { ...rendered, effectClass: "work_source_comment" as const },
  ])
    assert.partialDeepStrictEqual(await source.updateIssue({ rendered: changed }), refused);
  assert.equal(writes(), 0);
});

test("the example writes what was approved, also when the caller changes its object meanwhile", async () => {
  const { source, approved, other, title, rendered } = await twoTickets();
  const writing = source.updateIssue({ rendered });
  Object.assign(rendered.renderedFields, { issueId: other, title: "Changed" });
  assert.ok((await writing).ok);
  assert.deepEqual([await title(approved), await title(other)], ["After", "Before"]);
});
