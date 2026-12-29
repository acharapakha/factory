import { checkApps } from "./apps.ts";
import { checkBundles } from "./bundle.ts";
import { checkCalls } from "./calls.ts";
import { type CheckId, checkCharters, checkDevOnlyDependencies, type Finding } from "./checks.ts";
import { type Conformance, checkContracts } from "./contracts.ts";
import { checkImports } from "./imports.ts";
import { checkParity } from "./parity.ts";
import { checkProtectedOwners } from "./protected.ts";
import { checkPurity } from "./purity.ts";
import { discover, type Unit } from "./workspace.ts";

export type CheckOutcome =
  | { readonly kind: "passed"; readonly check: CheckId; readonly units: number }
  | { readonly kind: "failed"; readonly check: CheckId; readonly findings: readonly Finding[] }
  // The check could not run (no workspace, no units, unreadable input). Never a pass.
  | { readonly kind: "unavailable"; readonly check: CheckId; readonly reason: string };

/** A finished gate run: passed only when every check ran and found nothing. */
export interface GateRun {
  readonly conformance?: Conformance;
  readonly state: "passed" | "failed";
  readonly outcomes: readonly CheckOutcome[];
}

const RUN: Record<
  Exclude<CheckId, "C6">,
  (root: string, units: readonly Unit[]) => readonly Finding[] | Promise<readonly Finding[]>
> = {
  C1: checkCharters,
  C2: checkParity,
  C3: checkImports,
  C4: checkPurity,
  C5: checkCalls,
  C7: checkBundles,
  C8: checkApps,
  C9: checkDevOnlyDependencies,
  C10: checkProtectedOwners,
};

/** Runs the given checks over the workspace at `root`. Every check runs, so one run lists every finding. */
export interface Commands {
  imports?: Parameters<typeof checkImports>[2];
  lint?: Parameters<typeof checkPurity>[2];
  bundle?: Parameters<typeof checkBundles>[2];
  git?: Parameters<typeof import("./protected.ts").protectedSummary>[2];
}
export async function runGate(root: string, checks: readonly CheckId[], commands: Commands = {}): Promise<GateRun> {
  let units: readonly Unit[] = [];
  let reason: string | undefined;
  try {
    const found = discover(root);
    if (!found.ok) reason = found.error;
    else if (found.value.length === 0) reason = `no workspace packages under ${root}`;
    else units = found.value;
  } catch (error) {
    reason = `cannot read the workspace: ${error instanceof Error ? error.message : String(error)}`;
  }

  let conformance: Conformance | undefined;
  const outcomes: CheckOutcome[] = [];
  for (const check of checks) {
    if (reason !== undefined) {
      outcomes.push({ kind: "unavailable", check, reason });
      continue;
    }
    try {
      let findings: readonly Finding[];
      if (check === "C6") {
        ({ findings, conformance } = checkContracts(root, units));
      } else if (check === "C4") findings = checkPurity(root, units, commands.lint);
      else if (check === "C3") findings = await checkImports(root, units, commands.imports);
      else if (check === "C7") findings = await checkBundles(root, units, commands.bundle);
      else findings = await RUN[check](root, units);
      outcomes.push(
        findings.length === 0 ? { kind: "passed", check, units: units.length } : { kind: "failed", check, findings },
      );
    } catch (error) {
      outcomes.push({ kind: "unavailable", check, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return {
    state: outcomes.every((o) => o.kind === "passed") ? "passed" : "failed",
    outcomes,
    ...(conformance === undefined ? {} : { conformance }),
  };
}

/** One line per finding (`<check> <rule> <file>: <detail>`), per unavailable check, then the verdict. */
export function formatRun(run: GateRun): string {
  const lines: string[] = [];
  for (const outcome of run.outcomes) {
    if (outcome.kind === "failed") {
      for (const f of outcome.findings) lines.push(`${f.check} ${f.rule} ${f.file}: ${f.detail}`);
    } else if (outcome.kind === "unavailable") {
      lines.push(`${outcome.check} unavailable: ${outcome.reason}`);
    }
  }
  if (run.conformance) {
    for (const { name, rules } of run.conformance.features)
      lines.push(`C6 ${name} ${rules.length === 0 ? "passed" : `failed: ${rules.join(", ")}`}`);
    lines.push(`C6 pending obligations: ${run.conformance.pendingObligations.length}`);
    if (run.conformance.pending.length) lines.push(`C6 pending: ${run.conformance.pending.join(", ")}`);
  }
  const summary = run.outcomes.map((o) =>
    o.kind === "passed" ? `${o.check} passed (${o.units} units)` : `${o.check} ${o.kind}`,
  );
  lines.push(`boundaries ${run.state}: ${summary.join(", ")}`);
  return lines.join("\n");
}
