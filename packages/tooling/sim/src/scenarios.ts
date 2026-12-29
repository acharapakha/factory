// `sim scenarios`: runs every cross-machine scenario, one `statechart simulate --from` call per
// step, then fires every declared transition once and checks one rejected event per machine.
// Prints the traces as Markdown; fails when a step ends somewhere unexpected, an event is refused
// unexpectedly, a negative rerun still passes, or a transition does not fire as declared.

import { readFileSync } from "node:fs";
import { readMachine } from "./generate.ts";
import { type Machine, parseJsonStrict } from "./machine.ts";
import { transitionIds } from "./render.ts";
import { type Guards, parseScenario, type RowKey, type Scenario, type Step } from "./scenario.ts";
import { statechart } from "./statechart.ts";
import { discover, type MachineFile, relPath } from "./workspace.ts";

interface Loaded {
  readonly file: MachineFile;
  readonly machine: Machine;
}

interface Live {
  readonly m: string;
  readonly machine: Machine;
  readonly path: string;
  state: string;
  inv: RowKey | undefined;
  readonly scopes: readonly string[] | undefined;
}

interface Tally {
  steps: number;
  unexpectedReject: number;
  expectedReject: number;
  expectFail: number;
}

interface Ctx {
  readonly inst: Map<string, Live>;
  /** Invocation rows, keyed `<approval>/<scope>`: reserved, consumed or released. */
  readonly rows: Map<string, string>;
}

type Coverage = Map<string, Set<string>>;

// A finalCheck step derives the receipt event and the operation event from seven boolean fields;
// they are never written by hand.
const FINAL_CHECK_FIELDS = [
  "generationValid",
  "targetPreconditionsMatch",
  "digestMatches",
  "audienceMatches",
  "conditionsSatisfied",
  "revocationClear",
  "approvalValid",
] as const;
/** A row in either state holds the approval for its scope. */
const ACTIVE = new Set(["reserved", "consumed"]);

class ScenarioError extends Error {}

function live(ctx: Ctx, alias: string): Live {
  const found = ctx.inst.get(alias);
  if (found === undefined) throw new ScenarioError(`no instance "${alias}"`);
  return found;
}

function deriveFinalCheck(fc: Readonly<Record<string, boolean>>): {
  result: string;
  unmet: string[];
  receipt: string;
  op: string | null;
} {
  const missing = FINAL_CHECK_FIELDS.filter((f) => typeof fc[f] !== "boolean");
  if (missing.length > 0) throw new ScenarioError(`finalCheck needs boolean ${missing.join(", ")}`);
  const unmet = FINAL_CHECK_FIELDS.filter((f) => fc[f] !== true);
  if (unmet.length === 0) return { result: "allowed", unmet, receipt: "final_check_allowed", op: null };
  if (unmet.length === 1 && unmet[0] === "conditionsSatisfied") {
    return { result: "denied", unmet, receipt: "final_check_condition_unmet", op: "step_condition_unmet" };
  }
  return { result: "denied", unmet, receipt: "final_check_denied", op: "step_denied" };
}

function expandFinalCheck(st: Extract<Step, { kind: "finalCheck" }>, ctx: Ctx): Step[] {
  const fc: Record<string, boolean> = { ...st.finalCheck };
  const bind = st.inv ?? (st.step === undefined ? undefined : live(ctx, st.step).inv);
  let src = "";
  if (bind !== undefined) {
    // When the step scope is bound, the approval is valid for it while the approval is approved
    // and its row for that scope is neither reserved nor consumed.
    if ("approvalValid" in fc) {
      throw new ScenarioError(
        "finalCheck.approvalValid is derived from the invocation rows when the step scope is bound",
      );
    }
    const [apr, scope] = bind;
    const row = ctx.rows.get(`${apr}/${scope}`);
    const approval = live(ctx, apr);
    fc.approvalValid = approval.state === "approved" && !(row !== undefined && ACTIVE.has(row));
    src = ` [approvalValid from ${apr}=${approval.state}, row ${apr}/${scope}=${row ?? "none"}]`;
  }
  const d = deriveFinalCheck(fc);
  const exp = st.expect ?? {};
  const unmet = d.unmet.length > 0 ? ` (false: ${d.unmet.join(", ")})` : "";
  const out: Step[] = [
    {
      kind: "note",
      note: `FinalCheck result=${d.result}${unmet} → receipt ${d.receipt}${d.op === null ? "" : `, operation ${d.op}`} (derived)${src}`,
    },
  ];
  for (const alias of [st.auth, st.step]) {
    if (alias !== undefined) out.push({ kind: "event", i: alias, e: d.receipt, expect: exp[alias] });
  }
  if (st.op !== undefined && d.op !== null) {
    const want = exp[st.op];
    out.push({ kind: "event", i: st.op, e: d.op, g: st.g, expect: want });
    if (want !== undefined) {
      out.push({
        kind: "assert",
        assert: { [st.op]: want },
        why: "operation state follows from the FinalCheck outcome",
      });
    }
  }
  return out;
}

/**
 * An instance bound to a row writes it: `dispatch_started` reserves it; reaching `observed` or
 * `verified` consumes a reserved row; a definite failure or authoritative absence releases it.
 */
function writeRow(ctx: Ctx, I: Live, event: string, to: string, lines: string[], res: Tally): void {
  if (I.inv === undefined) return;
  const key = I.inv.join("/");
  const row = ctx.rows.get(key);
  let next: string | null = null;
  if (event === "dispatch_started") {
    if (row !== undefined && ACTIVE.has(row)) {
      lines.push(`  !! row ${key} is already ${row}: a second reservation`);
      res.expectFail++;
      return;
    }
    next = "reserved";
  } else if ((to === "observed" || to === "verified") && row === "reserved") next = "consumed";
  else if ((event === "call_failed_definitely" || event === "probe_absent_authoritative") && row === "reserved") {
    next = "released";
  }
  if (next !== null) {
    ctx.rows.set(key, next);
    lines.push(`  row ${key}: ${row ?? "none"} → ${next}`);
  }
}

const lastLine = (out: string): string => out.trim().split("\n").pop() ?? "";

/** The simulator's own refusal of `event` in `state`, as its last line states it for a one-event run. */
function rejectedBy(out: string, state: string, event: string): boolean {
  return lastLine(out).startsWith(
    `statechart: step 1: state ${JSON.stringify(state)} does not accept event ${JSON.stringify(event)};`,
  );
}

const guardArgs = (g: Guards): string[] => Object.entries(g).flatMap(([k, v]) => ["--guard", `${k}=${v}`]);

/**
 * The id of the transition the tool took: the first for this state and event, in file order,
 * that is unguarded or whose guard is true. It must enter the state the tool reported.
 */
function firedId(m: Machine, from: string, event: string, g: Guards, to: string): string {
  const ids = transitionIds(m);
  const index = m.transitions.findIndex(
    (t) => t.from === from && t.event === event && (t.guard === undefined || g[t.guard] === true),
  );
  const t = m.transitions[index];
  const id = ids[index];
  if (t === undefined || id === undefined || t.to !== to) {
    throw new ScenarioError(`the tool went ${from} --${event}--> ${to}, which no transition of the file explains`);
  }
  return id;
}

interface ScenarioRun {
  readonly lines: string[];
  readonly res: Tally;
  readonly inst: Map<string, Live>;
}

async function runScenario(
  s: Scenario,
  machines: ReadonlyMap<string, Loaded>,
  covered: Coverage | null,
  tool: typeof statechart,
  drop?: { readonly dropRow: string; readonly afterStep: string },
): Promise<ScenarioRun> {
  const ctx: Ctx = { inst: new Map(), rows: new Map() };
  for (const [alias, spec] of Object.entries(s.instances)) {
    const loaded = machines.get(spec.m);
    if (loaded === undefined) throw new ScenarioError(`instance "${alias}": no machine "${spec.m}"`);
    ctx.inst.set(alias, {
      m: spec.m,
      machine: loaded.machine,
      path: loaded.file.path,
      state: spec.from ?? loaded.machine.initial,
      inv: spec.inv,
      scopes: spec.scopes,
    });
  }
  const lines: string[] = [];
  const res: Tally = { steps: 0, unexpectedReject: 0, expectedReject: 0, expectFail: 0 };
  const queue: Step[] = [...s.steps];
  for (let st = queue.shift(); st !== undefined; st = queue.shift()) {
    if (drop !== undefined && st.id === drop.afterStep) {
      ctx.rows.delete(drop.dropRow);
      lines.push(`  # NEGATIVE: row ${drop.dropRow} dropped`);
    }
    if (st.kind === "finalCheck") {
      queue.unshift(...expandFinalCheck(st, ctx));
      continue;
    }
    if (st.kind === "bind") {
      live(ctx, st.bind).inv = st.inv;
      lines.push(`  # ${st.bind} bound to row ${st.inv.join("/")}${st.note === undefined ? "" : ` — ${st.note}`}`);
      continue;
    }
    if (st.kind === "assertInv") {
      for (const [k, want] of Object.entries(st.assertInv)) {
        const ok = ctx.rows.get(k) === want;
        if (!ok) res.expectFail++;
        const verdict = ok ? "ok" : `FAILED (is ${ctx.rows.get(k) ?? "none"})`;
        lines.push(`  ASSERT row ${k}=${want}: ${verdict}${st.why === undefined ? "" : ` — ${st.why}`}`);
      }
      continue;
    }
    if (st.kind === "note") {
      lines.push(`  # ${st.note}`);
      continue;
    }
    if (st.kind === "assert") {
      for (const [a, want] of Object.entries(st.assert)) {
        const is = live(ctx, a).state;
        const ok = is === want;
        if (!ok) res.expectFail++;
        lines.push(
          `  ASSERT ${a}=${want}: ${ok ? "ok" : `FAILED (is ${is})`}${st.why === undefined ? "" : ` — ${st.why}`}`,
        );
      }
      continue;
    }
    res.steps++;
    const I = live(ctx, st.i);
    const g: Record<string, boolean> = { ...st.g };
    if (I.scopes !== undefined && st.e === "step_consumed") {
      if ("scopes_remain" in g) throw new ScenarioError(`${st.i}: scopes_remain is derived from the invocation rows`);
      g.scopes_remain = I.scopes.some((scope) => ctx.rows.get(`${st.i}/${scope}`) !== "consumed");
    }
    const r = await tool(["simulate", I.path, st.e, "--from", I.state, ...guardArgs(g)]);
    const tag = `${st.i}(${I.m})`;
    if (r.code === 0) {
      const endLine = r.out
        .trim()
        .split("\n")
        .find((l) => l.startsWith("end: "));
      if (endLine === undefined) throw new ScenarioError(`no end line in: ${r.out}`);
      const to = endLine.slice(5).replace(" (final)", "").trim();
      const gs = Object.entries(g)
        .map(([k, v]) => `${k}=${v}`)
        .join(",");
      let line = `  ${tag}: ${I.state} --${st.e}${gs === "" ? "" : `[${gs}]`}--> ${to}`;
      if (st.reject === true) {
        line += "   !! expected a rejection";
        res.expectFail++;
      }
      if (covered !== null) {
        const set = covered.get(I.m) ?? new Set<string>();
        covered.set(I.m, set);
        set.add(firedId(I.machine, I.state, st.e, g, to));
      }
      I.state = to;
      if (st.expect !== undefined && st.expect !== to) {
        line += `   !! expected ${st.expect}`;
        res.expectFail++;
      }
      if (st.note !== undefined) line += `   # ${st.note}`;
      lines.push(line);
      writeRow(ctx, I, st.e, to, lines, res);
    } else {
      const msg = lastLine(r.out).replace(/^statechart: /, "");
      if (st.reject === true && r.code === 1 && rejectedBy(r.out, I.state, st.e)) {
        res.expectedReject++;
        const note = st.note === undefined ? "" : `   # ${st.note}`;
        lines.push(
          `  ${tag}: REJECTED in ${I.state} on ${st.e} (by design) — tool: ${msg.replace(/^step 1: /, "")}${note}`,
        );
      } else {
        res.unexpectedReject++;
        lines.push(`  ${tag}: !! UNEXPECTED: ${msg}`);
      }
    }
  }
  return { lines, res, inst: ctx.inst };
}

interface TransitionRun {
  readonly name: string;
  readonly fired: number;
  readonly total: number;
  readonly fails: readonly string[];
  readonly rejection: string;
  readonly rejectionOk: boolean;
}

/**
 * Fires each declared transition once from its source state (its guard true, earlier guards for
 * the same state and event false), and checks one rejected event: the first non-final state's
 * first event it does not accept.
 */
async function transitionsOf({ file, machine: m }: Loaded, tool: typeof statechart): Promise<TransitionRun> {
  const runs = m.transitions.map((t, idx) => {
    const args = ["simulate", file.path, t.event, "--from", t.from, "--expect", t.to];
    for (const u of m.transitions.slice(0, idx)) {
      if (u.from === t.from && u.event === t.event && u.guard !== undefined) args.push("--guard", `${u.guard}=false`);
    }
    if (t.guard !== undefined) args.push("--guard", `${t.guard}=true`);
    return tool(args);
  });
  let rejected: { state: string; event: string } | undefined;
  for (const state of m.states) {
    if (m.final.includes(state)) continue;
    const event = m.events.find((e) => !m.transitions.some((t) => t.from === state && t.event === e));
    if (event !== undefined) {
      rejected = { state, event };
      break;
    }
  }
  const results = await Promise.all(runs);
  const fails: string[] = [];
  results.forEach((r, idx) => {
    const t = m.transitions[idx];
    if (r.code !== 0 && t !== undefined) {
      fails.push(`${t.from} --${t.event}${t.guard === undefined ? "" : `[${t.guard}]`}--> ${t.to}: ${lastLine(r.out)}`);
    }
  });
  let rejection = "n/a";
  let rejectionOk = true;
  if (rejected !== undefined) {
    const r = await tool(["simulate", file.path, rejected.event, "--from", rejected.state]);
    rejectionOk = r.code === 1 && rejectedBy(r.out, rejected.state, rejected.event);
    rejection = rejectionOk ? `\`${rejected.event}\` in \`${rejected.state}\` rejected` : `UNEXPECTED: ${r.out.trim()}`;
  }
  return {
    name: file.name,
    fired: results.length - fails.length,
    total: results.length,
    fails,
    rejection,
    rejectionOk,
  };
}

export interface ScenariosRun {
  readonly report: string;
  readonly passed: boolean;
  readonly verdict: string;
}

export async function runScenarios(root: string, tool = statechart): Promise<ScenariosRun> {
  const ws = discover(root);
  const errors: string[] = [];
  const machines = new Map<string, Loaded>();
  for (const file of ws.machines) {
    const parsed = readMachine(file);
    if (!parsed.ok) errors.push(`${file.rel}: machine-file: ${parsed.error}`);
    else if (machines.has(file.name)) errors.push(`${file.rel}: unique-name: "${file.name}" is defined twice`);
    else machines.set(file.name, { file, machine: parsed.value });
  }
  const scenarios: { rel: string; s: Scenario }[] = [];
  for (const path of ws.scenarios) {
    const rel = relPath(root, path);
    const json = parseJsonStrict(readFileSync(path, "utf8"));
    if (!json.ok) {
      errors.push(`${rel}: scenario-file: ${json.error}`);
      continue;
    }
    const parsed = parseScenario(json.value);
    if (parsed.ok) scenarios.push({ rel, s: parsed.value });
    else errors.push(`${rel}: scenario-file: ${parsed.error}`);
  }
  if (errors.length > 0) {
    return {
      report: errors.join("\n"),
      passed: false,
      verdict: `sim scenarios failed: ${errors.length} unreadable file(s)`,
    };
  }

  const covered: Coverage = new Map();
  const outcomes = await Promise.all(
    scenarios.map(async ({ rel, s }) => {
      try {
        const run = await runScenario(s, machines, covered, tool);
        let negativeOk = true;
        if (s.negative !== undefined) {
          const n = (await runScenario(s, machines, null, tool, s.negative)).res;
          const bad = n.expectFail + n.unexpectedReject;
          negativeOk = bad > 0;
          run.lines.push(
            "",
            `NEGATIVE CHECK (row ${s.negative.dropRow} dropped at step ${s.negative.afterStep}): ${bad} failure(s) — ${
              negativeOk ? "ok, the scenario depends on the row" : "FAILED: the scenario passes without the row"
            }`,
          );
        }
        return { rel, s, run, negativeOk, error: null };
      } catch (error) {
        if (error instanceof ScenarioError) return { rel, s, run: null, negativeOk: true, error: error.message };
        throw error;
      }
    }),
  );
  const transitions = await Promise.all([...machines.values()].map((machine) => transitionsOf(machine, tool)));

  let md = "# Cross-machine scenario traces (generated by `sim scenarios`)\n\n";
  md +=
    "Each step is one `statechart simulate <machine> <event> --from <state> [--guard g=v]` call.\n`REJECTED` = the tool refused the event in that state.\n\n";
  const failed: string[] = [];
  let steps = 0;
  for (const { rel, s, run, negativeOk, error } of outcomes) {
    if (run === null) {
      failed.push(`${s.id} (${rel}: ${error})`);
      md += `## ${s.id} · ${s.source} · ${s.title}\n\n!! ${error}\n\n`;
      continue;
    }
    steps += run.res.steps;
    if (run.res.expectFail + run.res.unexpectedReject > 0 || !negativeOk) failed.push(s.id);
    const insts = [...run.inst].map(([a, v]) => `\`${a}\`=${v.m}`).join(", ");
    const finals = [...run.inst].map(([a, v]) => `${a}=${v.state}`).join(" ");
    md += `## ${s.id} · ${s.source} · ${s.title}\n\nMachines: ${insts}\n\n\`\`\`\n${run.lines.join("\n")}\n\nfinal: ${finals}\n\`\`\`\n\n`;
    md += "| Must hold | Verdict | Evidence |\n|---|---|---|\n";
    for (const h of s.mustHold) md += `| ${h.text} | ${h.verdict} | ${h.why} |\n`;
    md += "\n";
  }
  md +=
    "## Transition coverage by the cross-machine traces\n\n| Machine | Transitions exercised / declared |\n|---|---|\n";
  for (const { file, machine } of [...machines.values()].sort((a, b) => a.file.name.localeCompare(b.file.name))) {
    const decl = new Set(transitionIds(machine));
    const hit = [...(covered.get(file.name) ?? [])].filter((k) => decl.has(k)).length;
    md += `| ${file.name} | ${hit}/${decl.size} |\n`;
  }

  md +=
    "\n# Per-transition simulation\n\n| Machine | Transitions fired as declared | Shadowed or failing | Rejected-event check |\n|---|---|---|---|\n";
  let badTransitions = 0;
  for (const t of transitions.sort((a, b) => a.name.localeCompare(b.name))) {
    md += `| ${t.name} | ${t.fired}/${t.total} | ${t.fails.length > 0 ? t.fails.join("<br>") : "—"} | ${t.rejection} |\n`;
    badTransitions += t.fails.length + (t.rejectionOk ? 0 : 1);
  }

  const passed = failed.length === 0 && badTransitions === 0;
  const counts = `${scenarios.length} scenarios, ${steps} steps, ${machines.size} machines`;
  const verdict = passed
    ? `sim scenarios passed: ${counts}`
    : `sim scenarios failed (${counts}): ${[
        ...(failed.length > 0 ? [`scenarios ${failed.join(", ")}`] : []),
        ...(badTransitions > 0 ? [`${badTransitions} transition finding(s)`] : []),
      ].join("; ")}`;
  return { report: md, passed, verdict };
}
