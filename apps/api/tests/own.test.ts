// The owner's own layer over HTTP, with a real folder and synthetic Git history.
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { canonicalJson, digestBytes } from "@acharapakha/factory-contracts/digest";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";
import { acceptOwn, listOwn } from "@acharapakha/factory-platform/own";
import { openRepositories } from "@acharapakha/factory-platform-db";
import { Pool } from "pg";

import { ownBindings } from "../src/bindings/own.ts";
import { readRetroOwn, readSuggestions, suggestionBindings } from "../src/bindings/suggestions.ts";
import { principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, privateRoot } from "./fixtures/folder.ts";
import { baseUrl, serveSdk } from "./fixtures/http.ts";
import { clientAuth } from "./fixtures/items-service.ts";

function gitStandIn(clock = () => Date.now()) {
  let head = "";
  let staged = "";
  let committed = "";
  let stagedPaths: readonly string[] = [];
  let commits = 0;
  const history = new Map<string, string>();
  const commitList: { id: string; seconds: number; message: string; paths: readonly string[] }[] = [];
  const run: NonNullable<Parameters<typeof listOwn>[1]> = async (root, args, stdin) => {
    const [command] = args;
    const paths = args.slice(args.indexOf("--") + 1);
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile() && !file.parentPath.startsWith(join(root, ".git")))
      .map((file) => join(file.parentPath, file.name).slice(root.length + 1))
      .filter((file) => !args.includes("--") || !paths.length || paths.some((path) => file.startsWith(path)));
    let stdout = "";
    let code = 0;
    switch (command) {
      case "init":
        writeFileSync(join(root, ".git/HEAD"), "ref: refs/heads/main");
        break;
      case "add":
        staged = JSON.stringify(files.map((file) => [file, readFileSync(join(root, file), "utf8")]));
        stagedPaths = paths.length ? paths : files;
        break;
      case "ls-files":
        stdout = files.map((file) => `${args.includes("--stage") ? "100644 " : ""}${file}\0`).join("");
        break;
      case "rev-parse": {
        const target = args.at(-1)?.replace(/\^\{commit\}$/, "") ?? "";
        const found = target === "HEAD" ? head : commitList.find((c) => c.id === target)?.id;
        stdout = found ?? "";
        code = found ? 0 : 1;
        break;
      }
      case "diff":
        code = staged === committed ? 0 : 1;
        break;
      case "commit": {
        head = (++commits).toString(16).padStart(40, "0");
        committed = staged;
        const seconds = Math.floor(clock() / 1000);
        const message = stdin?.toString() ?? "";
        const entry = [head, String(seconds), message].join("\0");
        for (const path of stagedPaths) history.set(path, entry);
        commitList.unshift({ id: head, seconds, message, paths: stagedPaths });
        break;
      }
      case "log": {
        if (!args.includes("-1")) {
          stdout = commitList.map((c) => `${c.id}\0${c.seconds}\0${c.message}\0\n`).join("");
          break;
        }
        const requested = paths[0] ?? "";
        stdout = history.get(requested) ?? [...history].find(([path]) => path.startsWith(`${requested}/`))?.[1] ?? "";
        break;
      }
      case "merge-base": {
        const target = args.at(-2) ?? "";
        code = commitList.some((c) => c.id === target) ? 0 : 1;
        break;
      }
      case "diff-tree":
        stdout = "";
        break;
      case "revert": {
        if (args.includes("--abort")) {
          code = 1;
          break;
        }
        const target = commitList.find((c) => c.id === args.at(-1));
        if (!target) {
          code = 1;
          break;
        }
        for (const rel of target.paths) rmSync(join(root, rel), { force: true });
        head = (++commits).toString(16).padStart(40, "0");
        const seconds = Math.floor(clock() / 1000);
        const message = `Revert "${target.message}"\n\nThis reverts commit ${target.id}.`;
        for (const rel of target.paths) history.delete(rel);
        commitList.unshift({ id: head, seconds, message, paths: target.paths });
        break;
      }
      default:
        throw new Error(`Unexpected Git command ${command}`);
    }
    return { code, stdout, bytes: Buffer.from(stdout) };
  };
  return run;
}

async function service() {
  const home = privateRoot();
  const root = join(home, "own");
  const owner = principal("owner-own");
  const git = gitStandIn();
  const bound = ownBindings(root, async ({ actor }) => actor.actorId === owner.actor.actorId, git);
  serveSdk(
    {
      clientAuth: clientAuth("own"),
      checks: {
        protectedValues: ["protected-value"],
        scanner: {
          scan: async (bytes) => ({
            ok: true,
            value: Buffer.from(bytes).includes('key = "synthetic-key"')
              ? [
                  {
                    kind: "rule",
                    rule: "generic-api-key",
                    startLine: 1,
                    startColumn: 1,
                    endLine: 1,
                    endColumn: 2,
                    scanDigest: "digest",
                  },
                ]
              : [],
          }),
        },
      },
    },
    bound,
  );
  const as = (who: string) => createClient({ baseUrl, token: `token-${who}` });
  const add = (who: string, content: string, fields: object = {}) =>
    as(who).addOwn({
      requestId: randomUUID(),
      kind: "skill",
      name: "greeting",
      files: [{ path: "SKILL.md", content }],
      why: "Greet people",
      ...fields,
    });
  return { root, as, add, git };
}

const problem = (code: string) => (error: unknown) => error instanceof ApiError && error.problem.code === code;

describe("own", () => {
  afterEach(() => closeFixtures());
  // Why: what stands here is added to the rules of every agent, so whoever may write it steers all of them.
  it("only the owner's login may add, list and undo", async () => {
    const { root, as, add } = await service();
    for (const who of ["chat", "program", "stranger"]) {
      await expect(add(who, "Say hello."), who).rejects.toSatisfy(problem("access_denied"));
      await expect(as(who).listOwn(), who).rejects.toSatisfy(problem("access_denied"));
      await expect(as(who).undoOwn({ requestId: randomUUID(), commit: "abcd" }), who).rejects.toSatisfy(
        problem("access_denied"),
      );
    }
    await expect(add("leaving", "Say hello.")).rejects.toSatisfy(problem("unauthenticated"));
    if (existsSync(root)) expect.unreachable();

    const { answer } = await add("owner", "Say hello.");
    if (answer.variant !== "changed") expect.unreachable();
    expect(readFileSync(join(root, "skills/greeting/SKILL.md"), "utf8")).toBe("Say hello.");
    const listed = await as("owner").listOwn();
    if (listed.answer.variant !== "listed") expect.unreachable(JSON.stringify(listed.answer));
    const [{ time, ...entry } = expect.unreachable("nothing is listed"), ...others] = listed.answer.entries;
    const { commit } = answer;
    expect(entry).toStrictEqual({ kind: "skill", name: "greeting", state: "on", commit, why: "Greet people" });
    if (!(Math.abs(Date.now() - Date.parse(time)) < 60_000)) expect.unreachable();
    expect(others).toStrictEqual([]);
  });

  // Why: the list must not call a connector or tool on whose code the owner hasn't accepted, or still ask for a yes already given.
  it("a connector or tool is on only while its files are the ones that the owner accepted", async () => {
    const { root, as, add, git } = await service();
    const files = [{ path: "connector.yaml", content: "kind: work-source\n" }];
    const hostFiles = [{ path: "connector.yaml", content: "kind: code-host\n" }];
    const connector = { kind: "connector", name: "tracker", files };
    const codeHost = { kind: "connector", name: "host", files: hostFiles };
    await add("owner", "", connector);
    await add("owner", "", codeHost);
    await add("owner", "", { kind: "tool", name: "lookup" });
    const states = async () => {
      const { answer } = await as("owner").listOwn();
      if (answer.variant !== "listed") expect.unreachable(JSON.stringify(answer));
      return answer.entries.map(({ name, state }) => [name, state]);
    };
    const waiting = [
      ["lookup", "waiting"],
      ["host", "waiting"],
      ["tracker", "waiting"],
    ];
    expect(await states()).toStrictEqual(waiting);
    const accept = async (kind: "connector" | "tool", name: string) => {
      const digest =
        (await listOwn(root, git)).find((entry) => entry.name === name)?.digest ?? expect.unreachable(`no ${name}`);
      expect(await acceptOwn(root, name, digest, kind, git)).toBe(true);
    };
    await accept("connector", "tracker");
    await accept("connector", "host");
    expect(await states()).toStrictEqual([
      ["lookup", "waiting"],
      ["host", "on"],
      ["tracker", "on"],
    ]);
    await accept("tool", "lookup");
    expect(await states()).toStrictEqual([
      ["lookup", "on"],
      ["host", "on"],
      ["tracker", "on"],
    ]);
    await add("owner", "", { ...connector, files: [...files, { path: "index.ts", content: "export {};\n" }] });
    await add("owner", "", { ...codeHost, files: [...hostFiles, { path: "index.ts", content: "export {};\n" }] });
    expect(await states()).toStrictEqual([
      ["lookup", "on"],
      ["host", "waiting"],
      ["tracker", "waiting"],
    ]);
  });

  // Why: the folder's history keeps a key for good, and every agent would read it.
  it("a key in the content or the reason is refused before anything is written", async () => {
    const { root, add } = await service();
    await expect(add("owner", 'first line\nkey = "synthetic-key"\n')).rejects.toSatisfy(problem("quarantined"));
    await expect(add("owner", "It is protected-value.")).rejects.toSatisfy(problem("quarantined"));
    await expect(add("owner", "Say hello.", { why: "Uses protected-value" })).rejects.toSatisfy(problem("quarantined"));
    await expect(add("owner", "Say hello.", { why: 'key = "synthetic-key"' })).rejects.toSatisfy(
      problem("quarantined"),
    );
    if (existsSync(root)) expect.unreachable();
  });

  // Why: accepting an own suggestion must write it before recording the answer, surface own-layer refusals (including multi-file skills) while leaving it open, avoid duplicate commits on retry, keep pre-existing uncommitted acceptances as accepted without fake measurements, measure committed entries after a week, and offer undo.
  it("accepted own suggestions enter the own layer once, measure after a week, and can be undone", async () => {
    const projectId = "11111111-aaaa-4111-8111-111111111111";
    const itemId = "retro-1";
    const earlierId = "retro-0";
    const day = 24 * 3_600_000;
    let now = Date.parse("2026-01-12T12:00:00.000Z");
    const home = privateRoot();
    const root = join(home, "own");
    const owner = principal(`owner-${projectId}`);
    const git = gitStandIn(() => now);
    const labels = { untrusted: true, sensitive: false, uSources: ["retro-checkpoint"], sSources: [] };
    const base = {
      happened: ["EX-1"],
      cost: "Extra retry",
      change: "Check changed tests",
      expect: "Fewer failures",
      number: "failed_tries",
      kind: "factory",
    } as const;
    const makeReport = (id: string, suggestions: readonly unknown[]) =>
      Buffer.from(
        canonicalJson({
          itemId: id,
          projectId,
          kind: "report",
          runId: "run-1",
          traversalId: "visit-1",
          sourceRevision: "a".repeat(40),
          body: {
            findings: ["```json", JSON.stringify({ version: 1, suggestions }), "```"].join("\n"),
            references: [{ path: "AGENTS.md", line: 1 }],
            unverified: "None",
            recommendations: "Apply",
            followUps: "None",
          },
        }),
      );
    const reportBytes = makeReport(itemId, [
      {
        ...base,
        title: "Check affected tests",
        own: { kind: "instruction", name: "all", text: "Run changed tests first." },
      },
      {
        ...base,
        title: "Invalid target",
        own: { kind: "instruction", name: "wrong", text: "Will be refused." },
      },
      { ...base, title: "Build tracker", number: "checks" },
    ]);
    const resultDigest = digestBytes(reportBytes);
    const earlierBytes = makeReport(earlierId, [
      {
        ...base,
        title: "Accepted before own writes",
        own: { kind: "instruction", name: "implement", text: "Never written." },
      },
      {
        ...base,
        title: "Replace multi-file skill",
        own: { kind: "skill", name: "checks", text: "# Wipes scripts\n" },
      },
    ]);
    const earlierDigest = digestBytes(earlierBytes);

    const receipts = new Map<string, { scope: string; commandId: string; receipt: Record<string, unknown> }>([
      [
        "legacy-key",
        {
          scope: projectId,
          commandId: "legacy-cmd",
          receipt: { acceptedAt: new Date(now - 10 * day).toISOString() },
        },
      ],
    ]);
    const answers = new Map<
      string,
      { itemId: string; number: number; resultDigest: string; choice: string; commandKey: string }
    >([
      [
        `${earlierId}:1`,
        { itemId: earlierId, number: 1, resultDigest: earlierDigest, choice: "accept", commandKey: "legacy-key" },
      ],
    ]);
    let failSave = false;

    const pool: {
      connect(): Promise<{
        escapeLiteral(value: string): string;
        release(destroy: boolean): void;
        getTransactionStatus(): string | null;
        query(q: string | { text: string }, params: readonly unknown[]): Promise<unknown>;
      }>;
    } = Pool.prototype;
    const spy = spyOn(pool, "connect").mockImplementation(async () => ({
      escapeLiteral: () => "''",
      release() {},
      getTransactionStatus: () => "I",
      async query(q: string | { text: string }, params: readonly unknown[]) {
        if (typeof q === "string") {
          if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
          return { rows: [{ unsafe: false }], command: q.toUpperCase() };
        }
        const sql = q.text;
        if (sql.includes("public.principals")) return { rows: [{ grant_kind: 1, lifecycle: 2, revision: 1 }] };
        if (sql.includes("public.lock_labels()")) return { rows: [{ cursor_id: "0" }] };
        if (sql.includes("where work_type='retro'")) {
          const target = params[0];
          const ids = [itemId, earlierId].filter((id) => target === null || target === id);
          return { rows: ids.map((id) => ({ item_id: id })) };
        }
        if (sql.includes("t.checkpoint->>'resultDigest' as digest"))
          return {
            rows: [
              {
                checkpoint_id: "art-1",
                run_id: "run-1",
                traversal_id: "visit-1",
                digest: params[0] === earlierId ? earlierDigest : resultDigest,
                labels,
              },
            ],
          };
        if (sql.includes("from public.suggestion_answers a")) {
          const rows = [...answers.values()]
            .filter((a) => a.itemId === params[0])
            .map((a) => ({
              number: a.number,
              result_digest: a.resultDigest,
              choice: a.choice,
              answered_at: String(receipts.get(a.commandKey)?.receipt.acceptedAt ?? new Date(now).toISOString()),
            }));
          return { rows };
        }
        if (sql.includes("select receipt from public.command_receipts where principal_scope_id=$1")) {
          const found = [...receipts.values()].find((r) => r.scope === params[0] && r.commandId === params[1]);
          return { rows: found ? [{ receipt: found.receipt }] : [] };
        }
        if (sql.includes("insert into public.command_receipts")) {
          if (failSave) throw new Error("Simulated break before saving answer");
          const [, scope = "", commandId = "", key = "", , raw = "{}"] = params as (string | undefined)[];
          receipts.set(key, { scope, commandId, receipt: JSON.parse(raw) });
          return { rows: [{ ok: true }] };
        }
        if (sql.includes("insert into public.command_channels")) return { rows: [] };
        if (sql.includes("insert into public.suggestion_answers")) {
          const [, targetItem, number, digest, choice, commandKey] = params as [
            string,
            string,
            number,
            string,
            string,
            string,
          ];
          const key = `${targetItem}:${number}`;
          if (answers.has(key)) return { rows: [] };
          answers.set(key, { itemId: targetItem, number, resultDigest: digest, choice, commandKey });
          return { rows: [{ ok: true }] };
        }
        if (sql.includes("public.settle_receipt")) {
          const [key, disposition, detailRaw] = params as [string, string, string];
          const stored = receipts.get(key);
          if (!stored) throw new Error("Missing receipt");
          const detail = JSON.parse(detailRaw);
          stored.receipt = {
            ...stored.receipt,
            disposition,
            ...(disposition === "applied" ? { resultingRef: detail } : { decline: detail }),
          };
          return { rows: [{ receipt: stored.receipt }] };
        }
        if (sql.includes("from public.intakes i")) {
          if (params[0] !== null) return { rows: [] };
          const endedBefore = (id: string, atMs: number) => ({
            intake_id: `in-${id}`,
            item_id: id,
            try_number: 1,
            work_type: "ticket_without_validation",
            repository: "repo",
            base_revision: "a".repeat(40),
            ticket: { identifier: "EX-1", objective: { text: "fix", labels } },
            record: {
              intakeId: `in-${id}`,
              sourceObject: { projectId, connectorInstanceId: "conn-1", sourceObjectId: "issue-1" },
              sourceEvent: {
                connectorInstanceId: "conn-1",
                sourceEventId: "evt-1",
                sourceRevision: "r1",
                observedAt: new Date(atMs - 10_000).toISOString(),
                provenanceRef: "ticket",
              },
              bindingRef: "bind-1",
              contentRef: {
                projectId,
                kind: "source_content",
                id: "content-1",
                schemaId: "urn:factory:common:Text:1",
                labels,
                provenanceRef: "ticket",
              },
              proposedType: "ticket_without_validation",
              disposition: "admitted",
              admittedItemId: id,
            },
            received_at: new Date(atMs - 10_000),
            status: "failed",
            end_reason: "spend_limit",
            undelivered: false,
          });
          return {
            rows: [
              endedBefore("before-2", Date.parse("2026-01-12T12:00:00.000Z") - day),
              endedBefore("before-1", Date.parse("2026-01-12T12:00:00.000Z") - 2 * day),
            ],
          };
        }
        if (sql.includes("item_id=any($1)"))
          return {
            rows: ["before-2", "before-1"].map((id) => ({
              item_id: id,
              last_run_change_at: null,
              status: "failed",
              depth: 0,
              work_type: "ticket_without_validation",
              cohort: { variant: "stable" },
              manifest_id: null,
              route: [],
              revision: "1",
              fact_ref: `fact-${id}`,
              end_reason: "spend_limit",
              ci_wait_until: null,
              edges: [],
              links: [],
            })),
          };
        if (sql.includes("from public.runs where item_id=any($1)")) return { rows: [] };
        if (sql.includes("from public.approvals where item_id=any($1)")) return { rows: [] };
        if (sql.includes("from public.human_steps where item_id=any($1)")) return { rows: [] };
        if (sql.includes("fact_recorded_at"))
          return {
            rows: [
              { ref: "fact-before-1", recorded_at: new Date(Date.parse("2026-01-12T12:00:00.000Z") - 2 * day) },
              { ref: "fact-before-2", recorded_at: new Date(Date.parse("2026-01-12T12:00:00.000Z") - day) },
            ],
          };
        if (sql.includes("from public.ship_records")) return { rows: [] };
        if (sql.includes("work_intervals") || sql.includes("turn_timing") || sql.includes("public.turn_usage u"))
          return { rows: [] };
        throw new Error(`Unexpected SQL: ${sql}`);
      },
    }));

    const db = openRepositories({
      host: "local",
      port: 5432,
      database: "factory",
      password: { revealText: () => "test" },
      ready: { open: true },
      max: 1,
    });
    try {
      const files = {
        get: async (project: string, digest: string) =>
          digest === resultDigest
            ? ({ ok: true, value: reportBytes } as const)
            : digest === earlierDigest
              ? ({ ok: true, value: earlierBytes } as const)
              : ({ ok: false, error: { kind: "not_found", projectId: project, digest } } as const),
      };
      const ownsInstance = async ({ actor }: { actor: { actorId: string } }) => actor.actorId === owner.actor.actorId;
      serveSdk(
        {
          clientAuth: clientAuth(projectId),
          checks: {
            protectedValues: ["protected-value"],
            scanner: { scan: async () => ({ ok: true, value: [] }) },
          },
        },
        [
          ...ownBindings(root, ownsInstance, git),
          ...suggestionBindings(db, files, "api", { root, ownsInstance, git, now: () => now }),
        ],
      );
      const client = createClient({ baseUrl, token: "token-owner", projectId });
      const instanceClient = createClient({ baseUrl, token: "token-owner" });
      const answer = (number: number, target = itemId, digest = resultDigest) => {
        const commandId = randomUUID();
        if (!validateCommandId(commandId)) expect.unreachable();
        return client.answerSuggestion(target, {
          commandId,
          schemaId: "urn:factory:work:AnswerSuggestion:1",
          payload: { number, resultDigest: digest, choice: "accept" },
        });
      };

      // An own suggestion accepted before own-layer writes existed stays accepted with no fake measurement or undo commit.
      expect((await client.listSuggestions()).suggestions.find((s) => s.id === "retro-0.1")?.state).toBe("accepted");
      let initialCommits: readonly (string | undefined)[] | undefined;
      const initialWork = await client.listSuggestionWork({
        onSuggestionOwnCommits(commits) {
          initialCommits = commits;
        },
      });
      const legacy = initialWork.suggestions.find((s) => s.id === "retro-0.1");
      expect(legacy?.state).toBe("accepted");
      expect(legacy?.measurement).toBeUndefined();
      expect(initialCommits).toBeUndefined();

      // A refused own entry surfaces the own layer's sentence and leaves the suggestion open.
      await expect(answer(2)).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof ApiError &&
          error.problem.code === "invalid_request" &&
          error.problem.title ===
            'Own instruction "wrong" must be one of all, lead, validator, researcher, implement, review, investigate.',
      );
      expect(existsSync(root)).toBe(false);
      expect((await client.listSuggestions()).suggestions[1]?.state).toBe("open");

      // A factory suggestion without `own` changes nothing in the own layer and stays accepted.
      expect((await answer(3)).disposition).toBe("applied");
      expect(existsSync(root)).toBe(false);
      expect((await client.listSuggestions()).suggestions[2]?.state).toBe("accepted");

      // If saving the answer breaks after addOwn wrote the file, accepting again adds nothing twice.
      failSave = true;
      await expect(answer(1)).rejects.toThrow();
      expect(readFileSync(join(root, "instructions/all.md"), "utf8")).toBe("Run changed tests first.");
      const listedAfterBreak = await listOwn(root, git);
      expect(listedAfterBreak).toHaveLength(1);
      const firstCommit = listedAfterBreak[0]?.commit ?? expect.unreachable("missing commit");
      expect(listedAfterBreak[0]?.why).toBe("Check affected tests (retro-1.1)");
      expect((await client.listSuggestions()).suggestions[0]?.state).toBe("open");

      failSave = false;
      now += 60_000;
      expect((await answer(1)).disposition).toBe("applied");
      const listedAfterRetry = await listOwn(root, git);
      expect(listedAfterRetry.map((e) => e.commit)).toStrictEqual([firstCommit]);
      expect((await client.listSuggestions()).suggestions[0]?.state).toBe("done");

      // Before a full week, no measurement is attached yet, while the commit header is present.
      now = Date.parse("2026-01-12T12:00:00.000Z") + 6 * day;
      let ownCommits: readonly (string | undefined)[] | undefined;
      const beforeWeek = await client.listSuggestionWork({
        onSuggestionOwnCommits(commits) {
          ownCommits = commits;
        },
      });
      expect(beforeWeek.suggestions[0]?.measurement).toBeUndefined();
      expect(ownCommits).toStrictEqual([firstCommit, undefined, undefined, undefined, undefined]);

      // After 7 days from the own commit time (not the retry's answer time), before/after numbers appear alongside the undo commit.
      now = Date.parse("2026-01-12T12:00:00.000Z") + 7 * day;
      let nextCommits: readonly (string | undefined)[] | undefined;
      const afterWeek = await client.listSuggestionWork({
        onSuggestionOwnCommits(commits) {
          nextCommits = commits;
        },
      });
      expect(afterWeek.suggestions[0]?.measurement).toStrictEqual({ before: 2, after: 0 });
      expect(afterWeek.suggestions.find((s) => s.id === "retro-0.1")).toMatchObject({ state: "accepted" });
      expect(afterWeek.suggestions.find((s) => s.id === "retro-0.1")?.measurement).toBeUndefined();
      expect(nextCommits).toStrictEqual([firstCommit, undefined, undefined, undefined, undefined]);

      // Accepting a skill suggestion for an existing multi-file skill refuses without deleting scripts, and leaves it open.
      await instanceClient.addOwn({
        requestId: randomUUID(),
        kind: "skill",
        name: "checks",
        files: [
          { path: "SKILL.md", content: "# Checks\n" },
          { path: "scripts/run.sh", content: "#!/bin/sh\n", executable: true },
        ],
        why: "Add checks",
      });
      await expect(answer(2, earlierId, earlierDigest)).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof ApiError &&
          error.problem.code === "invalid_request" &&
          error.problem.title === 'Own skill "checks" has other files besides SKILL.md.',
      );
      expect(readFileSync(join(root, "skills/checks/SKILL.md"), "utf8")).toBe("# Checks\n");
      expect(readFileSync(join(root, "skills/checks/scripts/run.sh"), "utf8")).toBe("#!/bin/sh\n");
      expect((await client.listSuggestions()).suggestions.find((s) => s.id === "retro-0.2")?.state).toBe("open");

      // readRetroOwn returns clean instructions and non-instruction names, withholding secrets, and omits uncommitted legacy answers from times.
      mkdirSync(join(root, "instructions"), { recursive: true });
      writeFileSync(join(root, "instructions/lead.md"), "Contains protected-value.");
      const scope = await db.resolveScope(owner, projectId);
      if (!scope.ok) expect.unreachable();
      const clean = async (value: unknown) => !JSON.stringify(value).includes("protected-value");
      const current = await readSuggestions(scope.value, null, files, clean);
      const retroOwn = await readRetroOwn(root, current, clean, git);
      expect(retroOwn.instructions).toStrictEqual([{ name: "all", text: "Run changed tests first." }]);
      expect(retroOwn.entries).toStrictEqual([{ kind: "skill", name: "checks" }]);
      expect(retroOwn.times.get("retro-1.1")).toBe(Date.parse("2026-01-12T12:00:00.000Z"));
      expect(retroOwn.times.has("retro-0.1")).toBe(false);

      // Undoing the own commit takes the instruction back, and a second yes afterwards adds nothing.
      const undone = await instanceClient.undoOwn({ requestId: randomUUID(), commit: firstCommit });
      expect(undone.answer.variant).toBe("changed");
      expect(existsSync(join(root, "instructions/all.md"))).toBe(false);
      expect((await answer(1)).disposition).toBe("declined");
      expect(existsSync(join(root, "instructions/all.md"))).toBe(false);
    } finally {
      spy.mockRestore();
      await db.close();
    }
  });
});
