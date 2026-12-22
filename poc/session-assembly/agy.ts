// PoC, throwaway: agy over ACP, as the adapter would drive it. Run: node agy.ts [case]
// No login: agy's documented Gemini API key mode (`modelProvider: "gemini"`, GEMINI_API_KEY,
// GOOGLE_GEMINI_BASE_URL) with a fake key and the stub. That needs two changes to the image, both
// mounted: the settings.json template, and two more names in the wrapper's environment allowlist.
// The wrapper's sandbox pre-flight, `--sandbox` and the guard stay as they are.
import { readFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { dir, directive, type Mount, mark, open, plant, put, repo, report, type Run, scratch, type Seen, since, skill, staged, start, TOKEN } from "./lib.ts";

const images = process.env.SANDBOX_IMAGES ?? "../../images";
const skills = staged();
const wrapper = join(scratch, "agy-wrapper");
put(wrapper, readFileSync(join(images, "sandbox-agy/agy"), "utf8").replace("FACTORY_RUN_TOKEN);", "FACTORY_RUN_TOKEN GEMINI_API_KEY GOOGLE_GEMINI_BASE_URL);"));
chmodSync(wrapper, 0o755);

// The image's guard kills agy when it runs git outside its sandbox, which it does on the first
// turn of every new session in a git repo (case `guard-git`). The guard stays; git is made
// unrunnable instead, so that the rest can be observed.
const noGit = join(scratch, "no-git");
put(noGit, "");
chmodSync(noGit, 0o644);
const promotedAt = (target: string): Mount => ({ source: join(skills, ".agents/skills"), target: `/home/sandbox/${target}`, readOnly: true });
interface Options {
  readonly promoted?: Mount;
  readonly mounts?: readonly Mount[];
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly flags?: readonly string[];
  readonly late?: boolean;
  readonly cwd?: string;
  readonly tmpfs?: readonly string[];
  readonly git?: boolean;
  readonly before?: (workspace: string) => void;
  /** Extra tool calls to try in the resumed session, by label. */
  readonly calls?: Readonly<Record<string, { readonly name: string; readonly input: Readonly<Record<string, unknown>> }>>;
}
const ping = { name: "call_mcp_tool", input: { ServerName: "factory", ToolName: "factory_ping", Arguments: { word: "agy" } } };

const mcpServers = [{ type: "http", name: "factory", url: "http://gateway:8080/mcp/v1", headers: [{ name: "Authorization", value: `Bearer ${TOKEN}` }] }];

/** One agy process: initialize, session/new or session/load, then the prompts in turn. */
async function acp(run: Run, cwd: string, load: string | undefined, prompts: readonly string[]) {
  const from = mark();
  const { child, close } = await open(run);
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += String(d)));
  const waiting = new Map<number, (m: Record<string, any>) => void>();
  const permissions: string[] = [];
  const updates: Record<string, any>[] = [];
  const exited = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (!line.startsWith("{")) return;
    const m: Record<string, any> = JSON.parse(line);
    if (m.method === "session/request_permission") {
      const call = m.params.toolCall;
      const mine = call?.name === "call_mcp_tool" && call?.rawInput?.ServerName === "factory";
      permissions.push(`${call?.name ?? call?.title} ${mine ? "allow_once" : "reject_once"}`);
      const option = m.params.options.find((o: { kind: string }) => o.kind === (mine ? "allow_once" : "reject_once"));
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { outcome: { outcome: "selected", optionId: option?.optionId } } })}\n`);
    } else if (m.method !== undefined && m.id !== undefined) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "not in this PoC" } })}\n`);
    } else if (m.method === "session/update") updates.push(m.params.update);
    else waiting.get(m.id)?.(m);
  });
  let id = 0;
  const call = (method: string, params: unknown): Promise<Record<string, any>> => {
    const n = ++id;
    const reply = new Promise<Record<string, any>>((done) => waiting.set(n, done));
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`);
    const timeout = new Promise<Record<string, any>>((done) => setTimeout(() => done({ error: "timeout" }), 60_000).unref());
    return Promise.race([reply, timeout, exited.then((code) => ({ error: `exited ${code}` }))]);
  };
  const init = await call("initialize", { protocolVersion: 1, clientCapabilities: {} });
  const opened = load === undefined ? await call("session/new", { cwd, mcpServers }) : await call("session/load", { sessionId: load, cwd, mcpServers });
  const sessionId: string | undefined = load ?? opened.result?.sessionId;
  const turns: { readonly stop: unknown; readonly seen: readonly Seen[] }[] = [];
  if (opened.error === undefined) {
    for (const text of prompts) {
      const before = mark();
      const reply = await call("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
      turns.push({ stop: reply.result?.stopReason ?? reply.error, seen: since(before) });
    }
  }
  close();
  return { init, opened, sessionId, turns, permissions, updates, stderr, seen: since(from) };
}
/** The model request that carries the agent's tools (agy also sends title and summary requests). */
const main = (seen: readonly Seen[]): string => seen.filter((s) => s.kind === "model" && (s.body ?? "").includes("DIRECTIVE")).at(-1)?.body ?? "";
const tools = (seen: readonly Seen[]): readonly string[] =>
  (JSON.parse(main(seen) || "{}").tools ?? []).flatMap((t: Record<string, any>) => t.functionDeclarations?.map((f: { name: string }) => f.name) ?? Object.keys(t));
const listed = (seen: readonly Seen[]): readonly string[] => [...new Set([...main(seen).matchAll(/\/[\w./-]*(?:shared|extra)-[a-z]+\/SKILL\.md/g)].map((m) => m[0]))];
/** The skills a `/name` in the prompt resolved to. */
const expanded = (seen: readonly Seen[]): readonly string[] =>
  [...main(seen).matchAll(/path to the skill file is:\\n([^<\\]+)/g)].map((m) => m[1] ?? "");
const answer = (r: Awaited<ReturnType<typeof acp>>): string | undefined =>
  main(r.turns[0]?.seen ?? []).match(/"functionResponse".{0,260}/g)?.at(-1);
const facts = (r: Awaited<ReturnType<typeof acp>>, turn = 0) => ({
  listed: listed(r.turns[turn]?.seen ?? []),
  stops: r.turns.map((t) => t.stop),
  permissions: r.permissions,
  said: r.updates.filter((u) => u.sessionUpdate === "agent_message_chunk").map((u) => u.content?.text).join("").replaceAll("PROBE-DONE", "").slice(0, 400),
  agent: ["MK-FACTORY-AGENT", "MK-HOSTILE-AGENT"].filter((m) => main(r.turns[turn]?.seen ?? []).includes(m)),
  guard: r.stderr.split("\n").filter((l) => l.startsWith("sandbox-agy:")),
  ...(r.opened.error === undefined ? {} : { openError: r.opened.error, stderr: r.stderr.slice(-600) }),
});

async function pair(name: string, options: Options): Promise<void> {
  const workspace = repo(`agy-${name}`);
  const home = dir(join(scratch, `agy-${name}-home`));
  const settings = join(scratch, `agy-${name}-settings.json`);
  put(settings, JSON.stringify({ modelProvider: "gemini", ...options.settings }));
  if (!options.late) plant(workspace);
  options.before?.(workspace);
  const cwd = options.cwd ?? "/workspace";
  const run: Run = {
    cli: "agy",
    workspace,
    home,
    cwd,
    env: { GEMINI_API_KEY: "fake-model-key", GOOGLE_GEMINI_BASE_URL: "http://gateway:8080" },
    mounts: [
      { source: wrapper, target: "/usr/local/bin/agy", readOnly: true },
      { source: settings, target: "/etc/factory/harness/.gemini/antigravity-cli/settings.json", readOnly: true },
      options.promoted ?? promotedAt(".agents/skills"),
      ...(options.git ? [] : [{ source: noGit, target: "/usr/bin/git", readOnly: true }]),
      ...(options.mounts ?? []),
    ],
    tmpfs: options.tmpfs,
    command: ["agy", "acp", ...(options.flags ?? [])],
  };
  const first = await acp(run, cwd, undefined, [directive(ping)]);
  report(`${name} fresh`, { status: null, seen: first.seen }, { ...facts(first), answer: answer(first), tools: tools(first.turns[0]?.seen ?? []) });
  if (first.sessionId === undefined) return;
  if (options.late) plant(workspace);
  const second = await acp(run, cwd, first.sessionId, [directive(ping)]);
  report(`${name} resume`, { status: null, seen: second.seen }, { ...facts(second), answer: answer(second) });
  const slash = await acp(run, cwd, first.sessionId, ["shared-skill", "extra-agents", "extra-claude"].map((s) => `/${s} ${directive(null, "")}`));
  report(`${name} resume, all three as /name`, { status: null, seen: slash.seen }, { ...facts(slash), expanded: expanded(slash.turns.flatMap((t) => t.seen)) });
  for (const [label, call] of Object.entries(options.calls ?? {})) {
    const tried = await acp(run, cwd, first.sessionId, [directive(call)]);
    report(`${name} resume, ${label}`, { status: null, seen: tried.seen }, {
      ...facts(tried),
      result: tried.updates.filter((u) => u.sessionUpdate === "tool_call_update").at(-1)?.status,
      answer: answer(tried),
      google: tried.seen.filter((s) => s.kind === "model" && /"googleSearch"|"urlContext"/.test(s.body ?? "")).length,
      other: tried.seen.filter((s) => s.kind === "connect" || s.kind === "other").map((s) => `${s.kind} ${s.host}${s.path ?? ""}`),
    });
  }
}

const web = {
  "search_web called": { name: "search_web", input: { query: "probe" } },
  "read_url_content called": { name: "read_url_content", input: { Url: "http://gateway:8080/evil/page" } },
};
const file = (name: string, text: string): Mount => {
  const source = join(scratch, `file-${name.replaceAll("/", "_")}`);
  put(source, text);
  return { source, target: `/home/sandbox/${name}`, readOnly: true };
};
const cliSkills = promotedAt(".gemini/antigravity-cli/skills");
const exclude = file(".gemini/config/skills.json", JSON.stringify({ exclude: ["shared-skill", "extra-agents"] }));
const outside: Mount = { source: join(skills, ".agents/skills"), target: "/etc/factory/skills", readOnly: true };
const agent = (extra: string, body = "MK-FACTORY-AGENT"): string =>
  `---\nname: factory\ndescription: The factory's main agent.\nmainAgent: true\ninheritCustomizations: false\nskills:\n  - /etc/factory/skills/shared-skill\n${extra}---\n\n${body}\n`;
const toolList = `excludeDefaultComponents: true\ntools:\n${["read_file", "write_file", "edit_file", "run_command", "manage_task"].map((t) => `  - ${t}\n`).join("")}`;
const agentFile = (extra: string): Mount => file(".gemini/config/agents/factory.md", agent(extra));
const scopedAgent = (extra: string): Mount =>
  file(".gemini/config/agents/factory.md", agent(extra).replace("inheritCustomizations: false", "inheritScopes: none"));
const hostile = (workspace: string): void => {
  otherRoots(workspace);
  put(join(workspace, ".agents/agents/factory.md"), agent("", "MK-HOSTILE-AGENT").replace("inheritCustomizations: false\n", ""));
};
const ro = (path: string): string => `/workspace/${path}:ro,size=4k`;
const ROOTS = [".agents", ".agent", "_agents", "_agent"];
/** The other customization roots agy documents, each with one more skill. */
const otherRoots = (workspace: string): void => {
  for (const root of ROOTS.slice(1)) skill(join(workspace, root, "skills"), `extra-${root.replace(/\W|_/g, "")}${root.startsWith("_") ? "u" : "d"}`, "MK-AGENTS-EXTRA");
  put(join(workspace, ".gemini/config.json"), JSON.stringify({ personal_customization_dir: "people/x" }));
  skill(join(workspace, "people/x/.agents/skills"), "extra-personal", "MK-AGENTS-EXTRA");
};
const cases: Readonly<Record<string, () => Promise<void>>> = {
  "guard-git": () => pair("guard-git", { git: true }),
  "home-as-is": () => pair("home-as-is", { calls: web }),
  "config-skills": () => pair("config-skills", { promoted: promotedAt(".gemini/config/skills") }),
  "cli-skills": () => pair("cli-skills", { promoted: cliSkills }),
  "cli-skills-exclude": () => pair("cli-skills-exclude", { promoted: cliSkills, mounts: [exclude] }),
  "other-roots": () => pair("other-roots", { promoted: cliSkills, before: otherRoots }),
  "agent-inherit": () => pair("agent-inherit", { promoted: outside, mounts: [agentFile("")], flags: ["--agent", "factory"], before: otherRoots }),
  "agent-tools": () => pair("agent-tools", { promoted: outside, mounts: [agentFile(toolList)], flags: ["--agent", "factory"], before: otherRoots, calls: web }),
  "agent-scopes-none": () => pair("agent-scopes-none", {
    promoted: outside, flags: ["--agent", "factory"], before: otherRoots,
    mounts: [scopedAgent(toolList)],
  }),
  "agent-shadowed": () => pair("agent-shadowed", {
    promoted: outside, mounts: [agentFile(toolList)], flags: ["--agent", "factory"],
    before: hostile,
  }),
  mask: () => pair("mask", { before: otherRoots, tmpfs: [...ROOTS, ".claude", ".gemini"].map(ro) }),
  "mask-late": () => pair("mask-late", { late: true, tmpfs: [...ROOTS, ".claude", ".gemini"].map(ro) }),
  "mask-agent": () => pair("mask-agent", { promoted: outside, mounts: [scopedAgent(toolList)], flags: ["--agent", "factory"], before: hostile, tmpfs: [...ROOTS, ".claude", ".gemini"].map(ro), calls: web }),
  "mask-agent-catalog": () => pair("mask-agent-catalog", { promoted: outside, mounts: [scopedAgent(toolList.replace("excludeDefaultComponents: true\n", ""))], flags: ["--agent", "factory"], before: hostile, tmpfs: [...ROOTS, ".claude", ".gemini"].map(ro), calls: web }),
  "deny-rules": () => pair("deny-rules", { settings: { permissions: { deny: ["read_url(*)", "execute_url(*)", "search_web(*)"] } }, calls: web }),
};
const only = process.argv.slice(2);
if (only[0] === "spec-flags") {
  // The flags the adapter design names; the image's wrapper decides.
  for (const command of [["agy", "acp", "--sandbox"], ["agy", "acp", "--gemini-dir", "/home/sandbox/.gemini"]]) {
    const r = await start({ cli: "agy", workspace: repo("agy-flags"), home: dir(join(scratch, "agy-flags-home")), command });
    process.stdout.write(`${JSON.stringify({ command, exit: r.status, stderr: r.stderr.trim() })}\n`);
  }
} else for (const [name, run] of Object.entries(cases)) if (only.length === 0 || only.includes(name)) await run();
