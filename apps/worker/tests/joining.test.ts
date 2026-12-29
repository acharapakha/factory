import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { repositoryPath } from "@acharapakha/factory-features/projects/api";

const projectId = "11111111-aaaa-4111-8111-111111111111";

/** Calls the binding, which only the worker's own programs may import, and prints what it answered. */
const JOIN = `
  import { copies, joinChange } from "./src/bindings/joining.ts";
  const { projectId, root, revision, ended, change } = JSON.parse(process.env.GIVEN);
  const lines = [];
  const run = (latestBase, updated) => joinChange({
    projectId, dataRoot: root, repository: { repoId: "repo", baseRef: "main" },
    files: { put: async () => { throw new Error("a clash stores nothing"); } },
    scanner: { scan: async () => ({ ok: true, value: [] }) },
    updateSource: async () => updated,
    report: (line) => lines.push(line),
  }, { ...change, latestBase, protectedPaths: [] }, [ended]);
  const moved = { ok: true, value: { repository: "repo", baseRevision: revision } };
  const items = (await copies(root, projectId)).map(({ itemId, name, old }) => [itemId, name, old]).sort();
  const clash = await run(change.baseRevision, moved);
  const again = await run(revision, moved);
  const gone = await run(change.baseRevision, { ok: false, error: "not_found" });
  console.log(JSON.stringify({ items, clash, lines, again, gone }));
`;

// Why: the reason of an ended ticket has room for a few files only, so the factory's output must have them all. And
// what is removed is chosen by name in a folder of the owner's machine, so nothing else may ever match.
test("the worker joins in its own folder, reports every file of a clash and removes only copies that were named", async (t) => {
  assert.ok(validateProjectId(projectId));
  const root = mkdtempSync(join(tmpdir(), "joining-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source");
  mkdirSync(source);
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.org", "-c", "core.hooksPath=/dev/null", ...args],
      {
        cwd,
        encoding: "utf8",
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
      },
    ).trim();
  const commit = (text: string) => {
    for (const name of ["a.ts", "b.ts"]) writeFileSync(join(source, name), `${text}\n`);
    git(source, "add", "-A");
    git(source, "commit", "-qm", text);
    return git(source, "rev-parse", "HEAD");
  };
  git(source, "init", "-q", "--template=", "--initial-branch=main", "--object-format=sha256");
  const baseRevision = commit("base");
  git(source, "checkout", "-qb", "work");
  const headRevision = commit("ours");
  git(source, "checkout", "-q", "main");
  const revision = commit("theirs");
  const mirrorPath = join(root, "change.git");
  const main = repositoryPath(root, projectId, "repo");
  mkdirSync(dirname(main), { recursive: true });
  git(root, "clone", "-q", "--bare", "--single-branch", "-b", "work", source, mirrorPath);
  git(root, "clone", "-q", "--bare", "--single-branch", "-b", "main", source, main);

  const folder = join(root, projectId, "joined");
  const [ended, open] = [`ended.1.${randomUUID()}`, `open.${randomUUID()}.work`];
  for (const name of [ended, open, "notes", "..x"]) mkdirSync(join(folder, name), { recursive: true });
  const before = new Date(Date.now() - 3 * 60 * 60_000);
  utimesSync(join(folder, ended), before, before);
  const labels = { untrusted: true, sensitive: false, uSources: ["text"], sSources: [] };
  const change = { itemId: "item", branch: "factory/item", mirrorPath, baseRevision, headRevision, labels };
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", JOIN], {
    cwd: new URL("../", import.meta.url),
    env: { ...process.env, GIVEN: JSON.stringify({ projectId, root, revision, ended, change }) },
    encoding: "utf8",
  });
  assert.deepEqual(
    JSON.parse(stdout || "null"),
    {
      items: [
        ["ended.1", ended, true],
        ["open", open, false],
      ],
      clash: { variant: "refused", reason: "base_clash:a.ts:b.ts", files: ["a.ts", "b.ts"] },
      lines: ['item: main and the change clash in 2 files: "a.ts", "b.ts"'],
      // What the branch is already joined with needs no second join.
      again: { variant: "unmoved" },
      gone: { variant: "refused", reason: "join_failed" },
    },
    stderr,
  );
  assert.deepEqual(readdirSync(folder).sort(), ["..x", "notes", open].sort());
});

/** Asks the binding for the change that a returned stage goes on from, and whether main moved for its next pass. */
const RETURNED = `
  import { shipping } from "./src/bindings/shipping.ts";
  const joined = { from: "own", previousBase: "old", baseRevision: "new", headRevision: "joined", mirror: "copy" };
  const run = { runId: "run", phase: "completed", headRevision: "own" };
  const pass = (traversalId, stageId) => ({ traversalId, stageId });
  const read = {
    itemWorkType: () => ({}),
    item: async () => ({ status: "running", route: [pass("work", "implement"), pass("again", "ship")] }),
    intake: async () => ({
      repository: "repo", baseRevision: "old", record: { sourceObject: { sourceObjectId: "id" } },
      ticket: { identifier: "EX-1", objective: { labels: { uSources: [] } } },
    }),
    stageFinal: async () => null,
    delegation: async () => null,
    earlierPass: async () => "work",
    publications: async () => [],
    returns: async () => [],
    traversalRuns: async () => [run],
    changeSummary: async () => ({ baseRevision: "old", labels: {} }),
    runResult: async () => "journal",
    shipRecords: async () => [{ request: { traversalId: "first", number: 1 }, result: { variant: "joined" }, joined }],
    settingsSnapshot: async () => ({ snapshot: { values: { "policy.protected_paths": [] } } }),
    settingsLayer: async () => undefined,
  };
  const resolver = shipping({
    projectId: "p", machineId: "m", dataRoot: "/none", workTypes: [], criticalPaths: [], passthrough: false, writes: () => true,
    repository: { repoId: "repo", baseRef: "main", place: { repo: {} } },
    updateSource: async () => ({ ok: true, value: { baseRevision: "old" } }),
  });
  const start = await resolver.earlier({ itemId: "item", assignmentId: "a", traversalId: "next" }, read);
  const work = await resolver.join({ itemId: "item", traversalId: "again" }, read);
  console.log(JSON.stringify({ start, join: await work() }));
`;

// Why: the owner can send back a joined change. An agent that went on from the joined commit would have other people's
// work in its diff, and its next pass would take the join of the last one for its own and miss what main got since.
test("a returned change goes on from the agent's own commit, and its next pass begins without a join", () => {
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", RETURNED], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.deepEqual(
    JSON.parse(stdout || "null"),
    // Main is where the agent began, not where the last pass joined it. So there is nothing to join.
    { start: { headRevision: "own", journalId: "journal" }, join: { variant: "unmoved" } },
    stderr,
  );
});

// Only the writer resumes after a push. A joined head has no writer journal, so a stored join has to name the writer's.
test("an automatic return resumes only the writer's own commit, also when a stored join was pushed", () => {
  execFileSync(process.execPath, ["--input-type=module", "--eval", AUTOMATIC], {
    cwd: new URL("../", import.meta.url),
  });
});

const AUTOMATIC = `
  import assert from "node:assert/strict";
  import { digest } from "@acharapakha/factory-contracts/digest";
  import { shipping, writesIn } from "./src/bindings/shipping.ts";
  const roles = [
    { roleId: "writer", writeAccess: "task_branch" },
    { roleId: "reader", writeAccess: "none" },
    { roleId: "reporter", writeAccess: "artifacts_only" },
  ];
  const stageBindings = roles.map(({ roleId }) => ({ stageId: roleId, primaryRole: roleId }));
  const repo = { owner: "org", name: "repo" };
  const resolver = shipping({
    projectId: "project", dataRoot: "/none", writes: writesIn(roles),
    repository: { repoId: "repo", baseRef: "main", place: { repo } },
  });
  const route = roles.map(({ roleId }) => ({ itemId: "item", stageId: roleId, assignmentId: roleId, traversalId: roleId }));
  const [writer, ...readers] = route;
  const joins = [];
  const history = [{ kind: "automatic_return", approvalId: "yes", number: 1, recordId: "red" }];
  const own = { baseRevision: "a".repeat(40), headRevision: "b".repeat(40) };
  const read = (change = own, pushed = change) => ({
    itemWorkType: () => ({ entry: { definition: { initialStage: "writer" }, stageBindings } }),
    item: async () => ({ workType: "work", route }),
    intake: async () => ({
      repository: "repo", baseRevision: change.baseRevision, record: { sourceObject: { sourceObjectId: "id" } },
      ticket: { identifier: "example", objective: { labels: { uSources: [] } } },
    }),
    stageFinal: async () => null,
    delegation: async () => null,
    earlierPass: async () => "previous",
    traversalRuns: async () => [{ runId: "run", phase: "completed", assignmentId: "writer", headRevision: change.headRevision }],
    changeSummary: async () => change,
    runResult: async () => "journal",
    publications: async () => [],
    returns: async () => history,
    shipRecords: async () => joins,
    shipRecord: async () => ({ body: {
      projectId: "project", itemId: "item", assignmentId: "writer", approvalId: "yes", number: 1,
      repo, branch: "factory/item", baseBranch: "main", prNumber: 7, representationDigest: digest("previous"), ...pushed,
    } }),
  });
  assert.deepEqual(await resolver.earlier(writer, read()), { headRevision: own.headRevision, journalId: "journal" });
  for (const reader of readers) assert.equal(await resolver.earlier(reader, read()), undefined);
  const joined = { baseRevision: "c".repeat(40), headRevision: "d".repeat(40) };
  await assert.rejects(resolver.earlier(writer, read(own, joined)), /writer's own commit and base/);
  for (const from of [own.headRevision, "e".repeat(40)]) {
    joins[0] = { request: { number: 1 }, result: { variant: "joined" }, joined: { ...joined, from, previousBase: "a", mirror: "copy" } };
    const start = resolver.earlier(writer, read(own, joined));
    if (from === own.headRevision) assert.equal((await start).headRevision, from);
    else await assert.rejects(start, /writer's own commit and base/);
  }
  joins.length = 0;
  // Even matching run records cannot turn an ordinary identifier into a commit.
  for (const field of ["baseRevision", "headRevision"])
    await assert.rejects(resolver.earlier(writer, read({ ...own, [field]: "not-a-commit" })), /returned pull request/);
`;
