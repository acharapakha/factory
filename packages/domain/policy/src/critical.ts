// Which changes must wait for their owner, by fixed rules: above all what can't be taken back. Nothing here judges by
// meaning, and what can't be read counts as critical.
import type { CriticalMark, GateAssessment, Labels } from "@acharapakha/factory-contracts";
import { matchProtected } from "./compile.ts";
import { MODE_GUARD_REASON, modeGuard } from "./mode-guard.ts";

/** One file that differs between two commits. A renamed file is one removed and one added. */
export interface ChangedFile {
  readonly path: string;
  readonly change: "added" | "changed" | "removed";
  /** The texts, for a file where `contentMatters`. One that should be there and isn't could not be read. */
  readonly before?: string;
  readonly after?: string;
}
export type CriticalHit = CriticalMark["hits"][number];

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
  matchProtected([path], [...PUBLISHED, ...PACKAGES, ...WORKFLOWS]).length > 0;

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
  function covers(a: Json, b: Json | undefined): boolean {
    steps += 1;
    if (steps > MAX_STEPS) throw new RangeError("Too many steps");
    if (isList(a)) {
      if (!isList(b)) return false;
      const same = new Set(b.map((entry) => JSON.stringify(entry)));
      return a.every((entry) => same.has(JSON.stringify(entry)) || b.some((other) => covers(entry, other)));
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

/** The lines of `text` that `other` doesn't have, or has less often. */
function linesOnlyIn(text: string, other: string): string[] {
  const left = new Map<string, number>();
  for (const line of other.split("\n")) left.set(line.trim(), (left.get(line.trim()) ?? 0) + 1);
  return text.split("\n").flatMap((raw) => {
    const line = raw.trim();
    const count = left.get(line) ?? 0;
    left.set(line, count - 1);
    return count > 0 || line === "" ? [] : [line];
  });
}

function breaks({ path, change, before = "", after = "" }: ChangedFile): boolean {
  if (change === "added") return false;
  if (change === "removed") return true;
  if (!/\.json$/i.test(path)) return linesOnlyIn(before, after).length > 0;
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

/** What lets a workflow act outside the repository, or gives it something to act with. */
const REACHES_OUT =
  /\bsecrets\b|id-token|:\s*["']?write\b|write-all|pull_request_target|self-hosted|environment["']?\s*:|\bpublish\b|\b(?:docker|git)\s+push\b/i;
const reachesOut = ({ before = "", after = "" }: ChangedFile) =>
  linesOnlyIn(after, before).some((line) => !line.startsWith("#") && REACHES_OUT.test(line));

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
    rule: "outside_effect",
    reason: "It gives a workflow new secrets, rights or a way to act outside the repository.",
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
    find: (files) => pathsOf(files.filter(unread)),
  },
  {
    rule: "mode_guard",
    reason: MODE_GUARD_REASON,
    find: (files) => modeGuard(files, (globs) => matching(files, globs)),
  },
];

const hit = (rule: string, reason: string, subjects: readonly string[]): CriticalHit[] =>
  subjects.length === 0
    ? []
    : [{ rule, reason, subjects: subjects.slice(0, SUBJECT_LIMIT), subjectCount: subjects.length }];

/** What the files of a change say. `criticalPaths` can only add. */
export const criticalChange = (files: readonly ChangedFile[], criticalPaths: readonly string[] = []): CriticalHit[] =>
  RULES.flatMap(({ rule, reason, find }) => hit(rule, reason, find(files, criticalPaths)));

export interface CriticalGateFacts {
  readonly findings: GateAssessment["findings"];
  readonly labels: Labels;
  /** The ticket of the work and its comments. Text from anywhere else is not the owner's own request. */
  readonly ownSources: readonly string[];
  /** Places in the change that name its private ticket. */
  readonly ticketNamed: readonly string[];
  /** The owner said no to this change, or took an approval of it back. */
  readonly takenBack: boolean;
}

/** Findings that every change of such a project has, or that a rule above judges by itself. */
const USUAL = new Set(["O1", "O2", "O4", "O5"]);
/** No work type has these yet. */
const NOT_THERE_YET = new Set(["validation_report", "declared_scope"]);

/** What the gate knows besides the files. A finding of a kind that is new here is critical. */
export function criticalFindings(facts: CriticalGateFacts): CriticalHit[] {
  const { findings, labels, ownSources, ticketNamed, takenBack } = facts;
  const open = findings.flatMap(({ rule, code, subjects, subjectCount }) => {
    if (USUAL.has(rule)) return [];
    if (rule === "O3")
      return labels.uSources.filter((source) => !ownSources.includes(source)).map((source) => `${code}: ${source}`);
    const known = subjects.length > 0 && subjects.length === subjectCount;
    const open = rule === "O7" ? subjects.filter((name) => !NOT_THERE_YET.has(name)) : subjects;
    if (rule === "O7" && known && open.length === 0) return [];
    return open.length > 0 ? open.map((subject) => `${code}: ${subject}`) : [code];
  });
  return [
    ...hit("private_text", "Private text would be published, and nobody can take that back.", [
      ...ticketNamed,
      ...(labels.sensitive ? ["The change is marked as private."] : []),
    ]),
    ...hit(
      "taken_back",
      "You already said no to this change or took its approval back.",
      takenBack ? ["An earlier answer"] : [],
    ),
    ...hit("open_finding", "The gate found something that only you can answer.", open),
  ];
}
