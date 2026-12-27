import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { factoryEnvironment } from "./terminal-fixture.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const PROJECT = "proj-1";
const STEP = "hs-1";
const VERSION = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const DIGEST = `sha256:${"a".repeat(64)}`;
const CREATED_AT = "2026-12-22T10:00:00.000Z";
const OBSERVED_AT = "2026-12-22T10:01:00.000Z";
const NEXT_CHECK_AT = "2026-12-22T10:06:00.000Z";
const SHOW_CMD = `node apps/cli/src/main.ts --project ${PROJECT} steps show ${STEP}`;
const REPORT_CMD = `node apps/cli/src/main.ts --project ${PROJECT} steps report ${STEP} done --revision 2`;
const CANCEL_CMD = `node apps/cli/src/main.ts --project ${PROJECT} cancel item-1`;
const REPORT_PROMPT = `You can report done, failed or unsure. Only a check can confirm access.\n${REPORT_CMD}`;

type StepState = "preparing" | "with_human" | "reported" | "verifying" | "done" | "cancelled";
type DiagnosisCode = "repository_not_accessible" | "oauth_token_rejected" | "missing_permission";

interface WireInstructions {
  readonly goal: string;
  readonly whyHuman: string;
  readonly removal: string;
  readonly environment: { readonly kind: "host_terminal" | "browser" | "both"; readonly workingDirectory?: string };
  readonly actions: readonly (
    | { readonly variant: "command"; readonly text: string }
    | { readonly variant: "visit"; readonly url: string; readonly what: string }
  )[];
  readonly success: readonly string[];
  readonly failureModes: readonly { readonly symptom: string; readonly meaning: string; readonly next: string }[];
  readonly reportBack: string;
  readonly missing: readonly { readonly code: DiagnosisCode; readonly target?: string }[];
  readonly agentReason: string;
}

type WireObservation =
  | { readonly variant: "met"; readonly stepId: string; readonly evidenceRef: string; readonly observedAt: string }
  | {
      readonly variant: "not_found";
      readonly stepId: string;
      readonly evidenceRef: string;
      readonly observedAt: string;
    }
  | { readonly variant: "unavailable"; readonly stepId: string; readonly cause: "timeout"; readonly observedAt: string }
  | {
      readonly variant: "unmet";
      readonly stepId: string;
      readonly evidenceRef: string;
      readonly diagnosis: readonly { readonly code: DiagnosisCode; readonly target?: string }[];
      readonly digest: string;
      readonly observedAt: string;
    };

interface WireReport {
  readonly reportId: string;
  readonly outcome: "done" | "failed" | "unsure";
  readonly text: string;
  readonly disposition: "pending" | "accepted" | "late_report" | "report_while_checking";
  readonly receivedAt: string;
}

interface WireWaiter {
  readonly assignmentId: string;
  readonly itemId: string;
  readonly endedAs?: "done" | "cancelled";
}

interface WireView {
  readonly stepId: string;
  readonly projectId: string;
  readonly state: StepState;
  readonly recipe: { readonly variant: "connector_setup"; readonly bindingRef: string };
  readonly assignee: { readonly kind: "human"; readonly actorId: string; readonly instanceId: string };
  readonly instructions?: WireInstructions;
  readonly reports: { readonly items: readonly WireReport[]; readonly nextCursor?: string };
  readonly lastObservation?: WireObservation;
  readonly nextCheckAt?: string;
  readonly waiters: { readonly items: readonly WireWaiter[] };
  readonly createdAt: string;
  readonly closedReason?: "item_cancelled" | "owner_cancelled";
}

interface WireDetails {
  readonly revision: string;
  readonly latestNotice?: {
    readonly notice: "instructions" | "reminder" | "diagnosis" | "verification_delayed" | "outcome";
    readonly sentAt: string;
  };
  readonly view: WireView;
}

interface WireList {
  readonly projectId: string;
  readonly items: readonly {
    readonly stepId: string;
    readonly projectId: string;
    readonly state: StepState;
    readonly recipe: { readonly variant: "connector_setup"; readonly bindingRef: string };
    readonly goal: string;
    readonly waitingCount: number;
    readonly createdAt: string;
  }[];
}

const GUIDE: WireInstructions = {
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

const GUIDE_HEAD = `${GUIDE.goal}\n${GUIDE.agentReason}\n${GUIDE.whyHuman}`;
const GUIDE_BODY = [
  "Open Terminal in any directory.",
  "gh auth login --hostname github.com --web",
  "Check repository access at https://github.com/acme/app",
  "Expect octocat and true.",
  "404: Repository not found. Check invitations.",
  "No reply is needed. I will check access again automatically.",
].join("\n");

interface ViewOptions {
  readonly state?: StepState;
  readonly instructions?: WireInstructions | null;
  readonly reports?: WireView["reports"];
  readonly lastObservation?: WireObservation;
  readonly nextCheckAt?: string;
  readonly waiters?: readonly WireWaiter[];
  readonly closedReason?: "item_cancelled" | "owner_cancelled";
}

function baseView(options: ViewOptions = {}): WireView {
  const instructions = options.instructions === undefined ? GUIDE : options.instructions;
  return {
    stepId: STEP,
    projectId: PROJECT,
    state: options.state ?? "with_human",
    recipe: { variant: "connector_setup", bindingRef: "github_read" },
    assignee: { kind: "human", actorId: "owner-1", instanceId: "inst-1" },
    ...(instructions !== null && { instructions }),
    reports: options.reports ?? { items: [] },
    ...(options.lastObservation !== undefined && { lastObservation: options.lastObservation }),
    ...(options.nextCheckAt !== undefined && { nextCheckAt: options.nextCheckAt }),
    waiters: { items: options.waiters ?? [{ assignmentId: "asgn-1", itemId: "item-1" }] },
    createdAt: CREATED_AT,
    ...(options.closedReason !== undefined && { closedReason: options.closedReason }),
  };
}

function detailsOf(options: ViewOptions = {}, latestNotice?: WireDetails["latestNotice"]): WireDetails {
  return { revision: "2", ...(latestNotice !== undefined && { latestNotice }), view: baseView(options) };
}

function observation(variant: "met" | "not_found" | "unavailable"): WireObservation;
function observation(variant: "unmet", code: DiagnosisCode): WireObservation;
function observation(variant: WireObservation["variant"], code?: DiagnosisCode): WireObservation {
  if (variant === "unavailable")
    return { variant: "unavailable", stepId: STEP, cause: "timeout", observedAt: OBSERVED_AT };
  if (variant === "unmet") {
    const resolved: DiagnosisCode = code ?? "missing_permission";
    const diagnosis =
      resolved === "missing_permission" ? [{ code: resolved, target: "contents:read" }] : [{ code: resolved }];
    return { variant: "unmet", stepId: STEP, evidenceRef: "ev-1", diagnosis, digest: DIGEST, observedAt: OBSERVED_AT };
  }
  return { variant, stepId: STEP, evidenceRef: "ev-1", observedAt: OBSERVED_AT };
}

interface Case {
  readonly name: string;
  readonly args: readonly string[];
  readonly operations?: readonly string[];
  readonly list?: WireList;
  readonly details?: WireDetails;
  readonly page?: WireView;
  readonly reportProblem?: string;
  readonly status?: number;
  readonly stdout: string;
  readonly stderr?: string;
}

const ALL_OPS = ["ListHumanSteps", "GetHumanStep", "GetHumanStepDetails", "HumanReport", "GetCommand"] as const;
const READ_ONLY_OPS = ["ListHumanSteps", "GetHumanStep", "GetHumanStepDetails"] as const;

const CASES: readonly Case[] = [
  // Group 1: steps list
  {
    name: "list: empty",
    args: ["steps", "list"],
    list: { projectId: PROJECT, items: [] },
    stdout: "No open steps.\n",
  },
  {
    name: "list: open step",
    args: ["steps", "list"],
    list: {
      projectId: PROJECT,
      items: [
        {
          stepId: STEP,
          projectId: PROJECT,
          state: "with_human",
          recipe: { variant: "connector_setup", bindingRef: "github_read" },
          goal: GUIDE.goal,
          waitingCount: 1,
          createdAt: CREATED_AT,
        },
      ],
    },
    stdout: `${GUIDE.goal}\n${SHOW_CMD}\n`,
  },

  // Group 2: steps show lifecycle states and report command visibility
  {
    name: "show: preparing (no report command)",
    args: ["steps", "show", STEP],
    details: detailsOf({ state: "preparing", instructions: null }),
    stdout: `Checking GitHub access for step ${STEP}.\nRequest cancellation: ${CANCEL_CMD}\n`,
  },
  {
    name: "show: with_human when caller may report",
    args: ["steps", "show", STEP],
    details: detailsOf(
      {
        state: "with_human",
        lastObservation: observation("unmet", "missing_permission"),
        nextCheckAt: NEXT_CHECK_AT,
        reports: {
          items: [
            {
              reportId: "rep-1",
              outcome: "unsure",
              text: "unsure",
              disposition: "accepted",
              receivedAt: "2026-12-22T10:05:00.000Z",
            },
          ],
          nextCursor: "42",
        },
      },
      { notice: "instructions", sentAt: "2026-12-22T10:02:00.000Z" },
    ),
    stdout: `${[
      GUIDE_HEAD,
      `Step ${STEP}`,
      "Last notice: instructions at 2026-12-22T10:02:00.000Z",
      "The account lacks read access.",
      `Next check: ${NEXT_CHECK_AT}`,
      GUIDE_BODY,
      REPORT_PROMPT,
      "Report at 2026-12-22T10:05:00.000Z: unsure (accepted).",
      `${SHOW_CMD} --after 42`,
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "show: with_human when caller may not report and working directory is absent",
    args: ["steps", "show", STEP],
    operations: READ_ONLY_OPS,
    details: detailsOf({
      state: "with_human",
      instructions: { ...GUIDE, environment: { kind: "both" } },
      lastObservation: observation("unmet", "repository_not_accessible"),
    }),
    stdout: `${[
      GUIDE_HEAD,
      `Step ${STEP}`,
      "The repository is missing or inaccessible.",
      "gh auth login --hostname github.com --web",
      "Check repository access at https://github.com/acme/app",
      "Expect octocat and true.",
      "404: Repository not found. Check invitations.",
      "No reply is needed. I will check access again automatically.",
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "show: reported (no guide repeat or report command)",
    args: ["steps", "show", STEP],
    details: detailsOf({
      state: "reported",
      lastObservation: observation("unmet", "repository_not_accessible"),
      reports: {
        items: [
          {
            reportId: "rep-1",
            outcome: "done",
            text: "done",
            disposition: "pending",
            receivedAt: "2026-12-22T10:05:00.000Z",
          },
        ],
      },
    }),
    stdout: `${[
      `Report received for step ${STEP}. Checking GitHub access next.`,
      "The repository is missing or inaccessible.",
      "Report at 2026-12-22T10:05:00.000Z: done (pending).",
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "show: verifying (shows what was checked and next check time)",
    args: ["steps", "show", STEP],
    details: detailsOf(
      {
        state: "verifying",
        lastObservation: observation("unavailable"),
        nextCheckAt: NEXT_CHECK_AT,
        reports: {
          items: [
            {
              reportId: "rep-1",
              outcome: "done",
              text: "done",
              disposition: "accepted",
              receivedAt: "2026-12-22T10:05:00.000Z",
            },
          ],
        },
      },
      { notice: "verification_delayed", sentAt: "2026-12-22T10:05:30.000Z" },
    ),
    stdout: `${[
      `Checking GitHub access for step ${STEP}.`,
      "Last notice: verification_delayed at 2026-12-22T10:05:30.000Z",
      "GitHub could not be checked. Current access is unknown.",
      `Next check: ${NEXT_CHECK_AT}`,
      "Report at 2026-12-22T10:05:00.000Z: done (accepted).",
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "show: done (no report or cancel command)",
    args: ["steps", "show", STEP],
    details: detailsOf({
      state: "done",
      lastObservation: observation("met"),
      waiters: [{ assignmentId: "asgn-1", itemId: "item-1", endedAs: "done" }],
      reports: {
        items: [
          {
            reportId: "rep-2",
            outcome: "done",
            text: "done",
            disposition: "late_report",
            receivedAt: "2026-12-22T10:08:00.000Z",
          },
          {
            reportId: "rep-1",
            outcome: "done",
            text: "done",
            disposition: "accepted",
            receivedAt: "2026-12-22T10:05:00.000Z",
          },
        ],
      },
    }),
    stdout: `${[
      `Step ${STEP} is done. Read access confirmed.`,
      "Report at 2026-12-22T10:08:00.000Z: done (late_report).",
      "Report at 2026-12-22T10:05:00.000Z: done (accepted).",
    ].join("\n")}\n`,
  },
  {
    name: "show: cancelled (no report or cancel command)",
    args: ["steps", "show", STEP],
    details: detailsOf({
      state: "cancelled",
      instructions: null,
      closedReason: "owner_cancelled",
      waiters: [{ assignmentId: "asgn-1", itemId: "item-1", endedAs: "cancelled" }],
    }),
    stdout: `Step ${STEP} was cancelled.\n`,
  },

  // Group 3: steps show check answers
  {
    name: "check: confirmed (met hides guide and report command)",
    args: ["steps", "show", STEP],
    details: detailsOf({ state: "with_human", lastObservation: observation("met") }),
    stdout: `Step ${STEP}\nRead access confirmed.\nRequest cancellation: ${CANCEL_CMD}\n`,
  },
  {
    name: "check: unavailable",
    args: ["steps", "show", STEP],
    details: detailsOf({ state: "with_human", lastObservation: observation("unavailable") }),
    stdout: `${[
      GUIDE_HEAD,
      `Step ${STEP}`,
      "GitHub could not be checked. Current access is unknown.",
      GUIDE_BODY,
      REPORT_PROMPT,
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "check: missing (not_found)",
    args: ["steps", "show", STEP],
    details: detailsOf({ state: "with_human", lastObservation: observation("not_found") }),
    stdout: `${[
      GUIDE_HEAD,
      `Step ${STEP}`,
      "The repository is missing or inaccessible.",
      GUIDE_BODY,
      REPORT_PROMPT,
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "check: missing (repository_not_accessible)",
    args: ["steps", "show", STEP],
    details: detailsOf({ state: "with_human", lastObservation: observation("unmet", "repository_not_accessible") }),
    stdout: `${[
      GUIDE_HEAD,
      `Step ${STEP}`,
      "The repository is missing or inaccessible.",
      GUIDE_BODY,
      REPORT_PROMPT,
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "check: no read access",
    args: ["steps", "show", STEP],
    details: detailsOf({ state: "with_human", lastObservation: observation("unmet", "missing_permission") }),
    stdout: `${[
      GUIDE_HEAD,
      `Step ${STEP}`,
      "The account lacks read access.",
      GUIDE_BODY,
      REPORT_PROMPT,
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "check: login not usable",
    args: ["steps", "show", STEP],
    details: detailsOf({ state: "with_human", lastObservation: observation("unmet", "oauth_token_rejected") }),
    stdout: `${[
      GUIDE_HEAD,
      `Step ${STEP}`,
      "The configured GitHub login could not be used.",
      GUIDE_BODY,
      REPORT_PROMPT,
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },
  {
    name: "check: no observation yet",
    args: ["steps", "show", STEP],
    details: detailsOf({ state: "with_human" }),
    stdout: `${[
      GUIDE_HEAD,
      `Step ${STEP}`,
      "Checking GitHub access.",
      GUIDE_BODY,
      REPORT_PROMPT,
      `Request cancellation: ${CANCEL_CMD}`,
    ].join("\n")}\n`,
  },

  // Group 4: steps show --after <cursor>
  {
    name: "show --after: older reports page",
    args: ["steps", "show", STEP, "--after", "42"],
    page: baseView({
      reports: {
        items: [
          {
            reportId: "rep-0",
            outcome: "failed",
            text: "failed",
            disposition: "report_while_checking",
            receivedAt: "2026-12-22T10:02:00.000Z",
          },
        ],
        nextCursor: "10",
      },
    }),
    stdout: `Report at 2026-12-22T10:02:00.000Z: failed (report_while_checking).\n${SHOW_CMD} --after 10\n`,
  },
  {
    name: "show --after: no older reports",
    args: ["steps", "show", STEP, "--after", "10"],
    page: baseView({ reports: { items: [] } }),
    stdout: "No older reports.\n",
  },

  // Group 5: steps report outcomes
  {
    name: "report: applied on open step",
    args: ["steps", "report", STEP, "done", "--command-id", "cmd-open"],
    details: detailsOf({ state: "with_human" }),
    stdout: `Applied: cmd-open (${PROJECT}). Report recorded. See the latest check with ${SHOW_CMD}\n`,
  },
  {
    name: "report: applied on already done step",
    args: ["steps", "report", STEP, "done", "--command-id", "cmd-done"],
    details: detailsOf({
      state: "done",
      waiters: [{ assignmentId: "asgn-1", itemId: "item-1", endedAs: "done" }],
    }),
    stdout: `Applied: cmd-done (${PROJECT}). Report recorded. The step was already done.\n`,
  },
  {
    name: "report: applied on already cancelled step",
    args: ["steps", "report", STEP, "failed", "--command-id", "cmd-cancelled"],
    details: detailsOf({
      state: "cancelled",
      instructions: null,
      waiters: [{ assignmentId: "asgn-1", itemId: "item-1", endedAs: "cancelled" }],
    }),
    stdout: `Applied: cmd-cancelled (${PROJECT}). Report recorded. The step was already cancelled.\n`,
  },
  {
    name: "report: stale revision asks user to refresh step",
    args: ["steps", "report", STEP, "unsure", "--revision", "1", "--command-id", "cmd-stale"],
    reportProblem: "stale_revision",
    status: 1,
    stdout: "",
    stderr: `factory: refused: stale_revision. The target revision has changed. Read the step again with ${SHOW_CMD} Command cmd-stale.\n`,
  },
];

function sendJson(res: ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

function sendProblem(res: ServerResponse, code: string, status: number) {
  res.writeHead(status, { "content-type": "application/problem+json" }).end(
    JSON.stringify({
      type: `urn:factory:problem:${code}`,
      title: code,
      status,
      code,
      retryable: false,
      correlationId: "corr-1",
    }),
  );
}

async function startStepServer(t: TestContext) {
  let current: Case | undefined;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    if (path === "/versions") return sendJson(res, VERSION);
    if (path === "/v1/capabilities")
      return sendJson(res, { versions: VERSION, authorizedChoices: [PROJECT], operations: [] });
    if (path === `/v1/projects/${PROJECT}/capabilities`)
      return sendJson(res, {
        versions: VERSION,
        projectId: PROJECT,
        name: "demo",
        operations: current?.operations ?? ALL_OPS,
        channels: [],
      });
    if (path === `/v1/projects/${PROJECT}/human-steps`)
      return sendJson(res, current?.list ?? { projectId: PROJECT, items: [] });
    if (path === `/v1/projects/${PROJECT}/human-steps/${STEP}/details`)
      return sendJson(res, current?.details ?? detailsOf());
    if (path === `/v1/projects/${PROJECT}/human-steps/${STEP}`) return sendJson(res, current?.page ?? baseView());
    if (req.method === "POST" && path === `/v1/projects/${PROJECT}/human-steps/${STEP}/reports`) {
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) raw += chunk;
      const body: { commandId: string } = JSON.parse(raw);
      if (current?.reportProblem) return sendProblem(res, current.reportProblem, 409);
      return sendJson(
        res,
        {
          instanceId: "inst-1",
          projectId: PROJECT,
          commandId: body.commandId,
          principalScopeId: "owner-1",
          operationName: "HumanReport",
          normalizedInputDigest: DIGEST,
          originalSchemaId: "urn:factory:human-desk:HumanReportRequest:1",
          actor: { instanceId: "inst-1", actorId: "owner-1", kind: "human" },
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
        },
        202,
      );
    }
    return sendProblem(res, "access_denied", 404);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const port = (server.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    setCase(next: Case) {
      current = next;
    },
  };
}

function runCli(env: NodeJS.ProcessEnv, args: readonly string[]) {
  return new Promise<{ status: number | string | null; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, [MAIN, ...args], { env, timeout: 10_000 }, (error, stdout, stderr) =>
      resolve({ status: error ? (error.code ?? null) : 0, stdout, stderr }),
    );
  });
}

// Why: the owner acts on what the terminal prints for a step; comparing the full output of every state, check answer
// and report outcome through the executable catches any wrong, missing or misplaced sentence or command.
test("steps shows the full text of every state, check answer and report outcome", async (t) => {
  const server = await startStepServer(t);
  const env = await factoryEnvironment(t, server.baseUrl);
  for (const entry of CASES) {
    server.setCase(entry);
    const actual = await runCli(env, entry.args);
    assert.deepEqual(
      actual,
      { status: entry.status ?? 0, stdout: entry.stdout, stderr: entry.stderr ?? "" },
      entry.name,
    );
  }
});
