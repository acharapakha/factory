import type { ChangedFile } from "./critical.ts";

/**
 * A default of its own: a change to what decides which changes need the owner. It can be taken back, so it is no
 * one-way door. To drop the rule, delete this file and its entry in the list of rules.
 */
export const MODE_GUARD_REASON =
  "It changes the rules that decide which changes need you. It can be taken back, but until then those rules could let anything through.";

const GUARDED = [
  "packages/domain/policy/src/critical.ts",
  "packages/domain/policy/src/mode-guard.ts",
  "packages/domain/policy/src/approval.ts",
  "packages/domain/decisions/src/**",
  "packages/features/ship/src/activities/assess.ts",
  "packages/connectors/github/src/changed-files.ts",
  "packages/packs/pack-core/roles/validator.yaml",
  "scripts/critical-changes.ts",
];
const GATE = "ci-ok";

/** The jobs that the job `ci-ok` waits for. Null when the file has no such job or its list can't be read. */
function gateNeeds(text: string | undefined): string[] | null {
  const lines = (text ?? "").split(/\r?\n/).map((line) => line.replace(/(^|\s)#.*$/, "").trimEnd());
  const start = lines.indexOf(`  ${GATE}:`);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}\S/.test(line));
  const job = (end < 0 ? rest : rest.slice(0, end)).join("\n");
  const [, inline, block] = /^ {4}needs:(?:\s*\[([\w\s,-]*)\]$|((?:\n {4,6}- +[\w-]+$)+))/m.exec(job) ?? [];
  if (inline !== undefined) return inline.split(",").flatMap((name) => name.trim() || []);
  return block?.match(/[\w-]+$/gm) ?? null;
}

export function modeGuard(files: readonly ChangedFile[], matching: (globs: readonly string[]) => string[]): string[] {
  const loosened = files.flatMap(({ path, before, after }) => {
    if (!path.startsWith(".github/workflows/") || !before?.includes(`${GATE}:`)) return [];
    const needed = gateNeeds(before);
    const now = gateNeeds(after);
    if (!needed || !now) return [`${path}: the list of ${GATE} can't be read`];
    return needed.filter((name) => !now.includes(name)).map((name) => `${path}: ${GATE} no longer needs ${name}`);
  });
  return [...matching(GUARDED), ...loosened];
}
