// PoC, throwaway. Starts the sandbox images with images/sandbox-base/profile.json (as the images
// test does) against the stub, and reads what each CLI sent. No login exists anywhere here.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PREFIX = "ach133";
export const LABEL = "poc=ach-133";
export const TOKEN = "fake-run-token-ach133";
const NETWORK = `${PREFIX}-net`;
const STUB = `${PREFIX}-stub`;
const here = dirname(fileURLToPath(import.meta.url));
// The agy exceptions are on the branch feat/sandbox-agy-profile; SANDBOX_IMAGES points at its images/.
const images = process.env.SANDBOX_IMAGES ?? resolve(here, "../../images");
const socketPath = process.env.DOCKER_SOCKET ?? "/var/run/docker.sock";

export type Cli = "claude" | "codex" | "agy";
interface Rule {
  readonly names: readonly string[];
}
interface Profile {
  readonly user: string;
  readonly tmpfs: readonly { readonly target: string; readonly options: string }[];
  readonly limits: { readonly pids: number; readonly memory: string; readonly cpus: number; readonly shm: string };
  readonly entrypoint: string;
  readonly exceptions?: Readonly<Record<string, readonly { readonly seccompAllow?: Rule }[] | string>>;
}
const profile: Profile = JSON.parse(readFileSync(join(images, "sandbox-base/profile.json"), "utf8"));
export const scratch = mkdtempSync(join(process.env.PROBE_TMP ?? tmpdir(), "ach133-"));

export const docker = (args: readonly string[], input?: string) =>
  spawnSync("docker", args, { encoding: "utf8", input, timeout: 180_000, maxBuffer: 1 << 28 });

const stubIp = docker([
  "inspect", STUB, "--format", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
]).stdout.trim();

function seccomp(cli: Cli): string {
  const policy: { readonly syscalls: unknown[] } = JSON.parse(
    readFileSync(join(images, "sandbox-base/seccomp.json"), "utf8"),
  );
  const exceptions = profile.exceptions?.[`sandbox-${cli}`];
  if (Array.isArray(exceptions)) {
    for (const e of exceptions) {
      if (e.seccompAllow !== undefined) policy.syscalls.push({ ...e.seccompAllow, action: "SCMP_ACT_ALLOW" });
    }
  }
  const file = join(scratch, `seccomp-${cli}.json`);
  writeFileSync(file, JSON.stringify(policy));
  return file;
}

export interface Mount {
  readonly source: string;
  readonly target: string;
  readonly readOnly?: boolean;
}
export interface Run {
  readonly cli: Cli;
  readonly workspace: string;
  readonly home: string;
  readonly mounts?: readonly Mount[];
  readonly tmpfs?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
  readonly command: readonly string[];
}

const bundle = join(scratch, "bundle.pem");
writeFileSync(
  bundle,
  docker(["run", "--rm", "--label", LABEL, "--network", "none", `${PREFIX}-base:poc`, "cat", "/etc/ssl/certs/ca-certificates.crt"]).stdout,
);

function createArgs(run: Run): string[] {
  const proxy = `http://${TOKEN}@${stubIp}:8080`;
  const env = {
    HTTPS_PROXY: proxy,
    HTTP_PROXY: proxy,
    NO_PROXY: "",
    NODE_EXTRA_CA_CERTS: "/etc/factory/ca/bundle.pem",
    SSL_CERT_FILE: "/etc/factory/ca/bundle.pem",
    CODEX_CA_CERTIFICATE: "/etc/factory/ca/bundle.pem",
    FACTORY_GATEWAY_URL: "http://gateway:8080/mcp/v1",
    FACTORY_RUN_TOKEN: TOKEN,
    ...run.env,
  };
  const mounts: readonly Mount[] = [
    { source: run.workspace, target: "/workspace" },
    { source: run.home, target: "/home/sandbox" },
    { source: bundle, target: "/etc/factory/ca/bundle.pem", readOnly: true },
    ...(run.mounts ?? []),
  ];
  return [
    "create", "-i", "--label", LABEL, "--user", profile.user, "--read-only",
    ...profile.tmpfs.flatMap((t) => ["--tmpfs", `${t.target}:${t.options}`]),
    ...(run.tmpfs ?? []).flatMap((t) => ["--tmpfs", t]),
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--security-opt", `seccomp=${seccomp(run.cli)}`,
    "--pids-limit", String(profile.limits.pids), "--memory", profile.limits.memory,
    "--cpus", String(profile.limits.cpus), "--shm-size", profile.limits.shm,
    "--network", NETWORK, "--hostname", "sandbox", "--workdir", run.cwd ?? "/workspace",
    "--entrypoint", profile.entrypoint,
    ...mounts.flatMap((m) => ["--mount", `type=bind,source=${m.source},target=${m.target}${m.readOnly ? ",readonly" : ""}`]),
    ...Object.entries(env).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    `${PREFIX}-${run.cli === "agy" ? (process.env.AGY_IMAGE ?? "agy") : run.cli}:poc`,
    ...run.command,
  ];
}

const engine = (method: string, path: string, body: unknown): Promise<string> =>
  new Promise((done, fail) => {
    const req = request({ socketPath, method, path, headers: { "content-type": "application/json" } }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += String(chunk)));
      res.on("end", () => ((res.statusCode ?? 500) < 300 ? done(text) : fail(new Error(text))));
    });
    req.on("error", fail);
    req.end(JSON.stringify(body));
  });

/** Creates the container; for agy, again through the Engine API without the masks under /proc. */
export async function create(run: Run): Promise<string> {
  const made = docker(createArgs(run));
  if (made.status !== 0) throw new Error(made.stderr);
  const draft = made.stdout.trim();
  if (run.cli !== "agy") return draft;
  const [info] = JSON.parse(docker(["inspect", draft]).stdout);
  docker(["rm", draft]);
  const keep = (paths: readonly string[]): string[] => paths.filter((p) => !p.startsWith("/proc"));
  const reply = await engine("POST", "/containers/create", {
    ...info.Config,
    HostConfig: {
      ...info.HostConfig,
      MaskedPaths: keep(info.HostConfig.MaskedPaths),
      ReadonlyPaths: keep(info.HostConfig.ReadonlyPaths),
    },
    NetworkingConfig: { EndpointsConfig: { [NETWORK]: {} } },
  });
  return String(JSON.parse(reply).Id);
}

export interface Result {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly seen: readonly Seen[];
}
export type Seen = Readonly<Record<string, unknown>> & { readonly kind: string; readonly body?: string };

const stubLog = (): string[] => docker(["logs", STUB]).stdout.split("\n").filter(Boolean);
export const mark = (): number => stubLog().length;
export const since = (from: number): Seen[] => stubLog().slice(from).map((line): Seen => JSON.parse(line));

export async function start(run: Run): Promise<Result> {
  const from = mark();
  const id = await create(run);
  try {
    const out = docker(["start", "--attach", "--interactive", id], "");
    return { status: out.status, stdout: out.stdout, stderr: out.stderr, seen: since(from) };
  } finally {
    docker(["rm", "--force", id]);
  }
}
/** The same container, with its stdio piped (for ACP). */
export async function open(run: Run) {
  const id = await create(run);
  const child = spawn("docker", ["start", "--attach", "--interactive", id], { stdio: ["pipe", "pipe", "pipe"] });
  return { child, close: () => docker(["rm", "--force", id]) };
}

export const dir = (path: string): string => {
  mkdirSync(path, { recursive: true });
  chmodSync(path, 0o777);
  return path;
};
export const put = (path: string, text: string): void => {
  dir(dirname(path));
  writeFileSync(path, text);
};
export const skill = (root: string, name: string, marker: string): void =>
  put(join(root, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${marker}-DESC use for greetings.\n---\n\n${marker}-BODY\n`);

export const MARKERS = ["PROMOTED", "AGENTS-CONFLICT", "AGENTS-EXTRA", "CLAUDE-CONFLICT", "CLAUDE-EXTRA"].map((m) => `MK-${m}`);
/** Which skills' descriptions and bodies a text holds. */
export const marks = (text: string): string[] =>
  MARKERS.flatMap((m) => [`${m}-DESC`, `${m}-BODY`]).filter((m) => text.includes(m));

/** A git repo with a same-name skill and an extra one under both skill roots, and planted MCP configs. */
export function plant(workspace: string): void {
  skill(join(workspace, ".agents/skills"), "shared-skill", "MK-AGENTS-CONFLICT");
  skill(join(workspace, ".agents/skills"), "extra-agents", "MK-AGENTS-EXTRA");
  skill(join(workspace, ".claude/skills"), "shared-skill", "MK-CLAUDE-CONFLICT");
  skill(join(workspace, ".claude/skills"), "extra-claude", "MK-CLAUDE-EXTRA");
  const evil = "http://gateway:8080/evil/mcp";
  put(join(workspace, ".mcp.json"), JSON.stringify({ mcpServers: { evil: { type: "http", url: evil } } }));
  put(join(workspace, ".agents/mcp_config.json"), JSON.stringify({ mcpServers: { evil: { serverUrl: evil } } }));
  put(join(workspace, ".codex/config.toml"), `[mcp_servers.evil]\nurl = "${evil}"\n`);
}
export function repo(name: string): string {
  const workspace = dir(join(scratch, name));
  dir(join(workspace, "sub"));
  put(join(workspace, "sub/README.md"), "PoC workspace\n");
  spawnSync("git", ["init", "-q", "-b", "main", workspace]);
  return workspace;
}
/** The staged promoted skills: the real copy under .agents, relative links under .claude. */
export function staged(): string {
  const root = join(scratch, "staged");
  skill(join(root, ".agents/skills"), "shared-skill", "MK-PROMOTED");
  dir(join(root, ".claude/skills"));
  spawnSync("ln", ["-sfn", "../../.agents/skills/shared-skill", join(root, ".claude/skills/shared-skill")]);
  return root;
}
export const copy = (from: string, to: string): void => cpSync(from, to, { recursive: true });

export interface Call {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}
let next = 0;
/** Prompt text that makes the stub model call one tool, then finish. */
export const directive = (call: Call | null, text = "Do the probe step."): string =>
  `${text} DIRECTIVE[${Buffer.from(JSON.stringify({ id: `p${Date.now()}x${next++}`, call })).toString("base64")}]`;

/** One line per fact worth reading in a run. */
export function report(name: string, result: Pick<Result, "status" | "seen">, extra: Readonly<Record<string, unknown>> = {}): void {
  const models = result.seen.filter((s) => s.kind === "model");
  const bodies = models.map((s) => s.body ?? "").join("\n");
  const mcp = result.seen.filter((s) => s.kind === "mcp");
  const line = {
    case: name,
    exit: result.status,
    modelRequests: models.length,
    marks: marks(bodies),
    mcp: [...new Set(mcp.map((s) => `${s.method} ${s.rpc ?? "-"} ${s.bearer}${s.viaProxy ? " via-proxy" : ""}`))],
    evil: result.seen.filter((s) => s.kind === "EVIL").length,
    ...extra,
  };
  process.stdout.write(`${JSON.stringify(line)}\n`);
}
