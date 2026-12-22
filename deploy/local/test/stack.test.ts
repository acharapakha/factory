// Black-box tests for deploy/local/stack.sh, deploy/local/check.sh, package.json stack:* scripts,
// and deploy/local/compose.yaml network segmentation. Runs without a live Docker daemon by placing
// a recording fake docker executable first on PATH in isolated temporary directories.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type RenderedCompose,
  type RenderedNetwork,
  type RenderedPort,
  type RenderedService,
  validateRenderedCompose,
} from "./compose-contract.ts";

const here = dirname(fileURLToPath(import.meta.url));
const localDir = resolve(here, "..");
const repoRoot = resolve(localDir, "../..");
const stackScript = resolve(localDir, "stack.sh");
const checkScript = resolve(localDir, "check.sh");
const composePath = resolve(localDir, "compose.yaml");
const packageJsonPath = resolve(repoRoot, "package.json");

interface DockerCall {
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly composeProjectName: string | null;
  readonly composeFile: string | null;
}

interface RunResult {
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly calls: readonly DockerCall[];
}

interface FakeDockerConfig {
  readonly services?: readonly string[];
  readonly failConfig?: boolean;
  readonly failUp?: boolean;
  readonly failDown?: boolean;
  readonly psStatuses?: Readonly<
    Record<string, { readonly state: string; readonly health: string; readonly exitCode: string }>
  >;
  readonly portBindings?: Readonly<Record<string, string>>;
  readonly inspectPortsJson?: string;
  readonly blockOnUpFile?: string;
  readonly leftoverContainersOnDown?: string;
  readonly leftoverVolumesOnReset?: string;
}

/** Minimal strict YAML subset loader for deploy/local/compose.yaml with ${VAR:-default} expansion. */
function renderComposeYamlLocally(
  yamlText: string,
  project: string,
  envVars: Readonly<Record<string, string>> = {},
): RenderedCompose {
  const expand = (raw: string): string =>
    raw.replace(/\$\{([A-Z0-9_]+)(?::-([^}]*))?\}/g, (_m, name: string, fallback?: string) => {
      const val = envVars[name];
      return val !== undefined ? val : (fallback ?? "");
    });

  const stripComment = (line: string): string => {
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle && line[i - 1] !== "\\") inDouble = !inDouble;
      else if (ch === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1] ?? ""))) {
        return line.slice(0, i).trimEnd();
      }
    }
    return line.trimEnd();
  };

  type YamlValue = string | number | boolean | null | YamlValue[] | { [k: string]: YamlValue };

  const parseScalar = (token: string): YamlValue => {
    const trimmed = token.trim();
    if (trimmed === "" || trimmed === "null") return null;
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    if (/^-?\d+$/.test(trimmed)) return Number(trimmed);
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
    ) {
      return expand(trimmed.slice(1, -1));
    }
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      const inner = trimmed.slice(1, -1).trim();
      if (inner === "") return [];
      return inner.split(",").map((part) => parseScalar(part));
    }
    return expand(trimmed);
  };

  const lines: { readonly indent: number; readonly text: string }[] = [];
  for (const rawLine of yamlText.split(/\r?\n/)) {
    assert.ok(!rawLine.includes("\t"), "YAML must not contain tabs");
    const cleaned = stripComment(rawLine);
    if (cleaned.trim() === "") continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    lines.push({ indent, text: cleaned.trim() });
  }

  const anchors = new Map<string, { [k: string]: YamlValue }>();
  let idx = 0;

  const cloneMap = (src: { [k: string]: YamlValue }): { [k: string]: YamlValue } => {
    const out: { [k: string]: YamlValue } = {};
    for (const [k, v] of Object.entries(src)) {
      out[k] = Array.isArray(v) ? [...v] : typeof v === "object" && v !== null ? cloneMap(v) : v;
    }
    return out;
  };

  function parseBlock(minIndent: number): YamlValue {
    const first = lines[idx];
    if (first === undefined || first.indent < minIndent) return null;
    if (first.text.startsWith("- ")) {
      const arr: YamlValue[] = [];
      while (idx < lines.length) {
        const cur = lines[idx];
        if (cur === undefined || cur.indent < first.indent || !cur.text.startsWith("- ")) break;
        assert.equal(cur.indent, first.indent, `unexpected list indentation at '${cur.text}'`);
        const rest = cur.text.slice(2).trim();
        idx += 1;
        arr.push(parseScalar(rest));
      }
      return arr;
    }

    const obj: { [k: string]: YamlValue } = {};
    const blockIndent = first.indent;
    while (idx < lines.length) {
      const cur = lines[idx];
      if (cur === undefined || cur.indent < blockIndent) break;
      assert.equal(cur.indent, blockIndent, `unexpected map indentation at '${cur.text}'`);
      const colon = cur.text.indexOf(":");
      assert.ok(colon > 0, `expected key: value at '${cur.text}'`);
      const key = cur.text.slice(0, colon).trim();
      let rest = cur.text.slice(colon + 1).trim();
      idx += 1;

      let anchorName: string | undefined;
      if (rest.startsWith("&")) {
        const space = rest.indexOf(" ");
        anchorName = space === -1 ? rest.slice(1) : rest.slice(1, space);
        rest = space === -1 ? "" : rest.slice(space + 1).trim();
      }

      if (key === "<<" && rest.startsWith("*")) {
        const alias = anchors.get(rest.slice(1));
        assert.ok(alias !== undefined, `unknown YAML anchor '${rest}'`);
        Object.assign(obj, cloneMap(alias));
        continue;
      }

      let value: YamlValue;
      if (rest === "") {
        const next = lines[idx];
        value = next !== undefined && next.indent > blockIndent ? parseBlock(next.indent) : null;
      } else {
        value = parseScalar(rest);
      }
      if (anchorName !== undefined && typeof value === "object" && value !== null && !Array.isArray(value)) {
        anchors.set(anchorName, cloneMap(value));
      }
      obj[key] = value;
    }
    return obj;
  }

  const root = parseBlock(0);
  assert.ok(typeof root === "object" && root !== null && !Array.isArray(root), "Compose root must be a mapping");

  const rawServices = root.services;
  assert.ok(typeof rawServices === "object" && rawServices !== null && !Array.isArray(rawServices));
  const services: Record<string, RenderedService> = {};
  for (const [svcName, svcVal] of Object.entries(rawServices)) {
    assert.ok(typeof svcVal === "object" && svcVal !== null && !Array.isArray(svcVal));
    const portsRaw = Array.isArray(svcVal.ports) ? svcVal.ports : undefined;
    const ports: RenderedPort[] | undefined = portsRaw?.map((entry) => {
      assert.equal(typeof entry, "string");
      const parts = String(entry).split(":");
      if (parts.length === 3) {
        return { host_ip: parts[0] ?? "", published: parts[1] ?? "", target: Number(parts[2]), protocol: "tcp" };
      }
      return { published: parts[0] ?? "", target: Number(parts[1]), protocol: "tcp" };
    });
    const netsRaw = svcVal.networks;
    const networks: Record<string, null> | undefined = Array.isArray(netsRaw)
      ? Object.fromEntries(netsRaw.map((n) => [String(n), null]))
      : typeof netsRaw === "object" && netsRaw !== null
        ? Object.fromEntries(Object.keys(netsRaw).map((n) => [n, null]))
        : undefined;
    services[svcName] = {
      ...(typeof svcVal.image === "string" ? { image: svcVal.image } : {}),
      ...(Array.isArray(svcVal.security_opt) ? { security_opt: svcVal.security_opt.map(String) } : {}),
      ...(Array.isArray(svcVal.cap_drop) ? { cap_drop: svcVal.cap_drop.map(String) } : {}),
      ...(typeof svcVal.network_mode === "string" ? { network_mode: svcVal.network_mode } : {}),
      ...(networks !== undefined ? { networks } : {}),
      ...(ports !== undefined ? { ports } : {}),
      ...(Array.isArray(svcVal.volumes) ? { volumes: svcVal.volumes.map(String) } : {}),
      ...(Array.isArray(svcVal.tmpfs) ? { tmpfs: svcVal.tmpfs.map(String) } : {}),
    };
  }

  const rawNetworks = root.networks;
  const networks: Record<string, RenderedNetwork> = {};
  if (typeof rawNetworks === "object" && rawNetworks !== null && !Array.isArray(rawNetworks)) {
    for (const [netKey, netVal] of Object.entries(rawNetworks)) {
      const map = typeof netVal === "object" && netVal !== null && !Array.isArray(netVal) ? netVal : {};
      const optsRaw = map.driver_opts;
      const driverOpts =
        typeof optsRaw === "object" && optsRaw !== null && !Array.isArray(optsRaw)
          ? Object.fromEntries(Object.entries(optsRaw).map(([k, v]) => [k, String(v)]))
          : undefined;
      networks[netKey] = {
        name: `${project}_${netKey}`,
        ...(typeof map.driver === "string" ? { driver: map.driver } : {}),
        ...(typeof map.internal === "boolean" ? { internal: map.internal } : {}),
        ...(typeof map.enable_ipv6 === "boolean" ? { enable_ipv6: map.enable_ipv6 } : {}),
        ...(driverOpts !== undefined ? { driver_opts: driverOpts } : {}),
      };
    }
  }

  return {
    name: project,
    services,
    networks,
  };
}

function makeFakeDocker(
  tempDir: string,
  config: FakeDockerConfig = {},
): { readonly binDir: string; readonly logFile: string } {
  const binDir = join(tempDir, "bin");
  const logFile = join(tempDir, "docker-calls.jsonl");
  const cfgFile = join(tempDir, "fake-docker-config.json");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(cfgFile, JSON.stringify(config));

  const nodePath = process.execPath;
  const script = `#!${nodePath}
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
const cfg = JSON.parse(readFileSync(${JSON.stringify(cfgFile)}, "utf8"));
const activeLogFile = process.env.FAKE_DOCKER_LOG ?? ${JSON.stringify(logFile)};
appendFileSync(
  activeLogFile,
  JSON.stringify({
    argv,
    cwd: process.cwd(),
    composeProjectName: process.env.COMPOSE_PROJECT_NAME ?? null,
    composeFile: process.env.COMPOSE_FILE ?? null,
  }) + "\\n",
);

if (argv[0] === "volume" && argv[1] === "ls") {
  if (cfg.leftoverVolumesOnReset) process.stdout.write(cfg.leftoverVolumesOnReset + "\\n");
  process.exit(0);
}

if (argv[0] === "inspect") {
  const fmtIdx = argv.indexOf("-f") !== -1 ? argv.indexOf("-f") : argv.indexOf("--format");
  const fmt = fmtIdx !== -1 ? (argv[fmtIdx + 1] ?? "") : "";
  if (fmt.includes("NetworkSettings.Ports")) {
    process.stdout.write((cfg.inspectPortsJson ?? "{}") + "\\n");
    process.exit(0);
  }
  process.stdout.write("ok\\n");
  process.exit(0);
}

if (argv[0] !== "compose") process.exit(0);

// Strip global compose options to find the compose subcommand.
let i = 1;
const files = [];
while (i < argv.length) {
  const tok = argv[i];
  if (tok === "-f" || tok === "--file" || tok === "-p" || tok === "--project-name" || tok === "--env-file" || tok === "--project-directory" || tok === "--progress") {
    if (tok === "-f" || tok === "--file") files.push(argv[i + 1] ?? "");
    i += 2;
    continue;
  }
  if (tok.startsWith("--")) {
    i += 1;
    continue;
  }
  break;
}
const sub = argv[i] ?? "";
const rest = argv.slice(i + 1);

const baseServices = [
  "postgres",
  "postgres-bootstrap",
  "temporal-schema",
  "temporal",
  "temporal-namespace",
  "temporal-ui",
  "nats-bootstrap",
  "nats",
  "jaeger",
  "trace-gate",
];
const services = cfg.services ? [...cfg.services] : [...baseServices];
for (const f of files) {
  if (f && existsSync(f)) {
    const text = readFileSync(f, "utf8");
    for (const extra of ["migrate", "api", "worker"]) {
      if (new RegExp("^\\\\s{2}" + extra + ":", "m").test(text) && !services.includes(extra)) {
        services.push(extra);
      }
    }
  }
}

if (sub === "config") {
  if (cfg.failConfig) {
    process.stderr.write("compose config invalid\\n");
    process.exit(1);
  }
  if (rest.includes("--services")) {
    process.stdout.write(services.join("\\n") + "\\n");
    process.exit(0);
  }
  if (rest.includes("temporal-namespace")) {
    process.stdout.write("environment:\\n  TEMPORAL_NAMESPACE: default\\n");
    process.exit(0);
  }
  process.exit(0);
}

if (sub === "up") {
  if (cfg.blockOnUpFile) {
    writeFileSync(cfg.blockOnUpFile, String(process.pid));
    setInterval(() => {}, 1000);
  } else if (cfg.failUp) {
    process.stderr.write("dependency failed to start\\n");
    process.exit(1);
  } else {
    process.exit(0);
  }
} else if (sub === "down") {
  if (cfg.failDown) {
    process.stderr.write("down failed\\n");
    process.exit(1);
  }
  process.exit(0);
} else if (sub === "ps") {
  if (rest.includes("-q")) {
    if (cfg.leftoverContainersOnDown) process.stdout.write(cfg.leftoverContainersOnDown + "\\n");
    process.exit(0);
  }
  const fmtIdx = rest.indexOf("--format");
  const fmt = fmtIdx !== -1 ? (rest[fmtIdx + 1] ?? "") : "";
  const target = rest[rest.length - 1] ?? "";
  const statuses = cfg.psStatuses ?? {};
  if (fmt.includes("{{.Service}}")) {
    for (const s of services) {
      const st = statuses[s] ?? {
        state: ["postgres-bootstrap", "temporal-schema", "temporal-namespace", "nats-bootstrap", "migrate"].includes(s) ? "exited" : "running",
        health: ["postgres-bootstrap", "temporal-schema", "temporal-namespace", "nats-bootstrap", "migrate"].includes(s) ? "" : "healthy",
        exitCode: "0",
      };
      process.stdout.write([s, st.state, st.health, st.exitCode].join("\\t") + "\\n");
    }
    process.exit(0);
  }
  const st = statuses[target] ?? {
    state: ["postgres-bootstrap", "temporal-schema", "temporal-namespace", "nats-bootstrap", "migrate"].includes(target) ? "exited" : "running",
    health: "healthy",
    exitCode: "0",
  };
  if (fmt === "{{.Health}}") process.stdout.write(st.health + "\\n");
  else if (fmt === "{{.ExitCode}} {{.State}}") process.stdout.write(st.exitCode + " " + st.state + "\\n");
  process.exit(0);
} else if (sub === "port") {
  const svc = rest[0] ?? "";
  const port = rest[1] ?? "";
  const key = svc + ":" + port;
  const map = cfg.portBindings ?? {
    "postgres:5432": "127.0.0.1:5432",
    "temporal:7233": "127.0.0.1:7233",
    "temporal-ui:8080": "127.0.0.1:8080",
    "nats:4222": "127.0.0.1:4222",
    "jaeger:4317": "127.0.0.1:4317",
    "jaeger:4318": "127.0.0.1:4318",
    "jaeger:16686": "127.0.0.1:16686",
  };
  process.stdout.write((map[key] ?? ("127.0.0.1:" + port)) + "\\n");
  process.exit(0);
} else if (sub === "logs") {
  process.stdout.write("fake-logs:" + rest.join(",") + "\\n");
  process.exit(0);
}
`;

  const dockerBin = join(binDir, "docker");
  writeFileSync(dockerBin, script, { mode: 0o755 });
  chmodSync(dockerBin, 0o755);
  return { binDir, logFile };
}

function parseDockerCall(line: string): DockerCall {
  const parsed: unknown = JSON.parse(line);
  assert.ok(typeof parsed === "object" && parsed !== null && !Array.isArray(parsed));
  const argvRaw = Reflect.get(parsed, "argv");
  assert.ok(Array.isArray(argvRaw));
  const argv = argvRaw.map(String);
  const cwd = String(Reflect.get(parsed, "cwd") ?? "");
  const projRaw = Reflect.get(parsed, "composeProjectName");
  const fileRaw = Reflect.get(parsed, "composeFile");
  return {
    argv,
    cwd,
    composeProjectName: typeof projRaw === "string" ? projRaw : null,
    composeFile: typeof fileRaw === "string" ? fileRaw : null,
  };
}

function readCalls(logFile: string): DockerCall[] {
  if (!existsSync(logFile)) return [];
  return readFileSync(logFile, "utf8").split("\n").filter(Boolean).map(parseDockerCall);
}

function runScript(
  scriptPath: string,
  args: readonly string[],
  options: {
    readonly binDir: string;
    readonly logFile: string;
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string | undefined>>;
  },
): RunResult {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${options.binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
    FAKE_DOCKER_LOG: options.logFile,
  };
  delete env.COMPOSE_PROJECT_NAME;
  delete env.COMPOSE_FILE;
  delete env.COMPOSE_PATH_SEPARATOR;
  for (const [k, v] of Object.entries(options.env ?? {})) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  const res = spawnSync(scriptPath, [...args], {
    cwd: options.cwd ?? repoRoot,
    env,
    encoding: "utf8",
    timeout: 10_000,
  });
  return {
    status: res.status,
    signal: res.signal,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
    calls: readCalls(options.logFile),
  };
}

function extractComposePrefix(argv: readonly string[]): {
  readonly project: string | undefined;
  readonly envFile: string | undefined;
  readonly files: readonly string[];
  readonly subcommand: string;
  readonly subArgs: readonly string[];
} {
  assert.equal(argv[0], "compose");
  let project: string | undefined;
  let envFile: string | undefined;
  const files: string[] = [];
  let i = 1;
  while (i < argv.length) {
    const tok = argv[i];
    if (tok === "-p" || tok === "--project-name") {
      project = argv[i + 1];
      i += 2;
    } else if (tok === "--env-file") {
      envFile = argv[i + 1];
      i += 2;
    } else if (tok === "-f" || tok === "--file") {
      const file = argv[i + 1];
      if (file !== undefined) files.push(file);
      i += 2;
    } else if (tok === "--project-directory" || tok === "--progress") {
      i += 2;
    } else {
      break;
    }
  }
  return {
    project,
    envFile,
    files,
    subcommand: argv[i] ?? "",
    subArgs: argv.slice(i + 1),
  };
}

describe("local stack unified lifecycle and segmented Compose topology", () => {
  const tempDirs: string[] = [];
  const runtimeDirsToClean: string[] = [];

  const makeTemp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "factory-stack-test-"));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    for (const dir of runtimeDirsToClean.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  // Why: every pnpm stack:* script must route through deploy/local/stack.sh so project name, .env, and overlays never diverge across commands.
  test("package.json routes stack:up, stack:down, stack:reset, stack:check, and stack:logs through deploy/local/stack.sh", () => {
    const pkg: unknown = JSON.parse(readFileSync(packageJsonPath, "utf8"));
    assert.ok(typeof pkg === "object" && pkg !== null);
    const scripts: unknown = Reflect.get(pkg, "scripts");
    assert.ok(typeof scripts === "object" && scripts !== null);
    assert.equal(Reflect.get(scripts, "stack:up"), "deploy/local/stack.sh up");
    assert.equal(Reflect.get(scripts, "stack:down"), "deploy/local/stack.sh down");
    assert.equal(Reflect.get(scripts, "stack:reset"), "deploy/local/stack.sh reset");
    assert.equal(Reflect.get(scripts, "stack:check"), "deploy/local/stack.sh check");
    assert.equal(Reflect.get(scripts, "stack:logs"), "deploy/local/stack.sh logs");
  });

  // Why: without overrides, every lifecycle command must target factory-local and deploy/local/compose.yaml identically, and up must wait only on active long-running services.
  test("stack.sh resolves default project and compose.yaml uniformly across up, down, reset, and logs", () => {
    const dir = makeTemp();
    const emptyEnv = join(dir, "empty.env");
    writeFileSync(emptyEnv, "# defaults only\n");
    const { binDir, logFile } = makeFakeDocker(dir);

    const up = runScript(stackScript, ["--env-file", emptyEnv, "up"], { binDir, logFile });
    assert.equal(up.status, 0, `up failed: ${up.stderr}`);
    const upCall = up.calls.map((c) => extractComposePrefix(c.argv)).find((c) => c.subcommand === "up");
    assert.ok(upCall !== undefined, "expected docker compose up call");
    assert.equal(upCall.project, "factory-local");
    assert.deepEqual(upCall.files, [composePath]);
    assert.deepEqual(upCall.subArgs, [
      "-d",
      "--wait",
      "--wait-timeout",
      "300",
      "postgres",
      "temporal",
      "temporal-ui",
      "nats",
      "jaeger",
      "trace-gate",
    ]);

    const logs = runScript(stackScript, ["--env-file", emptyEnv, "logs", "--tail", "10", "-f", "nats"], {
      binDir,
      logFile: join(dir, "logs.jsonl"),
    });
    assert.equal(logs.status, 0, `logs failed: ${logs.stderr}`);
    const logsCall = extractComposePrefix(logs.calls[0]?.argv ?? []);
    assert.equal(logsCall.project, "factory-local");
    assert.deepEqual(logsCall.files, [composePath]);
    assert.equal(logsCall.subcommand, "logs");
    assert.deepEqual(logsCall.subArgs, ["--tail", "10", "-f", "nats"]);

    const down = runScript(stackScript, ["--env-file", emptyEnv, "down"], {
      binDir,
      logFile: join(dir, "down.jsonl"),
    });
    assert.equal(down.status, 0, `down failed: ${down.stderr}`);
    const downCall = down.calls.map((c) => extractComposePrefix(c.argv)).find((c) => c.subcommand === "down");
    assert.ok(downCall !== undefined);
    assert.equal(downCall.project, "factory-local");
    assert.deepEqual(downCall.files, [composePath]);
    assert.deepEqual(downCall.subArgs, ["--remove-orphans"]);
  });

  // Why: multi-checkout and overlay runs target the wrong stack if up, logs, down, and reset disagree on precedence or drop overlay long-running services.
  test("stack.sh applies precedence (-p / --overlay > shell env > .env) and includes overlay services uniformly", () => {
    const dir = makeTemp();
    const envFile = join(dir, "custom.env");
    const envOverlay = join(dir, "from-env.yaml");
    const cliOverlay = join(dir, "from-cli.yaml");
    writeFileSync(
      envOverlay,
      "services:\n  migrate:\n    image: postgres:19.0-alpine\n  api:\n    image: node:26-alpine\n",
    );
    writeFileSync(cliOverlay, "services:\n  worker:\n    image: node:26-alpine\n");
    writeFileSync(envFile, `COMPOSE_PROJECT_NAME=from-dotenv\nCOMPOSE_FILE=${envOverlay}\nPOSTGRES_PORT=15432\n`);

    const { binDir } = makeFakeDocker(dir);

    // 1. .env values apply when shell env and CLI flags are absent.
    const fromDotenv = runScript(stackScript, ["up", "--env-file", envFile], {
      binDir,
      logFile: join(dir, "dotenv.jsonl"),
    });
    assert.equal(fromDotenv.status, 0, fromDotenv.stderr);
    const dotenvUp = fromDotenv.calls.map((c) => extractComposePrefix(c.argv)).find((c) => c.subcommand === "up");
    assert.ok(dotenvUp !== undefined);
    assert.equal(dotenvUp.project, "from-dotenv");
    assert.deepEqual(dotenvUp.files, [composePath, envOverlay]);
    // One-shot 'migrate' is excluded from --wait targets; long-running 'api' is included.
    assert.ok(dotenvUp.subArgs.includes("api"), "overlay long-running service 'api' must be waited on");
    assert.ok(!dotenvUp.subArgs.includes("migrate"), "overlay one-shot 'migrate' must not be a direct --wait target");

    // 2. Shell env overrides .env, and trailing --overlay (as forwarded by `pnpm stack:* --overlay ...`) layers on top across up, down, logs, reset.
    const testProj = "stack-unit-override-proj";
    runtimeDirsToClean.push(join(localDir, ".runtime", testProj));
    for (const sub of ["up", "logs", "down", "reset"] as const) {
      const logFile = join(dir, `override-${sub}.jsonl`);
      const res = runScript(stackScript, [sub, "--env-file", envFile, "--overlay", cliOverlay], {
        binDir,
        logFile,
        env: {
          COMPOSE_PROJECT_NAME: testProj,
          COMPOSE_FILE: `${composePath}:${envOverlay}`,
        },
      });
      assert.equal(res.status, 0, `${sub} failed: ${res.stderr}`);
      const composeCall = res.calls
        .filter((c) => c.argv[0] === "compose")
        .map((c) => extractComposePrefix(c.argv))
        .find((c) => c.subcommand === (sub === "reset" ? "down" : sub));
      assert.ok(composeCall !== undefined, `missing compose call for ${sub}`);
      assert.equal(composeCall.project, testProj);
      assert.equal(composeCall.envFile, envFile);
      assert.deepEqual(composeCall.files, [composePath, envOverlay, cliOverlay]);
    }

    // 3. Explicit -p overrides shell COMPOSE_PROJECT_NAME.
    const cliProj = runScript(stackScript, ["-p", "from-cli", "--env-file", envFile, "down"], {
      binDir,
      logFile: join(dir, "cli-proj.jsonl"),
      env: { COMPOSE_PROJECT_NAME: "from-shell" },
    });
    assert.equal(cliProj.status, 0, cliProj.stderr);
    const cliDown = cliProj.calls.map((c) => extractComposePrefix(c.argv)).find((c) => c.subcommand === "down");
    assert.equal(cliDown?.project, "from-cli");
  });

  // Why: bad configuration or empty/traversal project names must stop before starting or deleting any container, volume, or .runtime directory.
  test("stack.sh fails closed before running containers on invalid .env, missing overlay, invalid project name, or failing compose config", () => {
    const dir = makeTemp();
    const { binDir } = makeFakeDocker(dir, { failConfig: true });

    // Failing `compose config -q` stops `up` before `compose up` is ever invoked.
    const badCfgLog = join(dir, "bad-cfg.jsonl");
    const badCfg = runScript(stackScript, ["--env-file", join(localDir, ".env.example"), "up"], {
      binDir,
      logFile: badCfgLog,
    });
    assert.equal(typeof badCfg.status, "number");
    assert.notEqual(badCfg.status, 0);
    assert.match(badCfg.stderr, /FAIL/);
    assert.ok(!badCfg.calls.some((c) => extractComposePrefix(c.argv).subcommand === "up"));

    // Malformed .env fails before invoking docker at all.
    const brokenEnv = join(dir, "broken.env");
    writeFileSync(brokenEnv, "NOT_AN_ASSIGNMENT\n");
    const brokenLog = join(dir, "broken-env.jsonl");
    const brokenRes = runScript(stackScript, ["--env-file", brokenEnv, "up"], { binDir, logFile: brokenLog });
    assert.equal(typeof brokenRes.status, "number");
    assert.notEqual(brokenRes.status, 0);
    assert.match(brokenRes.stderr, /FAIL/);
    assert.equal(brokenRes.calls.length, 0);

    // Missing overlay file fails before invoking docker.
    const missingLog = join(dir, "missing-overlay.jsonl");
    const missingRes = runScript(stackScript, ["--overlay", join(dir, "nope.yaml"), "up"], {
      binDir,
      logFile: missingLog,
    });
    assert.equal(typeof missingRes.status, "number");
    assert.notEqual(missingRes.status, 0);
    assert.match(missingRes.stderr, /FAIL/);
    assert.equal(missingRes.calls.length, 0);

    // Empty, traversal, uppercase, or slash-containing COMPOSE_PROJECT_NAME values are refused on reset and up without calling docker.
    for (const badProject of ["", "..", "../other", "foo/bar", "a..b", "-leading", "UpperCase"]) {
      const badProjLog = join(dir, `proj-${Buffer.from(badProject).toString("hex")}.jsonl`);
      const res = runScript(stackScript, ["reset"], {
        binDir,
        logFile: badProjLog,
        env: { COMPOSE_PROJECT_NAME: badProject },
      });
      assert.equal(typeof res.status, "number");
      assert.notEqual(res.status, 0, `expected project '${badProject}' to be rejected`);
      assert.match(res.stderr, /FAIL/);
      assert.equal(res.calls.length, 0, `docker must not run for invalid project '${badProject}'`);
    }
  });

  // Why: failed startups must tell the operator which service log to inspect, and interrupted startups must stop partial containers without wiping data volumes.
  test("stack.sh up names the failing service with a pnpm stack:logs hint, and cleans up without --volumes on SIGINT", async () => {
    const dir = makeTemp();
    const emptyEnv = join(dir, "empty.env");
    writeFileSync(emptyEnv, "");

    // 1. Failing startup names degraded/failed service and hints `pnpm stack:logs <svc>`.
    const failDocker = makeFakeDocker(dir, {
      failUp: true,
      psStatuses: {
        "postgres-bootstrap": { state: "exited", health: "", exitCode: "1" },
        temporal: { state: "created", health: "", exitCode: "0" },
      },
    });
    const failedUp = runScript(stackScript, ["--env-file", emptyEnv, "up"], failDocker);
    assert.notEqual(failedUp.status, 0);
    assert.match(failedUp.stderr, /postgres-bootstrap/);
    assert.match(failedUp.stderr, /pnpm stack:logs postgres-bootstrap/);

    // 2. SIGINT during `up` aborts wait and runs `compose down --remove-orphans` (never `--volumes`).
    const cancelDir = makeTemp();
    const readyFile = join(cancelDir, "up-started.pid");
    const cancelDocker = makeFakeDocker(cancelDir, { blockOnUpFile: readyFile });
    const child = spawn(stackScript, ["--env-file", emptyEnv, "up"], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PATH: `${cancelDocker.binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const deadline = Date.now() + 5000;
    while (!existsSync(readyFile) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(existsSync(readyFile), "fake docker compose up did not start in time");
    child.kill("SIGINT");

    const exitCode: number | null = await new Promise((resolveExit) => {
      child.on("close", (code) => resolveExit(code));
    });
    assert.notEqual(exitCode, 0);
    const cancelCalls = readCalls(cancelDocker.logFile)
      .filter((c) => c.argv[0] === "compose")
      .map((c) => extractComposePrefix(c.argv));
    const cleanupDown = cancelCalls.find((c) => c.subcommand === "down");
    assert.ok(cleanupDown !== undefined, "SIGINT during up must run docker compose down");
    assert.ok(!cleanupDown.subArgs.includes("--volumes") && !cleanupDown.subArgs.includes("-v"));
    assert.ok(cleanupDown.subArgs.includes("--remove-orphans"));
  });

  // Why: data volumes must survive down and never be deleted except by explicit reset, and reset must never touch a sibling project's .runtime directory.
  test("stack.sh down keeps volumes and rejects --volumes, while reset removes only its own project volumes and .runtime/<project>", () => {
    const dir = makeTemp();
    const emptyEnv = join(dir, "empty.env");
    writeFileSync(emptyEnv, "");
    const { binDir } = makeFakeDocker(dir);

    // `down --volumes` and `down -v` must be refused so nothing deletes volumes except `reset`.
    for (const flag of ["--volumes", "-v"]) {
      const logFile = join(dir, `down-${flag}.jsonl`);
      const refused = runScript(stackScript, ["--env-file", emptyEnv, "down", flag], { binDir, logFile });
      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, /stack:reset/);
      assert.equal(refused.calls.length, 0);
    }

    // Create two isolated project runtime folders; `reset` on project A must delete only A and keep B intact.
    const projA = "stack-reset-test-alpha";
    const projB = "stack-reset-test-beta";
    const runtimeA = join(localDir, ".runtime", projA);
    const runtimeB = join(localDir, ".runtime", projB);
    runtimeDirsToClean.push(runtimeA, runtimeB);
    mkdirSync(join(runtimeA, "nats/provisioning"), { recursive: true, mode: 0o700 });
    mkdirSync(join(runtimeB, "nats/provisioning"), { recursive: true, mode: 0o700 });
    writeFileSync(join(runtimeA, "nats/provisioning/marker"), "alpha", { mode: 0o600 });
    writeFileSync(join(runtimeB, "nats/provisioning/marker"), "beta", { mode: 0o600 });

    // `down` on projA keeps runtimeA and passes no `--volumes`.
    const downA = runScript(stackScript, ["-p", projA, "--env-file", emptyEnv, "down"], {
      binDir,
      logFile: join(dir, "down-a.jsonl"),
    });
    assert.equal(downA.status, 0, downA.stderr);
    assert.ok(existsSync(join(runtimeA, "nats/provisioning/marker")), "down must keep .runtime/<project>");

    // `reset` on projA passes `--volumes --remove-orphans` for projA only, deletes runtimeA, and leaves runtimeB untouched.
    const resetLog = join(dir, "reset-a.jsonl");
    const resetA = runScript(stackScript, ["-p", projA, "--env-file", emptyEnv, "reset"], {
      binDir,
      logFile: resetLog,
    });
    assert.equal(resetA.status, 0, resetA.stderr);
    const resetDown = resetA.calls
      .filter((c) => c.argv[0] === "compose")
      .map((c) => extractComposePrefix(c.argv))
      .find((c) => c.subcommand === "down");
    assert.ok(resetDown !== undefined);
    assert.equal(resetDown.project, projA);
    assert.deepEqual(resetDown.subArgs, ["--volumes", "--remove-orphans"]);
    assert.equal(existsSync(runtimeA), false, "reset must remove .runtime/<project>");
    assert.equal(
      readFileSync(join(runtimeB, "nats/provisioning/marker"), "utf8"),
      "beta",
      "reset must leave sibling .runtime/<other> untouched",
    );

    // Cleanup failures on `down` or `reset` must exit non-zero instead of silently succeeding.
    const failClean = makeFakeDocker(makeTemp(), { failDown: true });
    const failedReset = runScript(stackScript, ["-p", projB, "--env-file", emptyEnv, "reset"], failClean);
    assert.notEqual(failedReset.status, 0);
  });

  // Why: direct deploy/local/check.sh invocations must resolve the same project and overlays as pnpm stack:check and fail closed if any live port binds 0.0.0.0 or ::.
  test("check.sh invoked directly delegates through stack.sh and rejects non-loopback live port bindings", () => {
    const dir = makeTemp();
    const envFile = join(dir, "check.env");
    writeFileSync(envFile, "COMPOSE_PROJECT_NAME=direct-check-proj\n");
    const wildcardDocker = makeFakeDocker(dir, {
      portBindings: {
        "postgres:5432": "0.0.0.0:5432",
        "temporal:7233": "127.0.0.1:7233",
        "temporal-ui:8080": "127.0.0.1:8080",
        "nats:4222": "127.0.0.1:4222",
        "jaeger:4317": "127.0.0.1:4317",
        "jaeger:4318": "127.0.0.1:4318",
        "jaeger:16686": "127.0.0.1:16686",
      },
    });

    const res = runScript(checkScript, [], {
      ...wildcardDocker,
      env: { COMPOSE_PROJECT_NAME: "direct-check-proj" },
    });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /127\.0\.0\.1/);
    const firstCompose = res.calls.filter((c) => c.argv[0] === "compose").map((c) => extractComposePrefix(c.argv))[0];
    assert.equal(firstCompose?.project, "direct-check-proj");
  });

  // Why: api and supervisor isolation, sandbox isolation, supply-chain pinning, capability dropping, and loopback-only host bindings depend on exact Compose topology for default and overridden projects.
  test("deploy/local/compose.yaml segments backing services across internal, isolated, and per-service publishing bridges", () => {
    const yamlText = readFileSync(composePath, "utf8");

    // Default project and default ports.
    const defaultDoc = renderComposeYamlLocally(yamlText, "factory-local");
    validateRenderedCompose(defaultDoc, {
      expectedProject: "factory-local",
      expectedPublishedPorts: {
        "postgres:5432": "5432",
        "temporal:7233": "7233",
        "temporal-ui:8080": "8080",
        "nats:4222": "4222",
        "jaeger:4317": "4317",
        "jaeger:4318": "4318",
        "jaeger:16686": "16686",
      },
    });

    // Overridden project and overridden ports.
    const overrideDoc = renderComposeYamlLocally(yamlText, "checkout-two", {
      POSTGRES_PORT: "25432",
      TEMPORAL_PORT: "27233",
      TEMPORAL_UI_PORT: "28080",
      NATS_PORT: "24222",
      OTLP_GRPC_PORT: "24317",
      OTLP_HTTP_PORT: "24318",
      JAEGER_UI_PORT: "26686",
    });
    validateRenderedCompose(overrideDoc, {
      expectedProject: "checkout-two",
      expectedPublishedPorts: {
        "postgres:5432": "25432",
        "temporal:7233": "27233",
        "temporal-ui:8080": "28080",
        "nats:4222": "24222",
        "jaeger:4317": "24317",
        "jaeger:4318": "24318",
        "jaeger:16686": "26686",
      },
    });
  });

  // Why: the rendered-Compose validator must fail closed on every single topology, hardening, digest-pin, mount, or loopback-port regression.
  test("validateRenderedCompose rejects drift in digests, hardening, network modes, publisher sharing, egress, mounts, or loopback ports", () => {
    const valid: RenderedCompose = {
      name: "factory-local",
      networks: {
        data: { name: "factory-local_data", driver: "bridge", internal: true, enable_ipv6: false },
        "temporal-db": {
          name: "factory-local_temporal-db",
          driver: "bridge",
          internal: true,
          enable_ipv6: false,
          driver_opts: {
            "com.docker.network.bridge.gateway_mode_ipv4": "isolated",
            "com.docker.network.bridge.gateway_mode_ipv6": "isolated",
          },
        },
        orchestration: { name: "factory-local_orchestration", driver: "bridge", internal: true, enable_ipv6: false },
        telemetry: { name: "factory-local_telemetry", driver: "bridge", internal: true, enable_ipv6: false },
        "pub-postgres": { name: "factory-local_pub-postgres", driver: "bridge", enable_ipv6: false },
        "pub-temporal": { name: "factory-local_pub-temporal", driver: "bridge", enable_ipv6: false },
        "pub-temporal-ui": { name: "factory-local_pub-temporal-ui", driver: "bridge", enable_ipv6: false },
        "pub-nats": { name: "factory-local_pub-nats", driver: "bridge", enable_ipv6: false },
        "pub-jaeger": { name: "factory-local_pub-jaeger", driver: "bridge", enable_ipv6: false },
      },
      services: {
        postgres: {
          image: "postgres:19.0-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8",
          security_opt: ["no-new-privileges:true"],
          networks: { data: null, "temporal-db": null, "pub-postgres": null },
          ports: [{ host_ip: "127.0.0.1", published: "5432", target: 5432 }],
        },
        "postgres-bootstrap": {
          image: "postgres:19.0-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          networks: { data: null },
        },
        "temporal-schema": {
          image:
            "temporalio/admin-tools:1.33.0@sha256:6a92ffde3fd4d949204e3216b0c749bcc536b2902ec808ea665059762fcca27f",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          networks: { "temporal-db": null },
        },
        temporal: {
          image: "temporalio/server:1.33.0@sha256:186e82429c2c22489a82cd1ef38f22b101d3b9e06a4e1d88b662061587182518",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          networks: { "temporal-db": null, orchestration: null, "pub-temporal": null },
          ports: [{ host_ip: "127.0.0.1", published: "7233", target: 7233 }],
        },
        "temporal-namespace": {
          image:
            "temporalio/admin-tools:1.33.0@sha256:6a92ffde3fd4d949204e3216b0c749bcc536b2902ec808ea665059762fcca27f",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          networks: { orchestration: null },
        },
        "temporal-ui": {
          image: "temporalio/ui:2.61.0@sha256:182cf87609221e4629beb63e81642c04933b4527681f2ac0a669188e4cd2901a",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          networks: { orchestration: null, "pub-temporal-ui": null },
          ports: [{ host_ip: "127.0.0.1", published: "8080", target: 8080 }],
        },
        "nats-bootstrap": {
          image: "natsio/nats-box:0.20.2@sha256:5162fca0f56ebe6f78e612e1ded143ce978e088393476033020e6251358dba6f",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          network_mode: "none",
        },
        nats: {
          image: "nats:2.15.4-alpine@sha256:fa092d225d8f01cf6a2e8dd0cb51f2dc9457a4cabc47996c18eb1c0bd79aa523",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          networks: { data: null, "pub-nats": null },
          ports: [{ host_ip: "127.0.0.1", published: "4222", target: 4222 }],
          volumes: [
            { type: "volume", source: "nats-data", target: "/data", read_only: false },
            { type: "volume", source: "nats-resolver", target: "/resolver", read_only: true },
            { type: "bind", source: "./nats/nats.conf", target: "/etc/nats/nats.conf", read_only: true },
          ],
        },
        jaeger: {
          image: "jaegertracing/jaeger:2.23.0@sha256:3823829974ccfc2485d2e48b165579091f32295022ae80ca49704e2f4834116e",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          networks: { telemetry: null, "pub-jaeger": null },
          ports: [
            { host_ip: "127.0.0.1", published: "4317", target: 4317 },
            { host_ip: "127.0.0.1", published: "4318", target: 4318 },
            { host_ip: "127.0.0.1", published: "16686", target: 16686 },
          ],
        },
        "trace-gate": {
          image: "node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          network_mode: "service:jaeger",
        },
      },
    };

    validateRenderedCompose(valid, { expectedProject: "factory-local" });

    const withService = (name: string, svc: RenderedService): RenderedCompose => ({
      ...valid,
      services: { ...valid.services, [name]: svc },
    });
    const withNetwork = (name: string, net: RenderedNetwork): RenderedCompose => ({
      ...valid,
      networks: { ...valid.networks, [name]: net },
    });

    // 1. Missing image digest pin
    assert.throws(() => {
      validateRenderedCompose(withService("nats", { ...valid.services?.nats, image: "nats:2.15.4-alpine" }));
    }, /sha256/);

    // 2. Missing no-new-privileges:true
    assert.throws(() => {
      validateRenderedCompose(withService("postgres", { ...valid.services?.postgres, security_opt: [] }));
    }, /no-new-privileges/);

    // 3. Missing cap_drop: [ALL] on non-postgres service
    assert.throws(() => {
      const { cap_drop: _drop, ...withoutCaps } = valid.services?.temporal ?? {};
      validateRenderedCompose(withService("temporal", withoutCaps));
    }, /cap_drop/);

    // 4. Non-loopback port binding
    assert.throws(() => {
      validateRenderedCompose(
        withService("nats", {
          ...valid.services?.nats,
          ports: [{ host_ip: "0.0.0.0", published: "4222", target: 4222 }],
        }),
      );
    }, /127\.0\.0\.1/);

    // 5. Internal network missing internal: true
    assert.throws(() => {
      validateRenderedCompose(withNetwork("data", { driver: "bridge", internal: false }));
    }, /internal/);

    // 6. Isolated network missing gateway_mode_ipv4: isolated
    assert.throws(() => {
      validateRenderedCompose(withNetwork("temporal-db", { driver: "bridge", internal: true, driver_opts: {} }));
    }, /isolated/);

    // 7. IPv6 enabled prematurely
    assert.throws(() => {
      validateRenderedCompose(withNetwork("telemetry", { driver: "bridge", internal: true, enable_ipv6: true }));
    }, /IPv6/);

    // 8. egress present in base Compose file
    assert.throws(() => {
      validateRenderedCompose(withNetwork("egress", { driver: "bridge" }));
    }, /egress/);

    // 9. nats broker mounting nats-provisioning secret volume
    assert.throws(() => {
      validateRenderedCompose(
        withService("nats", {
          ...valid.services?.nats,
          volumes: [
            ...(valid.services?.nats?.volumes ?? []),
            { type: "volume", source: "nats-provisioning", target: "/provisioning", read_only: true },
          ],
        }),
      );
    }, /nats-provisioning/);
    // 10. Overlay service illegally joining a backing service's pub-<service> publishing bridge
    assert.throws(() => {
      validateRenderedCompose(
        withService("api", {
          image: "node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33",
          security_opt: ["no-new-privileges:true"],
          cap_drop: ["ALL"],
          networks: { data: null, "pub-nats": null },
        }),
        { extraOverlayServices: ["api"] },
      );
    }, /exactly 1 member/);
  });
});
