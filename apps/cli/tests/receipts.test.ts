import assert from "node:assert/strict";
import { type ChildProcess, execFile } from "node:child_process";
import { once } from "node:events";
import { chmod, lstat, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { compiled } from "./terminal-fixture.ts";

const APP = join(import.meta.dirname, "..");
const SCHEMA = "urn:factory:human-desk:DiscardDraft:1";
const VERSION = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const PROJECT = "/v1/projects/proj-1";
const POST = "/work/item-1/drafts/draft-1/discard";
const CANARY = "server-text-canary";
const REVISION = "revision-canary";
const TOKEN = "test-token-canary";
const RENEWED = "renewed-token-canary";

function json(res: ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, { "content-type": "application/json", Deprecation: CANARY }).end(JSON.stringify(body));
}

function problem(res: ServerResponse, code: string, status: number) {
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

async function fixture(t: TestContext, options: { stateDir?: string } = {}) {
  const stateDir = options.stateDir ?? (await mkdtemp(join(tmpdir(), "factory-cli-")));
  // A shared folder belongs to the fixture that made it.
  if (options.stateDir === undefined) t.after(() => rm(stateDir, { recursive: true, force: true }));
  const posted: { path: string; body: string; token: string | undefined; recorded: boolean }[] = [];
  const paths: string[] = [];
  const commands = new Map<string, string>();
  let choices = ["proj-1"];
  let operations = ["DiscardDraft", "GetCommand"];
  let versions = VERSION;
  let mode = "applied";
  let token = TOKEN;
  let program: ChildProcess | undefined;
  /** The running program knows that its command isn't done yet. */
  let toldPending = false;
  const server = createServer(async (req, res) => {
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
      if (mode === "timeout") return void program?.stdin?.write("request");
      if (old === undefined) commands.set(commandId, body);
    } else if (mode === "revoked" || !commands.has(commandId)) {
      return problem(res, "access_denied", 404);
    } else if (mode === "pending" && toldPending) {
      return void program?.stdin?.write("disposition");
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
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const run = (args: string[], executable: string, bearer = token, apiUrl?: string) =>
    new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
      toldPending = false;
      program = execFile(
        process.execPath,
        [executable, ...args],
        {
          cwd: APP,
          timeout: 10_000,
          env: {
            ...compiled,
            FACTORY_API_URL: apiUrl ?? `http://127.0.0.1:${address.port}`,
            FACTORY_TOKEN: bearer,
            FACTORY_STATE_DIR: stateDir,
          },
        },
        (error, stdout, stderr) => resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
      );
    });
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
      run(["send", id, revision, ...flags], "tests/receipt-harness.ts", token, apiUrl),
    lookup: (id: string, flags = ["--json"], bearer = token, apiUrl?: string) =>
      run(["command", id, ...flags], "src/main.ts", bearer, apiUrl),
  };
}

test("a lost step report can repeat the exact command without reading a newer step", async (t) => {
  const f = await fixture(t);
  f.setOperations(["HumanReport", "GetCommand", "GetHumanStepDetails"]);
  f.setMode("lost");
  const args = ["steps", "report", "step-1", "done", "--revision", "2"];
  const lost = await f.run(args, "src/main.ts");
  assert.equal(lost.status, 3, lost.stderr);
  const first = f.posted[0];
  assert.ok(first);
  const { commandId, expectedRevision }: { commandId: string; expectedRevision: string } = JSON.parse(first.body);
  assert.equal(expectedRevision, "2");
  const repeat = [...args, "--command-id", commandId];
  assert.ok(lost.stdout.includes(`--project proj-1 ${repeat.join(" ")}`), lost.stdout);
  await f.run(repeat, "src/main.ts");
  assert.deepEqual(
    f.posted.map((p) => p.body),
    [first.body, first.body],
  );
});

test("discovery selects one project, lists several, and checks the selected project's operations", async (t) => {
  const f = await fixture(t);
  f.setChoices(["proj-1", "proj-2"]);
  const ambiguous = await f.send("cmd-1");
  assert.equal(ambiguous.status, 1, ambiguous.stderr);
  assert.deepEqual(JSON.parse(ambiguous.stderr).projects, ["proj-1", "proj-2"]);
  assert.deepEqual(f.paths, ["/versions", "/v1/capabilities"]);
  assert.equal((await f.send("cmd-1", REVISION, ["--project", "proj-3"])).status, 1);
  f.setOperations(["GetCommand"]);
  assert.equal((await f.send("cmd-1", REVISION, ["--project", "proj-2"])).status, 1);
  assert.equal(f.posted.length, 0);
  f.setOperations(["GetCommand", "DiscardDraft"]);
  assert.equal((await f.send("cmd-1", REVISION, ["--project", "proj-2"])).status, 0);
  assert.equal(f.posted[0]?.path, `/v1/projects/proj-2${POST}`);
  assert.equal((await f.lookup("cmd-1")).status, 0);
  f.setChoices(["proj-1"]);
  assert.equal((await f.send("cmd-2")).status, 0);
  assert.equal(f.posted[1]?.path, PROJECT + POST);
  f.setVersions({ ...VERSION, families: [{ family: "public", majors: [2], current: 2, deprecated: [] }] });
  assert.equal((await f.send("cmd-3")).status, 1);
  assert.equal(f.posted.length, 2);
});

test("an API address that is no HTTP URL is refused unsent and unprinted", async (t) => {
  const f = await fixture(t);
  for (const address of ["127.0.0.1:8090", "localhost:8090", "not a url"]) {
    const runs = [
      await f.lookup("cmd-address", ["--json"], TOKEN, address),
      await f.send("cmd-address", REVISION, ["--json"], address),
    ];
    for (const run of runs) {
      assert.equal(run.status, 1, run.stderr);
      assert.equal(JSON.parse(run.stderr).code, "client_unconfigured");
      assert.ok(!`${run.stdout}${run.stderr}`.includes(address));
    }
  }
  assert.deepEqual(f.paths, []);
});

test("a lost reply leaves a private record, recoverable by ID or by replaying the same input", async (t) => {
  const f = await fixture(t);
  f.setMode("lost");
  const first = await f.send("cmd-lost");
  assert.equal(first.status, 3, first.stderr);
  assert.deepEqual(JSON.parse(first.stdout), { status: "unknown", commandId: "cmd-lost" });
  assert.equal(first.stderr, "");
  assert.equal(f.posted[0]?.recorded, true);
  const [file] = await recordFiles(f.stateDir);
  assert.ok(file);
  assert.equal((await lstat(file)).mode & 0o777, 0o600);
  const bytes = await readFile(file, "utf8");
  assert.doesNotMatch(bytes, /test-token-canary|revision-canary|draft-1|item-1/);
  const record = JSON.parse(bytes);
  assert.deepEqual(record, {
    commandId: "cmd-lost",
    operation: "DiscardDraft",
    project: "proj-1",
    digest: record.digest,
  });
  assert.match(record.digest, /^sha256:[a-f0-9]{64}$/);

  f.setMode("applied");
  const found = await f.lookup("cmd-lost");
  assert.equal(found.status, 0, found.stderr);
  assert.deepEqual(JSON.parse(found.stdout), {
    status: "applied",
    commandId: "cmd-lost",
    project: "proj-1",
    result: { kind: "draft", id: "draft-1" },
  });
  assert.equal(f.posted.length, 1);
  const changed = await f.send("cmd-lost", "other-revision");
  assert.equal(changed.status, 1, changed.stderr);
  assert.equal(JSON.parse(changed.stderr).code, "IDEMPOTENCY_CONFLICT");
  assert.equal(f.posted.length, 1);
  assert.equal((await f.send("cmd-lost")).status, 0);
  assert.deepEqual(f.posted[0], f.posted[1]);
  assert.equal(f.commands.size, 1);
});

test("submission and disposition timeouts preserve the ID and use the same content on retry", async (t) => {
  const f = await fixture(t);
  f.setMode("timeout");
  const uncertain = await f.send("cmd-timeout");
  assert.equal(uncertain.status, 3, uncertain.stderr);
  assert.deepEqual(JSON.parse(uncertain.stdout), { status: "unknown", commandId: "cmd-timeout" });
  f.setMode("pending");
  const pending = await f.send("cmd-timeout", REVISION, []);
  assert.equal(pending.status, 3, pending.stderr);
  assert.equal(
    pending.stdout,
    "Pending: cmd-timeout. The factory has the command and is not done with it yet. See what came of it with: node apps/cli/src/main.ts command cmd-timeout\n",
  );
  assert.deepEqual(f.posted[0], f.posted[1]);
  assert.ok(f.paths.includes(`${PROJECT}/commands/cmd-timeout`));
  const lookup = (...flags: string[]) => f.run(["command", "cmd-timeout", ...flags], "tests/receipt-harness.ts");
  f.paths.length = 0;
  const found = await lookup("--json");
  assert.equal(found.status, 3, found.stderr);
  assert.deepEqual(JSON.parse(found.stdout), { status: "pending", commandId: "cmd-timeout" });
  // The stored receipt, and then what came of it.
  assert.equal(f.paths.filter((path) => path === `${PROJECT}/commands/cmd-timeout`).length, 2);
  f.setMode("applied");
  assert.equal((await lookup()).stdout, "Applied: cmd-timeout (proj-1). Result: draft draft-1.\n");
});

test("lookup reports unknown and gives recovery instructions when no reply arrives", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("cmd-lost")).status, 0);
  f.setMode("lost");
  const result = await f.lookup("cmd-lost", []);
  assert.deepEqual(result, {
    status: 3,
    stdout: 'The outcome is unknown. Check with "node apps/cli/src/main.ts command cmd-lost".\n',
    stderr: "",
  });
});

test("a lookup without a local record reports unknown", async (t) => {
  const f = await fixture(t);
  assert.deepEqual(await f.lookup("cmd-missing"), {
    status: 3,
    stdout: '{"status":"unknown","commandId":"cmd-missing"}\n',
    stderr: "",
  });
  assert.deepEqual(await f.lookup("cmd-missing", []), {
    status: 3,
    stdout:
      "No command with ID cmd-missing was sent from this computer to this API. Check the ID, FACTORY_API_URL and FACTORY_STATE_DIR.\n",
    stderr: "",
  });
  assert.deepEqual(f.paths, []);
});

test("a server-confirmed change is applied in text and JSON", async (t) => {
  const f = await fixture(t);
  const result = await f.send("cmd-applied", REVISION, []);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "Applied: cmd-applied (proj-1). Result: draft draft-1.\n");
  const found = await f.lookup("cmd-applied");
  assert.equal(found.status, 0, found.stderr);
  assert.equal(JSON.parse(found.stdout).status, "applied");
});

test("invalid SDK input is refused before storing an ID, which corrected input can reuse", async (t) => {
  const f = await fixture(t);
  const invalid = await f.send("cmd-invalid", "bad revision");
  assert.deepEqual(
    { status: invalid.status, posted: f.posted.length, records: await recordFiles(f.stateDir) },
    { status: 1, posted: 0, records: [] },
  );
  assert.equal(JSON.parse(invalid.stderr).code, "invalid_request");
  assert.equal((await f.send("cmd-invalid")).status, 0);
  assert.equal(f.posted[0]?.recorded, true);
});

test("server conflicts and declined receipts use fixed text in both formats", async (t) => {
  const f = await fixture(t);
  f.setMode("conflict");
  const conflict = await f.send("cmd-conflict");
  assert.equal(conflict.status, 1, conflict.stderr);
  assert.deepEqual(JSON.parse(conflict.stderr), {
    status: "refused",
    commandId: "cmd-conflict",
    code: "IDEMPOTENCY_CONFLICT",
    message:
      "This command ID was already used for something else. Run the command again with a new --command-id, or without one.",
  });
  const plain = await f.send("cmd-conflict", REVISION, []);
  assert.match(
    plain.stderr,
    /IDEMPOTENCY_CONFLICT.*This command ID was already used for something else\. Run the command again with a new --command-id/,
  );
  assert.doesNotMatch(plain.stderr, /server-text-canary/);
  f.setMode("declined");
  const declined = await f.send("cmd-declined");
  assert.equal(declined.status, 1, declined.stderr);
  assert.deepEqual(JSON.parse(declined.stderr), {
    status: "declined",
    commandId: "cmd-declined",
    code: "stale_revision",
    message: "The target revision has changed.",
  });
  assert.match((await f.lookup("cmd-declined", [])).stderr, /stale_revision.*The target revision has changed\./);
});

test("revoked access during polling is refused and recovery authenticates again after renewal", async (t) => {
  const f = await fixture(t);
  f.setMode("revoked");
  const refused = await f.send("cmd-revoked");
  assert.equal(refused.status, 1, refused.stderr);
  assert.equal(JSON.parse(refused.stderr).code, "access_denied");
  assert.equal(JSON.parse(refused.stderr).commandId, "cmd-revoked");
  f.setMode("applied");
  f.renew();
  assert.equal(JSON.parse((await f.lookup("cmd-revoked", ["--json"], TOKEN)).stderr).code, "unauthenticated");
  assert.equal((await f.lookup("cmd-revoked")).status, 0);
  assert.equal(f.posted.length, 1);
});

test("two processes cannot overwrite an ID's input or lose two independent records", async (t) => {
  const f = await fixture(t);
  const race = await Promise.all([f.send("cmd-race"), f.send("cmd-race", "other-revision")]);
  assert.deepEqual(race.map((r) => r.status).sort(), [0, 1], JSON.stringify(race));
  assert.equal(JSON.parse(race.find((r) => r.status === 1)?.stderr ?? "").code, "IDEMPOTENCY_CONFLICT");
  assert.equal(f.posted.length, 1);
  const independent = await Promise.all([f.send("cmd-one"), f.send("cmd-One")]);
  assert.deepEqual(
    independent.map((r) => r.status),
    [0, 0],
    JSON.stringify(independent),
  );
  const replay = await Promise.all([f.send("cmd-replay"), f.send("cmd-replay")]);
  assert.deepEqual(
    replay.map((r) => r.status),
    [0, 0],
    JSON.stringify(replay),
  );
  assert.deepEqual(f.posted[3], f.posted[4]);
  assert.equal(f.commands.size, 4);
  for (const id of ["cmd-race", "cmd-one", "cmd-One", "cmd-replay"]) assert.equal((await f.lookup(id)).status, 0);
});

test("two factories that share a state folder keep their command records apart", async (t) => {
  const first = await fixture(t);
  const second = await fixture(t, { stateDir: first.stateDir });
  const id = "cmd-shared";
  const otherRevision = "other-revision";
  const sentFirst = await first.send(id);
  assert.equal(sentFirst.status, 0, sentFirst.stderr);
  assert.deepEqual(await second.lookup(id), {
    status: 3,
    stdout: `{"status":"unknown","commandId":"${id}"}\n`,
    stderr: "",
  });
  assert.deepEqual(second.paths, []);
  const sentSecond = await second.send(id, otherRevision);
  assert.equal(sentSecond.status, 0, sentSecond.stderr);

  const factories = [
    { own: first, other: second, changed: otherRevision },
    { own: second, other: first, changed: REVISION },
  ];
  for (const { own, other, changed } of factories) {
    const ownSeen = own.paths.length;
    const otherSeen = other.paths.length;
    const found = await own.lookup(id);
    assert.equal(found.status, 0, found.stderr);
    assert.equal(JSON.parse(found.stdout).status, "applied");
    assert.ok(own.paths.slice(ownSeen).includes(`${PROJECT}/commands/${id}`));
    assert.equal(other.paths.length, otherSeen);

    const refused = await own.send(id, changed);
    assert.equal(refused.status, 1, refused.stderr);
    assert.equal(JSON.parse(refused.stderr).code, "IDEMPOTENCY_CONFLICT");
  }
  assert.deepEqual(
    [first, second].map((f) => f.posted.map((p) => JSON.parse(p.body).expectedRevision)),
    [[REVISION], [otherRevision]],
  );
});

async function recordFiles(stateDir: string) {
  return (await readdir(stateDir, { recursive: true }))
    .filter((path) => path.endsWith(".json"))
    .map((path) => join(stateDir, path));
}

test("a damaged or unreadable record fails closed before dispatch or receipt lookup", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.send("cmd-bad")).status, 0);
  const [file] = await recordFiles(f.stateDir);
  assert.ok(file);
  for (const mode of ["unreadable", "damaged"]) {
    if (mode === "unreadable") await chmod(file, 0o000);
    else {
      await chmod(file, 0o600);
      await writeFile(file, "{");
    }
    for (const run of [await f.send("cmd-bad"), await f.lookup("cmd-bad")]) {
      assert.equal(run.status, 1, run.stderr);
      assert.equal(JSON.parse(run.stderr).code, "receipt_store_unavailable");
    }
    assert.equal(f.posted.length, 1);
    assert.ok(!f.paths.includes(`${PROJECT}/commands/cmd-bad`));
  }
});
