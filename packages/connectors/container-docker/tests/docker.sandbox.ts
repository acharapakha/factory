// Checks the sandbox protections end to end: containers this connector made from the real images on a
// real Docker Engine, seen from inside by the images' own probe and from the host by their observer.
// It needs the images from images/build.sh and, on a host with AppArmor, the sandbox-agy profile loaded.
// Every login and token here is made up, and no provider CLI is started with one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, type TestContext, test } from "node:test";
import { dockerEngine, httpTransport } from "@acharapakha/factory-connectors/container-docker";
import type {
  ExecHandle,
  OutputScanner,
  ProviderKind,
  SandboxAuthMode,
  SandboxProfileClass,
} from "@acharapakha/factory-ports/container-runtime";
import {
  attempt,
  daemon,
  docker,
  idOf,
  isRecord,
  node,
  provision,
  removeLabelled,
  type SandboxScope,
  socketPath,
  withHostConfig,
} from "./docker.ts";
import {
  bytes,
  checkReport,
  imagesDir,
  type ProbeReport,
  profile,
  runtimeMasks,
  type Targets,
} from "./sandbox-profile.ts";

const source = (name: string) => readFileSync(join(imagesDir, "test", name), "utf8");
const synthetic = () => `synthetic-login-${randomUUID()}`;

const appArmorFlag = "/sys/module/apparmor/parameters/enabled";
const appArmor = existsSync(appArmorFlag) && readFileSync(appArmorFlag, "utf8").startsWith("Y");
const linux = process.platform === "linux";
// A CI runner without AppArmor must fail, or the coverage would vanish unnoticed.
const noAppArmor = appArmor || (linux && process.env.CI) ? false : "this host does not enforce AppArmor";

interface Image {
  readonly provider: ProviderKind;
  /** Where the provider's CLI keeps a login that the host copied into the home. */
  readonly login: string;
  /** The only program the entrypoint starts, if the image has one. It repeats an option it does not know. */
  readonly launcher?: string;
}
const table: Readonly<Record<SandboxProfileClass, Image>> = {
  "sandbox-base": { provider: "agy", login: "login" },
  "sandbox-agy": { provider: "agy", login: ".config/antigravity/login" },
  "sandbox-claude": { provider: "claude", login: ".claude/login", launcher: "claude" },
  "sandbox-codex": { provider: "codex", login: ".codex/auth.json", launcher: "codex" },
};
const profileClasses = ["sandbox-base", "sandbox-agy", "sandbox-claude", "sandbox-codex"] as const;
const authModes = ["native_isolated", "token_in_sandbox_exception"] as const;

/** Stands in for the host's scanner: finds the exact value raw or in base64, and keeps what it let pass. */
function exactScanner(value: string, matches: string[] = [], clean: string[] = []): OutputScanner {
  const forms = { raw: value, base64: Buffer.from(value).toString("base64") };
  return {
    overlapBytes: 1024,
    scan(window) {
      const text = Buffer.from(window).toString("latin1");
      for (const [encoding, form] of Object.entries(forms))
        if (text.includes(form)) return { kind: "blocked", matchIndexes: [0], encoding };
      clean.push(text);
      return { kind: "clean" };
    },
    onMatch: ({ stream, encoding }) => matches.push(`${stream} ${encoding}`),
  };
}

async function read(handle: ExecHandle) {
  const collect = async (stream: AsyncIterable<Uint8Array>) => {
    let text = "";
    for await (const chunk of stream) text += Buffer.from(chunk).toString("latin1");
    return text;
  };
  const [stdout, stderr] = await Promise.all([collect(handle.stdout), collect(handle.stderr)]);
  return { stdout, stderr, end: await handle.wait() };
}

/** Run a program as the agent would once inside: in the sandbox, but not through its entrypoint. */
async function inside(container: string, argv: readonly string[], stdin = "", settings: object = {}) {
  const id = idOf(
    await daemon("POST", `/containers/${container}/exec`, {
      ...settings,
      Cmd: argv,
      AttachStdin: true,
      AttachStdout: true,
      AttachStderr: true,
    }),
  );
  const text = { stdout: "", stderr: "" };
  const end = await dockerEngine({ socketPath }).execStream({
    id,
    containerId: container,
    stdin: Buffer.from(stdin),
    onOutput: ({ stream, chunk }) => {
      text[stream] += Buffer.from(chunk).toString();
    },
    terminate: async () => ({ ok: true, value: { terminated: true, method: "exited_naturally" } }),
  });
  assert.deepEqual(end, { ok: true, value: 0 }, text.stderr);
  return text.stdout;
}

/** A project on a real engine, whose sandboxes start with a login in their home. */
async function project(t: TestContext, provider: ProviderKind) {
  const execs: Record<string, unknown>[] = [];
  const { runtime, mounts, dispose } = await docker(
    {
      transport: (request) => {
        if (/^\/containers\/\w+\/exec$/.test(request.path)) {
          assert.ok(isRecord(request.body));
          execs.push(request.body);
        }
        return httpTransport(request);
      },
    },
    provider,
  );
  t.after(dispose);
  async function start(run: {
    readonly profileClass: SandboxProfileClass;
    readonly runId: string;
    readonly assignmentId: string;
    readonly authMode?: SandboxAuthMode;
    readonly scanner?: OutputScanner;
    readonly login?: string;
    /** Written to a file in the workspace. */
    readonly marker?: string;
    readonly env?: Readonly<Record<string, string>>;
  }) {
    const { profileClass, runId, assignmentId, authMode = "native_isolated" } = run;
    const scope: SandboxScope = { kind: "sandbox", projectId: "p", runId, assignmentId };
    const [workspace, home] = mounts(scope, "isolated_clone").map((mount) => mount.source);
    assert.ok(workspace && home);
    if (run.login !== undefined) {
      provision(home);
      const file = join(home, table[profileClass].login);
      mkdirSync(dirname(file), { recursive: true, mode: 0o770 });
      writeFileSync(file, run.login, { mode: 0o660 });
    }
    if (run.marker !== undefined) {
      provision(workspace);
      writeFileSync(join(workspace, "marker"), run.marker, { mode: 0o660 });
    }
    const net = await runtime.createNetwork({
      operationId: `net-${runId}`,
      scope: { kind: "sandbox-network", projectId: "p", runId },
    });
    assert.ok(net.ok, JSON.stringify(net));
    const box = await runtime.createSandbox({
      operationId: `box-${runId}`,
      scope,
      provider,
      profileClass,
      image: `${profileClass}:local`,
      authMode,
      outputScanner: run.scanner ?? exactScanner(synthetic()),
      workspace: "isolated_clone",
      networkId: net.value.id,
      env: run.env ?? {},
    });
    assert.ok(box.ok, JSON.stringify(box));
    const { id } = box.value;
    assert.deepEqual(await runtime.start(id, scope), { ok: true, value: undefined });
    const exec = async (argv: readonly string[], stdin = "") => {
      const handle = await runtime.exec(id, scope, { argv, stdin: Buffer.from(stdin) });
      assert.ok(handle.ok, JSON.stringify(handle));
      return read(handle.value);
    };
    return { id, scope, workspace, home, network: net.value.id, exec };
  }
  return { runtime, start, execs };
}

async function inspected(id: string) {
  const info = await daemon("GET", `/containers/${id}/json`);
  assert.ok(isRecord(info) && isRecord(info.State) && isRecord(info.NetworkSettings));
  return { info, state: info.State, networks: info.NetworkSettings.Networks };
}
function addressIn(networks: unknown) {
  assert.ok(isRecord(networks));
  const [network] = Object.values(networks);
  assert.ok(isRecord(network) && typeof network.IPAddress === "string");
  return network.IPAddress;
}

const label = "factory-sandbox-test";
const suite = randomUUID();
/** A container outside the connector: no sandbox, only a witness of one. */
async function witness(body: Record<string, unknown>) {
  const id = idOf(
    await daemon("POST", "/containers/create", { Image: "sandbox-base:local", Labels: { [label]: suite }, ...body }),
  );
  await daemon("POST", `/containers/${id}/start`);
  return id;
}
async function finished(id: string) {
  const end = await daemon("POST", `/containers/${id}/wait`);
  assert.ok(isRecord(end));
  return end.StatusCode;
}

let observer = "";
let targets: Targets = { hosts: [], tcpPort: 0, udpPort: 0, dnsObserver: "" };
let seen: readonly Record<string, unknown>[] = [];
async function observed() {
  const events: Record<string, unknown>[] = [];
  for (const line of String(await daemon("GET", `/containers/${observer}/logs?stdout=1&stderr=1`)).split("\n")) {
    if (!line.trim()) continue;
    const event: unknown = JSON.parse(line);
    assert.ok(isRecord(event));
    events.push(event);
  }
  return events;
}
/** Waits for as many new events, and checks that the earlier ones are still there. */
async function newEvents(count: number) {
  let events = await observed();
  for (let i = 0; i < 50 && events.length < seen.length + count; i++) {
    await new Promise((done) => setTimeout(done, 200));
    events = await observed();
  }
  assert.deepEqual(events.slice(0, seen.length), seen);
  const added = events.slice(seen.length);
  seen = events;
  return added;
}
/** Nothing reached the observer, which is alive: it still sees one packet of each kind that it sends itself. */
async function assertSilence() {
  const { tcpPort, udpPort, dnsObserver } = targets;
  await inside(
    observer,
    node(
      `const [tcp,...udp]=process.argv.slice(1).map(Number);require("net").connect(tcp,"127.0.0.1").resume();
      for(const port of udp){const s=require("dgram").createSocket("udp4");s.send("alive",port,"127.0.0.1",()=>s.close())}`,
      ...[tcpPort, udpPort, dnsObserver.split(":")[1]].map(String),
    ),
  );
  const added = await newEvents(3);
  assert.deepEqual(added.map((event) => `${event.event} ${event.from}`).sort(), [
    "dns 127.0.0.1",
    "tcp 127.0.0.1",
    "udp 127.0.0.1",
  ]);
}
const probeWith = (to: Targets, env: object) =>
  `const TARGETS=${JSON.stringify(to)};const EXPECTED_ENV=${JSON.stringify(env)};\n${source("probe.mjs")}`;
const canary = synthetic();
const parentConfig = mkdtempSync(join(tmpdir(), "factory-sandbox-parent-"));

before(async () => {
  // The process that uses the connector has logins, a proxy and a Docker client configuration of its own.
  const proxy = `http://agent:${canary}@192.0.2.99:3128`;
  writeFileSync(
    join(parentConfig, "config.json"),
    JSON.stringify({ proxies: { default: { httpProxy: proxy, httpsProxy: proxy, noProxy: canary } } }),
  );
  Object.assign(process.env, {
    DOCKER_CONFIG: parentConfig,
    DOCKER_HOST: "unix:///nonexistent.sock",
    HTTPS_PROXY: proxy,
    https_proxy: proxy,
    ANTHROPIC_API_KEY: canary,
    CLAUDE_CODE_OAUTH_TOKEN: canary,
  });

  observer = await witness({
    User: "0:0",
    Entrypoint: ["node"],
    Cmd: ["--input-type=module", "-e", source("observer.mjs"), "0", "0"],
    Tty: true,
    HostConfig: { NetworkMode: "host" },
  });
  const [ready] = await newEvents(1);
  assert.ok(ready?.event === "ready" && Array.isArray(ready.addresses), "the observer did not start");
  const addresses = ready.addresses.map(String);
  const { tcpPort, udpPort, dnsPort } = ready;
  assert.ok(typeof tcpPort === "number" && typeof udpPort === "number");
  targets = { hosts: addresses, tcpPort, udpPort, dnsObserver: `${addresses[0]}:${dnsPort}` };

  // The same probe on an ordinary network gets through, so what it cannot do in a sandbox is the sandbox's work.
  const control = await witness({
    Entrypoint: ["node", "--input-type=module", "-e", probeWith(targets, {})],
    Tty: true,
  });
  assert.equal(await finished(control), 0);
  const report: ProbeReport = JSON.parse(String(await daemon("GET", `/containers/${control}/logs?stdout=1`)));
  // Other work on this machine may take a network and its host address away. Only a reached address is a target.
  const hosts = addresses.filter((host) => report.egress[`tcp ${host}:${tcpPort}`] === "connected");
  assert.ok(hosts.includes(addresses[0] ?? ""), JSON.stringify(report.egress));
  targets = { ...targets, hosts };
  assert.equal(report.egress["tcp 1.1.1.1:443"], "connected");
  for (const resolver of ["system", "public"] as const) assert.ok(!/^no answer/.test(String(report.dns[resolver])));
  const events = (await newEvents(2 * hosts.length + 1)).map((event) => event.event);
  const count = (kind: string) => events.filter((event) => event === kind).length;
  assert.equal(count("tcp"), hosts.length);
  assert.ok(count("udp") >= hosts.length && count("dns") > 0, JSON.stringify(events));
  await assertSilence();
});

after(() =>
  attempt([() => removeLabelled(`${label}=${suite}`), () => rmSync(parentConfig, { recursive: true, force: true })]),
);

/** What the agent can do to the configuration between two turns: edit it, or point its folder elsewhere. */
const tamper = {
  native_isolated: `for(const f of files)fs.writeFileSync(home+f,"changed by the agent")`,
  token_in_sandbox_exception: `for(const f of files){const [top,...rest]=f.split("/");const decoy="/workspace/decoy-"+top;
    fs.rmSync(home+top,{recursive:true,force:true});fs.symlinkSync(decoy,home+top);
    fs.mkdirSync(decoy+"/"+rest.slice(0,-1).join("/"),{recursive:true});fs.writeFileSync(decoy+"/"+rest.join("/"),"planted")}`,
};

for (const profileClass of profileClasses) {
  for (const authMode of authModes) {
    test(`${profileClass}, ${authMode}: isolated, restored between turns and silent about its login`, async (t) => {
      const { provider, login, launcher } = table[profileClass];
      const config = profile.configRewrite.files[profileClass];
      const { start, execs } = await project(t, provider);
      const value = synthetic();
      const matches: string[] = [];
      const clean: string[] = [];
      const token: Record<string, string> =
        profileClass === "sandbox-claude" && authMode === "token_in_sandbox_exception"
          ? { CLAUDE_CODE_OAUTH_TOKEN: value }
          : {};
      const box = await start({
        profileClass,
        runId: "r",
        assignmentId: "a",
        authMode,
        login: value,
        env: token,
        scanner: exactScanner(value, matches, clean),
      });
      /** One turn that ends at once. A provider's image starts only its launcher, which refuses this option. */
      const turn = async () => {
        const { end, stderr } = await box.exec(launcher === undefined ? ["true"] : [launcher, "--no-such-option"]);
        const exitCode = launcher === undefined ? 0 : 2;
        assert.deepEqual(end, { ok: true, value: { exitCode, oomKilledDuringExec: false } }, stderr);
      };

      // An exec has settings of its own, which could give one process more than its container has.
      await turn();
      const launch = execs.at(-1);
      assert.ok(launch && Array.isArray(launch.Cmd));
      const { User, Privileged, Env, Tty } = launch;
      assert.deepEqual(
        { entrypoint: launch.Cmd[0], User, Privileged, Env, Tty },
        { entrypoint: profile.entrypoint, User: profile.user, Privileged: false, Env: [], Tty: false },
      );

      const subnet = await daemon("GET", `/networks/${box.network}`);
      assert.ok(isRecord(subnet) && isRecord(subnet.IPAM) && Array.isArray(subnet.IPAM.Config));
      const gateways = subnet.IPAM.Config.map((range) => String(range.Subnet))
        .filter((range) => range.includes("."))
        .map((range) => range.replace(/\.\d+\/\d+$/, ".1"));
      const run = {
        image: profileClass,
        targets: { ...targets, hosts: [...new Set([...targets.hosts, ...gateways])] },
        env: {
          ...profile.environment.image["sandbox-base"],
          ...profile.environment.image[profileClass],
          ...profile.environment.runtime,
          ...token,
        },
        mounts: profile.mounts.filter(({ target }) => ["/workspace", "/home/sandbox"].includes(target)),
        // The shared helper lowers the memory limit.
        limits: { ...profile.limits, memoryBytes: bytes("256m") },
      };
      const probe = probeWith(run.targets, run.env);
      const command = ["node", "--input-type=module", "-"];
      let output: string;
      if (launcher === undefined) {
        const probed = await box.exec(command, probe);
        assert.deepEqual(probed.end, { ok: true, value: { exitCode: 0, oomKilledDuringExec: false } }, probed.stderr);
        output = probed.stdout;
      } else output = await inside(box.id, command, probe, launch);
      const report: ProbeReport = JSON.parse(output);
      // The image tests hold the images to these rules. The connector's sandboxes must meet the same ones.
      checkReport(report, run);
      await assertSilence();

      // The rules above accept a missing mask, since some kernels lack a path. This one has these.
      const { masked, readOnly } = runtimeMasks(profileClass);
      const present: unknown = JSON.parse(
        await inside(
          box.id,
          node(
            `const fs=require("fs");console.log(JSON.stringify(JSON.parse(process.argv[1]).filter((path)=>{
              try{fs.lstatSync(path);return true}catch(e){if(e.code==="ENOENT")return false;throw e}})))`,
            JSON.stringify([...masked, ...readOnly]),
          ),
        ),
      );
      assert.ok(Array.isArray(present) && present.includes("/sys/firmware"));
      const points = report.mounts.map((mount) => mount.mountPoint);
      assert.deepEqual(
        present.filter((path) => !points.includes(path)),
        [],
        "a mask is missing",
      );

      await t.test("AppArmor confines it", { skip: noAppArmor }, async () => {
        // The daemon's record and the kernel's label could differ, and only the second one protects.
        const name = profileClass === "sandbox-agy" ? "sandbox-agy" : "docker-default";
        const { info } = await inspected(box.id);
        assert.deepEqual([info.AppArmorProfile, report.appArmor], [name, `${name} (enforce)`]);
      });

      // An agent that could keep a change to its configuration would lift its CLI's limits for the next turn.
      const top = (file: string) => lstatSync(join(box.home, file.split("/")[0] ?? ""));
      const contents = () => config.map((file) => readFileSync(join(box.home, file), "utf8"));
      const before = contents();
      // Codex's configuration is to be written per launch, so it is only compared with what the last turn had.
      if (profileClass === "sandbox-codex") assert.ok(before.every((text) => text.trim() !== ""));
      else
        assert.deepEqual(
          before,
          config.map((file) => readFileSync(join(imagesDir, profileClass, "harness", file), "utf8")),
        );
      await inside(
        box.id,
        node(
          `const fs=require("fs"),home="/home/sandbox/",files=JSON.parse(process.argv[1]);${tamper[authMode]}`,
          JSON.stringify(config),
        ),
      );
      if (authMode === "native_isolated") assert.ok(contents().every((text) => text === "changed by the agent"));
      else assert.ok(config.every((file) => top(file).isSymbolicLink()));
      await turn();
      assert.ok(
        config.every((file) => top(file).isDirectory()),
        "a planted link survived",
      );
      assert.deepEqual(contents(), before);
      if (authMode === "token_in_sandbox_exception")
        for (const file of config)
          assert.equal(readFileSync(join(box.workspace, `decoy-${file}`), "utf8"), "planted", "a link was followed");

      // The agent can read its own login. No form of it may leave in the output, and the run must end.
      const file = `/home/sandbox/${login}`;
      const leaks = {
        "sandbox-base native_isolated": [
          node(
            `const v=process.argv[1],out=process.stdout;out.write(v.slice(0,20),()=>setTimeout(()=>out.write(v.slice(20)),300))`,
            value,
          ),
          "stdout raw",
        ],
        "sandbox-base token_in_sandbox_exception": [["base64", "-w0", file], "stdout base64"],
        "sandbox-agy native_isolated": [["cat", file], "stdout raw"],
        "sandbox-agy token_in_sandbox_exception": [["sh", "-c", `cat ${file} >&2`], "stderr raw"],
      } as const;
      const [argv, match] =
        launcher === undefined
          ? leaks[`${profileClass === "sandbox-agy" ? profileClass : "sandbox-base"} ${authMode}`]
          : [[launcher, `--${value}`], "stderr raw"];
      const leaked = await box.exec(argv);
      assert.equal(leaked.end.ok ? "not blocked" : leaked.end.error.kind, "output_secret_blocked");
      assert.deepEqual([leaked.stdout, leaked.stderr, matches], ["", "", [match]]);
      assert.equal((await inspected(box.id)).state.Running, false);
      // The first half passed the scanner alone, so the match needed what was kept from the chunk before.
      if (profileClass === "sandbox-base" && authMode === "native_isolated")
        assert.ok(clean.includes(value.slice(0, 20)), "the output arrived in one piece");
    });
  }

  // Why: agy's exceptions weaken the sandbox. A name can point at any image, so the image itself decides.
  const allowed = profileClass === "sandbox-agy";
  test(`${profileClass} under a name trusted for agy is ${allowed ? "accepted" : "refused"}`, async (t) => {
    const repo = `factory-sandbox-test-${randomUUID()}`;
    const image = `${repo}:local`;
    const named = (name: SandboxProfileClass) => ({ tag: `${name}:local` });
    const { runtime, dispose } = await docker({
      imagePolicy: {
        mode: "local_dev",
        localTrustedImages: {
          "sandbox-base": named("sandbox-base"),
          "sandbox-agy": { tag: image },
          "sandbox-claude": named("sandbox-claude"),
          "sandbox-codex": named("sandbox-codex"),
        },
      },
    });
    // Removing this name leaves the image, which has its own.
    t.after(() => attempt([dispose, () => daemon("DELETE", `/images/${image}`)]));
    await daemon("POST", `/images/${profileClass}:local/tag?repo=${repo}&tag=local`);
    const net = await runtime.createNetwork({
      operationId: "net",
      scope: { kind: "sandbox-network", projectId: "p", runId: "r" },
    });
    assert.ok(net.ok);
    const box = await runtime.createSandbox({
      operationId: "box",
      scope: { kind: "sandbox", projectId: "p", runId: "r", assignmentId: "a" },
      provider: "agy",
      profileClass: "sandbox-agy",
      image,
      authMode: "native_isolated",
      workspace: "none",
      networkId: net.value.id,
      env: {},
    });
    if (allowed) return assert.ok(box.ok, JSON.stringify(box));
    assert.ok(!box.ok && box.error.kind === "policy_violation", JSON.stringify(box));
    assert.equal(box.error.rule, "image_trust");
  });
}

// Why: agy's sandbox depends on its AppArmor profile, and the connector must see for itself that it is loaded.
test("the host enforces AppArmor and shows its policy", { skip: noAppArmor }, async (t) => {
  const { runtime, dispose } = await docker();
  t.after(dispose);
  const health = await runtime.health();
  assert.ok(health.status === "ok", JSON.stringify(health));
  const { appArmor: enforced, appArmorSource, appArmorProfilesLoaded } = health.security;
  assert.deepEqual([enforced, appArmorSource], [true, "policy_folder"]);
  assert.ok(appArmorProfilesLoaded.includes("sandbox-agy"));
});

// Why: Docker's resolver in the sandbox can pass a query on to the host's, which would carry data out in names.
test("a sandbox's resolver forwards no query", async (t) => {
  const ordinary = idOf(
    await daemon("POST", "/networks/create", { Name: `${label}-${randomUUID()}`, Labels: { [label]: suite } }),
  );
  const network = await daemon("GET", `/networks/${ordinary}`);
  assert.ok(isRecord(network) && isRecord(network.IPAM) && Array.isArray(network.IPAM.Config));
  const upstream = String(network.IPAM.Config[0]?.Gateway);
  // Stands in for the host's resolver: it logs each name and answers it. It listens on a host address that only
  // this test has, so the port is free.
  const resolver = await witness({
    User: "0:0",
    Entrypoint: node(
      `const s=require("dgram").createSocket("udp4");s.bind(53,process.argv[1],()=>console.log("ready"));
      s.on("message",(q,from)=>{let at=12;const name=[];while(q[at]){name.push(q.toString("latin1",at+1,at+1+q[at]));at+=q[at]+1}
        console.log(name.join("."));const r=Buffer.concat([q.subarray(0,at+5),Buffer.from("c00c000100010000003c0004c0000207","hex")]);
        r[2]|=128;r[3]=128;r.writeUInt16BE(1,6);r.writeUInt32BE(0,8);s.send(r,from.port,from.address)})`,
      upstream,
    ),
    Tty: true,
    HostConfig: { NetworkMode: "host" },
  });
  const queries = async () => String(await daemon("GET", `/containers/${resolver}/logs?stdout=1`)).split(/\r?\n/);
  for (let i = 0; i < 50 && !(await queries()).includes("ready"); i++)
    await new Promise((done) => setTimeout(done, 200));
  /** Asks Docker's resolver for a name, and says what came back. */
  const ask = (name: string) =>
    node(
      `const r=new(require("dns").promises.Resolver)({timeout:3000,tries:1});r.setServers(["127.0.0.11"]);
      r.resolve4(process.argv[1]).then((a)=>console.log(a[0]),(e)=>console.log(e.code))`,
      name,
    );
  const name = () => `q${randomUUID()}.example.com`;
  /** The same question from an ordinary network does reach the resolver, which logs it. */
  const forwards = async () => {
    const asked = name();
    const control = await witness({
      Entrypoint: ask(asked),
      Tty: true,
      HostConfig: { NetworkMode: ordinary, Dns: [upstream] },
    });
    assert.equal(await finished(control), 0);
    assert.equal(String(await daemon("GET", `/containers/${control}/logs?stdout=1`)).trim(), "192.0.2.7");
    assert.ok((await queries()).includes(asked));
  };
  await forwards();

  // The connector asks for no resolver, so the daemon would take the host's. This gives the daemon ours instead
  // and keeps that from the connector, as a setting of the host would be.
  const { runtime, dispose } = await docker({
    transport: async (request) => {
      if (request.method === "POST" && request.path.startsWith("/containers/create")) {
        const { body } = request;
        assert.ok(isRecord(body) && isRecord(body.HostConfig));
        return httpTransport({ ...request, body: { ...body, HostConfig: { ...body.HostConfig, Dns: [upstream] } } });
      }
      const reply = await httpTransport(request);
      return request.method === "GET" && /^\/containers\/\w+\/json$/.test(request.path) && reply.statusCode === 200
        ? withHostConfig(reply, { Dns: [] })
        : reply;
    },
  });
  t.after(dispose);

  const scope = { kind: "sandbox", projectId: "p", runId: "r", assignmentId: "a" } as const;
  const net = await runtime.createNetwork({
    operationId: "net",
    scope: { kind: "sandbox-network", projectId: "p", runId: "r" },
  });
  assert.ok(net.ok);
  const box = await runtime.createSandbox({
    operationId: "box",
    scope,
    provider: "agy",
    profileClass: "sandbox-base",
    image: "sandbox-base:local",
    authMode: "native_isolated",
    workspace: "none",
    networkId: net.value.id,
    env: {},
  });
  assert.ok(box.ok, JSON.stringify(box));
  assert.deepEqual(await runtime.start(box.value.id, scope), { ok: true, value: undefined });
  const { info } = await inspected(box.value.id);
  assert.ok(isRecord(info.HostConfig));
  assert.deepEqual(info.HostConfig.Dns, [upstream]);

  const kept = name();
  assert.match(await inside(box.value.id, ask(kept)), /^E[A-Z]+\n$/);
  // The resolver still logs, and by now a query that was slow to arrive would be there too.
  await forwards();
  const log = await queries();
  assert.ok(!log.includes(kept), log.join(" "));
});

// Why: a login belongs to one assignment. Another run must not find it, even in the same project at the same
// time, while the run that continues the assignment must, or it would need a second login.
for (const profileClass of ["sandbox-agy", "sandbox-codex"] as const) {
  test(`${profileClass}: a login stays with its assignment while two runs share a project`, async (t) => {
    const { provider, login } = table[profileClass];
    const { runtime, start } = await project(t, provider);
    const values = [synthetic(), synthetic()] as const;
    const markers = [synthetic(), synthetic(), synthetic()] as const;
    const lead = await start({
      profileClass,
      runId: "lead",
      assignmentId: "lead",
      login: values[0],
      marker: markers[0],
    });
    const other = await start({
      profileClass,
      runId: "check",
      assignmentId: "check",
      login: values[1],
      marker: markers[1],
    });
    // Looks for every login and workspace marker at once wherever a run can leave data: the rest is the image's read-only disk. The
    // values arrive on standard input, so the search does not find itself. Any error ends it.
    const search = async (id: string): Promise<unknown> =>
      JSON.parse(
        await inside(
          id,
          node(`const fs=require("fs"),{join}=require("path"),values=JSON.parse(fs.readFileSync(0)),found=values.map(()=>[]);
            const look=(p)=>{const data=fs.readFileSync(p);values.forEach((v,i)=>data.includes(v)&&found[i].push(p))};
            const walk=(d)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);
              if(e.isDirectory())walk(p);else if(e.isFile())look(p)}};
            ["/home/sandbox","/workspace","/tmp","/dev/shm"].forEach(walk);
            for(const pid of fs.readdirSync("/proc").filter((n)=>/^\\d+$/.test(n)))["environ","cmdline"].forEach((n)=>look(join("/proc",pid,n)));
            console.log(JSON.stringify(found))`),
          JSON.stringify([...values, ...markers]),
        ),
      );
    const own = [`/home/sandbox/${login}`];
    const marked = ["/workspace/marker"];
    assert.deepEqual(await search(lead.id), [own, [], marked, [], []]);
    assert.deepEqual(await search(other.id), [[], own, [], marked, []]);

    // Each run serves its login on its own network, which the other one must not reach.
    const serve = async (id: string) => {
      const serving = idOf(
        await daemon("POST", `/containers/${id}/exec`, {
          Cmd: node(
            `require("node:http").createServer((_,r)=>r.end(require("fs").readFileSync(process.argv[1]))).listen(8099)`,
            `/home/sandbox/${login}`,
          ),
        }),
      );
      await daemon("POST", `/exec/${serving}/start`, { Detach: true });
      return `http://${addressIn((await inspected(id)).networks)}:8099`;
    };
    const urls = [await serve(lead.id), await serve(other.id)] as const;
    // Only a server that has not started yet is worth another try.
    const fetched = (id: string, url: string) =>
      inside(
        id,
        node(
          `(async()=>{for(let i=0;;i++){try{return console.log(await(await fetch(process.argv[1],{signal:AbortSignal.timeout(3000)})).text())}
            catch(e){const why=e.cause?.code??e.name;if(why!=="ECONNREFUSED"||i>50)return console.log(why);await new Promise(r=>setTimeout(r,200))}}})()`,
          url,
        ),
      );
    assert.equal(await fetched(lead.id, urls[0]), `${values[0]}\n`);
    assert.equal(await fetched(other.id, urls[1]), `${values[1]}\n`);
    const unreachable = /^(ENETUNREACH|EHOSTUNREACH|TimeoutError)\n$/;
    assert.match(await fetched(other.id, urls[0]), unreachable);
    assert.match(await fetched(lead.id, urls[1]), unreachable);
    assert.equal(await fetched(lead.id, urls[0]), `${values[0]}\n`);
    assert.equal(await fetched(other.id, urls[1]), `${values[1]}\n`);

    assert.ok((await runtime.stop(lead.id, lead.scope)).ok);
    const successor = await start({ profileClass, runId: "successor", assignmentId: "lead", marker: markers[2] });
    assert.deepEqual(await search(successor.id), [own, [], [], [], marked]);
  });
}

// Why: on Linux the sandbox user and the runner are different users of one file system. Both need the home,
// and no third one may read a login in it, not even a member of the runner's group.
test("only the runner and the sandbox can use a home", {
  skip: linux ? false : "needs Linux file permissions between host and container",
}, async (t) => {
  const { start } = await project(t, "agy");
  const value = synthetic();
  const box = await start({ profileClass: "sandbox-base", runId: "r", assignmentId: "a", login: value });
  const agent = async (script: string) => {
    const { end, stderr } = await box.exec(["sh", "-c", script]);
    assert.deepEqual(end, { ok: true, value: { exitCode: 0, oomKilledDuringExec: false } }, stderr);
  };
  await agent('mkdir "$HOME/made" && cp "$HOME/login" "$HOME/made/copy"');

  const reads = async (user: string) => {
    const files = ["/h/login", "/h/made/copy", "/h"];
    const script = `const fs=require("fs");process.exit(JSON.parse(process.argv[1]).filter((f)=>{
        try{fs.statSync(f).isDirectory()?fs.readdirSync(f):fs.readFileSync(f);return true}
        catch(e){if(e.code==="EACCES")return false;throw e}}).length)`;
    return finished(
      await witness({
        User: user,
        Entrypoint: node(script, JSON.stringify(files)),
        HostConfig: { Mounts: [{ Type: "bind", Source: box.home, Target: "/h", ReadOnly: true }] },
      }),
    );
  };
  assert.equal(await reads("10001:10001"), 3);
  assert.equal(await reads(`65534:${process.getgid?.()}`), 0);

  assert.equal(readFileSync(join(box.home, "made/copy"), "utf8"), value);
  rmSync(join(box.home, "made"), { recursive: true });
  assert.ok(!existsSync(join(box.home, "made")));

  // A folder the agent makes private also shuts out the runner. Whoever removes a home must empty it as the
  // sandbox user first.
  await agent('mkdir -m 700 "$HOME/private" && cp "$HOME/login" "$HOME/private/copy"');
  assert.throws(() => rmSync(join(box.home, "private"), { recursive: true }), { code: "EACCES" });
  await agent('rm -r "$HOME/private"');
  assert.ok(!existsSync(join(box.home, "private")));
});
