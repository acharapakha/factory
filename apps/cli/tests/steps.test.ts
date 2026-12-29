import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { json } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { factoryEnvironment } from "./terminal-fixture.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const PROJECT = "proj-1" as View["projectId"];
const STEP = "hs-1";
const VERSION = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const DIGEST = `sha256:${"a".repeat(64)}` as const;
const CREATED_AT = "2026-12-22T10:00:00.000Z";
const OBSERVED_AT = "2026-12-22T10:01:00.000Z";
const NEXT_CHECK_AT = "2026-12-22T10:06:00.000Z";
const SHOW_CMD = `node apps/cli/src/main.ts --project ${PROJECT} steps show ${STEP}`;
const CANCEL = "Request cancellation: node apps/cli/src/main.ts --project proj-1 cancel item-1";
const PROJECT_PATH = `/v1/projects/${PROJECT}`;
const STEP_PATH = `${PROJECT_PATH}/human-steps/${STEP}`;
const SCHEMA = "urn:factory:human-desk:HumanReportRequest:1";

type Client = ReturnType<typeof createClient>;
type Step = Awaited<ReturnType<Client["getHumanStepDetails"]>>;
type View = Step["view"];
type Check = NonNullable<View["lastObservation"]>;
type Report = Parameters<Client["humanReport"]>[1];

const GUIDE: NonNullable<View["instructions"]> = {
  goal: "Restore read access to acme/app for octocat.",
  whyHuman: "Only you can complete the browser login.",
  removal: "Keep the configured account signed in with read access.",
  environment: { kind: "both", workingDirectory: "Open Terminal in any directory." },
  actions: [
    { variant: "command", text: "gh auth login --hostname github.com --web" },
    { variant: "visit", url: "https://github.com/acme/app", what: "Check repository access at" },
  ],
  success: ["Expect octocat and true."],
  failureModes: [{ symptom: "404", meaning: "Repository not found.", next: "Check invitations." }],
  reportBack: "No reply is needed. I will check access again automatically.",
  missing: [],
  agentReason: "Opening a pull request failed because GitHub read access was denied.",
};

const waiter = { assignmentId: "asgn-1", itemId: "item-1" } as View["waiters"]["items"][number];
const base: View = {
  stepId: STEP,
  projectId: PROJECT,
  state: "with_human",
  recipe: { variant: "connector_setup", bindingRef: "github_read" },
  assignee: { kind: "human", actorId: "owner-1", instanceId: "inst-1" },
  instructions: GUIDE,
  reports: { items: [] },
  waiters: { items: [waiter] },
  createdAt: CREATED_AT,
};
const receivedAt = "2026-12-22T10:05:00.000Z";
const pending = { reportId: "rep-1", outcome: "done", text: "done", disposition: "pending", receivedAt } as const;
const accepted = { ...pending, disposition: "accepted" } as const;
const evidence = { stepId: STEP, evidenceRef: "ev-1", observedAt: OBSERVED_AT };
const missing: Check = { ...evidence, variant: "not_found" };
const unavailable: Check = { stepId: STEP, variant: "unavailable", cause: "timeout", observedAt: OBSERVED_AT };
const met: Check = { ...evidence, variant: "met", observedAt: NEXT_CHECK_AT };
const ended = (endedAs: "done" | "cancelled") => ({ items: [{ ...waiter, endedAs }] });
const done: View = { ...base, state: "done", lastObservation: met, waiters: ended("done") };
const cancelled: View = { ...base, state: "cancelled", closedReason: "owner_cancelled", waiters: ended("cancelled") };

function unmet(code: Extract<Check, { variant: "unmet" }>["diagnosis"][number]["code"]): Check {
  return { ...evidence, variant: "unmet", digest: DIGEST, diagnosis: [{ code }] };
}

function sendJson(res: ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

function sendProblem(res: ServerResponse, code: string, status: number) {
  const type = `urn:factory:problem:${code}`;
  const problem = { type, title: code, status, code, retryable: false, correlationId: "corr-1" };
  res.writeHead(status, { "content-type": "application/problem+json" }).end(JSON.stringify(problem));
}

async function fixture(t: TestContext, view: View = base, canReport = true) {
  const details: Step = { revision: "7", view };
  const { stepId, projectId, state, recipe, createdAt } = view;
  const list: Awaited<ReturnType<Client["listHumanSteps"]>> = {
    projectId,
    items: [{ stepId, projectId, state, recipe, createdAt, goal: GUIDE.goal, waitingCount: 1 }],
  };
  const operations = ["ListHumanSteps", "GetHumanStep", "GetHumanStepDetails", "GetWorkStatus", "GetCommand"];
  if (canReport) operations.push("HumanReport");
  const posted: Report[] = [];
  const server = createServer(async (req, res) => {
    const path = req.url;
    if (path === "/versions") return sendJson(res, VERSION);
    if (path === "/v1/capabilities")
      return sendJson(res, { versions: VERSION, authorizedChoices: [PROJECT], operations: [] });
    if (path === `${PROJECT_PATH}/capabilities`)
      return sendJson(res, { versions: VERSION, projectId, name: "demo", operations, channels: [] });
    if (path === `${PROJECT_PATH}/work/item-1`)
      return sendJson(res, {
        projectId,
        itemId: waiter.itemId,
        revision: "3",
        status: "received",
        tasks: { variant: "unknown" },
        openSteers: { variant: "unknown" },
        spend: { variant: "unknown" },
      } satisfies Awaited<ReturnType<Client["getWorkStatus"]>>);
    if (path === `${PROJECT_PATH}/human-steps` || path === `${PROJECT_PATH}/human-steps?itemId=item-1`)
      return sendJson(res, list);
    if (path === `${STEP_PATH}/details`) return sendJson(res, details);
    if (path === `${STEP_PATH}?cursor=42`) {
      const earlier = { ...pending, outcome: "failed", text: "failed", disposition: "report_while_checking" } as const;
      return sendJson(res, { ...base, reports: { items: [earlier], nextCursor: "10" } });
    }
    if (path === `${STEP_PATH}?cursor=10`) return sendJson(res, base);
    if (req.method === "POST" && path === `${STEP_PATH}/reports`) {
      const body = (await json(req)) as Report;
      posted.push(body);
      if (body.expectedRevision !== details.revision) return sendProblem(res, "stale_revision", 409);
      const receipt = {
        instanceId: "inst-1",
        projectId: PROJECT,
        commandId: body.commandId,
        principalScopeId: "owner-1",
        operationName: "HumanReport",
        normalizedInputDigest: DIGEST,
        originalSchemaId: SCHEMA,
        actor: view.assignee,
        acceptedAt: CREATED_AT,
        disposition: "applied",
        causation: { variant: "request", requestId: "req-1", correlationId: "corr-1" },
        servingBuild: "build-1",
        resultingRef: {
          projectId: PROJECT,
          kind: "human_report",
          id: "rep-new",
          schemaId: "urn:factory:human-desk:HumanReportRef:1",
          labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
          provenanceRef: "rep-new",
        },
      };
      return sendJson(res, receipt, 202);
    }
    return sendProblem(res, "access_denied", 404);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const host = server.address();
  assert.ok(host && typeof host === "object");
  const env = await factoryEnvironment(t, `http://127.0.0.1:${host.port}`);
  const run = (args: string[], status = 0) =>
    new Promise<string>((resolve, reject) => {
      execFile(process.execPath, [MAIN, ...args], { env, timeout: 10_000 }, (error, stdout, stderr) => {
        if ((error?.code ?? 0) !== status || (status ? stdout : stderr))
          return reject(error ?? new Error(stdout + stderr));
        resolve(status ? stderr : stdout);
      });
    });
  const show = (...args: string[]) => run(["steps", "show", STEP, ...args]);
  return { run, show, list, details, posted };
}

// Why: the owner needs a command that opens the listed step, and an explicit answer when none is open.
test("list names the open step or says there is none", async (t) => {
  const { run, list } = await fixture(t);
  assert.equal(await run(["steps", "list"]), `${GUIDE.goal}\n${SHOW_CMD}\n`);
  list.items = [];
  assert.equal(await run(["steps", "list"]), "No open steps.\n");
});

const reported = { ...base, lastObservation: missing, reports: { items: [pending] }, nextCheckAt: NEXT_CHECK_AT };
const waiting = `Report recorded for step hs-1. The next check will show whether the account has read access.
Last check: The repository is missing or inaccessible.
Next check: ${NEXT_CHECK_AT}
Report at ${pending.receivedAt}: done (pending).`;

// Why: storing a report and judging it both leave the previous check visible until a new observation arrives.
test("show waits for the next check after a pending or accepted report", async (t) => {
  const { show, details } = await fixture(t, reported);
  assert.equal(await show(), `${waiting}\n${CANCEL}\n`);
  details.view = { ...reported, reports: { items: [accepted] } };
  assert.equal(await show(), `${waiting.replace("(pending)", "(accepted)")}\n${CANCEL}\n`);
});

// Why: status also directs the owner to act on a waiting ticket.
test("status acknowledges a pending report without asking again", async (t) => {
  const { run } = await fixture(t, reported);
  const text = await run(["status", "item-1"]);
  assert.ok(text.includes(`Next: ${waiting}\n`), text);
  assert.doesNotMatch(text, /gh auth login|steps report|You can report/);
});

// Why: once a later check fails the owner needs the full guide and a command for the current revision again.
test("show restores the guide after a later check", async (t) => {
  const { show, details } = await fixture(t, {
    ...base,
    lastObservation: { ...missing, observedAt: NEXT_CHECK_AT },
    reports: { items: [accepted], nextCursor: "5" },
    nextCheckAt: "2026-12-22T10:11:00.000Z",
  });
  details.latestNotice = { notice: "instructions", sentAt: "2026-12-22T10:02:00.000Z" };
  assert.equal(
    await show(),
    `${GUIDE.goal}
${GUIDE.agentReason}
${GUIDE.whyHuman}
Step hs-1
Last notice: instructions at 2026-12-22T10:02:00.000Z
Last check: The repository is missing or inaccessible.
Next check: 2026-12-22T10:11:00.000Z
Open Terminal in any directory.
gh auth login --hostname github.com --web
Check repository access at https://github.com/acme/app
Expect octocat and true.
404: Repository not found. Check invitations.
No reply is needed. I will check access again automatically.
You can report done, failed or unsure. Only a check can confirm access.
node apps/cli/src/main.ts --project proj-1 steps report hs-1 done --revision 7
Report at ${pending.receivedAt}: done (accepted).
${SHOW_CMD} --after 5
${CANCEL}
`,
  );
  details.view.reports = { items: [pending] };
  assert.match(await show(), /gh auth login[\s\S]*steps report/);
});

// Why: the guide still helps a reader who cannot submit a report.
test("show omits the report prompt for a reader and skips an absent working directory", async (t) => {
  const { show } = await fixture(t, { ...base, instructions: { ...GUIDE, environment: { kind: "both" } } }, false);
  const text = await show();
  assert.match(text, /gh auth login/);
  assert.doesNotMatch(text, /Open Terminal|undefined|steps report|You can report/);
});

// Why: verification can be asleep until a scheduled retry.
test("show distinguishes the last result from the next verification", async (t) => {
  const { show, details } = await fixture(t, {
    ...reported,
    state: "verifying",
    reports: { items: [accepted] },
    lastObservation: { ...unavailable, observedAt: "2026-12-22T10:05:10.000Z" },
  });
  details.latestNotice = { notice: "instructions", sentAt: "2026-12-22T10:02:00.000Z" };
  assert.equal(
    await show(),
    `Waiting for read access to the code host to be confirmed for step hs-1.
Last notice: instructions at 2026-12-22T10:02:00.000Z
Last check: The code host could not be checked. Current access is unknown.
Next check: ${NEXT_CHECK_AT}
Report at ${pending.receivedAt}: done (accepted).
${CANCEL}
`,
  );
});

// Why: no report is needed before handover or after confirmation, and closed steps cannot be cancelled.
test("show offers only actions still available at each transition", async (t) => {
  const { show, details } = await fixture(t, { ...base, state: "preparing" });
  assert.equal(await show(), `Checking access to the code host for step hs-1.\n${CANCEL}\n`);
  details.view = { ...base, lastObservation: met };
  assert.equal(await show(), `Step hs-1\nLast check: Read access confirmed.\n${CANCEL}\n`);
  const lateAt = "2026-12-22T10:08:00.000Z";
  const late = { ...pending, reportId: "rep-2", disposition: "late_report", receivedAt: lateAt } as const;
  details.view = { ...done, reports: { items: [late, accepted] } };
  assert.equal(
    await show(),
    `Step hs-1 is done. Read access confirmed.
Report at ${late.receivedAt}: done (late_report).
Report at ${pending.receivedAt}: done (accepted).
`,
  );
  details.view = cancelled;
  assert.equal(await show(), "Step hs-1 was cancelled.\n");
});

// Why: a missing repository, an unusable login and a failed check call for different responses.
test("show explains each check result", async (t) => {
  const { show, details } = await fixture(t);
  assert.ok((await show()).split("\n").includes("Checking access to the code host."));
  for (const [lastObservation, sentence] of [
    [unavailable, "The code host could not be checked. Current access is unknown."],
    [missing, "The repository is missing or inaccessible."],
    [unmet("repository_not_accessible"), "The repository is missing or inaccessible."],
    [unmet("missing_permission"), "The account lacks read access."],
    [unmet("oauth_token_rejected"), "The configured code host login could not be used."],
  ] as const) {
    details.view = { ...base, lastObservation };
    const lines = (await show()).split("\n");
    assert.equal(
      lines.find((line) => line.startsWith("Last check:")),
      `Last check: ${sentence}`,
    );
  }
});

// Why: following an older page must not repeat the latest reports or the guide.
test("show sends the cursor and prints only older reports", async (t) => {
  const { show } = await fixture(t);
  assert.equal(
    await show("--after", "42"),
    `Report at ${pending.receivedAt}: failed (report_while_checking).\n${SHOW_CMD} --after 10\n`,
  );
  assert.equal(await show("--after", "10"), "No older reports.\n");
});

// Why: the report must carry the owner's answer and the revision they saw, even when it is stale.
test("report sends the outcome and revision and offers a fresh read on refusal", async (t) => {
  const { run, posted, details } = await fixture(t);
  async function report(commandId: string, outcome: Report["payload"]["outcome"], revision?: string) {
    const args = ["steps", "report", STEP, outcome, "--command-id", commandId];
    if (revision) args.push("--revision", revision);
    const expectedRevision = revision ?? details.revision;
    const text = await run(args, expectedRevision === details.revision ? 0 : 1);
    const payload = { commandId, outcome };
    assert.deepEqual(posted.splice(0), [{ commandId, schemaId: SCHEMA, expectedRevision, payload }]);
    return text;
  }
  assert.equal(
    await report("cmd-open", "done"),
    `Applied: cmd-open (proj-1). Report recorded. See the latest check with ${SHOW_CMD}\n`,
  );
  for (const [view, outcome] of [
    [done, "done"],
    [cancelled, "failed"],
  ] as const) {
    details.view = view;
    const command = `cmd-${view.state}`;
    const expected = `Applied: ${command} (proj-1). Report recorded. The step was already ${view.state}.\n`;
    assert.equal(await report(command, outcome), expected);
  }
  assert.equal(
    await report("cmd-stale", "unsure", "1"),
    `factory: refused: stale_revision. The target revision has changed. Read the step again with ${SHOW_CMD} Command cmd-stale.\n`,
  );
});
