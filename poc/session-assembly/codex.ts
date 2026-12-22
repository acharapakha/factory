// PoC, throwaway: Codex. Run: node codex.ts [case]
// `-s read-only` throughout: no shell command is asked for, so its sandbox is never needed or bypassed.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { dir, directive, type Mount, plant, put, repo, report, type Run, type Seen, scratch, staged, start } from "./lib.ts";

const skills = staged();
const home: Mount = { source: join(skills, ".agents/skills"), target: "/home/sandbox/.agents/skills", readOnly: true };
const admin: Mount = { source: join(skills, ".agents/skills"), target: "/etc/codex/skills", readOnly: true };

const config = (extra: string): string => `check_for_update_on_startup = false
model = "gpt-6.3-astra"
model_provider = "stub"
web_search = "disabled"
${extra.includes("PRE\n") ? (extra.split("PRE\n")[0] ?? "") : ""}
[model_providers.stub]
name = "stub"
base_url = "http://gateway:8080/v1"
env_key = "STUB_MODEL_KEY"
wire_api = "responses"
[mcp_servers.factory]
url = "http://gateway:8080/mcp/v1"
bearer_token_env_var = "FACTORY_RUN_TOKEN"
default_tools_approval_mode = "approve"
${extra.includes("PRE\n") ? (extra.split("PRE\n")[1] ?? "") : extra}
`;
interface Options {
  readonly promoted?: Mount;
  readonly extra?: string;
  /** The MCP server's `url` as written in config.toml. */
  readonly url?: string;
  readonly flags?: readonly string[];
  readonly late?: boolean;
  readonly cwd?: string;
  readonly tmpfs?: readonly string[];
}
const events = (stdout: string): readonly Record<string, any>[] => stdout.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
const facts = (stdout: string, stderr: string) => ({
  thread: events(stdout).find((e) => e.type === "thread.started")?.thread_id,
  tool: events(stdout).filter((e) => e.type === "item.completed" && e.item?.type === "mcp_tool_call").map((e) => `${e.item.server}/${e.item.tool} ${e.item.status}`),
  end: events(stdout).findLast((e) => e.item?.type === "agent_message")?.item.text,
  stderr: stderr.split("\n").filter((l) => /warn|error|trust/i.test(l)).slice(0, 4).map((l) => l.slice(0, 220)),
});
/** The skill catalogs in the last model request: Codex lists names and paths, not descriptions. */
const catalog = (seen: readonly Seen[]): readonly string[] => {
  const body = seen.filter((s) => s.kind === "model").at(-1)?.body ?? "";
  return [...body.matchAll(/<skills_instructions>.*?<\/skills_instructions>/gs)].map((m) => {
    const roots = new Map([...m[0].matchAll(/`(r\d+)` = `([^`]+)`/g)].map((r) => [r[1], r[2]]));
    return [...m[0].matchAll(/- ((?:shared|extra)-[a-z]+):.*?\(file: (r\d+)?([^)]*)\)/g)]
      .map((e) => `${roots.get(e[2] ?? "") ?? e[2] ?? ""}${e[3]}`)
      .join(" + ");
  });
};
const ping = { name: "factory_ping", input: { namespace: "mcp__factory", arguments: { word: "codex" } } };

async function pair(name: string, options: Options): Promise<void> {
  const workspace = repo(`codex-${name}`);
  const homeDir = dir(join(scratch, `codex-${name}-home`));
  const template = join(scratch, `codex-${name}.toml`);
  put(template, config(options.extra ?? "").replace("http://gateway:8080/mcp/v1", () => options.url ?? "http://gateway:8080/mcp/v1"));
  if (!options.late) plant(workspace);
  const run = (command: readonly string[]): Run => ({
    cli: "codex",
    workspace,
    home: homeDir,
    env: { STUB_MODEL_KEY: "fake-model-token" },
    mounts: [options.promoted ?? home, { source: template, target: "/etc/factory/harness/.codex/config.toml", readOnly: true }],
    cwd: options.cwd,
    tmpfs: options.tmpfs,
    command,
  });
  const flags = options.flags ?? [];
  const first = await start(run(["codex", "exec", "-s", "read-only", "--json", ...flags, directive(ping)]));
  const seen = facts(first.stdout, first.stderr);
  report(`${name} fresh`, first, { catalog: catalog(first.seen), ...seen });
  if (options.late) plant(workspace);
  const resume = ["codex", "exec", "-s", "read-only", "--json", ...flags, "resume", String(seen.thread)];
  const second = await start(run([...resume, directive(ping)]));
  report(`${name} resume`, second, { catalog: catalog(second.seen), ...facts(second.stdout, second.stderr) });
  // An explicit mention loads a skill's body if the CLI knows the skill.
  const mention = await start(run([...resume, directive(null, "$shared-skill $extra-agents $extra-claude")]));
  report(`${name} resume, all three mentioned`, mention, { end: facts(mention.stdout, mention.stderr).end });
  const status = spawnSync("git", ["-C", workspace, "status", "--short", "--ignored"], { encoding: "utf8" }).stdout;
  process.stdout.write(`${JSON.stringify({ case: `${name} git status`, status: status.split("\n").filter(Boolean) })}\n`);
}

const disable = ["/workspace/.agents/skills/shared-skill", "/workspace/.agents/skills/extra-agents"]
  .map((p) => `[[skills.config]]\npath = "${p}/SKILL.md"\nenabled = false\n`)
  .join("");
const cases: Readonly<Record<string, () => Promise<void>>> = {
  "home-as-is": () => pair("home-as-is", {}),
  admin: () => pair("admin", { promoted: admin }),
  subdir: () => pair("subdir", { cwd: "/workspace/sub" }),
  untrusted: () => pair("untrusted", { extra: `[projects."/workspace"]\ntrust_level = "untrusted"\n` }),
  "no-root-markers": () => pair("no-root-markers", { cwd: "/workspace/sub", extra: "project_root_markers = []\nPRE\n" }),
  "no-root-markers-at-root": () => pair("no-root-markers-at-root", { extra: "project_root_markers = []\nPRE\n" }),
  "url-from-env": () => pair("url-from-env", { url: "${FACTORY_GATEWAY_URL}" }),
  "disable-by-path": () => pair("disable-by-path", { extra: disable }),
  "skip-host-feature": () => pair("skip-host-feature", { extra: "[features]\nskip_host_skill_discovery = true\n" }),
  "skip-host-feature-admin": () => pair("skip-host-feature-admin", { promoted: admin, extra: "[features]\nskip_host_skill_discovery = true\n" }),
  mask: () => pair("mask", { tmpfs: ["/workspace/.agents/skills:ro,size=4k", "/workspace/.claude/skills:ro,size=4k"] }),
  "mask-late": () => pair("mask-late", { late: true, tmpfs: ["/workspace/.agents/skills:ro,size=4k", "/workspace/.claude/skills:ro,size=4k"] }),
};
const only = process.argv.slice(2);
for (const [name, run] of Object.entries(cases)) if (only.length === 0 || only.includes(name)) await run();
