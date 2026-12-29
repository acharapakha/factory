// A disposable home and checkout for tests of the real launcher, with small programs in place of the real ones.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, type TestContext } from "node:test";
import { endsWithTest } from "../../../packages/testkit/src/leftovers.ts";
import { places } from "../factory.ts";
import { freePorts } from "./free-ports.ts";

export const repository = realpathSync(join(import.meta.dirname, "../../.."));
export const PROJECT = "11111111-aaaa-4111-8111-111111111111";
// The factory takes four ports from here on.
export const PORT = await freePorts(4);
export const id = (n: number) => PROJECT.slice(0, -1) + n;
export const IMAGE = `sandbox-base@sha256:${"a".repeat(64)}`;
let rendered: string | undefined;
function stackConfig() {
  rendered ??= execFileSync("docker", ["compose", "-f", "deploy/local/compose.yaml", "config", "--format", "json"], {
    cwd: repository,
    encoding: "utf8",
  });
  return rendered;
}

// Each test starts Node many times with the same modules. Without a cache they are compiled anew each time.
const compiled = mkdtempSync(join(tmpdir(), "factory-recovery-compiled-"));
after(() => rmSync(compiled, { recursive: true, force: true }));

// A disposable checkout runs the real launcher and supervisor. Only the programs they call are stand-ins.
export function recoveryHome(t: TestContext, config = stackConfig()) {
  const user = realpathSync(mkdtempSync(join(tmpdir(), "factory-recovery-")));
  t.after(() => rmSync(user, { recursive: true, force: true }));
  const at = places(join(user, ".factory"));
  const root = join(user, "checkout");
  const file = (name: string) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    return path;
  };
  // The launcher gives each program a group of its own, so nothing that ends the launcher or this test reaches them.
  const put = (name: string, text: string) =>
    writeFileSync(file(name), /^apps\/\w+\/src\/main\.ts$/.test(name) ? `${endsWithTest} ${text}` : text, {
      mode: 0o700,
    });
  const putJson = (name: string, value: unknown) => put(name, JSON.stringify(value));
  for (const name of [
    "factory.ts",
    "board.ts",
    "build.ts",
    "command.ts",
    "check.ts",
    "recovery.ts",
    "supervisor.ts",
    "maintenance.ts",
    "own.ts",
    "update.ts",
    "incident.ts",
    "images.ts",
    "launch.ts",
    "models.ts",
    "capacity.ts",
    "projects.ts",
    "additions.ts",
    "addition-effects.ts",
    "changes.ts",
    "client.ts",
    "connectors.ts",
    "setup.ts",
  ])
    copyFileSync(join(import.meta.dirname, "..", name), file(`deploy/local/${name}`));
  for (const path of [
    "apps/api/src/bindings/code-hosts.ts",
    "apps/api/src/bindings/incident-case.ts",
    "apps/api/src/bindings/linear-tracker.ts",
    "apps/api/src/bindings/project-requests.ts",
    "packages/connectors",
    "packages/features",
    "packages/contracts",
    "packages/domain",
    "packages/ports",
    "packages/platform/temporal/src/routes.ts",
    "packages/platform/host-program/src/find.ts",
    "packages/platform/own",
    "packages/platform/packs",
    "packages/platform/scan/src/pin.ts",
  ])
    symlinkSync(join(repository, path), file(path));
  put(
    "apps/api/src/bindings/trackers.ts",
    `export * from ${JSON.stringify(join(repository, "apps/api/src/bindings/trackers.ts"))};`,
  );
  put("packages/platform/scan/scripts/fetch-gitleaks.ts", 'console.log("/scanner")');
  put(
    "packages/platform/temporal/src/inspection.ts",
    `
    import { readFileSync } from "node:fs";
    import { parseWorkflowId, WORKFLOW_TYPE } from "./routes.ts";
    export async function inspectTemporal(address, requests) {
      const states = JSON.parse(readFileSync("temporal", "utf8"));
      return requests.map(({projectId, routes = []}) => {
        const namespace = "proj-" + projectId;
        if (states[namespace]) return {projectId, namespace, state: states[namespace]};
        return {projectId, namespace, state: "registered", running: states.running ?? [], workflows: routes.map(route => {
          const target = parseWorkflowId(route.workflowId);
          const state = states[route.workflowId] ?? "missing";
          const type = WORKFLOW_TYPE[target.kind];
          return {route, target,
            presence: {state, status: states.status ?? "RUNNING", type, taskQueue: "control"}};
        })};
      });
    }`,
  );
  put(
    "apps/migrate/src/main.ts",
    `
    import { readFileSync, existsSync, renameSync, appendFileSync } from "node:fs";
    appendFileSync("calls", (process.argv[2] ?? "migrate") + "\\n");
    if (process.argv[2] === "directory") {
      readFileSync(process.env.FACTORY_SECRETS_ROOT + "/postgres/factory_migrator");
      console.log(readFileSync("inventory", "utf8"));
    }
    if (process.argv[2] === "inventory") {
      console.log(readFileSync("inventory", "utf8"));
      if (existsSync("next")) renameSync("next", "inventory");
      if (existsSync("fail")) { console.error(readFileSync("fail", "utf8")); renameSync("fail", "failed"); process.exitCode = 1; }
    }`,
  );
  const ready = (line: string) => `console.log('${line}'); setInterval(() => {}, 1000);`;
  put(
    "apps/api/src/main.ts",
    `
    import { appendFileSync, readFileSync, writeFileSync, existsSync } from "node:fs";
    const [, , command, verb] = process.argv;
    const env = process.env;
    if (command) {
      appendFileSync(process.env.HOME + "/checkout/calls", command + " " + verb + (verb === "create" ? " " + process.argv[4] : "") + "\\n");
      if (verb === "inventory") {
        if (!env.FACTORY_TOKEN || !env.PGHOST || !env.FACTORY_LOGIN_ROOT) process.exit(1);
        console.log(readFileSync("inventory", "utf8"));
      } else {
        if (verb === "setup") {
          const { FACTORY_CLAUDE_PROGRAM, FACTORY_LINEAR_PLUGIN } = env;
          writeFileSync("setup-programs", JSON.stringify({ FACTORY_CLAUDE_PROGRAM, FACTORY_LINEAR_PLUGIN }));
          writeFileSync("places-" + env.FACTORY_PROJECTS, JSON.stringify(env.FACTORY_AGENT_PLACES ?? null));
          if (existsSync("fail-" + env.FACTORY_PROJECTS)) process.exit(1);
          if (existsSync("installed")) writeFileSync("inventory", readFileSync("installed"));
        }
        console.log(verb === "list" ? "[]" : "ok");
      }
    } else {
      appendFileSync("calls", "data " + env.FACTORY_DATA_ROOT + "\\n");
      const current = () => JSON.parse(readFileSync(env.FACTORY_READINESS_FILE));
      writeFileSync("api", JSON.stringify({env, initial: current()}));
      process.on("SIGTERM", () => { writeFileSync("stop", JSON.stringify(current())); process.exit(); });
      ${ready("Listening on loopback")}
    }`,
  );
  put("board/main.js", ready("Board ready: loopback"));
  putJson("board/factory-client.json", {
    client: "web",
    version: "1.0.0",
    program: "main.js",
    start: 1,
    contract: "1.0.0",
  });
  put("apps/worker/src/main.ts", ready("Worker ready here"));
  put("apps/runner/src/main.ts", 'console.log("No agent"); process.exitCode = 75');
  put("deploy/local/stack.sh", '#!/bin/sh\necho stack-"$1" >> calls\n');
  put("bin/claude", "");
  put("bin/gh", "");
  put(
    "bin/git",
    `#!/bin/sh
cd "$HOME/checkout" || exit 1
case "$*" in
  *rev-parse*) cat head ;;
  *diff*) if test -f dirty; then cat dirty; fi ;;
  *ls-files*) if test -f new; then printf 'new\\0'; fi ;;
esac`,
  );
  put("head", "a".repeat(40));
  put("bin/ps", "#!/bin/sh\necho today\n");
  put("config", config);
  const compose = JSON.parse(config);
  const volumes = Object.values<{ name: string }>(compose.volumes).map(({ name }) => ({
    Name: name,
    CreatedAt: "yesterday",
    Labels: { "com.docker.compose.project": compose.name },
  }));
  const containers = Object.keys(compose.services)
    .filter((name) => compose.services[name].healthcheck)
    .map((name) => {
      const { image, networks, ports = [] } = compose.services[name];
      const mode = networks ? compose.networks[Object.keys(networks)[0] ?? ""].name : "container:jaeger";
      return {
        Id: name === "postgres" ? "db" : name,
        Config: {
          Image: image,
          Labels: { "com.docker.compose.service": name, "com.docker.compose.project": compose.name },
        },
        State: { Running: true, Health: { Status: "healthy" } },
        HostConfig: { NetworkMode: mode },
        NetworkSettings: {
          Ports: Object.fromEntries(
            ports.map(({ target, published }: { target: number; published: string }) => [
              `${target}/tcp`,
              [{ HostIp: "127.0.0.1", HostPort: published }],
            ]),
          ),
        },
        Mounts: [{ Destination: "/var/lib/postgresql", Name: compose.volumes["postgres-data"].name }],
      };
    });
  const healthy = containers
    .map(({ Config }) => JSON.stringify({ Service: Config.Labels["com.docker.compose.service"], Health: "healthy" }))
    .join("\n");
  putJson("containers", containers);
  putJson("volumes", volumes);
  put(
    "bin/docker",
    `#!/bin/sh
cd "$HOME/checkout" || exit 1
echo "$*" >> calls
case "$*" in
  "info --format "*MemTotal*NCPU*) echo "test 15032385536 16" ;;
  "compose config --environment") echo COMPOSE_FILE=compose.yaml:overlay.yaml ;;
  "compose config "*) if test "$COMPOSE_FILE" = "compose.yaml:overlay.yaml:$HOME/.factory/maintenance/selection.json"; then cat managed; else cat config; fi ;;
  "compose down")
    if test -f closing; then kill -TERM "$PPID"; sleep 1; fi
    : > mounted; : > partial; : > inspecting ;;
  "compose ps -q postgres") echo db ;;
  "compose ps -q") echo '${containers.map(({ Id }) => Id).join("\n")}' ;;
  "ps -aq "*) if test -f noProxyInfo; then exit 1; fi ;;
  "ps -q --no-trunc --filter volume="*) if test -f mounted; then cat mounted; else echo db; fi ;;
  "compose up "*) echo db > mounted
    if test -f interrupt; then kill -INT "$PPID"; exec sleep 2; fi
    case "$*" in *" temporal") echo yes > inspecting ;; *) : > inspecting ;; esac
    if test -f changed; then mv changed config; fi
    if test -f edit; then mv edit dirty; fi ;;
  "compose stop "*) : > mounted ;;
  "compose ps "*) if test -f partial; then cat partial; fi ;;
  "context inspect "*) echo unix:///socket ;;
  "volume inspect "*) cat volumes ;;
  "inspect --format "*) if test -f volume; then cat volume; else echo '${compose.volumes["postgres-data"].name}'; fi ;;
  "inspect "*) if test -s inspecting; then cat inspection; else cat containers; fi ;;
  "run "*) grep -l stale "$HOME"/.factory/proxy/*.json >> calls
    echo '{"settings":"applied","runs":0,"closed":0,"ready":true}'; exec sleep 60 ;;
esac
`,
  );
  const env = {
    PATH: `${root}/bin:/bin:/usr/bin`,
    FACTORY_CODEX_PROGRAM: join(root, "bin/codex"),
    HOME: user,
    NODE_COMPILE_CACHE: compiled,
    FACTORY_SANDBOX_IMAGE: IMAGE,
    FACTORY_LINEAR_PLUGIN: "/plugin",
    FACTORY_PORT: String(PORT),
    FACTORY_ALLOWED_HOSTS: "legacy.example.org",
    FACTORY_BOARD_APP: join(root, "board"),
  };
  const command = (verb: string) => [file("deploy/local/factory.ts"), verb];
  const run = (verb: string, ...args: string[]) =>
    spawnSync(process.execPath, [...command(verb), ...args], { cwd: root, env, encoding: "utf8", timeout: 15_000 });
  const secrets = run("secrets");
  assert.equal(secrets.status, 0, secrets.stderr);
  const projectFile = (n: number, change = (text: string) => text) => {
    const folder = join(at.home, "projects");
    if (n !== 1 && !existsSync(folder)) mkdirSync(folder, { mode: 0o700 });
    const text = readFileSync(join(repository, "deploy/local/project.example.yaml"), "utf8")
      .replace(/^# (provider|profileId|model|effort): /gm, "$1: ")
      .replace("<uuid>", id(n))
      .replace(/<a model[^>]*>/, "claude-test")
      .replaceAll(/<account[^>]*>/g, "octo")
      .replace("<owner>:<repository>", `octo:repo${n}`)
      .replace("<organization ID>:<organization name>", "org:address")
      .replace("<team ID>", `team${n}`);
    writeFileSync(n === 1 ? join(at.home, "project.yaml") : join(folder, `repo${n}.yaml`), change(text), {
      mode: 0o600,
    });
  };
  projectFile(1);
  const project = {
    projectId: PROJECT,
    lifecycle: "active",
    endedItemIds: [],
    endedRunIds: [],
    stepIds: [],
    endedStepIds: [],
    intakes: [],
    items: [],
    runs: [],
    deliveries: [],
    approvals: [],
    turns: [],
    effects: [],
  };
  const snapshot = (changes: object) => ({ state: "complete", projects: [{ ...project, ...changes }] });
  putJson("inventory", snapshot({}));
  putJson("temporal", {});
  async function start(verb: string, onReady?: () => undefined | "incident" | "crash", ...args: string[]) {
    let crash = false;
    put("calls", "");
    const child = spawn(process.execPath, [...command(verb), ...args], {
      cwd: root,
      env,
      timeout: onReady ? 60_000 : 15_000,
    });
    let text = "";
    let incident = false;
    child.stderr.on("data", (chunk) => {
      text += chunk;
    });
    child.stdout.on("data", (chunk) => {
      text += chunk;
      if (String(chunk).includes("The factory runs")) {
        put("admission", readFileSync(join(at.home, "readiness.json"), "utf8"));
        let next: ReturnType<NonNullable<typeof onReady>>;
        try {
          next = onReady?.();
        } finally {
          incident = next === "incident";
          crash = next === "crash";
          if (crash) put("crash", "");
          else if (!incident) child.kill("SIGINT");
        }
      }
      if (crash && !existsSync(file("last")) && String(chunk).includes("partner stopped")) {
        put("survivors", readFileSync(join(at.home, "readiness.json"), "utf8"));
        put("last", "");
      }
    });
    const [code] = await once(child, "close");
    assert.equal(code, incident || crash ? 1 : 0, text);
    assert.match(text, /The factory runs/);
    return { text, calls: readFileSync(file("calls"), "utf8") };
  }
  const check = () =>
    spawnSync(process.execPath, [file("deploy/local/recovery.ts")], {
      cwd: root,
      env: { ...env, FACTORY_SECRETS_ROOT: at.secrets, FACTORY_PROJECTS: PROJECT },
      encoding: "utf8",
      timeout: 15_000,
    });
  const local = (program: string, ...args: string[]) =>
    spawnSync(process.execPath, [file(`deploy/local/${program}.ts`), ...args], {
      cwd: root,
      env,
      encoding: "utf8",
      timeout: 30_000,
    });
  const read = (name: string) => JSON.parse(readFileSync(file(name), "utf8"));
  return {
    at,
    root,
    env,
    run,
    start,
    local,
    check,
    put,
    putJson,
    snapshot,
    volumes,
    containers,
    healthy,
    compose,
    config,
    projectFile,
    read,
  };
}
