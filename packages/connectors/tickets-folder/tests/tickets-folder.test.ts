import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { createHash } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkSource, WorkSourceResult } from "@acharapakha/factory-ports/work-source";
import { type OpenWorkSource, workSourceCases } from "@acharapakha/factory-ports/work-source/conformance";
import { ticketsFolderWorkSource } from "../src/index.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const value = <T>(result: WorkSourceResult<T>): T => {
  if (!result.ok) expect.unreachable(JSON.stringify(result.error));
  return result.value;
};
const kind = <T>(result: WorkSourceResult<T>) => (result.ok ? "ok" : result.error.kind);

/** A folder `tickets` with these files, next to a ticket outside it. */
async function open(files: Record<string, string>, name = "shop") {
  const root = await mkdtemp(join(tmpdir(), "tickets-folder-"));
  registerTestCleanup(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "tickets");
  await mkdir(folder);
  await writeFile(join(root, "outside.md"), "# Outside secret\n");
  for (const [file, text] of Object.entries(files)) await writeFile(join(folder, file), text);
  const said: string[] = [];
  const source = ticketsFolderWorkSource({ folder, name, report: (sentence) => said.push(sentence) });
  return { root, folder, source, said };
}

describe("tickets folder", () => {
  afterEach(() => {
    mock.restore();
  });

  it("the queue has the ready and the blocked ticket, and names the broken file and the link", async () => {
    const ready = "# Sell socks\n\nIn all sizes.\n";
    const { root, folder, source, said } = await open({
      "1.md": ready,
      "2.md": "---\npriority: high\nblocked_by: [1, 3, 4, 9]\n---\n# Sell shoes\n",
      "3.md": "---\nstate: done\n---\n# Open the shop\n",
      "4.md": "---\nstate: backlog\n---\n# Sell hats\n",
      "5.md": "---\nstate: started\n---\n# Broken\n",
      "notes.txt": "Not a ticket file.",
    });
    await symlink(join(root, "outside.md"), join(folder, "6.md"));

    const queue = value(await source.listQueue());
    if (queue.complete !== false) expect.unreachable();
    expect(queue.backlog).toStrictEqual({ count: 1, complete: false });
    expect(said.toSorted()).toStrictEqual([
      '"5.md" is not a ticket: its state is not backlog, ready or done.',
      '"6.md" is not a ticket: it is a link.',
    ]);
    const [socks, shoes, ...more] = queue.tickets.toSorted((a, b) => a.key.localeCompare(b.key));
    if (more.length !== 0) expect.unreachable();
    expect([socks?.key, socks?.title, socks?.category, socks?.priority, socks?.dependsOn, socks?.url]).toStrictEqual([
      "SHOP-1",
      "Sell socks",
      "unstarted",
      0,
      [],
      "https://folder.invalid/shop/1.md",
    ]);
    expect(socks?.sourceRevision).toBe(`sha256:${createHash("sha256").update(ready).digest("hex")}`);
    if (shoes?.priority !== 2) expect.unreachable();
    expect(shoes?.dependsOn.map(({ key, state }) => [key, state])).toStrictEqual([
      ["SHOP-1", "open"],
      ["SHOP-3", "closed"],
      ["SHOP-4", "open"],
      ["SHOP-9", "unknown"],
    ]);

    const issue = value(await source.getIssue({ kind: "identifier", identifier: "SHOP-2" }));
    expect(issue).not.toHaveProperty("url");
    expect([
      issue.id,
      issue.teamId,
      issue.title,
      issue.description,
      issue.state.category,
      issue.comments,
    ]).toStrictEqual(["SHOP-2", "shop", "Sell shoes", "", "unstarted", []]);
    expect<unknown>(issue.sourceRevision).toBe(shoes?.sourceRevision);
    if (value(await source.getIssue({ kind: "id", id: "SHOP-1" })).description !== "In all sizes.")
      expect.unreachable();
    const facts = value(await source.getIssueFacts(["SHOP-2", "SHOP-3"]));
    expect(facts.map(({ category, relations }) => [category, relations.map(({ issueId }) => issueId)])).toStrictEqual([
      ["unstarted", ["SHOP-1", "SHOP-3", "SHOP-4", "SHOP-9"]],
      ["completed", []],
    ]);

    const linked = await source.getIssue({ kind: "id", id: "SHOP-6" });
    expect(kind(linked)).toBe("malformed_payload");
    expect(JSON.stringify(linked)).not.toMatch(/Outside secret/);
    for (const id of ["SHOP-9", "shop-1", "other-1", "SHOP-../outside"])
      expect(kind(await source.getIssue({ kind: "id", id }))).toBe("not_found");
    expect(kind(await source.getIssueFacts(["SHOP-1", "SHOP-9"]))).toBe("not_found");
  });

  it("observes requested done and backlog files without putting them in the queue", async () => {
    const { source } = await open({
      "1.md": "---\nstate: done\n---\n# Finished\n",
      "2.md": "---\nstate: backlog\n---\n# Waiting\n",
    });
    const queue = value(await source.listQueue(["SHOP-1", "SHOP-2", "SHOP-3"]));
    expect(queue.tickets).toEqual([]);
    expect(queue.backlog).toEqual({ count: 1, complete: true });
    expect(queue.observations).toEqual([
      { sourceId: "SHOP-1", state: "done" },
      { sourceId: "SHOP-2", state: "open" },
      { sourceId: "SHOP-3", state: "unknown" },
    ]);
  });

  it("any valid case of the folder name keeps its connection and team and uses a capital ticket key", async () => {
    for (const name of ["notes", "Notes", "NOTES"]) {
      const { folder, source } = await open({ "12.md": "# Write it down\n" }, name);
      expect(source.instanceId).toBe(`folder:${name}`);
      const [queued] = value(await source.listQueue()).tickets;
      expect([queued?.key, queued?.sourceId, queued?.url]).toStrictEqual([
        "NOTES-12",
        "NOTES-12",
        `https://folder.invalid/${name}/12.md`,
      ]);
      const issue = value(await source.getIssue({ kind: "identifier", identifier: "NOTES-12" }));
      expect([
        issue.id,
        issue.identifier,
        issue.teamId,
        issue.state.teamId,
        issue.authorship.connectorInstanceId,
      ]).toStrictEqual(["NOTES-12", "NOTES-12", name, name, `folder:${name}`]);
      const [fact] = value(await source.getIssueFacts(["NOTES-12"]));
      expect([fact?.id, fact?.identifier, fact?.teamId]).toStrictEqual(["NOTES-12", "NOTES-12", name]);
      for (const invalid of ["my-notes", "my_notes", "1notes", "a".repeat(17)])
        expect(() => ticketsFolderWorkSource({ folder, name: invalid, report: expect.unreachable })).toThrow(
          /name is not valid/,
        );
    }
  });

  it("a file that can't be read as a ticket says why", async () => {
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
    const { root, folder, source, said } = await open(files);
    await link(join(root, "outside.md"), join(folder, "8.md"));

    expect(value(await source.listQueue()).tickets).toStrictEqual([]);
    expect(said.toSorted()).toStrictEqual(
      [
        ...Object.entries(broken).map(([file, [, why]]) => `"${file}" is not a ticket: ${why}.`),
        '"8.md" is not a ticket: it is a link.',
      ].toSorted(),
    );
  });

  it("a queue is not complete when a ticket is added or rewritten while it is read", async () => {
    for (const changed of ["2.md", "1.md"]) {
      const { folder, source } = await open({ "1.md": "# Sell socks\n" });
      const original = TextDecoder.prototype.decode;
      // A ticket is decoded right after it is read.
      const decode = spyOn(TextDecoder.prototype, "decode").mockImplementation(function (
        this: TextDecoder,
        bytes: Uint8Array,
      ) {
        writeFileSync(join(folder, changed), "# Sell hats and scarves\n");
        return original.call(this, bytes);
      });
      const queue = value(await source.listQueue());
      decode.mockRestore();
      expect([queue.complete, queue.backlog.complete], changed).toStrictEqual([false, false]);
      expect(value(await source.listQueue()).complete, changed).toBe(true);
    }
  });

  // Why: the published answer about a queue holds 500 tickets. One more would make all of it invalid.
  it("a folder with more ready tickets than a queue holds gives a cut queue and says so", async () => {
    const files = Array.from({ length: 501 }, (_, n) => [`${n + 1}.md`, "# Title\n"]);
    const { source, said } = await open(Object.fromEntries(files));
    const { tickets, complete } = value(await source.listQueue());
    expect([tickets.length, complete]).toStrictEqual([500, false]);
    expect(said).toStrictEqual([
      "The tickets folder has more than 500 ready tickets. Give some the state backlog or done.",
    ]);
  });

  it("a folder that is gone is unavailable", async () => {
    const { folder, source } = await open({});
    await rm(folder, { recursive: true });
    if ((await source.health()).status !== "unavailable") expect.unreachable();
    expect(kind(await source.listQueue())).toBe("unavailable");
  });

  it("a folder that is a link is refused", async () => {
    const { root, folder } = await open({});
    await rm(folder, { recursive: true });
    await symlink(root, folder);
    // A slash at the end would follow the link.
    const source = ticketsFolderWorkSource({ folder: `${folder}/`, name: "shop", report: expect.unreachable });
    if ((await source.health()).status !== "unavailable") expect.unreachable();
    expect(kind(await source.listQueue())).toBe("unavailable");
    expect(kind(await source.getIssue({ kind: "id", id: "SHOP-1" }))).toBe("unavailable");
    expect(kind(await source.getIssueFacts(["SHOP-1"]))).toBe("unavailable");
  });

  // Why: after a link the system and Node's path functions read `..` as two different folders.
  it("a folder path with .. is refused", async () => {
    const { folder } = await open({});
    const source = () =>
      ticketsFolderWorkSource({ folder: `${folder}/../tickets`, name: "shop", report: expect.unreachable });
    expect(source).toThrow(/absolute path without \.\./);
  });

  // Why: a ticket's text must not get into the log.
  it("a head that the YAML parser warns about is refused, and none of its text is printed", async () => {
    const { source, said } = await open({
      "1.md": "---\nstate: !custom ready # PRIVATE\n---\n# Title\n",
      "2.md": "---\n? [PRIVATE]\n: 1\n---\n# Title\n",
    });
    const printed = spyOn(process, "emitWarning").mockImplementation(() => {});
    await source.listQueue();
    expect(said.toSorted()).toStrictEqual([
      '"1.md" is not a ticket: its head is not valid YAML.',
      '"2.md" is not a ticket: its head may hold only state, priority and blocked_by.',
    ]);
    expect(printed.mock.calls.length).toBe(0);
  });

  it("a code block below the title keeps its indentation", async () => {
    const { source } = await open({ "1.md": "# Title\n\n    code\n" });
    if (value(await source.getIssue({ kind: "id", id: "SHOP-1" })).description !== "    code") expect.unreachable();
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
      const reader = ticketsFolderWorkSource({ folder, name: "shop", report: expect.unreachable });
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
      if (name.startsWith("capabilities and health")) it(name, run);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
