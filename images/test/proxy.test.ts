// The proxy with real sandbox containers on a real Docker Engine and the public package registry: an agent can
// install and test this repository in its container, and gets nowhere else.
// It needs sandbox-base:local from images/build.sh, or another tag in SANDBOX_BASE.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { setTimeout as pause } from "node:timers/promises";
import { dockerRuntime } from "../../packages/connectors/container-docker/src/index.ts";
import type { ContainerRuntime, ContainerRuntimeResult } from "../../packages/ports/src/container-runtime/index.ts";

const root = resolve(import.meta.dirname, "../..");
const socketPath =
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: this test runs directly, not as a cached task
  process.env.DOCKER_HOST?.replace(/^unix:\/\//, "") ??
  (process.platform === "darwin" ? join(homedir(), ".orbstack/run/docker.sock") : "/var/run/docker.sock");
// biome-ignore lint/suspicious/noUndeclaredEnvVars: this test runs directly, not as a cached task
const image = process.env.SANDBOX_BASE ?? "sandbox-base:local";
const nodeImage = "node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e";
/** Its shell can set a route. */
const routeImage = "node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33";
const registry = "registry.npmjs.org";
const docker = (...args: string[]) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    env: { ...process.env, DOCKER_HOST: `unix://${socketPath}` },
  }).trim();

const instanceId = `proxy-live-${randomUUID()}`;
const base = realpathSync(mkdtempSync(join(tmpdir(), "proxy-live-")));
const dataRoot = join(base, "data");
const settings = join(base, "settings");
let proxyId: string;
let runtime: ContainerRuntime;

function value<T>(result: ContainerRuntimeResult<T>): T {
  if (!result.ok) expect.unreachable(JSON.stringify(result.error));
  return result.value;
}

/** What the runner does for each run: a network, the proxy on it, and a container whose only setting is the proxy. */
async function startRun(runId: string) {
  const network = { kind: "sandbox-network", projectId: "p", runId } as const;
  const scope = { kind: "sandbox", projectId: "p", runId, assignmentId: "a" } as const;
  const { id: networkId } = value(await runtime.createNetwork({ operationId: "net", scope: network }));
  value(await runtime.connectNetwork(networkId, network, { role: "proxy", containerId: proxyId }));
  const { endpoints } = value(await runtime.inspectNetwork(networkId, network));
  const proxyAddress = endpoints.find(({ containerId }) => containerId === proxyId)?.ipv4;
  if (!proxyAddress) expect.unreachable();
  const workspace = join(dataRoot, "projects/p/runs", runId, "workspace");
  // The home's folder is one of these two, by the connector's version.
  const homes = ["projects/p/harness-home/claude/a", `projects/p/runs/${runId}/home/a`];
  for (const path of [workspace, ...homes.map((home) => join(dataRoot, home))]) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    if (process.platform === "linux")
      execFileSync("setfacl", [
        "-m",
        `u:10001:rwX,d:u:10001:rwX,d:u:${process.getuid?.()}:rwX,d:g::---,d:o::---`,
        path,
      ]);
  }
  const token = randomUUID();
  const url = `http://${token}@${proxyAddress}:8080`;
  const box = value(
    await runtime.createSandbox({
      operationId: "box",
      scope,
      networkId,
      provider: "claude",
      profileClass: "sandbox-base",
      image,
      workspace: "isolated_clone",
      env: { HTTPS_PROXY: url, HTTP_PROXY: url, NO_PROXY: "" },
    }),
  );
  value(await runtime.start(box.id, scope));
  const exec = async (...argv: string[]) => value(await runtime.exec(box.id, scope, { argv, workdir: "/workspace" }));
  async function inside(...argv: string[]) {
    const handle = await exec(...argv);
    const read = async (stream: AsyncIterable<Uint8Array>) => {
      const chunks: Uint8Array[] = [];
      for await (const chunk of stream) chunks.push(chunk);
      return Buffer.concat(chunks).toString();
    };
    const [out, err] = await Promise.all([read(handle.stdout), read(handle.stderr)]);
    return { out: out + err, exitCode: value(await handle.wait()).exitCode };
  }
  return { exec, inside, workspace, proxyAddress, token };
}

type Run = Awaited<ReturnType<typeof startRun>>;
const secondFile = join(settings, `${randomUUID()}.json`);
function allow(run: Run, hosts: readonly string[]) {
  const tokenSha256 = createHash("sha256").update(run.token).digest("hex");
  const content = { version: 1, runs: [{ tokenSha256, proxyAddress: run.proxyAddress, hosts }] };
  writeFileSync(join(settings, "new"), JSON.stringify(content));
  renameSync(join(settings, "new"), run === one ? join(settings, "settings.json") : secondFile);
}

async function waitForProxyLog(pattern: RegExp, after = 0) {
  for (const end = Date.now() + 30_000; Date.now() < end; ) {
    if (pattern.test(docker("logs", proxyId).slice(after))) return;
    await pause(100);
  }
  expect(docker("logs", proxyId).slice(after)).toMatch(pattern);
}

/** In the container: ask the proxy for a host, greet it by a name, and print what came of it. */
const ask = `const [address, token, host, name] = process.argv.slice(1);
const request = require("http").request({ host: address, port: 8080, method: "CONNECT", path: host + ":443", timeout: 30_000,
  headers: token ? { "proxy-authorization": "Basic " + Buffer.from(token + ":").toString("base64") } : {} });
request.on("connect", (reply, socket) => {
  if (reply.statusCode !== 200) { console.log(reply.statusCode); process.exit(); }
  const tls = require("tls").connect({ socket, servername: name, rejectUnauthorized: name === host });
  tls.on("secureConnect", () => { console.log("open", tls.authorized); if (process.argv[5] === undefined) process.exit(); });
  tls.on("error", () => {}); tls.on("close", () => { console.log("closed"); process.exit(); });
});
request.on("timeout", () => { console.log("no way"); process.exit(); });
request.on("error", (error) => { console.log(error.code); process.exit(); });
request.end();`;
const asked = async (from: Run, address: string, token: string, host: string, name = host) =>
  (await from.inside("node", "-e", ask, address, token, host, name)).out.trim();

let one: Run;
let two: Run;

describe("proxy", () => {
  beforeAll(async () => {
    for (const path of [dataRoot, settings]) mkdirSync(path, { mode: path === settings ? 0o755 : 0o700 });
    // As in the proxy's charter.
    proxyId = docker(
      ...["run", "--detach", "--label", `factory.proxy-live=${instanceId}`, "--user", "10002:10002", "--read-only"],
      ...["--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--sysctl", "net.ipv4.ip_forward=0"],
      ...["--memory", "256m", "--pids-limit", "64"],
      ...["--mount", `type=bind,src=${join(root, "apps/proxy")},dst=/app,readonly`],
      ...["--mount", `type=bind,src=${settings},dst=/settings,readonly`],
      ...["--env", "FACTORY_PROXY_SETTINGS=/settings", nodeImage, "node", "/app/src/main.ts"],
    );
    // Before that, a run's network would count as the default one.
    for (const deadline = Date.now() + 30_000; !docker("logs", proxyId).includes('"ready":true'); ) {
      if (!(Date.now() < deadline)) expect.unreachable("The proxy is not ready");
      await pause(100);
    }
    runtime = value(
      dockerRuntime({
        socketPath,
        dataRoot,
        instanceId,
        proxyContainerId: proxyId,
        profileDir: join(root, "images/sandbox-base"),
        imagePolicy: {
          mode: "local_dev",
          localTrustedImages: {
            "sandbox-base": { tag: image },
          },
        },
      }),
    );
    one = await startRun("one");
    two = await startRun("two");
    allow(one, [registry]);
    allow(two, []);
    await waitForProxyLog(/"settings":"applied","runs":2/);
  });

  afterAll(() => {
    const ids = (...args: string[]) =>
      docker(...args, "--quiet")
        .split("\n")
        .filter(Boolean);
    const label = `label=factory.instance=${instanceId}`;
    const containers = [...ids("ps", "--all", "--no-trunc", "--filter", label), ...(proxyId ? [proxyId] : [])];
    if (containers.length > 0) docker("rm", "--force", "--volumes", ...containers);
    const networks = ids("network", "ls", "--filter", label);
    if (networks.length > 0) docker("network", "rm", ...networks);
    // On Linux, only root can clean up the private directories created by the sandbox user.
    docker(
      "run",
      "--rm",
      "--network",
      "none",
      "--user",
      "0",
      "--volume",
      `${base}:/clean`,
      nodeImage,
      "find",
      "/clean",
      "-mindepth",
      "1",
      "-delete",
    );
    rmSync(base, { recursive: true, force: true });
  });

  it("an agent installs this repository and runs a package's tests, with the registry as its only host", async () => {
    execFileSync("git", ["clone", "--quiet", root, one.workspace]);
    const install = await one.inside("pnpm", "install", "--frozen-lockfile");
    expect(install.exitCode, install.out).toBe(0);
    const tests = await one.inside("pnpm", "--filter", "@acharapakha/factory-ports", "test");
    expect(tests.exitCode, tests.out).toBe(0);
    expect(tests.out).toMatch(/^ *[1-9]\d* pass$/m);
    // The store and node_modules stay out of the agent's change.
    const status = await one.inside("git", "-c", "safe.directory=/workspace", "status", "--porcelain");
    expect(status).toStrictEqual({ out: "", exitCode: 0 });
    const hosts = docker("logs", proxyId).match(/"host":"[^"]*"/g);
    expect([...new Set(hosts)]).toStrictEqual([`"host":"${registry}"`]);
  });

  it("no other host, no direct connection and no outside name", async () => {
    const at = one.proxyAddress;
    // Real certificates hold without any setting: the proxy doesn't open the connection.
    expect(await asked(one, at, one.token, registry)).toBe("open true");
    expect(await asked(one, at, one.token, "example.com")).toBe("403");
    // An upstream TLS error can also close the socket. Require a fresh refusal from the proxy itself.
    const beforeAll = docker("logs", proxyId);
    expect(await asked(one, at, one.token, registry, "example.com")).toBe("closed");
    const refusal = JSON.stringify({ host: registry, sent: 0, received: 0, answer: "wrong_greeting" });
    if (!docker("logs", proxyId).slice(beforeAll.length).split("\n").includes(refusal)) expect.unreachable();
    const direct = `const net = require("net");
    const reach = (host) => new Promise((done) => {
      const socket = net.connect({ host, port: 443, timeout: 3000 });
      const end = (answer) => { socket.destroy(); done(answer); };
      socket.on("connect", () => end("connected")).on("error", () => end("no")).on("timeout", () => end("no"));
    });
    (async () => console.log(await reach("1.1.1.1"), await reach("${registry}")))()`;
    expect((await one.inside("node", "-e", direct)).out.trim()).toBe("no no");
    // The same resolver answers for a neighbour and refuses the outside names. /etc/hosts has no say in these questions.
    const proxyName = docker("inspect", "--format", "{{.Name}}", proxyId).slice(1);
    const resolve = `const { resolve4 } = require("dns").promises;
    (async () => { for (const name of process.argv.slice(1))
      console.log(await resolve4(name).then(String, (error) => error.code)); })()`;
    const answers = await one.inside("node", "-e", resolve, proxyName, registry, "example.com");
    expect(answers.out.trim().split("\n")).toStrictEqual([at, "ESERVFAIL", "ESERVFAIL"]);
  });

  // Why: every container without a network of its own is on the default one, and could take the places of new runs.
  it("a caller on the default network gets no answer while a run still gets through", async () => {
    const address = docker("inspect", "--format", "{{.NetworkSettings.Networks.bridge.IPAddress}}", proxyId);
    expect(address).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
    const call = `const socket = require("net").connect(8080, process.argv[1], () => {
      console.log("connected"); socket.write("CONNECT ${registry}:443 HTTP/1.1\\r\\n\\r\\n"); });
    let got = 0; socket.on("data", (part) => { got += part.length; }).on("error", () => {});
    socket.on("close", () => { console.log("closed", got); process.exit(); });
    socket.setTimeout(30_000, () => { console.log("open", got); process.exit(); });`;
    expect(docker("run", "--rm", nodeImage, "node", "-e", call, address)).toBe("connected\nclosed 0");
    // One that may set its own routes reaches a run's address over the default network, too. Even more connections than a
    // run has places leave all of them to the run.
    const many = `const { connect } = require("net");
    const one = () => new Promise((done) => { let got = 0; const socket = connect(8080, process.argv[1]);
      socket.on("data", (part) => { got += part.length; }).on("error", () => {});
      socket.on("close", () => done("closed " + got)).setTimeout(30_000, () => done("open " + got)); });
    Promise.all(Array.from({ length: 300 }, one)).then((all) => { console.log([...new Set(all)].join()); process.exit(); });`;
    const detour = [
      "sh",
      "-c",
      `ip route add "$2/32" via "$1" && exec node -e "$0" "$2"`,
      many,
      address,
      one.proxyAddress,
    ];
    expect(docker("run", "--rm", "--cap-add", "NET_ADMIN", routeImage, ...detour)).toBe("closed 0");
    expect(await asked(one, one.proxyAddress, one.token, registry)).toBe("open true");
  });

  it("the proxy runs as a user of its own without capabilities", () => {
    const status = docker("exec", proxyId, "cat", "/proc/1/status");
    expect(status).toMatch(/^Uid:(\s+10002){4}$/m);
    expect(status).toMatch(/^Gid:(\s+10002){4}$/m);
    for (const set of ["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"])
      expect(status).toMatch(new RegExp(`^${set}:\\s+0+$`, "m"));
  });

  // Why: the networks and tokens are all that separates two runs at the one proxy they share.
  it("another run gets nothing with its own token, with a stolen one or from the other network", async () => {
    expect(await asked(two, two.proxyAddress, two.token, registry)).toBe("403");
    expect(await asked(two, two.proxyAddress, one.token, registry)).toBe("407");
    expect(await asked(one, one.proxyAddress, "", registry)).toBe("407");
    expect(await asked(two, one.proxyAddress, one.token, registry)).toMatch(/^(no way|E[A-Z]+)$/);
  });

  it("removing a project closes only its tunnel, then removing the other host closes the survivor", async () => {
    const beforeAll = docker("logs", proxyId).length;
    allow(two, [registry]);
    await waitForProxyLog(/"settings":"applied","runs":2/, beforeAll);
    async function hold(run: Run) {
      const held = await run.exec("node", "-e", ask, run.proxyAddress, run.token, registry, registry, "hold");
      const output = createInterface({ input: Readable.from(held.stdout) })[Symbol.asyncIterator]();
      const next = async () => (await output.next()).value;
      expect(await next()).toBe("open true");
      return next;
    }
    const first = await hold(one);
    const second = await hold(two);
    const removed = /"answer":"host_removed"\}\n\{"settings":"applied","runs":1,"closed":1\}/;
    const beforeRemoval = docker("logs", proxyId).length;
    rmSync(secondFile);
    expect(await second()).toBe("closed");
    // The client can observe the close before the proxy's log reaches Docker.
    await waitForProxyLog(removed, beforeRemoval);
    expect(await asked(two, two.proxyAddress, two.token, registry)).toBe("407");

    const mark = docker("logs", proxyId).length;
    allow(one, []);
    expect(await first()).toBe("closed");
    await waitForProxyLog(removed, mark);
    expect(await asked(one, one.proxyAddress, one.token, registry)).toBe("403");
  });
});
