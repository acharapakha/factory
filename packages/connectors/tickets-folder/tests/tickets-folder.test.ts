import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, type TestContext, test } from "node:test";
import type { WorkSource, WorkSourceResult } from "@acharapakha/factory-ports/work-source";
import { type OpenWorkSource, workSourceCases } from "@acharapakha/factory-ports/work-source/conformance";
import { ticketsFolderWorkSource } from "../src/index.ts";

const value = <T>(result: WorkSourceResult<T>): T => {
  if (!result.ok) assert.fail(JSON.stringify(result.error));
  return result.value;
};
const kind = <T>(result: WorkSourceResult<T>) => (result.ok ? "ok" : result.error.kind);

/** A folder `tickets` with these files, next to a ticket outside it. */
async function open(t: TestContext, files: Record<string, string>, name = "shop") {
  const root = await mkdtemp(join(tmpdir(), "tickets-folder-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "tickets");
  await mkdir(folder);
  await writeFile(join(root, "outside.md"), "# Outside secret\n");
  for (const [file, text] of Object.entries(files)) await writeFile(join(folder, file), text);
  const said: string[] = [];
  const source = ticketsFolderWorkSource({ folder, name, report: (sentence) => said.push(sentence) });
  return { root, folder, source, said };
}

test("the queue has the ready and the blocked ticket, and names the broken file and the link", async (t) => {
  const ready = "# Sell socks\n\nIn all sizes.\n";
  const { root, folder, source, said } = await open(t, {
    "1.md": ready,
    "2.md": "---\npriority: high\nblocked_by: [1, 3, 4, 9]\n---\n# Sell shoes\n",
    "3.md": "---\nstate: done\n---\n# Open the shop\n",
    "4.md": "---\nstate: backlog\n---\n# Sell hats\n",
    "5.md": "---\nstate: started\n---\n# Broken\n",
    "notes.txt": "Not a ticket file.",
  });
  await symlink(join(root, "outside.md"), join(folder, "6.md"));

  const queue = value(await source.listQueue());
  assert.equal(queue.complete, false);
  assert.deepEqual(queue.backlog, { count: 1, complete: false });
  assert.deepEqual(said.toSorted(), [
    '"5.md" is not a ticket: its state is not backlog, ready or done.',
    '"6.md" is not a ticket: it is a link.',
  ]);
  const [socks, shoes, ...more] = queue.tickets.toSorted((a, b) => a.key.localeCompare(b.key));
  assert.equal(more.length, 0);
  assert.deepEqual(
    [socks?.key, socks?.title, socks?.category, socks?.priority, socks?.dependsOn, socks?.url],
    ["SHOP-1", "Sell socks", "unstarted", 0, [], "https://folder.invalid/shop/1.md"],
  );
  assert.equal(socks?.sourceRevision, `sha256:${createHash("sha256").update(ready).digest("hex")}`);
  assert.equal(shoes?.priority, 2);
  assert.deepEqual(
    shoes?.dependsOn.map(({ key, state }) => [key, state]),
    [
      ["SHOP-1", "open"],
      ["SHOP-3", "closed"],
      ["SHOP-4", "open"],
      ["SHOP-9", "unknown"],
    ],
  );

  const issue = value(await source.getIssue({ kind: "identifier", identifier: "SHOP-2" }));
  assert.deepEqual(
    [issue.id, issue.teamId, issue.title, issue.description, issue.state.category, issue.comments],
    ["SHOP-2", "shop", "Sell shoes", "", "unstarted", []],
  );
  assert.equal(issue.sourceRevision, shoes?.sourceRevision);
  assert.equal(value(await source.getIssue({ kind: "id", id: "SHOP-1" })).description, "In all sizes.");
  const facts = value(await source.getIssueFacts(["SHOP-2", "SHOP-3"]));
  assert.deepEqual(
    facts.map(({ category, relations }) => [category, relations.map(({ issueId }) => issueId)]),
    [
      ["unstarted", ["SHOP-1", "SHOP-3", "SHOP-4", "SHOP-9"]],
      ["completed", []],
    ],
  );

  const linked = await source.getIssue({ kind: "id", id: "SHOP-6" });
  assert.equal(kind(linked), "malformed_payload");
  assert.doesNotMatch(JSON.stringify(linked), /Outside secret/);
  for (const id of ["SHOP-9", "shop-1", "other-1", "SHOP-../outside"])
    assert.equal(kind(await source.getIssue({ kind: "id", id })), "not_found");
  assert.equal(kind(await source.getIssueFacts(["SHOP-1", "SHOP-9"])), "not_found");
});

test("any valid case of the folder name keeps its connection and team and uses a capital ticket key", async (t) => {
  for (const name of ["notes", "Notes", "NOTES"]) {
    const { folder, source } = await open(t, { "12.md": "# Write it down\n" }, name);
    assert.equal(source.instanceId, `folder:${name}`);
    const [queued] = value(await source.listQueue()).tickets;
    assert.deepEqual(
      [queued?.key, queued?.sourceId, queued?.url],
      ["NOTES-12", "NOTES-12", `https://folder.invalid/${name}/12.md`],
    );
    const issue = value(await source.getIssue({ kind: "identifier", identifier: "NOTES-12" }));
    assert.deepEqual(
      [issue.id, issue.identifier, issue.teamId, issue.state.teamId, issue.authorship.connectorInstanceId],
      ["NOTES-12", "NOTES-12", name, name, `folder:${name}`],
    );
    const [fact] = value(await source.getIssueFacts(["NOTES-12"]));
    assert.deepEqual([fact?.id, fact?.identifier, fact?.teamId], ["NOTES-12", "NOTES-12", name]);
    for (const invalid of ["my-notes", "my_notes", "1notes", "a".repeat(17)])
      assert.throws(() => ticketsFolderWorkSource({ folder, name: invalid, report: assert.fail }), /name is not valid/);
  }
});

test("a file that can't be read as a ticket says why", async (t) => {
  const broken: Record<string, [text: string, why: string]> = {
    "1.md": ["No heading.\n", "it has no heading for a title"],
    "2.md": ["---\nstate: ready\n# Title\n", "its head has no closing ---"],
    "3.md": ["---\nstate: [\n---\n# Title\n", "its head is not valid YAML"],
    "4.md": ["---\nblocked-by: 1\n---\n# Title\n", "its head may hold only state, priority and blocked_by"],
    "5.md": ["---\npriority: 1\n---\n# Title\n", "its priority is not urgent, high, medium or low"],
    "6.md": ["---\nblocked_by: shop-1\n---\n# Title\n", "its blocked_by is not a list of ticket numbers"],
    "7.md": [`# Title\n${"x".repeat(65_536)}`, "it is larger than 64 KiB"],
    "9.md": [
      `---\nblocked_by: [${Array.from({ length: 101 }, (_, n) => n + 10)}]\n---\n# Title\n`,
      "its blocked_by names more than 100 tickets",
    ],
    "notes.md": ["# Title\n", "its name is not a ticket number"],
  };
  const files = Object.fromEntries(Object.entries(broken).map(([file, [text]]) => [file, text]));
  const { root, folder, source, said } = await open(t, files);
  await link(join(root, "outside.md"), join(folder, "8.md"));

  assert.deepEqual(value(await source.listQueue()).tickets, []);
  assert.deepEqual(
    said.toSorted(),
    [
      ...Object.entries(broken).map(([file, [, why]]) => `"${file}" is not a ticket: ${why}.`),
      '"8.md" is not a ticket: it is a link.',
    ].toSorted(),
  );
});

test("a queue is not complete when a ticket is added or rewritten while it is read", async (t) => {
  for (const changed of ["2.md", "1.md"]) {
    const { folder, source } = await open(t, { "1.md": "# Sell socks\n" });
    const original = TextDecoder.prototype.decode;
    // A ticket is decoded right after it is read.
    const decode = t.mock.method(TextDecoder.prototype, "decode", function (this: TextDecoder, bytes: Uint8Array) {
      writeFileSync(join(folder, changed), "# Sell hats and scarves\n");
      return original.call(this, bytes);
    });
    const queue = value(await source.listQueue());
    decode.mock.restore();
    assert.deepEqual([queue.complete, queue.backlog.complete], [false, false], changed);
    assert.equal(value(await source.listQueue()).complete, true, changed);
  }
});

// Why: the published answer about a queue holds 500 tickets. One more would make all of it invalid.
test("a folder with more ready tickets than a queue holds gives a cut queue and says so", async (t) => {
  const files = Array.from({ length: 501 }, (_, n) => [`${n + 1}.md`, "# Title\n"]);
  const { source, said } = await open(t, Object.fromEntries(files));
  const { tickets, complete } = value(await source.listQueue());
  assert.deepEqual([tickets.length, complete], [500, false]);
  assert.deepEqual(said, ["The tickets folder has more than 500 ready tickets. Give some the state backlog or done."]);
});

test("a folder that is gone is unavailable", async (t) => {
  const { folder, source } = await open(t, {});
  await rm(folder, { recursive: true });
  assert.equal((await source.health()).status, "unavailable");
  assert.equal(kind(await source.listQueue()), "unavailable");
});

test("a folder that is a link is refused", async (t) => {
  const { root, folder } = await open(t, {});
  await rm(folder, { recursive: true });
  await symlink(root, folder);
  // A slash at the end would follow the link.
  const source = ticketsFolderWorkSource({ folder: `${folder}/`, name: "shop", report: assert.fail });
  assert.equal((await source.health()).status, "unavailable");
  assert.equal(kind(await source.listQueue()), "unavailable");
  assert.equal(kind(await source.getIssue({ kind: "id", id: "SHOP-1" })), "unavailable");
  assert.equal(kind(await source.getIssueFacts(["SHOP-1"])), "unavailable");
});

// Why: after a link the system and Node's path functions read `..` as two different folders.
test("a folder path with .. is refused", async (t) => {
  const { folder } = await open(t, {});
  const source = () => ticketsFolderWorkSource({ folder: `${folder}/../tickets`, name: "shop", report: assert.fail });
  assert.throws(source, /absolute path without \.\./);
});

// Why: a ticket's text must not get into the log.
test("a head that the YAML parser warns about is refused, and none of its text is printed", async (t) => {
  const { source, said } = await open(t, {
    "1.md": "---\nstate: !custom ready # PRIVATE\n---\n# Title\n",
    "2.md": "---\n? [PRIVATE]\n: 1\n---\n# Title\n",
  });
  const printed = t.mock.method(process, "emitWarning", () => {});
  await source.listQueue();
  assert.deepEqual(said.toSorted(), [
    '"1.md" is not a ticket: its head is not valid YAML.',
    '"2.md" is not a ticket: its head may hold only state, priority and blocked_by.',
  ]);
  assert.equal(printed.mock.callCount(), 0);
});

test("a code block below the title keeps its indentation", async (t) => {
  const { source } = await open(t, { "1.md": "# Title\n\n    code\n" });
  assert.equal(value(await source.getIssue({ kind: "id", id: "SHOP-1" })).description, "    code");
});

// The suite is for a whole `WorkSource`, and this connector only reads. Only its health case runs. Left out:
// - effect declarations, both render cases, all five writes, blocking relations and probes: it writes nothing.
// - live facts, workflow states and polling: the reader of a project's tickets has none of them.
// - webhooks: a folder sends none.
// - the queue: it needs a ticket that is being worked on, which a file can't say.
// - cross-team reads: they probe and write. The first test covers reads outside the folder.
// - authorship: it writes comments and a state.
// - secret leaks: it calls every write, and a folder has no secret.
describe("work-source conformance, the cases for reading", () => {
  const openFake: OpenWorkSource = async () => {
    const folder = await mkdtemp(join(tmpdir(), "tickets-folder-"));
    const reader = ticketsFolderWorkSource({ folder, name: "shop", report: assert.fail });
    // The reader has no capabilities(). The case only needs their shape.
    const capabilities = () => ({
      port: "work-source",
      connector: "connector-tickets-folder",
      webhooks: false,
      polling: true,
      clientSuppliedIds: false,
      perRevisionAuthor: false,
      blockingRelations: true,
      milestones: false,
    });
    return {
      source: { ...reader, capabilities } as unknown as WorkSource,
      organizationId: "shop",
      // The nearest a folder has to a lost login.
      setFault: () => rmSync(folder, { recursive: true }),
      dispose: () => rm(folder, { recursive: true, force: true }),
    } as unknown as Awaited<ReturnType<OpenWorkSource>>;
  };
  for (const { name, run } of workSourceCases(openFake))
    if (name.startsWith("capabilities and health")) test(name, run);
});
