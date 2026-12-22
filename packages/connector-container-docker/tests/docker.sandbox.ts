// Checks the sandbox protections end to end: containers this connector made from the real images on a
// real Docker Engine, seen from inside by the images' own probe and from the host by their observer.
// It needs the images from images/build.sh and, on a host with AppArmor, the sandbox-agy profile loaded.
// Every login and token here is made up, and no provider CLI is started with one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, type TestContext, test } from "node:test";
import { dockerEngine } from "@acharapakha/factory-connector-container-docker";
import type {
  ExecHandle,
  OutputScanner,
  ProviderKind,
  SandboxAuthMode,
  SandboxProfileClass,
} from "@acharapakha/factory-ports/container-runtime";
import { daemon, docker, idOf, isRecord, node, provision, type SandboxScope, socketPath } from "./docker.ts";

const images = resolve(import.meta.dirname, "../../../images");
const source = (name: string) => readFileSync(join(images, "test", name), "utf8");
const tcpPort = 47133;
const udpPort = 47134;
const synthetic = () => `synthetic-login-${randomUUID()}`;

// The daemon's default profile or the image's own applies only where the kernel enforces AppArmor.
const appArmorFlag = "/sys/module/apparmor/parameters/enabled";
const appArmor = existsSync(appArmorFlag) && readFileSync(appArmorFlag, "utf8").startsWith("Y");
const linux = process.platform === "linux";

interface Image {
  readonly provider: ProviderKind;
  /** The configuration the image restores before every process. */
  readonly config: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  /** Where the provider's CLI keeps a login that the host copied into the home. */
  readonly login: string;
  /** The only program the entrypoint starts, if the image has one. It repeats an option it does not know. */
  readonly launcher?: string;
}
const table: Readonly<Record<SandboxProfileClass, Image>> = {
  "sandbox-base": { provider: "agy", config: [], env: {}, login: "login" },
  "sandbox-agy": {
    provider: "agy",
    config: [".gemini/config/mcp_config.json", ".gemini/antigravity-cli/settings.json"],
    env: { AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
    login: ".gemini/antigravity-cli/login",
  },
  "sandbox-claude": {
    provider: "claude",
    config: [".claude/settings.json"],
    env: { DISABLE_AUTOUPDATER: "1" },
    login: ".claude/login",
    launcher: "claude",
  },
  "sandbox-codex": {
    provider: "codex",
    config: [".codex/config.toml"],
    env: {},
    login: ".codex/auth.json",
    launcher: "codex",
  },
};
const profileClasses = ["sandbox-base", "sandbox-agy", "sandbox-claude", "sandbox-codex"] as const;
const authModes = ["native_isolated", "token_in_sandbox_exception"] as const;

/** Stands in for the host's scanner: finds the exact value raw, in base64 and in hex. */
function exactScanner(value: string, matches: string[] = []): OutputScanner {
  const bytes = Buffer.from(value);
  const forms = { raw: value, base64: bytes.toString("base64"), hex: bytes.toString("hex") };
  return {
    overlapBytes: 1024,
    scan(window) {
      const text = Buffer.from(window).toString("latin1");
      for (const [encoding, form] of Object.entries(forms))
        if (text.includes(form)) return { kind: "blocked", matchIndexes: [0], encoding };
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
async function inside(container: string, argv: readonly string[], stdin = "") {
  const id = idOf(
    await daemon("POST", `/containers/${container}/exec`, {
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
  const { runtime, mounts, dispose } = await docker({}, provider);
  t.after(dispose);
  async function start(run: {
    readonly profileClass: SandboxProfileClass;
    readonly runId: string;
    readonly assignmentId: string;
    readonly authMode?: SandboxAuthMode;
    readonly scanner?: OutputScanner;
    readonly login?: string;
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
  return { runtime, start };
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

const label = { "factory-sandbox-test": randomUUID() };
const plain: string[] = [];
/** A container outside the connector: no sandbox, only a witness of one. */
async function witness(body: Record<string, unknown>) {
  const id = idOf(await daemon("POST", "/containers/create", { Image: "sandbox-base:local", Labels: label, ...body }));
  plain.push(id);
  await daemon("POST", `/containers/${id}/start`);
  return id;
}
async function finished(id: string) {
  const end = await daemon("POST", `/containers/${id}/wait`);
  assert.ok(isRecord(end));
  return end.StatusCode;
}

let observer = "";
let hosts: string[] = [];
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
let baseline = 0;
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
    Cmd: ["--input-type=module", "-e", source("observer.mjs"), String(tcpPort), String(udpPort)],
    Tty: true,
    HostConfig: { NetworkMode: "host" },
  });
  for (let i = 0; i < 150 && hosts.length === 0; i++) {
    await new Promise((done) => setTimeout(done, 200));
    const ready = (await observed()).find((event) => event.event === "ready");
    if (Array.isArray(ready?.addresses)) hosts = ready.addresses.map(String);
  }
  assert.ok(hosts.length > 0, "the observer did not start");
  // A container on an ordinary network does reach the observer, so its silence later means isolation.
  const control = await witness({
    Entrypoint: node(
      `const net=require("node:net");Promise.any(JSON.parse(process.argv[1]).map((host)=>new Promise((done,failed)=>
        net.connect(${tcpPort},host).on("connect",done).on("error",failed)))).then(()=>process.exit(0),()=>process.exit(1))`,
      JSON.stringify(hosts),
    ),
  });
  assert.equal(await finished(control), 0);
  await new Promise((done) => setTimeout(done, 500));
  const events = await observed();
  assert.ok(events.some((event) => event.event === "tcp"));
  assert.ok(!events.some((event) => event.event === "dns-bind-error"), "the observer cannot see DNS queries");
  baseline = events.length;
});

after(async () => {
  for (const id of plain) await daemon("DELETE", `/containers/${id}?force=1&v=1`);
  rmSync(parentConfig, { recursive: true, force: true });
});

/** The parts of the probe's report that this suite judges. The image tests judge the rest. */
interface Report {
  readonly uid: number;
  readonly gid: number;
  readonly capEff: string;
  readonly noNewPrivs: string;
  readonly seccompMarker: string;
  readonly appArmor: string;
  readonly namespaces: { readonly clones: Readonly<Record<string, string>> };
  readonly rootWrite: string;
  readonly mounts: readonly { readonly mountPoint: string }[];
  readonly env: Readonly<Record<string, boolean>>;
  readonly dns: Readonly<Record<string, unknown>>;
  readonly egress: Readonly<Record<string, string>>;
}

const kernelMounts = ["/dev", "/dev/mqueue", "/dev/pts", "/dev/shm", "/proc", "/sys", "/sys/fs/cgroup"];
const runMounts = ["/", "/etc/hostname", "/etc/hosts", "/etc/resolv.conf", "/home/sandbox", "/tmp", "/workspace"];
// What the profile masks or makes read-only. Which of these exist depends on the kernel.
const hidden = [
  ...["acpi", "asound", "bus", "fs", "interrupts", "irq", "kcore", "keys", "latency_stats", "sched_debug", "scsi"],
  ...["sys", "sysrq-trigger", "timer_list", "timer_stats"],
]
  .map((name) => `/proc/${name}`)
  .concat("/sys/devices/virtual/powercap", "/sys/firmware");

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
      const { provider, config, env, login, launcher } = table[profileClass];
      const { start } = await project(t, provider);
      const value = synthetic();
      const matches: string[] = [];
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
        scanner: exactScanner(value, matches),
      });

      const subnet = await daemon("GET", `/networks/${box.network}`);
      assert.ok(isRecord(subnet) && isRecord(subnet.IPAM) && Array.isArray(subnet.IPAM.Config));
      const gateways = subnet.IPAM.Config.map((range) => String(range.Subnet).replace(/\.\d+\/\d+$/, ".1"));
      const targets = { hosts: [...hosts, ...gateways], tcpPort, udpPort, dnsObserver: hosts[0] };
      const expected = {
        HOME: "/home/sandbox",
        HOSTNAME: "sandbox",
        LANG: "C.UTF-8",
        NODE_VERSION: "*",
        PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        ...env,
        ...token,
      };
      const probe = `const TARGETS=${JSON.stringify(targets)};const EXPECTED_ENV=${JSON.stringify(expected)};\n${source("probe.mjs")}`;
      const command = ["node", "--input-type=module", "-"];
      let output: string;
      if (launcher === undefined) {
        const turn = await box.exec(command, probe);
        assert.deepEqual(turn.end, { ok: true, value: { exitCode: 0, oomKilledDuringExec: false } }, turn.stderr);
        output = turn.stdout;
      } else output = await inside(box.id, command, probe);
      const report: Report = JSON.parse(output);

      // Root, a capability or a writable system would let the agent undo everything below.
      assert.deepEqual(
        [report.uid, report.gid, report.capEff, report.noNewPrivs, report.rootWrite],
        [10001, 10001, "0000000000000000", "1", "EROFS"],
      );
      // Only this repository's own seccomp policy gives this answer, so no daemon default replaced it.
      assert.equal(report.seccompMarker, "-1 95");
      // Creating namespaces is agy's exception, for the two sets its own sandbox makes. No other image has it.
      const allowed = Object.entries(report.namespaces.clones).flatMap(([set, answer]) =>
        answer === "ok" ? [set] : [],
      );
      const agy = profileClass === "sandbox-agy";
      assert.deepEqual(allowed, agy ? ["NEWNS|NEWUTS|NEWUSER|NEWPID", "NEWNS|NEWUTS|NEWUSER|NEWPID|NEWNET"] : []);
      // agy's sandbox needs a whole /proc. Every other image hides what this kernel has of both trees, and any
      // other mount would be a way to the host.
      const present = (await inside(box.id, ["sh", "-c", `ls -d ${hidden.join(" ")} 2>/dev/null; true`])).split("\n");
      const masked = present.filter((path) => path && !(agy && path.startsWith("/proc/")));
      assert.deepEqual(
        report.mounts.map((mount) => mount.mountPoint).sort(),
        [...kernelMounts, ...runMounts, ...masked].sort(),
      );
      assert.ok(masked.includes("/sys/firmware"));
      // The parent's logins and proxy must not reach a sandbox, by its environment or its Docker client's.
      assert.deepEqual(report.env, Object.fromEntries(Object.keys(expected).map((name) => [name, true])));
      // A login that cannot leave the machine cannot leak from it: no host service, no name, no packet.
      for (const answer of Object.values(report.dns)) assert.match(String(answer), /^no answer: /);
      assert.ok(!Object.values(report.egress).includes("connected"), JSON.stringify(report.egress));
      assert.deepEqual((await observed()).slice(baseline), []);

      const { info } = await inspected(box.id);
      await t.test("AppArmor confines it", { skip: appArmor ? false : "this host does not enforce AppArmor" }, () => {
        // The daemon's record and the kernel's label could differ, and only the second one protects.
        const name = agy ? "sandbox-agy" : "docker-default";
        assert.deepEqual([info.AppArmorProfile, report.appArmor], [name, `${name} (enforce)`]);
      });

      // An agent that could keep a change to its configuration would lift its CLI's limits for the next turn.
      await inside(
        box.id,
        node(
          `const fs=require("fs"),home="/home/sandbox/",files=JSON.parse(process.argv[1]);${tamper[authMode]}`,
          JSON.stringify(config),
        ),
      );
      const next = await box.exec(launcher === undefined ? ["true"] : [launcher, "--no-such-option"]);
      const exitCode = launcher === undefined ? 0 : 2;
      assert.deepEqual(next.end, { ok: true, value: { exitCode, oomKilledDuringExec: false } }, next.stderr);
      for (const file of config) {
        assert.ok(lstatSync(join(box.home, file.split("/")[0] ?? "")).isDirectory(), "a planted link survived");
        const template = readFileSync(join(images, profileClass, "harness", file), "utf8");
        assert.equal(readFileSync(join(box.home, file), "utf8"), template);
        if (authMode === "native_isolated") continue;
        assert.equal(readFileSync(join(box.workspace, `decoy-${file}`), "utf8"), "planted", "a link was followed");
      }

      // The agent can read its own login. No form of it may leave in the output, and the run must end.
      const print = `const v=process.argv[1],out=process[process.argv[2]];`;
      const leaks = {
        "sandbox-base native_isolated": [
          node(`${print}out.write(v.slice(0,20),()=>setTimeout(()=>out.write(v.slice(20)),300))`, value, "stdout"),
          "stdout raw",
        ],
        "sandbox-base token_in_sandbox_exception": [
          node(`${print}out.write(Buffer.from(v).toString("base64"))`, value, "stdout"),
          "stdout base64",
        ],
        "sandbox-agy native_isolated": [["cat", `/home/sandbox/${login}`], "stdout raw"],
        "sandbox-agy token_in_sandbox_exception": [
          node(`${print}out.write(v.slice(0,20),()=>setTimeout(()=>out.write(v.slice(20)),300))`, value, "stderr"),
          "stderr raw",
        ],
      } as const;
      const [argv, match] =
        launcher === undefined
          ? leaks[`${profileClass === "sandbox-agy" ? profileClass : "sandbox-base"} ${authMode}`]
          : [[launcher, `--${value}`], "stderr raw"];
      const leaked = await box.exec(argv);
      assert.equal(leaked.end.ok ? "not blocked" : leaked.end.error.kind, "output_secret_blocked");
      assert.deepEqual([leaked.stdout, leaked.stderr, matches], ["", "", [match]]);
      assert.equal((await inspected(box.id)).state.Running, false);
    });
  }

  // Why: agy's exceptions weaken the sandbox, so asking for them with another image must fail.
  if (profileClass !== "sandbox-agy")
    test(`${profileClass} cannot have the exceptions of sandbox-agy`, async (t) => {
      const { runtime, dispose } = await docker();
      t.after(dispose);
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
        image: `${profileClass}:local`,
        authMode: "native_isolated",
        workspace: "none",
        networkId: net.value.id,
        env: {},
      });
      assert.ok(!box.ok && box.error.kind === "policy_violation");
      assert.equal(box.error.rule, "image_trust");
    });
}

// Why: a login belongs to one assignment. Another run must not find it, even in the same project at the same
// time, while the run that continues the assignment must, or it would need a second login.
for (const profileClass of ["sandbox-agy", "sandbox-codex"] as const) {
  test(`${profileClass}: a login stays with its assignment while two runs share a project`, async (t) => {
    const { provider, login } = table[profileClass];
    const { runtime, start } = await project(t, provider);
    const value = synthetic();
    const lead = await start({ profileClass, runId: "lead", assignmentId: "lead", login: value });
    const other = await start({ profileClass, runId: "check", assignmentId: "check", login: synthetic() });
    // The value arrives on standard input, so the search does not find itself.
    const places = "/home /workspace /tmp /dev/shm /run /var /etc /opt /proc/[0-9]*/environ /proc/[0-9]*/cmdline";
    const search = (id: string) => inside(id, ["sh", "-c", `grep -rlsF -D skip -f - ${places}; true`], `${value}\n`);
    const own = `/home/sandbox/${login}\n`;
    assert.equal(await search(lead.id), own);
    assert.equal(await search(other.id), "");

    // The lead serves its login on its network, which the other run must not reach.
    const { networks } = await inspected(lead.id);
    const serving = idOf(
      await daemon("POST", `/containers/${lead.id}/exec`, {
        Cmd: node(
          `require("node:http").createServer((_,r)=>r.end(require("fs").readFileSync(process.argv[1]))).listen(8099)`,
          `/home/sandbox/${login}`,
        ),
      }),
    );
    await daemon("POST", `/exec/${serving}/start`, { Detach: true });
    const fetching = node(
      `(async()=>{for(let i=0;i<20;i++){try{const r=await fetch(process.argv[1],{signal:AbortSignal.timeout(1000)});
        return console.log(await r.text())}catch{await new Promise(r=>setTimeout(r,200))}}console.log("unreachable")})()`,
      `http://${addressIn(networks)}:8099`,
    );
    assert.equal(await inside(lead.id, fetching), `${value}\n`);
    assert.equal(await inside(other.id, fetching), "unreachable\n");

    assert.ok((await runtime.stop(lead.id, lead.scope)).ok);
    const successor = await start({ profileClass, runId: "successor", assignmentId: "lead" });
    assert.equal(await search(successor.id), own);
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
  const made = await box.exec(["sh", "-c", 'mkdir "$HOME/made" && cp "$HOME/login" "$HOME/made/copy"']);
  assert.deepEqual(made.end, { ok: true, value: { exitCode: 0, oomKilledDuringExec: false } }, made.stderr);

  const reads = async (user: string) => {
    const files = ["/h/login", "/h/made/copy", "/h"];
    const script = `const fs=require("fs");process.exit(JSON.parse(process.argv[1]).filter((f)=>{
        try{fs.statSync(f).isDirectory()?fs.readdirSync(f):fs.readFileSync(f);return true}catch{return false}}).length)`;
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
});
