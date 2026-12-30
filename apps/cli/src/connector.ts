// How an agent of the user builds a connector: the guide and the check. Both work on this machine, with files of
// the repository read by their path: no login, no running factory and no call to the API.

import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectorCheckNotes, PROGRAM } from "@acharapakha/factory-contracts/words";
import { factoryHome } from "./commands.ts";
import type { Outcome, Verb } from "./index.ts";

const ports = fileURLToPath(new URL("../../../packages/ports/", import.meta.url));
export const CONNECTOR_GUIDE_KINDS = ["work-source", "worker-runtime", "code-host"] as const;
const KNOWN = `the known kinds are: ${CONNECTOR_GUIDE_KINDS.join(", ")}.`;
const LIMIT_MS = 120_000;
/** The report ends the output, so only the end is kept: a connector can log without end. */
const KEPT = 1_000_000;

const refused = (code: string, sentence: string) => ({ status: "refused", code, sentence }) as const;

/** The skill, the port and either the example or the runtime suites. */
function guide(kind: string): Outcome {
  if (!CONNECTOR_GUIDE_KINDS.some((known) => known === kind))
    return refused("unknown_kind", `There is no guide for this kind; ${KNOWN}`);
  const files = [
    "guide/build-connector/SKILL.md",
    `src/${kind}/index.ts`,
    ...(kind === "code-host" ? ["src/code-host/checks.ts", "src/conformance/code-host-stand-in.ts"] : []),
    ...(kind === "worker-runtime"
      ? ["src/worker-runtime/conformance.ts", "src/conformance/worker-runtime.ts", "src/conformance/provider.ts"]
      : ["connector.yaml", "index.ts", "conformance.ts"].map((name) => `guide/${kind}/${name}`)),
  ];
  if (!files.every((file) => fs.existsSync(path.join(ports, file))))
    return refused("guide_unavailable", `The guide's files are missing in ${ports}.`);
  const contents = files
    .map((file) => `===== packages/ports/${file} =====\n${fs.readFileSync(path.join(ports, file), "utf8")}`)
    .join("\n");
  const text =
    kind === "worker-runtime"
      ? `Use this import for RuntimeFault:\nimport { RuntimeFault } from ${JSON.stringify(path.join(ports, "src/worker-runtime/index.ts"))};\n\n${contents}`
      : contents;
  return { status: "ok", data: { guide: text }, text };
}

/** Runs the check script. Its output is collected, since standard output can belong to MCP. */
async function suite(kind: string, folder: string, collect: (part: string) => void) {
  // The script starts a process of its own for the suite, so the whole group is ended.
  const child = spawn(process.execPath, [path.join(ports, "scripts/check-connector.ts"), kind, folder], {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", collect);
  const end = () => {
    if (child.pid !== undefined && child.exitCode === null) process.kill(-child.pid, "SIGKILL");
  };
  // A group of its own gets no Ctrl-C from the terminal.
  const stop = (signal: NodeJS.Signals) => {
    end();
    process.kill(process.pid, signal);
  };
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const signal of signals) process.once(signal, stop);
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    end();
  }, LIMIT_MS);
  try {
    const [exit] = await once(child, "close");
    return { late, passed: exit === 0 };
  } finally {
    clearTimeout(timer);
    for (const signal of signals) process.off(signal, stop);
  }
}

async function check(
  id: string,
  show: (lines: readonly string[]) => void,
  env: NodeJS.ProcessEnv,
  run: typeof suite,
): Promise<Outcome> {
  // Such an ID can't lead out of the folder.
  if (!/^[a-z0-9-]+$/.test(id))
    return refused("invalid_connector_id", "An ID has only small letters, digits and hyphens.");
  const home = factoryHome(env);
  if (!home) return { status: "refused", code: "invalid_factory_home" };
  const folder = path.join(home, "own/connectors", id);
  if (!fs.existsSync(folder)) return refused("connector_missing", `There is no folder ${folder}.`);
  const file = path.join(folder, "connector.yaml");
  const kind = fs.existsSync(file) ? /^kind:[ \t]*(\S+)[ \t]*$/m.exec(fs.readFileSync(file, "utf8"))?.[1] : undefined;
  if (kind === undefined) return refused("kind_missing", `${file} needs a line \`kind: <kind>\`; ${KNOWN}`);
  if (!CONNECTOR_GUIDE_KINDS.some((known) => known === kind))
    return refused("unknown_kind", `${file} names an unknown kind; ${KNOWN}`);
  if (!fs.existsSync(path.join(ports, "scripts/check-connector.ts")))
    return refused("check_unavailable", `The check script is missing in ${ports}.`);

  let output = "";
  const { late, passed } = await run(kind, folder, (part) => {
    output = (output + part).slice(-KEPT);
  });
  if (late) return refused("check_timeout", `The check of ${id} took more than 2 minutes and was stopped.`);
  if (passed) {
    const { gaps, skipped } = connectorCheckNotes(kind, output);
    const text = `${skipped ? "Checked" : "All"} cases passed: ${id} (${kind}).${gaps ? ` Declared ${kind === "work-source" ? "tracker" : "code host"} gaps: ${gaps}.` : ""}${skipped ? ` ${skipped}` : ""}`;
    return { status: "ok", data: { passed, message: text }, text };
  }
  // The report ends with the failed cases. A folder that can't be checked gets one sentence instead.
  const failed = output.slice(Math.max(0, output.indexOf("✖ failing tests:")));
  // Stacks and times say nothing about what is wrong with the connector.
  show(
    failed
      .trim()
      .split("\n")
      .filter((line) => !/^\s+at /.test(line))
      .map((line) => line.replace(/ \([\d.]+ms\)/, "")),
  );
  return refused("check_failed", `The check of ${id} did not pass.`);
}

export type RunSuite = typeof suite;

export function connectorVerb(env: NodeJS.ProcessEnv = process.env, run: typeof suite = suite): Verb {
  const use = `use ${PROGRAM} connector guide <kind> or ${PROGRAM} connector check <id>`;
  return {
    name: "connector",
    usage: "guide <kind> | check <id>",
    summary: "Build your own connector: guide <kind> prints how, check <id> runs the suite on yours.",
    async run({ args, show }) {
      const [what, name, ...more] = args;
      if (name !== undefined && !more.length) {
        if (what === "guide") return guide(name);
        if (what === "check") return check(name, show, env, run);
      }
      return { status: "usage", message: use };
    },
  };
}
