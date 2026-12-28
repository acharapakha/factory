import type { ChangedFile } from "./critical.ts";
import { isWorkflow, workflowOf } from "./workflows.ts";

/**
 * A default of its own: a change to what decides who may approve which change. It can be taken back, so it is no
 * one-way door. To drop the rule, delete this file and its entry in the list of rules.
 */
export const MODE_GUARD_REASON =
  "It changes the rules that decide which changes need you. It can be taken back, but until then those rules could let anything through.";

/** What exists only to work the mark out, to pass it on, to refuse by it or to read the switches. Any change counts. */
const GUARDED = [
  "packages/contracts/src/policy/paths.ts",
  "packages/contracts/schemas/security/SubmitApprovalDecision.schema.yaml",
  "packages/features/human-desk/src/approval-record.ts",
  "packages/domain/policy/src/review-after-join.ts",
  "packages/contracts/schemas/session/LaunchContent.schema.yaml",
  "packages/contracts/schemas/ship/GateVerdict.schema.yaml",
  "packages/contracts/schemas/pipeline/StageAssessment.schema.yaml",
  "packages/packs/pack-ticket/work-types/ticket-with-review.yaml",
  "packages/features/pipeline/machines/ship_stage.machine.json",
  "packages/features/pipeline/src/machines/ship_stage.generated.ts",
  "packages/features/human-desk/src/api/joined.ts",
  "packages/features/session/src/activities/host/join.ts",
  "packages/features/ship/src/activities/join.ts",
  "apps/worker/src/bindings/joining.ts",
  "packages/domain/policy/machines/approval.machine.json",
  "packages/domain/policy/src/machines/approval.generated.ts",
  "packages/domain/policy/src/approval.ts",
  "packages/domain/policy/src/compile.ts",
  "packages/domain/policy/src/critical.ts",
  "packages/domain/policy/src/machine.ts",
  "packages/domain/policy/src/mode-guard.ts",
  "packages/domain/policy/src/workflows.ts",
  "packages/domain/decisions/src/assess-gate.ts",
  "packages/features/ship/src/activities/bind.ts",
  "packages/features/ship/src/activities/mark.ts",
  "packages/features/session/src/activities/named-commands.ts",
  "packages/features/session/src/activities/host/named-checks.ts",
  "packages/platform-db/src/repositories/reads.ts",
  "packages/platform-db/src/statements/remarks.ts",
  "packages/platform-db/src/statements/ship.ts",
  "packages/features/broker/src/activities/ticket-named.ts",
  "packages/features/human-desk/src/api/card.ts",
  "packages/features/human-desk/src/api/mark.ts",
  "packages/features/human-desk/src/api/who-approves.ts",
  "packages/features/projects/src/switches.ts",
  "packages/connectors/github/src/changed-files.ts",
  "packages/platform-db/src/statements/project-active.ts",
  "apps/api/src/bindings/chat-login.ts",
  "apps/api/src/bindings/program-reach.ts",
  "apps/api/src/bindings/readiness.ts",
  "apps/api/src/bindings/switches.ts",
  "apps/worker/src/bindings/critical.ts",
  "apps/cli/src/critical.ts",
  "apps/cli/src/ticket-commands.ts",
  "scripts/critical-changes.ts",
  "scripts/ci-jobs.ts",
];
/**
 * Larger files that also do other things, and the names in them by which they decide or pass a decision on. A change
 * counts when it touches a piece of code with such a name, or adds one. Other work on these files doesn't ask.
 */
const WATCHED = new Map([
  [
    "packages/features/human-desk/src/api/approvals.ts",
    [
      "approvalCode",
      "approveWithoutOwner",
      "criticalPaths",
      "isOwner",
      "isProjectActive",
      "methodOf",
      "openToRead",
      "ownerScope",
      "programMay",
      "programDecision",
      "mayApprove",
      "programOffer",
      "checked",
      "programMayWithdraw",
      "readsFor",
      "roleOf",
      "roleOfCaller",
    ],
  ],
  [
    "packages/features/human-desk/src/activities/approval.ts",
    ["join", "answerFromReview", "approveByReview", "ownerInput", "reviewApproval", "reviewMay", "tryReview"],
  ],
  ["packages/features/human-desk/src/api/index.ts", ["reviewApprovalHolds", "reviewMay"]],
  ["packages/domain/policy/src/index.ts", ["joinWriter", "latestJoin", "reviewAfterJoin"]],
  ["packages/features/ship/src/activities/index.ts", ["lastJoin", "joinsOf", "reviewAfterJoin"]],
  ["packages/domain/decisions/src/bind-facts.ts", ["review", "reviewReasons"]],
  ["packages/platform-db/src/statements/runs.ts", ["attemptRows", "decodeAttempt", "itemAttempts", "itemAttemptUsage"]],
  ["packages/platform-db/src/directory.ts", ["active"]],
  [
    "packages/platform-db/src/repositories/approvals.ts",
    [
      "approveAs",
      "approveByReview",
      "itemEnded",
      "via",
      "onBehalfOf",
      "rules",
      "approveWithoutOwner",
      "chatOf",
      "mayApprove",
      "nothingCritical",
      "review",
      "ownerInput",
      "projectActive",
    ],
  ],
  ["packages/platform-db/src/repositories/projects.ts", ["projectActive"]],
  ["packages/platform-db/src/statements/assemblies.ts", ["insertSummary", "lastReview", "selectedRun", "summary"]],
  ["packages/platform-db/src/repositories/assemblies.ts", ["checks", "insertChangeSummary"]],
  ["packages/features/session/src/activities/journal.ts", ["readSummary"]],
  ["packages/platform-db/src/repositories/activity.ts", ["actsFor", "chatOf", "grantee", "isOwner", "sponsor"]],
  ["packages/features/broker/src/activities/authority.ts", ["approverConfigured", "approverEligible"]],
  ["packages/features/broker/src/activities/dispatch.ts", ["approval_not_usable", "approverEligible"]],
  ["packages/features/intake/src/api/index.ts", ["description", "objective"]],
  [
    "packages/features/ship/src/activities/assess.ts",
    ["reviewAfterJoin", "criticalKind", "mark", "markEvidence", "markOf"],
  ],
  [
    "packages/features/ship/src/activities/store.ts",
    [
      "critical",
      "joins",
      "joinWriter",
      "writerTraversalId",
      "route",
      "joinRecord",
      "ownerInput",
      "review",
      "reviewer",
      "openQuestions",
      "sentBack",
      "takenBack",
      "ticketNamed",
    ],
  ],
  ["packages/features/session/src/activities/host/git.ts", ["changes", "diff", "files"]],
  ["packages/features/session/src/activities/host/finish.ts", ["checks", "runNamedChecks"]],
  ["packages/features/session/src/activities/host/push.ts", ["leadsToOne", "protectedPaths", "unnamed", "unsafeLink"]],
  [
    "packages/features/projects/src/api/index.ts",
    ["approvalCode", "criticalPathsOf", "passthrough", "passthroughOf", "reviewApproval", "reviewApprovalOf"],
  ],
  [
    "packages/features/session/src/activities/host/materialize.ts",
    ["localSource", "joinedMirror", "review", "mirrorPath"],
  ],
  [
    "packages/features/pipeline/src/workflows/ship-stage.ts",
    ["reviewAfterJoin", "review_after_join", "reviewingJoin", "joinFirst", "pushProved", "pushTried"],
  ],
  ["packages/features/pipeline/src/workflows/decisions.ts", ["review_after_join"]],
  ["packages/domain/work/src/routing.ts", ["review_after_join"]],
  ["packages/features/pipeline/src/workflows/types.ts", ["reviewingJoin"]],
  ["packages/features/ship/src/activities/types.ts", ["reviewer", "route"]],
  ["apps/cli/src/terminal-commands.ts", ["checked", "criticalRefusal", "refusal"]],
  ["apps/api/src/bindings/approvals.ts", ["approvalCode", "criticalPaths", "owner", "passthrough", "ready"]],
  ["apps/api/src/bindings/commands.ts", ["isChat", "openForOwnerOrChat"]],
  ["apps/api/src/bindings/http.ts", ["mayCall"]],
  [
    "apps/api/src/bindings/items.ts",
    [
      "approvalCode",
      "approving",
      "chatReach",
      "criticalPaths",
      "owner",
      "passthrough",
      "programReach",
      "ready",
      "served",
    ],
  ],
  [
    "apps/api/src/bindings/serve.ts",
    ["approvalCode", "approvalNeedsCode", "criticalPaths", "criticalPathsNow", "passthrough", "programsMayApprove"],
  ],
  [
    "apps/worker/src/bindings/shipping.ts",
    [
      "approverEligible",
      "approverStillCounts",
      "finishedChange",
      "reviewed",
      "reviewedRange",
      "joinedMirror",
      "changeOf",
      "lastJoin",
      "joinsOf",
      "writersOf",
      "reviewOf",
      "changeIn",
      "joinChange",
      "finished",
      "reviewAfterJoin",
      "checks",
      "critical",
      "criticalFacts",
      "criticalPaths",
      "objective",
      "ownerInput",
      "passthrough",
      "programAllowed",
      "programApprovalHolds",
      "byReview",
      "reviewApprovalHolds",
      "reviewApproval",
    ],
  ],
  ["apps/worker/src/bindings/activities.ts", ["approvalDeps", "reviewApproval"]],
  ["apps/worker/src/bindings/service.ts", ["criticalPaths", "passthrough", "reviewApproval"]],
  [
    "apps/worker/src/bindings/worker.ts",
    ["criticalPaths", "passthrough", "programsMayApprove", "reviewApproval", "reviewMayApprove"],
  ],
  [
    "deploy/local/launch.ts",
    [
      "FACTORY_BOOT_ID",
      "FACTORY_READINESS_FILE",
      "reviewApproval",
      "approvalCode",
      "compatible",
      "passthrough",
      "publish",
      "ready",
      "served",
      "severalPassthrough",
    ],
  ],
  // Decides which project joins the running ones.
  [
    "deploy/local/addition-effects.ts",
    [
      "admit",
      "checkFile",
      "claims",
      "compatible",
      "confirmed",
      "idle",
      "sameBuild",
      "served",
      "severalPassthrough",
      "unchanged",
      "unused",
    ],
  ],
  [
    "deploy/local/projects.ts",
    [
      ...["approvalCode", "checkFile", "criticalPaths", "launch", "parseProjectFileWithLaunch"],
      ...["passthrough", "reviewApproval"],
    ],
  ],
  [
    "deploy/local/factory.ts",
    [
      ...[
        "FACTORY_APPROVAL_CODE",
        "FACTORY_CRITICAL_PATHS",
        "FACTORY_PASSTHROUGH",
        "FACTORY_PROJECTS",
        "FACTORY_REVIEW_APPROVAL",
      ],
      ...[
        "approvalCode",
        "criticalPaths",
        "criticalPathsOf",
        "passthrough",
        "passthroughOf",
        "reviewApproval",
        "reviewApprovalOf",
      ],
    ],
  ],
]);
/** Whether the text of this file says if a decision in it changed. */
export const decidesWithin = (path: string): boolean => WATCHED.has(path);

/** Strings are matched first, so that a sign in one starts no comment. */
const NOTES = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
/** Not a comment, and no sentence for a reader: what a message says decides nothing. */
const codeOf = (part: string) => (part.startsWith("/") ? " " : /^["'].* /.test(part) ? '""' : part);
/** A statement's SQL and decoder both decide what counts, even when neither repeats its name. */
const WHOLE = new Set([
  "attemptRows",
  "decodeAttempt",
  "itemAttempts",
  "itemAttemptUsage",
  "insertSummary",
  "lastReview",
  "selectedRun",
  "summary",
]);
/** The pieces of code that have the name, without layout, in a fixed order. */
function piecesWith(name: string, text = ""): string {
  const code = text.replace(NOTES, codeOf).replace(/\s+/g, " ");
  const named = new RegExp(`\\b${name}\\b`);
  const pieces = code.split(WHOLE.has(name) ? /\bexport / : /[;,{}]/).map((piece) => piece.trim());
  return JSON.stringify(pieces.filter((piece) => named.test(piece)).sort());
}
const decisionsTouched = ({ path, before, after }: ChangedFile) =>
  (WATCHED.get(path) ?? [])
    .filter((name) => piecesWith(name, before) !== piecesWith(name, after))
    .map((name) => `${path}: ${name}`);

const GATE = "ci-ok";
/** The job on which a merge waits, by its ID or its shown name, and what the workflow sets for its steps. */
function gate(text: string | undefined): string | undefined {
  const { shared, jobs = {} } = workflowOf(text ?? "") ?? {};
  const own = Object.entries(jobs).filter(([id, { name }]) => id === GATE || name === GATE);
  return own.length > 0 ? JSON.stringify([shared?.env, shared?.defaults, own]) : undefined;
}

export function modeGuard(files: readonly ChangedFile[], matching: (globs: readonly string[]) => string[]): string[] {
  const gates = files.filter(({ path, before, after }) => isWorkflow(path) && gate(before) !== gate(after));
  return [
    ...matching(GUARDED),
    ...files.flatMap(decisionsTouched),
    ...gates.map(({ path }) => `${path}: the job ${GATE}`),
  ];
}
