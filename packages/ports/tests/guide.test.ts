// The guide's example is a connector that the check passes, from a folder outside the repository, as a user has it.

import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open } from "../guide/work-source/conformance.ts";

const temporary = mkdtempSync(join(tmpdir(), "guide-"));
const folder = join(temporary, "connector-example");
afterAll(() => rmSync(temporary, { recursive: true, force: true }));

test("the example work-source connector passes the check", () => {
  cpSync(join(import.meta.dirname, "../guide/work-source"), folder, { recursive: true });
  // Without the test runner's variable, the script's own report is plain text, as in a shell.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const script = join(import.meta.dirname, "../scripts/check-connector.ts");
  const run = spawnSync(process.execPath, [script, "work-source", folder], { encoding: "utf8", env });
  expect(run.status, run.stdout + run.stderr).toBe(0);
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
  if (!rendered.ok) expect.unreachable();
  return { source, approved, other, title, render, rendered: rendered.value, writes: mutationDispatchCount };
}

test("the example renders and writes nothing for another target or effect than the approved one", async () => {
  const { source, other, render, rendered, writes } = await twoTickets();
  const refused = { ok: false, error: { kind: "invalid_input" } };
  expect(render(other)).toMatchObject(refused);
  const elsewhere = render(other, other);
  if (!elsewhere.ok) expect.unreachable();
  for (const changed of [
    { ...elsewhere.value, targetRef: rendered.targetRef },
    { ...rendered, effectClass: "work_source_comment" as const },
  ])
    expect(await source.updateIssue({ rendered: changed })).toMatchObject(refused);
  expect(writes()).toBe(0);
});

test("the example writes what was approved, also when the caller changes its object meanwhile", async () => {
  const { source, approved, other, title, rendered } = await twoTickets();
  const writing = source.updateIssue({ rendered });
  Object.assign(rendered.renderedFields, { issueId: other, title: "Changed" });
  if (!(await writing).ok) expect.unreachable();
  expect([await title(approved), await title(other)]).toStrictEqual(["After", "Before"]);
});
