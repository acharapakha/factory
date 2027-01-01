// Which changes need a closer look, by fixed rules: above all what can't be taken back. Nothing here judges by
// meaning, and what can't be read counts as critical.
import type { ChangeSummary, CriticalMark, GateAssessment, Labels } from "@acharapakha/factory-contracts";
import { matchProtected } from "./compile.ts";
import { decidesWithin, MODE_GUARD_REASON, modeGuard } from "./mode-guard.ts";
import { reachesOut, unclear } from "./workflows.ts";

/** One file that differs between two commits. A renamed file is one removed and one added. */
export interface ChangedFile {
  readonly path: string;
  readonly change: "added" | "changed" | "removed";
  /** The texts, for a file where `contentMatters`. One that should be there and isn't could not be read. */
  readonly before?: string;
  readonly after?: string;
}
export type CriticalHit = CriticalMark["hits"][number] & { readonly kind: "owner" | "check" };

/** Stored data: a revert does not bring it back. */
export const STORED_DATA = ["**/migrations/**", "**/*.sql"];
const PUBLISHED = ["**/published/**"];
const PACKAGES = ["**/package.json"];
const WORKFLOWS = [".github/**"];
const SUBJECT_LIMIT = 50;
/** Far more than a real contract file needs. A file made to take longer counts as changed. */
const MAX_STEPS = 5_000_000;

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
const isList = (value: Json | undefined): value is readonly Json[] => Array.isArray(value);
const isObject = (value: Json | undefined): value is { readonly [key: string]: Json } =>
  typeof value === "object" && value !== null && !Array.isArray(value);
function parsed(text: string | undefined): Json | undefined {
  try {
    return text === undefined ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

function matching(files: readonly ChangedFile[], globs: readonly string[]): string[] {
  const paths = files.map(({ path }) => path);
  return [...new Set(matchProtected(paths, globs).map(({ path }) => path))];
}
function among(files: readonly ChangedFile[], globs: readonly string[]) {
  const paths = new Set(matching(files, globs));
  return files.filter((file) => paths.has(file.path) && !unread(file));
}

/** Whether a rule reads the texts of this file, and not only its name. */
export const contentMatters = (path: string): boolean =>
  decidesWithin(path) || matchProtected([path], [...PUBLISHED, ...PACKAGES, ...WORKFLOWS]).length > 0;

const unread = ({ path, change, before, after }: ChangedFile) =>
  contentMatters(path) &&
  ((change !== "added" && before === undefined) || (change !== "removed" && after === undefined));

const DIGEST = /^sha256:[0-9a-f]{64}$/;
/**
 * Whether everything in `old` is still there. New fields and entries are fine, in any order. A digest follows from
 * what it covers, so another one is no finding.
 */
function kept(old: Json, now: Json): boolean {
  let steps = 0;
  function count() {
    steps += 1;
    if (steps > MAX_STEPS) throw new RangeError("Too many steps");
  }
  function covers(a: Json, b: Json | undefined): boolean {
    count();
    if (isList(a)) {
      if (!isList(b)) return false;
      // Each old entry needs one of its own, or two alternatives could become a single one that asks for both.
      const same = new Map<string, number[]>();
      for (const [at, entry] of b.entries()) {
        const text = JSON.stringify(entry);
        const places = same.get(text);
        if (places) places.push(at);
        else same.set(text, [at]);
      }
      const taken = new Set<number>();
      const take = (at: number | undefined) => at !== undefined && at >= 0 && taken.add(at).size > 0;
      const open = a.filter((entry) => !take(same.get(JSON.stringify(entry))?.pop()));
      return open.every((entry) =>
        take(
          b.findIndex((other, at) => {
            count();
            return !taken.has(at) && covers(entry, other);
          }),
        ),
      );
    }
    if (isObject(a))
      return isObject(b) && Object.entries(a).every(([key, value]) => Object.hasOwn(b, key) && covers(value, b[key]));
    return a === b || (typeof a === "string" && typeof b === "string" && DIGEST.test(a) && DIGEST.test(b));
  }
  try {
    return covers(old, now);
  } catch {
    // It takes too long or is nested too deep to say yes.
    return false;
  }
}

function breaks({ path, change, before = "", after = "" }: ChangedFile): boolean {
  if (change === "added") return false;
  if (change === "removed") return true;
  // Only JSON is compared. In any other format every change counts.
  if (!/\.json$/i.test(path)) return true;
  const old = parsed(before);
  const now = parsed(after);
  return old === undefined || now === undefined || !kept(old, now);
}

/** The name and version under which a package file lets a release publish it. */
function release(value: Json | undefined): string | undefined {
  if (!isObject(value) || value.private === true) return undefined;
  const { name, version } = value;
  return typeof name === "string" && typeof version === "string" ? `${name}@${version}` : undefined;
}
function releases({ change, before, after }: ChangedFile): boolean {
  if (change === "removed") return false;
  const value = parsed(after);
  const now = release(value);
  return value === undefined || (now !== undefined && now !== release(parsed(before)));
}

/** What the package's commands run, and with which program. */
function commandsOf(text: string | undefined): string {
  const value = parsed(text);
  return JSON.stringify(isObject(value) ? [value.scripts, value.packageManager] : [null, null]);
}
const changesCommands = ({ change, before, after }: ChangedFile) =>
  change !== "added" && commandsOf(before) !== commandsOf(after);

interface Rule {
  readonly rule: string;
  readonly reason: string;
  find(files: readonly ChangedFile[], criticalPaths: readonly string[]): string[];
}
const pathsOf = (files: readonly ChangedFile[]) => files.map(({ path }) => path);
const RULES: readonly Rule[] = [
  {
    rule: "stored_data",
    reason: "It changes how data is stored. Taking the code back does not bring the data back.",
    find: (files) => matching(files, STORED_DATA),
  },
  {
    rule: "published_contract",
    reason: "It removes or changes something in a published contract, and others may already rely on it.",
    find: (files) => pathsOf(among(files, PUBLISHED).filter(breaks)),
  },
  {
    rule: "published_package",
    reason: "It gives a package a new name or version to publish. A published version can't be taken back.",
    find: (files) => pathsOf(among(files, PACKAGES).filter(releases)),
  },
  {
    rule: "package_commands",
    reason: "It changes the commands of a package, so the ticket's commands and the checks could pass without testing.",
    find: (files) => pathsOf(among(files, PACKAGES).filter(changesCommands)),
  },
  {
    rule: "outside_effect",
    reason:
      "It changes a workflow job or an action that can act outside the repository, for example with a secret or by publishing.",
    find: (files) => pathsOf(among(files, WORKFLOWS).filter(reachesOut)),
  },
  {
    rule: "project_path",
    reason: "The project's own settings call these paths critical.",
    find: (files, criticalPaths) => matching(files, criticalPaths),
  },
  {
    rule: "unreadable",
    reason: "These files could not be read, so nobody knows whether the change can be taken back.",
    find: (files) => pathsOf(files.filter((file) => unread(file) || unclear(file))),
  },
  {
    rule: "mode_guard",
    reason: MODE_GUARD_REASON,
    find: (files) => modeGuard(files, (globs) => matching(files, globs)),
  },
];

// Derive the kind on both sides of storage. The published mark is closed. An unfamiliar rule cannot grant authority.
const CHECKS = new Set([
  ...RULES.map(({ rule }) => rule),
  "changed_after_red_check",
  "ticket_command",
  "missing_review",
  "review_objection",
  "owner_answer",
  "open_finding",
]);

/** The words of older marks for an earlier answer that nobody knows. Stored marks keep them, so they never change. */
const UNKNOWN_ANSWER = "Nobody can tell whether you already said no to this change.";
/** The rule behind a stored reason. Older marks gave an unknown earlier answer the rule of a known one. */
export const ruleOf = ({ rule, reason }: CriticalMark["hits"][number]): string =>
  rule === "taken_back" && reason === UNKNOWN_ANSWER ? "earlier_answer_unknown" : rule;

export const criticalKind = (rule: string): CriticalHit["kind"] => (CHECKS.has(rule) ? "check" : "owner");

/** These rules only ask the owner to answer, because they sent the change back. */
const QUESTIONS = new Set(["sent_back", "look_again"]);
/**
 * Whether these reasons make a change critical. After the owner sent it back, a missing review or an objection only says
 * why they are asked, unless the reviewer calls the change hard to undo.
 */
export function callsCritical(hits: readonly Pick<CriticalHit, "rule" | "subjects">[]): boolean {
  const asked = hits.some(({ rule }) => QUESTIONS.has(rule));
  return hits.some(
    ({ rule, subjects }) =>
      !QUESTIONS.has(rule) &&
      !(asked && (rule === "missing_review" || (rule === "review_objection" && !subjects.includes("hard_to_undo")))),
  );
}

/** One acknowledgement per distinct rule, even when two findings have the same rule. */
export function checkedRules(rules: readonly string[], checked: readonly string[]): boolean {
  if (!Array.isArray(rules) || !Array.isArray(checked) || !rules.length) return false;
  const left = new Set(rules);
  return (
    checked.length === left.size &&
    checked.every((rule) => criticalKind(rule) === "check" && left.delete(rule)) &&
    !left.size
  );
}

const hit = (rule: string, reason: string, subjects: readonly string[]): CriticalHit[] =>
  subjects.length === 0
    ? []
    : [
        {
          kind: criticalKind(rule),
          rule,
          reason,
          subjects: subjects.slice(0, SUBJECT_LIMIT),
          subjectCount: subjects.length,
        },
      ];

/** What the files of a change say. `criticalPaths` can only add. */
export function criticalChange(
  files: readonly ChangedFile[],
  criticalPaths: readonly string[] = [],
  afterRed?: { readonly headRevision: string; readonly paths: readonly string[] },
): CriticalHit[] {
  const hits = RULES.flatMap(({ rule, reason, find }) => hit(rule, reason, find(files, criticalPaths)));
  // Even an empty commit or a return to the original tree needs review.
  if (afterRed) {
    const { headRevision, paths } = afterRed;
    hits.unshift({
      kind: "check",
      rule: "changed_after_red_check",
      reason: `Checks first failed on ${headRevision}, and the change was corrected since. Changed paths: ${paths.length}.`,
      subjects: paths.toSorted().slice(0, SUBJECT_LIMIT),
      subjectCount: paths.length,
    });
  }
  return hits;
}

/** A command that the ticket or the project's settings name, and how it ended on the agent's finished commit. Without an end it was not run. */
export interface TicketCommand {
  readonly command: string;
  readonly end?: NonNullable<ChangeSummary["checks"]>[number]["end"] | undefined;
}
/** So much of a command goes onto the card. A longer one must not make the card too large to be shown. */
const COMMAND_LIMIT = 200;
function notPassed({ command, end }: TicketCommand): string[] {
  const signs = [...command];
  const shown = signs.length > COMMAND_LIMIT ? `${signs.slice(0, COMMAND_LIMIT).join("")}...` : command;
  if (!end) return [`NOT RUN: ${shown}`];
  if (end.variant === "not_finished") return [`NOT FINISHED: ${shown}`];
  return end.exitCode === 0 ? [] : [`FAILED with exit code ${end.exitCode}: ${shown}`];
}

/**
 * How a change stands to the words with which its owner sent it back. `look`: the owner asked to see the next version.
 * `read`: the latest review was given all of them, so its yes covers them. False when the owner never sent it back.
 */
export type OwnerReturn = false | "read" | "unread" | "look";

export interface CriticalGateFacts {
  readonly findings: GateAssessment["findings"];
  readonly labels: Labels;
  /** The ticket of the work and its comments. Text from anywhere else is not the owner's own request. */
  readonly ownSources: readonly string[];
  /** Places in the change that name its private ticket. */
  readonly ticketNamed: readonly string[];
  /** A missing search cannot clear an older change for publication. */
  readonly privatePaths: readonly string[] | null;
  /** The owner said no to this change, or took an approval of it back. `unknown` when an earlier answer can't be read. */
  readonly takenBack: boolean | "unknown";
  readonly sentBack: OwnerReturn;
  /** Every command that the ticket names, or `unreadable` when its text can't be read. A pass proves nothing against a hostile change. */
  readonly commands: readonly TicketCommand[] | "unreadable";
  /** Questions the owner answered on this ticket, in conversation order. */
  readonly answered: readonly string[];
  /** Posted questions that are still open, without their text. */
  readonly unanswered?: readonly string[];
}

/** Findings that every change of such a project has, or that a rule above judges by itself. */
const USUAL = new Set(["O1", "O2", "O4", "O5"]);
/** Every rule of the gate that asks. Whom a later one asks is not known here, so it stays with the owner. */
const GATE_RULES = new Set([...USUAL, "O3", "O6", "O7", "O8", "O9"]);
/** No work type has these yet. */
const NOT_THERE_YET = new Set(["validation_report", "declared_scope"]);

const REVIEWS: Readonly<Partial<Record<string, string>>> = {
  correctness: "correctness review",
  design: "security and design review",
};
/** A change that only one reviewer reads has no focus with a name here. */
function unansweredReview(focuses: readonly string[]): string {
  const names = focuses.flatMap((focus) => REVIEWS[focus] ?? []);
  return names.length > 1
    ? `The ${names.join(" and the ")} are missing because the reviewers gave no valid answer for this change.`
    : `The ${names[0] ?? "review"} is missing because the reviewer gave no valid answer for this change.`;
}

/** What the gate knows besides the files. A finding of a kind that is new here is critical. */
export function criticalFindings(facts: CriticalGateFacts): CriticalHit[] {
  const { findings, labels, ownSources, ticketNamed, takenBack, sentBack, commands, answered } = facts;
  const reviews: CriticalHit[] = [];
  const steers: string[] = [];
  const unknown: string[] = [];
  let privateFound = false;
  const checkTalk = "Use factory talk to check that the change follows your remarks and answers.";
  const open = findings.flatMap(({ rule, code, subjects, subjectCount }) => {
    if (USUAL.has(rule)) return [];
    if (!GATE_RULES.has(rule)) {
      unknown.push(code);
      return [];
    }
    if (rule === "O9" && (code === "abstention" || code === "unfavourable")) {
      const cause = subjects[0];
      if (code === "unfavourable" && subjects.includes("private_text")) privateFound = true;
      const reason =
        code === "unfavourable"
          ? "The reviewer asks you to look at this change."
          : cause === "spend_limit"
            ? "The spending limit stopped the review of this change."
            : cause === "spend_unknown"
              ? "The review stopped because usage is unknown or the model has no price. A token limit works for models without a price."
              : cause === "not_started"
                ? "The reviewer could not start for this change."
                : cause === "joined"
                  ? "The change was joined with the target branch after its review."
                  : unansweredReview(subjects.slice(1));
      reviews.push({
        kind: "check",
        rule: code === "abstention" ? "missing_review" : "review_objection",
        reason,
        subjects,
        subjectCount,
      });
      return [];
    }
    if (rule === "O3")
      return labels.uSources.filter((source) => !ownSources.includes(source)).map((source) => `${code}: ${source}`);
    const known = subjects.length > 0 && subjects.length === subjectCount;
    const open = rule === "O7" ? subjects.filter((name) => !NOT_THERE_YET.has(name)) : subjects;
    if (rule === "O7" && known && open.length === 0) return [];
    const names = open.length > 0 ? open.map((subject) => `${code}: ${subject}`) : [code];
    if (rule !== "O6") return names;
    steers.push(...names);
    return [];
  });
  return [
    ...hit(
      "private_text",
      facts.privatePaths === null
        ? "The change was not searched for private paths."
        : "Private text would be published, and nobody can take that back.",
      [
        ...(facts.privatePaths ?? ["Private paths not searched"]),
        ...ticketNamed,
        ...(labels.sensitive ? ["The change is marked as private."] : []),
        ...(privateFound ? ["The reviewer found private text in the change."] : []),
      ],
    ),
    ...hit(
      "taken_back",
      "You already said no to this change, or its approval was taken back.",
      takenBack === true ? ["An earlier answer"] : [],
    ),
    ...hit(
      "earlier_answer_unknown",
      "Nobody can tell whether you already said no to this change.",
      takenBack === "unknown" ? ["An earlier answer"] : [],
    ),
    ...hit(
      "sent_back",
      "You sent this change back, and no review confirmed that this version follows your words.",
      sentBack === "unread" || (sentBack === "read" && reviews.length > 0) ? ["Your words to the agent"] : [],
    ),
    ...hit(
      "look_again",
      "You sent this change back and asked to see the next version yourself.",
      sentBack === "look" ? ["Your words to the agent"] : [],
    ),
    ...hit(
      "open_question",
      "The agent is waiting for your answer. Read the question in factory talk.",
      facts.unanswered ?? [],
    ),
    ...hit(
      "ticket_command",
      commands === "unreadable"
        ? "The ticket could not be read, so nobody knows which commands it names."
        : "A command that the ticket or the project's settings name did not pass on the agent's finished commit.",
      commands === "unreadable" ? ["The ticket's description"] : commands.flatMap(notPassed),
    ),
    ...reviews,
    ...hit("owner_answer", checkTalk, steers.length ? [] : answered),
    ...hit("open_finding", checkTalk, steers),
    ...hit("open_finding", "The gate found something that is still open.", open),
    ...hit(
      "unknown_finding",
      "The gate found something that has no rule here yet, so only you can answer it.",
      unknown,
    ),
  ];
}
