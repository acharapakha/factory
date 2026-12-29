import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { chmod, lstat, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api, cli, closeCliFixtures, type Reply, registerCliCleanup, runRegistry } from "./cli-fixture.ts";
import { receiptRegistry } from "./receipt-harness.ts";

const SCHEMA = "urn:factory:human-desk:DiscardDraft:1";
const VERSION = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const POST = "/work/item-1/drafts/draft-1/discard";
const CANARY = "server-text-canary";
const REVISION = "revision-canary";
const TOKEN = "test-token-canary";
const RENEWED = "renewed-token-canary";

function json(res: Reply, body: unknown, status = 200) {
  res.writeHead(status, { "content-type": "application/json", Deprecation: CANARY }).end(JSON.stringify(body));
}

function problem(res: Reply, code: string, status: number) {
  res.writeHead(status, { "content-type": "application/problem+json" }).end(
    JSON.stringify({
      type: `urn:factory:problem:${code}`,
      title: CANARY,
      message: CANARY,
      status,
      code,
      retryable: false,
      correlationId: "corr-1",
    }),
  );
}

const limits = { requestMs: 1_000, dispositionMs: 250 };

function manualDeadlines() {
  const timers = new Map<number, AbortController>();
  const realTimeout = AbortSignal.timeout;
  const mock = spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    if (ms !== limits.requestMs && ms !== limits.dispositionMs) return realTimeout(ms);
    const timer = new AbortController();
    timers.set(ms, timer);
    return timer.signal;
  });
  registerCliCleanup(() => {
    mock.mockRestore();
  });
  return (ms: number, signal: AbortSignal): never => {
    const timer = timers.get(ms);
    if (!timer) throw new Error(`Missing deadline for ${ms} ms`);
    timer.abort(new DOMException("It took too long", "TimeoutError"));
    signal.throwIfAborted();
    throw new Error("The deadline did not reach the request");
  };
}

async function fixture(options: { stateDir?: string; expire?: ReturnType<typeof manualDeadlines> } = {}) {
  const stateDir = options.stateDir ?? (await mkdtemp(join(tmpdir(), "factory-cli-")));
  // A shared folder belongs to the fixture that made it.
  if (options.stateDir === undefined) registerCliCleanup(() => rm(stateDir, { recursive: true, force: true }));
  const posted: { path: string; body: string; token: string | undefined; recorded: boolean }[] = [];
  const paths: string[] = [];
  const commands = new Map<string, string>();
  let choices = ["proj-1"];
  let operations = ["DiscardDraft", "GetCommand"];
  let versions = VERSION;
  let mode = "applied";
  let token = TOKEN;
  /** The running program knows that its command isn't done yet. */
  let toldPending = false;
  const baseUrl = api(async (req, res) => {
    const path = req.url ?? "";
    paths.push(path);
    if (path === "/versions") {
      if (req.headers.authorization !== undefined) return problem(res, "invalid_request", 400);
      return json(res, versions);
    }
    if (req.headers.authorization !== `Bearer ${token}`) return problem(res, "unauthenticated", 401);
    if (path === "/v1/capabilities") return json(res, { versions, authorizedChoices: choices, operations: [] });
    const projectId = path.split("/")[3] ?? "";
    if (!choices.includes(projectId)) return problem(res, "access_denied", 404);
    if (path.endsWith("/capabilities"))
      return json(res, { versions, projectId, name: "demo", operations, channels: [] });

    let commandId = path.split("/").at(-1) ?? "";
    if (req.method === "POST") {
      req.setEncoding("utf8");
      let body = "";
      for await (const chunk of req) body += chunk;
      const value: { commandId: string } = JSON.parse(body);
      commandId = value.commandId;
      const records = await Promise.all(
        (await recordFiles(stateDir)).map(async (path) => {
          const record: { commandId: string } = JSON.parse(await readFile(path, "utf8"));
          return record;
        }),
      );
      const recorded = records.some((record) => record.commandId === commandId);
      posted.push({ path, body, token: req.headers.authorization, recorded });
      if (mode === "conflict") return problem(res, "IDEMPOTENCY_CONFLICT", 409);
      const old = commands.get(commandId);
      if (old !== undefined && old !== body) return problem(res, "IDEMPOTENCY_CONFLICT", 409);
      // A hung request need not have reached intake. A dropped response can follow a commit.
      // Only now the time of the program's request is over.
      if (mode === "timeout" && options.expire) options.expire(limits.requestMs, req.signal);
      if (old === undefined) commands.set(commandId, body);
    } else if (mode === "revoked" || !commands.has(commandId)) {
      return problem(res, "access_denied", 404);
    } else if (mode === "pending" && toldPending && options.expire) {
      options.expire(limits.dispositionMs, req.signal);
    }
    if (mode === "lost") return res.destroy();
    const disposition = mode === "pending" || mode === "revoked" ? "accepted" : mode === "declined" ? mode : "applied";
    toldPending = disposition === "accepted";
    return json(
      res,
      {
        instanceId: "instance-1",
        projectId,
        commandId,
        principalScopeId: "principal-1",
        operationName: "DiscardDraft",
        normalizedInputDigest: `sha256:${"ab".repeat(32)}`,
        originalSchemaId: SCHEMA,
        actor: { instanceId: "instance-1", actorId: "actor-1", kind: "human" },
        acceptedAt: "2026-12-22T10:00:00.000Z",
        disposition,
        causation: { variant: "request", requestId: "request-1", correlationId: "corr-1" },
        servingBuild: "build-1",
        ...(disposition === "declined" ? { decline: { code: "stale_revision", recovery: { variant: "none" } } } : {}),
        ...(disposition === "applied"
          ? {
              resultingRef: {
                projectId,
                kind: "draft",
                id: "draft-1",
                schemaId: SCHEMA,
                labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
                provenanceRef: "provenance-1",
              },
            }
          : {}),
      },
      req.method === "POST" ? 202 : 200,
    );
  });
  const run = (args: string[], entry: "cli" | "receipt", bearer = token, apiUrl?: string) => {
    toldPending = false;
    const env = { FACTORY_API_URL: apiUrl ?? baseUrl, FACTORY_TOKEN: bearer, FACTORY_STATE_DIR: stateDir };
    return entry === "cli"
      ? cli(env, args)
      : runRegistry(receiptRegistry(env, options.expire ? limits : undefined), args);
  };
  return {
    posted,
    run,
    paths,
    commands,
    stateDir,
    setChoices: (next: string[]) => {
      choices = next;
    },
    setOperations: (next: string[]) => {
      operations = next;
    },
    setVersions: (next: typeof VERSION) => {
      versions = next;
    },
    setMode: (next: string) => {
      mode = next;
    },
    renew: () => {
      token = RENEWED;
    },
    send: (id: string, revision = REVISION, flags = ["--json"], apiUrl?: string) =>
      run(["send", id, revision, ...flags], "receipt", token, apiUrl),
    lookup: (id: string, flags = ["--json"], bearer = token, apiUrl?: string) =>
      run(["command", id, ...flags], "cli", bearer, apiUrl),
  };
}

async function recordFiles(stateDir: string) {
  return (await readdir(stateDir, { recursive: true }))
    .filter((path) => path.endsWith(".json"))
    .map((path) => join(stateDir, path));
}

describe("receipts", () => {
  afterEach(closeCliFixtures);

  it("a lost step report can repeat the exact command without reading a newer step", async () => {
    const f = await fixture();
    f.setOperations(["HumanReport", "GetCommand", "GetHumanStepDetails"]);
    f.setMode("lost");
    const args = ["steps", "report", "step-1", "done", "--revision", "2"];
    const lost = await f.run(args, "cli");
    expect(lost.status, lost.stderr).toBe(3);
    const first = f.posted[0];
    if (!first) expect.unreachable();
    const { commandId, expectedRevision }: { commandId: string; expectedRevision: string } = JSON.parse(first.body);
    if (expectedRevision !== "2") expect.unreachable();
    const repeat = [...args, "--command-id", commandId];
    if (!lost.stdout.includes(`--project proj-1 ${repeat.join(" ")}`)) expect.unreachable(lost.stdout);
    await f.run(repeat, "cli");
    expect(f.posted.map((p) => p.body)).toStrictEqual([first.body, first.body]);
  });

  it("discovery selects one project, lists several, and checks the selected project's operations", async () => {
    const f = await fixture();
    f.setChoices(["proj-1", "proj-2"]);
    const ambiguous = await f.send("cmd-1");
    expect(ambiguous.status, ambiguous.stderr).toBe(1);
    expect(JSON.parse(ambiguous.stderr).projects).toStrictEqual(["proj-1", "proj-2"]);
    expect(f.paths).toStrictEqual(["/versions", "/v1/capabilities"]);
    if ((await f.send("cmd-1", REVISION, ["--project", "proj-3"])).status !== 1) expect.unreachable();
    f.setOperations(["GetCommand"]);
    if ((await f.send("cmd-1", REVISION, ["--project", "proj-2"])).status !== 1) expect.unreachable();
    if (f.posted.length !== 0) expect.unreachable();
    f.setOperations(["GetCommand", "DiscardDraft"]);
    if ((await f.send("cmd-1", REVISION, ["--project", "proj-2"])).status !== 0) expect.unreachable();
    expect(f.posted[0]?.path).toBe(`/v1/projects/proj-2${POST}`);
    if ((await f.lookup("cmd-1")).status !== 0) expect.unreachable();
    f.setChoices(["proj-1"]);
    if ((await f.send("cmd-2")).status !== 0) expect.unreachable();
    expect(f.posted[1]?.path).toBe(PROJECT + POST);
    f.setVersions({ ...VERSION, families: [{ family: "public", majors: [2], current: 2, deprecated: [] }] });
    if ((await f.send("cmd-3")).status !== 1) expect.unreachable();
    expect<unknown>(f.posted.length).toBe(2);
  });

  it("an API address that is no HTTP URL is refused unsent and unprinted", async () => {
    const f = await fixture();
    for (const address of ["127.0.0.1:8090", "localhost:8090", "not a url"]) {
      const runs = [
        await f.lookup("cmd-address", ["--json"], TOKEN, address),
        await f.send("cmd-address", REVISION, ["--json"], address),
      ];
      for (const run of runs) {
        expect(run.status, run.stderr).toBe(1);
        if (JSON.parse(run.stderr).code !== "client_unconfigured") expect.unreachable();
        if (`${run.stdout}${run.stderr}`.includes(address)) expect.unreachable();
      }
    }
    expect(f.paths).toStrictEqual([]);
  });

  it("a lost reply leaves a private record, recoverable by ID or by replaying the same input", async () => {
    const f = await fixture();
    f.setMode("lost");
    const first = await f.send("cmd-lost");
    expect(first.status, first.stderr).toBe(3);
    expect(JSON.parse(first.stdout)).toStrictEqual({ status: "unknown", commandId: "cmd-lost" });
    if (first.stderr !== "") expect.unreachable();
    if (f.posted[0]?.recorded !== true) expect.unreachable();
    const [file] = await recordFiles(f.stateDir);
    if (!file) expect.unreachable();
    if (((await lstat(file)).mode & 0o777) !== 0o600) expect.unreachable();
    const bytes = await readFile(file, "utf8");
    expect(bytes).not.toMatch(/test-token-canary|revision-canary|draft-1|item-1/);
    const record = JSON.parse(bytes);
    expect(record).toStrictEqual({
      commandId: "cmd-lost",
      operation: "DiscardDraft",
      project: "proj-1",
      digest: record.digest,
    });
    expect(record.digest).toMatch(/^sha256:[a-f0-9]{64}$/);

    f.setMode("applied");
    const found = await f.lookup("cmd-lost");
    expect(found.status, found.stderr).toBe(0);
    expect(JSON.parse(found.stdout)).toStrictEqual({
      status: "applied",
      commandId: "cmd-lost",
      project: "proj-1",
      result: { kind: "draft", id: "draft-1" },
    });
    if (f.posted.length !== 1) expect.unreachable();
    const changed = await f.send("cmd-lost", "other-revision");
    expect(changed.status, changed.stderr).toBe(1);
    if (JSON.parse(changed.stderr).code !== "IDEMPOTENCY_CONFLICT") expect.unreachable();
    if (f.posted.length !== 1) expect.unreachable();
    if ((await f.send("cmd-lost")).status !== 0) expect.unreachable();
    expect<unknown>(f.posted[0]).toStrictEqual(f.posted[1]);
    if (f.commands.size !== 1) expect.unreachable();
  });

  it("submission and disposition timeouts preserve the ID and use the same content on retry", async () => {
    const f = await fixture({ expire: manualDeadlines() });
    f.setMode("timeout");
    const uncertain = await f.send("cmd-timeout");
    expect(uncertain.status, uncertain.stderr).toBe(3);
    expect(JSON.parse(uncertain.stdout)).toStrictEqual({ status: "unknown", commandId: "cmd-timeout" });
    f.setMode("pending");
    const pending = await f.send("cmd-timeout", REVISION, []);
    expect(pending.status, pending.stderr).toBe(3);
    if (
      pending.stdout !==
      "Pending: cmd-timeout. The factory has the command and is not done with it yet. See what came of it with: node apps/cli/src/main.ts command cmd-timeout\n"
    )
      expect.unreachable();
    expect(f.posted[0]).toStrictEqual(f.posted[1]);
    if (!f.paths.includes(`${PROJECT}/commands/cmd-timeout`)) expect.unreachable();
    const lookup = (...flags: string[]) => f.run(["command", "cmd-timeout", ...flags], "receipt");
    f.paths.length = 0;
    const found = await lookup("--json");
    expect(found.status, found.stderr).toBe(3);
    expect(JSON.parse(found.stdout)).toStrictEqual({ status: "pending", commandId: "cmd-timeout" });
    // The stored receipt, and then what came of it.
    if (f.paths.filter((path) => path === `${PROJECT}/commands/cmd-timeout`).length !== 2) expect.unreachable();
    f.setMode("applied");
    if ((await lookup()).stdout !== "Applied: cmd-timeout (proj-1). Result: draft draft-1.\n") expect.unreachable();
  });

  it("lookup reports unknown and gives recovery instructions when no reply arrives", async () => {
    const f = await fixture();
    if ((await f.send("cmd-lost")).status !== 0) expect.unreachable();
    f.setMode("lost");
    const result = await f.lookup("cmd-lost", []);
    expect(result).toStrictEqual({
      status: 3,
      stdout: 'The outcome is unknown. Check with "node apps/cli/src/main.ts command cmd-lost".\n',
      stderr: "",
    });
  });

  it("a lookup without a local record reports unknown", async () => {
    const f = await fixture();
    expect(await f.lookup("cmd-missing")).toStrictEqual({
      status: 3,
      stdout: '{"status":"unknown","commandId":"cmd-missing"}\n',
      stderr: "",
    });
    expect(await f.lookup("cmd-missing", [])).toStrictEqual({
      status: 3,
      stdout:
        "No command with ID cmd-missing was sent from this computer to this API. Check the ID, FACTORY_API_URL and FACTORY_STATE_DIR.\n",
      stderr: "",
    });
    expect(f.paths).toStrictEqual([]);
  });

  it("a server-confirmed change is applied in text and JSON", async () => {
    const f = await fixture();
    const result = await f.send("cmd-applied", REVISION, []);
    expect(result.status, result.stderr).toBe(0);
    if (result.stdout !== "Applied: cmd-applied (proj-1). Result: draft draft-1.\n") expect.unreachable();
    const found = await f.lookup("cmd-applied");
    expect(found.status, found.stderr).toBe(0);
    if (JSON.parse(found.stdout).status !== "applied") expect.unreachable();
  });

  it("invalid SDK input is refused before storing an ID, which corrected input can reuse", async () => {
    const f = await fixture();
    const invalid = await f.send("cmd-invalid", "bad revision");
    expect({ status: invalid.status, posted: f.posted.length, records: await recordFiles(f.stateDir) }).toStrictEqual({
      status: 1,
      posted: 0,
      records: [],
    });
    if (JSON.parse(invalid.stderr).code !== "invalid_request") expect.unreachable();
    if ((await f.send("cmd-invalid")).status !== 0) expect.unreachable();
    if (f.posted[0]?.recorded !== true) expect.unreachable();
  });

  it("server conflicts and declined receipts use fixed text in both formats", async () => {
    const f = await fixture();
    f.setMode("conflict");
    const conflict = await f.send("cmd-conflict");
    expect(conflict.status, conflict.stderr).toBe(1);
    expect(JSON.parse(conflict.stderr)).toStrictEqual({
      status: "refused",
      commandId: "cmd-conflict",
      code: "IDEMPOTENCY_CONFLICT",
      message:
        "This command ID was already used for something else. Run the command again with a new --command-id, or without one.",
    });
    const plain = await f.send("cmd-conflict", REVISION, []);
    expect(plain.stderr).toMatch(
      /IDEMPOTENCY_CONFLICT.*This command ID was already used for something else\. Run the command again with a new --command-id/,
    );
    expect(plain.stderr).not.toMatch(/server-text-canary/);
    f.setMode("declined");
    const declined = await f.send("cmd-declined");
    expect(declined.status, declined.stderr).toBe(1);
    expect(JSON.parse(declined.stderr)).toStrictEqual({
      status: "declined",
      commandId: "cmd-declined",
      code: "stale_revision",
      message: "The target revision has changed.",
    });
    expect((await f.lookup("cmd-declined", [])).stderr).toMatch(/stale_revision.*The target revision has changed\./);
  });

  it("revoked access during polling is refused and recovery authenticates again after renewal", async () => {
    const f = await fixture();
    f.setMode("revoked");
    const refused = await f.send("cmd-revoked");
    expect(refused.status, refused.stderr).toBe(1);
    if (JSON.parse(refused.stderr).code !== "access_denied") expect.unreachable();
    if (JSON.parse(refused.stderr).commandId !== "cmd-revoked") expect.unreachable();
    f.setMode("applied");
    f.renew();
    if (JSON.parse((await f.lookup("cmd-revoked", ["--json"], TOKEN)).stderr).code !== "unauthenticated")
      expect.unreachable();
    if ((await f.lookup("cmd-revoked")).status !== 0) expect.unreachable();
    if (f.posted.length !== 1) expect.unreachable();
  });

  it("two processes cannot overwrite an ID's input or lose two independent records", async () => {
    const f = await fixture();
    const race = await Promise.all([f.send("cmd-race"), f.send("cmd-race", "other-revision")]);
    expect(race.map((r) => r.status).sort(), JSON.stringify(race)).toStrictEqual([0, 1]);
    if (JSON.parse(race.find((r) => r.status === 1)?.stderr ?? "").code !== "IDEMPOTENCY_CONFLICT")
      expect.unreachable();
    if (f.posted.length !== 1) expect.unreachable();
    const independent = await Promise.all([f.send("cmd-one"), f.send("cmd-One")]);
    expect(
      independent.map((r) => r.status),
      JSON.stringify(independent),
    ).toStrictEqual([0, 0]);
    const replay = await Promise.all([f.send("cmd-replay"), f.send("cmd-replay")]);
    expect(
      replay.map((r) => r.status),
      JSON.stringify(replay),
    ).toStrictEqual([0, 0]);
    expect(f.posted[3]).toStrictEqual(f.posted[4]);
    if (f.commands.size !== 4) expect.unreachable();
    for (const id of ["cmd-race", "cmd-one", "cmd-One", "cmd-replay"])
      if ((await f.lookup(id)).status !== 0) expect.unreachable();
  });

  it("two factories that share a state folder keep their command records apart", async () => {
    const first = await fixture();
    const second = await fixture({ stateDir: first.stateDir });
    const id = "cmd-shared";
    const otherRevision = "other-revision";
    const sentFirst = await first.send(id);
    expect(sentFirst.status, sentFirst.stderr).toBe(0);
    expect(await second.lookup(id)).toStrictEqual({
      status: 3,
      stdout: `{"status":"unknown","commandId":"${id}"}\n`,
      stderr: "",
    });
    expect(second.paths).toStrictEqual([]);
    const sentSecond = await second.send(id, otherRevision);
    expect(sentSecond.status, sentSecond.stderr).toBe(0);

    const factories = [
      { own: first, other: second, changed: otherRevision },
      { own: second, other: first, changed: REVISION },
    ];
    for (const { own, other, changed } of factories) {
      const ownSeen = own.paths.length;
      const otherSeen = other.paths.length;
      const found = await own.lookup(id);
      expect(found.status, found.stderr).toBe(0);
      if (JSON.parse(found.stdout).status !== "applied") expect.unreachable();
      if (!own.paths.slice(ownSeen).includes(`${PROJECT}/commands/${id}`)) expect.unreachable();
      if (other.paths.length !== otherSeen) expect.unreachable();

      const refused = await own.send(id, changed);
      expect(refused.status, refused.stderr).toBe(1);
      if (JSON.parse(refused.stderr).code !== "IDEMPOTENCY_CONFLICT") expect.unreachable();
    }
    expect([first, second].map((f) => f.posted.map((p) => JSON.parse(p.body).expectedRevision))).toStrictEqual([
      [REVISION],
      [otherRevision],
    ]);
  });

  it("a damaged or unreadable record fails closed before dispatch or receipt lookup", async () => {
    const f = await fixture();
    if ((await f.send("cmd-bad")).status !== 0) expect.unreachable();
    const [file] = await recordFiles(f.stateDir);
    if (!file) expect.unreachable();
    for (const mode of ["unreadable", "damaged"]) {
      if (mode === "unreadable") await chmod(file, 0o000);
      else {
        await chmod(file, 0o600);
        await writeFile(file, "{");
      }
      for (const run of [await f.send("cmd-bad"), await f.lookup("cmd-bad")]) {
        expect(run.status, run.stderr).toBe(1);
        if (JSON.parse(run.stderr).code !== "receipt_store_unavailable") expect.unreachable();
      }
      if (f.posted.length !== 1) expect.unreachable();
      if (f.paths.includes(`${PROJECT}/commands/cmd-bad`)) expect.unreachable();
    }
  });
});
