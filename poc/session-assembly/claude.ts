// PoC, throwaway: Claude Code. Run: node claude.ts
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { copy, dir, directive, type Mount, plant, put, repo, report, type Run, scratch, skill, staged, start } from "./lib.ts";

const skills = staged();
const promoted: readonly Mount[] = [
  { source: join(skills, ".agents/skills"), target: "/home/sandbox/.agents/skills", readOnly: true },
  { source: join(skills, ".claude/skills"), target: "/home/sandbox/.claude/skills", readOnly: true },
];
const managed: readonly Mount[] = [
  { source: join(skills, ".agents/skills"), target: "/etc/claude-code/.claude/skills", readOnly: true },
];
const addDir: readonly Mount[] = [{ source: skills, target: "/etc/factory/skills", readOnly: true }];
put(join(scratch, "plugin/.claude-plugin/plugin.json"), JSON.stringify({ name: "factory", version: "0.0.0", description: "PoC" }));
copy(join(skills, ".agents/skills"), join(scratch, "plugin/skills"));
const plugin: readonly Mount[] = [{ source: join(scratch, "plugin"), target: "/etc/factory/skills", readOnly: true }];
const env = { ANTHROPIC_BASE_URL: "http://gateway:8080", ANTHROPIC_AUTH_TOKEN: "fake-model-token" };
const args = ["-p", "--model", "haiku", "--permission-mode", "dontAsk", "--output-format", "stream-json", "--verbose"];
const allow = ["--allowedTools", "mcp__factory__factory_ping", "Skill"];
const ping = { name: "mcp__factory__factory_ping", input: { word: "claude" } };

async function pair(name: string, options: { readonly mounts?: readonly Mount[]; readonly flags?: readonly string[]; readonly late?: boolean; readonly cwd?: string; readonly tmpfs?: readonly string[]; readonly binary?: string }): Promise<void> {
  const workspace = repo(`claude-${name}`);
  const home = dir(join(scratch, `claude-${name}-home`));
  if (!options.late) plant(workspace);
  const run = (command: readonly string[]): Run => ({ cli: "claude", workspace, home, env, mounts: options.mounts ?? promoted, cwd: options.cwd, tmpfs: options.tmpfs, command });
  const id = randomUUID();
  const flags = options.flags ?? [];
  const base = [options.binary ?? "claude", ...args];
  const first = await start(run([...base, ...flags, "--session-id", id, directive(ping), ...allow]));
  report(`${name} fresh`, first, facts(first.stdout));
  if (options.late) plant(workspace);
  const second = await start(run([...base, ...flags, "--resume", id, directive(ping), ...allow]));
  report(`${name} resume`, second, facts(second.stdout));
  for (const target of ["shared-skill", "extra-agents", "extra-claude"]) {
    const invoked = await start(run([...base, ...flags, "--resume", id, directive({ name: "Skill", input: { skill: target } }), ...allow]));
    report(`${name} resume, Skill(${target})`, invoked, { result: toolResult(invoked.stdout) });
  }
}
const events = (stdout: string): readonly Record<string, any>[] => stdout.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
const facts = (stdout: string) => {
  const init = events(stdout).find((e) => e.subtype === "init");
  return { initSkills: (init?.skills ?? []).filter((s: string) => /shared|extra/.test(s)), initMcp: init?.mcp_servers, tool: toolResult(stdout), end: events(stdout).at(-1)?.result };
};
const toolResult = (stdout: string): unknown =>
  events(stdout).filter((e) => e.type === "user").flatMap((e) => e.message?.content ?? []).filter((c) => c.type === "tool_result").map((c) => JSON.stringify(c.content).slice(0, 160));

const only = process.argv[2];
const cases: Readonly<Record<string, () => Promise<void>>> = {
  // The wrapper's --setting-sources "" with the promoted skills in $HOME, as the image is today.
  "image-as-is": () => pair("image-as-is", {}),
  // Promoted skills in the managed (policy) directory, still with --setting-sources "".
  managed: () => pair("managed", { mounts: managed }),
  "managed-subdir": () => pair("managed-subdir", { mounts: managed, cwd: "/workspace/sub" }),
  "managed-late": () => pair("managed-late", { mounts: managed, late: true }),
  "plugin-dir": () => pair("plugin-dir", { mounts: plugin, flags: ["--plugin-dir", "/etc/factory/skills"] }),
  "add-dir": () => pair("add-dir", { mounts: addDir, flags: ["--add-dir", "/etc/factory/skills"] }),
  // Control: the CLI without the wrapper, so with every setting source. It must load the planted skills.
  control: () => pair("control", { binary: "/opt/claude-code/node_modules/.bin/claude" }),
};
if (only === "nested") {
  // Skills below the working directory: read a file there, then ask for the skill beside it.
  for (const binary of ["claude", "/opt/claude-code/node_modules/.bin/claude"]) {
    const workspace = repo("claude-nested");
    put(join(workspace, "sub/file.txt"), "x");
    skill(join(workspace, "sub/.claude/skills"), "extra-claude", "MK-CLAUDE-EXTRA");
    const home = dir(join(scratch, "claude-nested-home"));
    const id = randomUUID();
    const go = (command: readonly string[]) => start({ cli: "claude", workspace, home, env, mounts: managed, command });
    const read = await go([binary, ...args, "--session-id", id, directive({ name: "Read", input: { file_path: "/workspace/sub/file.txt" } }), ...allow, "Read"]);
    report(`nested ${binary}, Read`, read, { result: toolResult(read.stdout) });
    const invoked = await go([binary, ...args, "--resume", id, directive({ name: "Skill", input: { skill: "extra-claude" } }), ...allow]);
    report(`nested ${binary}, Skill(extra-claude)`, invoked, { result: toolResult(invoked.stdout) });
  }
}
for (const [name, run] of Object.entries(cases)) if (only === undefined || only === name) await run();
