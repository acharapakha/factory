// The contracts gate: named checks over the package tree, each returning findings.
// Dev-only: not exported, run through cli.ts.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type DocumentSource, documentsFreshness } from "./documents.ts";
import { EVENTS_DOCUMENTS, eventsCheck } from "./events.ts";
import { fixtures } from "./fixtures.ts";
import { frozen } from "./frozen.ts";
import { freshness, settingsCheck } from "./generate.ts";
import { HTTP_DOCUMENTS, httpCheck } from "./http.ts";
import { machinesCheck } from "./machines.ts";
import { PACK_DOCUMENTS, packsCheck } from "./packs.ts";
import { profile } from "./profile.ts";
import { TEMPORAL_DOCUMENTS, temporalCheck } from "./temporal.ts";
import { TOOLS_DOCUMENTS, toolsCheck } from "./tools.ts";
import { workStates } from "./work-states.ts";

/** One fault, printed as `<check> <rule> <file>: <what>. <fix>`. */
export interface Finding {
  readonly check: string;
  readonly rule: string;
  /** Path relative to the package root. */
  readonly file: string;
  /** What is wrong, with no closing period. */
  readonly what: string;
  /** How to fix it, with no closing period. */
  readonly fix: string;
}

export function formatFinding(f: Finding): string {
  return `${f.check} ${f.rule} ${f.file}: ${f.what}. ${f.fix}`;
}

type Check = (root: string, report?: (line: string) => void) => readonly Finding[] | Promise<readonly Finding[]>;

function readManifest(root: string): { readonly exports?: unknown } {
  const path = join(root, "package.json");
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${path} is not a JSON object`);
  }
  return parsed;
}

/** Every entry in `exports` points at a file that exists. */
const layout: Check = (root) => {
  const { exports } = readManifest(root);
  if (typeof exports !== "object" || exports === null || Array.isArray(exports)) {
    throw new Error(`${join(root, "package.json")} has no exports map`);
  }
  return Object.entries(exports).flatMap(([entry, target]): Finding[] => {
    if (typeof target === "string" && existsSync(join(root, target))) return [];
    return [
      {
        check: "layout",
        rule: "entry-missing",
        file: "package.json",
        what:
          typeof target === "string"
            ? `export ${entry} points at ${target}, which does not exist`
            : `export ${entry} is not a single file path`,
        fix: "Create the file, or remove the entry from exports and from the charter's entries",
      },
    ];
  });
};

/** The catalogues documents/ is built from. */
export const DOCUMENT_SOURCES: readonly DocumentSource[] = [
  EVENTS_DOCUMENTS,
  TOOLS_DOCUMENTS,
  HTTP_DOCUMENTS,
  TEMPORAL_DOCUMENTS,
  PACK_DOCUMENTS,
];

/** Registered checks, in run order. Later tickets add digest vectors and the rest. */
export const CHECKS: ReadonlyMap<string, Check> = new Map<string, Check>([
  ["layout", layout],
  ["profile", profile],
  ["settings", settingsCheck],
  [
    "freshness",
    async (root) => {
      // Stale inputs must be regenerated before comparing the artifacts built from them.
      const stale = workStates(root);
      return stale.length ? stale : [...(await freshness(root)), ...documentsFreshness(root, DOCUMENT_SOURCES)];
    },
  ],
  ["fixtures", fixtures],
  ["frozen", frozen],
  ["events", (root) => eventsCheck(root)],
  ["tools", (root) => toolsCheck(root)],
  ["http", httpCheck],
  ["packs", packsCheck],
  ["temporal", (root) => temporalCheck(root)],
  ["machines", machinesCheck],
]);

/** Runs the named check, or every check, in order. The caller rejects unknown names first. */
export async function runChecks(
  root: string,
  only: string | undefined,
  report?: (line: string) => void,
): Promise<readonly Finding[]> {
  const findings: Finding[] = [];
  for (const [name, check] of CHECKS) {
    if (only === undefined || name === only) findings.push(...(await check(root, report)));
  }
  return findings;
}
