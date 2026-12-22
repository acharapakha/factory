// Probes what a Docker Engine does with the options a locked-down sandbox needs, and prints each
// request and the response fields that matter. Creates only objects labelled probe.engine-api=1
// and removes them at the end. Usage: node probe.ts <socket> <image> [network]
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine, type ExecOutcome, type Json, type Reply } from "./client.ts";

const [socketPath, image = "", only] = process.argv.slice(2);
if (socketPath === undefined) throw new Error("usage: node probe.ts <socket> <image> [network]");
const engine = new Engine(socketPath);
const LABEL = { "probe.engine-api": "1" };
const FILTER = encodeURIComponent(JSON.stringify({ label: ["probe.engine-api=1"] }));
const here = import.meta.dirname;
const read = (path: string): string => readFileSync(join(here, path), "utf8");
const baseSeccomp = JSON.parse(read("../../images/sandbox-base/seccomp.json")) as { syscalls: Json[] };
const extraRules = JSON.parse(read("fixtures/seccomp-allow.json")) as Json[];
const SECCOMP = JSON.stringify(baseSeccomp);
const SECCOMP_EXTRA = JSON.stringify({ ...baseSeccomp, syscalls: [...baseSeccomp.syscalls, ...extraRules] });
const ENTRY = "/usr/local/bin/sandbox-entry";
const KEEPER = [
  "node",
  "-e",
  "process.on('SIGTERM',()=>process.exit(0));process.on('SIGINT',()=>process.exit(0));setInterval(()=>{},2147483647);",
];
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const show = (name: string, value: unknown): void => console.log(`${name}: ${JSON.stringify(value)}`);
const section = (name: string): void => console.log(`\n=== ${name}`);
const get = (value: Json | undefined, ...path: readonly string[]): Json | undefined =>
  path.reduce<Json | undefined>(
    (at, key) => (at !== null && typeof at === "object" ? (at as Record<string, Json | undefined>)[key] : undefined),
    value,
  );
const text = (value: Json | undefined): string => (typeof value === "string" ? value : "");
const brief = (reply: Reply) => ({ status: reply.status, body: reply.body });

let serial = 0;
const nextName = (kind: string): string => `probe-engine-api-${kind}-${process.pid}-${++serial}`;

const strictHost = (over: Record<string, Json> = {}): Json => ({
  ReadonlyRootfs: true,
  CapDrop: ["ALL"],
  SecurityOpt: ["no-new-privileges:true", `seccomp=${SECCOMP}`],
  Tmpfs: { "/tmp": "rw,nosuid,nodev,size=64m", "/home/sandbox": "rw,nosuid,nodev,size=16m,uid=10001,gid=10001" },
  PidsLimit: 256,
  Memory: 536870912,
  NanoCpus: 1000000000,
  ShmSize: 67108864,
  LogConfig: { Type: "none" },
  NetworkMode: "none",
  ...over,
});
const create = (host: Json, over: Record<string, Json> = {}): Promise<Reply> =>
  engine.call("POST", `/containers/create?name=${nextName("c")}`, {
    Image: image,
    User: "10001:10001",
    Hostname: "sandbox",
    Labels: LABEL,
    Entrypoint: [ENTRY],
    Cmd: KEEPER,
    HostConfig: host,
    ...over,
  });
const inspect = async (id: string): Promise<Json> => (await engine.call("GET", `/containers/${id}/json`)).body;
const remove = (id: string): Promise<Reply> => engine.call("DELETE", `/containers/${id}?force=true&v=true`);
const idOf = (reply: Reply): string => text(get(reply.body, "Id"));

const exec = async (
  id: string,
  cmd: readonly string[],
  opts: { readonly upgrade?: boolean; readonly stdin?: Buffer; readonly timeoutMs?: number; readonly closeAfterMs?: number } = {},
): Promise<ExecOutcome & { readonly execId: string }> => {
  const made = await engine.call("POST", `/containers/${id}/exec`, {
    AttachStdin: opts.stdin !== undefined,
    AttachStdout: true,
    AttachStderr: true,
    Tty: false,
    Cmd: cmd,
  });
  const execId = idOf(made);
  if (execId === "") throw new Error(`exec create failed: ${JSON.stringify(brief(made))}`);
  return { execId, ...(await engine.execStart(execId, { upgrade: opts.upgrade ?? true, ...opts })) };
};
const execJson = async (execId: string): Promise<Json> => {
  const reply = await engine.call("GET", `/exec/${execId}/json`);
  const pick = (key: string): Json => get(reply.body, key) ?? null;
  return { status: reply.status, Running: pick("Running"), ExitCode: pick("ExitCode"), Pid: pick("Pid"), message: pick("message") };
};

/** What a process sees from inside: kernel-enforced state, not what the API echoes. */
const INSIDE = `const f=require('fs');const r=p=>{try{return f.readFileSync(p,'utf8').trim()}catch(e){return e.code}};
const s=Object.fromEntries(r('/proc/self/status').split('\\n').map(l=>l.split(':\\t')));
const m=r('/proc/self/mountinfo').split('\\n').map(l=>{const p=l.split(' '),d=p.indexOf('-');return [p[4],p[d+1],p[5].split(',')[0]].join(' ')});
console.log(JSON.stringify({pid1:r('/proc/1/cmdline').split('\\0').slice(0,3),uid:process.getuid(),seccomp:s.Seccomp,filters:s.Seccomp_filters,nnp:s.NoNewPrivs,capEff:s.CapEff,apparmor:r('/proc/self/attr/current'),mounts:m,env:Object.keys(process.env).sort()}))`;
const inside = async (id: string): Promise<Json> => {
  const seen = await exec(id, [ENTRY, "node", "-e", INSIDE]);
  try {
    return JSON.parse(seen.stdout) as Json;
  } catch {
    return { failed: seen.stdout + seen.stderr, status: seen.startStatus };
  }
};
const cloneNumber = process.arch === "arm64" ? "220" : "56";
/** clone() with the four namespace flags the extra seccomp rules allow; prints ok or the errno. */
const CLONE = ["perl", "-e", "$r=syscall($ARGV[0]+0,0x34020000|17,0,0,0,0);exit 0 if $r==0;print $r<0?'errno '.($!+0):'ok'", cloneNumber];

const securityOptions = async (): Promise<void> => {
  section("a. SecurityOpt: inline seccomp and AppArmor");
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ["base seccomp, no apparmor option", ["no-new-privileges:true", `seccomp=${SECCOMP}`]],
    ["base + extra rules, apparmor=sandbox-agy", ["no-new-privileges:true", `seccomp=${SECCOMP_EXTRA}`, "apparmor=sandbox-agy"]],
    ["base + extra rules, no apparmor option", ["no-new-privileges:true", `seccomp=${SECCOMP_EXTRA}`]],
    ["pretty-printed seccomp", ["no-new-privileges:true", `seccomp=${JSON.stringify(baseSeccomp, null, 2)}`]],
    ["base seccomp, apparmor=sandbox-agy", ["no-new-privileges:true", `seccomp=${SECCOMP}`, "apparmor=sandbox-agy"]],
    ["no seccomp option", ["no-new-privileges:true"]],
    ["no-new-privileges without value", ["no-new-privileges"]],
    ["no-new-privileges=true", ["no-new-privileges=true"]],
    ["nothing", []],
    ["apparmor=missing profile", ["no-new-privileges:true", "apparmor=probe-not-loaded"]],
    ["two apparmor options", ["apparmor=probe-not-loaded", "apparmor=sandbox-agy"]],
    ["seccomp truncated JSON", ["seccomp={\"defaultAction\":"]],
    ["seccomp file path", ["seccomp=/etc/seccomp.json"]],
    ["seccomp empty object", ["seccomp={}"]],
    ["seccomp unknown action", ['seccomp={"defaultAction":"SCMP_ACT_NOPE"}']],
    ["unknown option key", ["probe-unknown=1"]],
    ["systempaths=unconfined", ["systempaths=unconfined"]],
  ];
  for (const [name, opts] of cases) {
    const made = await create(strictHost({ SecurityOpt: opts }));
    const id = idOf(made);
    if (id === "") {
      show(name, { create: brief(made) });
      continue;
    }
    const info = await inspect(id);
    const echoed = get(info, "HostConfig", "SecurityOpt");
    const started = await engine.call("POST", `/containers/${id}/start`);
    const after = await inspect(id);
    const seen = started.status === 204 ? await inside(id) : null;
    show(name, {
      create: made.status,
      warnings: get(made.body, "Warnings"),
      echoedExactly: JSON.stringify(echoed ?? []) === JSON.stringify(opts),
      start: started.status === 204 ? 204 : brief(started),
      state: started.status === 204 ? undefined : get(after, "State"),
      AppArmorProfile: get(after, "AppArmorProfile"),
      seccomp: get(seen, "seccomp"),
      filters: get(seen, "filters"),
      nnp: get(seen, "nnp"),
      capEff: get(seen, "capEff"),
      apparmor: get(seen, "apparmor"),
      insideFailure: get(seen, "failed"),
      clone: started.status === 204 ? (await exec(id, CLONE)).stdout : null,
    });
    await remove(id);
  }
  const typo = await create(strictHost({ MaskedPath: ["/sys/firmware"], CapDropp: ["ALL"] }));
  show("unknown HostConfig field names", { create: typo.status, body: typo.status === 201 ? get(typo.body, "Warnings") : typo.body });
  if (idOf(typo) !== "") await remove(idOf(typo));
};

const maskedPaths = async (): Promise<void> => {
  section("b. MaskedPaths and ReadonlyPaths");
  const cases: readonly (readonly [string, Record<string, Json>])[] = [
    ["omitted", {}],
    ["null", { MaskedPaths: null, ReadonlyPaths: null }],
    ["/sys only, []", { MaskedPaths: ["/sys/firmware", "/sys/devices/virtual/powercap"], ReadonlyPaths: [] }],
    ["/sys only, readonly omitted", { MaskedPaths: ["/sys/firmware", "/sys/devices/virtual/powercap"] }],
    ["[], []", { MaskedPaths: [], ReadonlyPaths: [] }],
    ["path the kernel lacks", { MaskedPaths: ["/sys/probe-no-such-path"], ReadonlyPaths: ["/proc/probe-no-such-path"] }],
    ["relative path", { MaskedPaths: ["sys/firmware"], ReadonlyPaths: [] }],
  ];
  for (const [name, over] of cases) {
    const made = await create(strictHost(over));
    const id = idOf(made);
    if (id === "") {
      show(name, brief(made));
      continue;
    }
    const info = await inspect(id);
    const started = await engine.call("POST", `/containers/${id}/start`);
    const seen = started.status === 204 ? await inside(id) : null;
    const mounts = get(seen, "mounts");
    show(name, {
      create: made.status,
      start: brief(started),
      MaskedPaths: get(info, "HostConfig", "MaskedPaths"),
      ReadonlyPaths: get(info, "HostConfig", "ReadonlyPaths"),
      mountsUnderProcAndSys: Array.isArray(mounts) ? mounts.filter((m) => /^\/(proc|sys)\/(?!fs\/cgroup)/.test(String(m))) : seen,
    });
    await remove(id);
  }
};

const V4 = "com.docker.network.bridge.gateway_mode_ipv4";
const V6 = "com.docker.network.bridge.gateway_mode_ipv6";
const ISOLATED = { [V4]: "isolated", [V6]: "isolated" };
const HOST_PORT = 47811;
const networks = async (): Promise<void> => {
  section("c. Internal network with an isolated gateway");
  const ping = await engine.call("GET", "/_ping");
  show("GET /_ping", { status: ping.status, "api-version": ping.headers["api-version"], server: ping.headers.server });
  for (const version of ["v1.23", "v1.99"]) show(`GET /${version}/info`, brief(await engine.call("GET", `/${version}/info`)));
  const cases: readonly (readonly [string, string, Record<string, Json>])[] = [
    ["internal + isolated", "", { Internal: true, Options: ISOLATED }],
    ["internal + isolated + IPv6", "", { Internal: true, EnableIPv6: true, Options: ISOLATED }],
    ["internal only", "", { Internal: true }],
    ["internal only + IPv6", "", { Internal: true, EnableIPv6: true }],
    ["isolated, not internal", "", { Internal: false, Options: ISOLATED }],
    ["unknown mode value", "", { Internal: true, Options: { [V4]: "probe" } }],
    ["misspelled option key", "", { Internal: true, Options: { [`${V4}x`]: "isolated" } }],
    ["internal + isolated through /v1.47", "/v1.47", { Internal: true, Options: ISOLATED }],
    ["internal + isolated through /v1.44", "/v1.44", { Internal: true, Options: ISOLATED }],
  ];
  for (const [name, prefix, over] of cases) {
    const made = await engine.call("POST", `${prefix}/networks/create`, { Name: nextName("n"), Driver: "bridge", Labels: LABEL, ...over });
    const id = idOf(made);
    if (id === "") {
      show(name, brief(made));
      continue;
    }
    const net = (await engine.call("GET", `/networks/${id}`)).body;
    const picked = Object.fromEntries(["Internal", "EnableIPv4", "EnableIPv6", "Options", "IPAM"].map((key) => [key, get(net, key)]));
    show(name, { status: made.status, warning: get(made.body, "Warning"), ...picked });
    if (image !== "") await gatewayFromInside(id);
    const gone = await engine.call("DELETE", `/networks/${id}`);
    if (gone.status !== 204) show("  delete", brief(gone));
  }
};

/** Attaches a container, then reads its routes and, from the host's network namespace, the bridge's addresses. */
const gatewayFromInside = async (network: string): Promise<void> => {
  const made = await create(strictHost({ NetworkMode: network }), { NetworkingConfig: { EndpointsConfig: { [network]: {} } } });
  const id = idOf(made);
  const started = await engine.call("POST", `/containers/${id}/start`);
  if (started.status !== 204) {
    show("  start", brief(started));
    await remove(id);
    return;
  }
  const info = await inspect(id);
  const attached = get(info, "NetworkSettings", "Networks");
  const routes = await exec(id, ["cat", "/proc/net/route", "/proc/net/ipv6_route"]);
  const host = await create(strictHost({ NetworkMode: "host" }), {
    Hostname: "",
    Cmd: ["node", "-e", `require('net').createServer(c=>c.end('host')).listen(${HOST_PORT},'::');setTimeout(()=>console.log(JSON.stringify(require('os').networkInterfaces()['br-${network.slice(0, 12)}']??null)),2500);setInterval(()=>{},9e6)`],
    HostConfig: strictHost({ NetworkMode: "host", LogConfig: { Type: "json-file" } }),
  });
  await engine.call("POST", `/containers/${idOf(host)}/start`);
  await sleep(4000);
  const logs = await engine.call("GET", `/containers/${idOf(host)}/logs?stdout=1&stderr=1`);
  const bridge = text(logs.body).slice(8).trim();
  const addresses = [...bridge.matchAll(/"address":"([^"]+)"/g)].map((m) => m[1] ?? "");
  const reached: Record<string, string> = {};
  for (const address of [...addresses, "fe80::1"]) {
    const target = address.startsWith("fe80") ? `${address}%eth0` : address;
    const tried = await exec(id, ["node", "-e", `const s=require('net').connect(${HOST_PORT},'${target}');s.on('data',d=>{console.log('REACHED '+d);process.exit()});s.on('error',e=>{console.log(e.code);process.exit()});setTimeout(()=>{console.log('no answer in 2 s');process.exit()},2000)`]);
    reached[address.startsWith("fe80") && address !== "fe80::1" ? "bridge link-local" : address] = tried.stdout.trim() || tried.stderr.trim();
  }
  show("  host listener on the bridge's addresses, from the container", reached);
  show("  attached container", {
    networkKeys: Object.keys((attached ?? {}) as object).map((key) => (key === network ? "<network id>" : key.startsWith("probe-") ? "<network name>" : key)),
    endpoint: Object.values((attached ?? {}) as Record<string, Json>).map((e) => ({
      NetworkID: get(e, "NetworkID") === network ? "<network id>" : get(e, "NetworkID"),
      Gateway: get(e, "Gateway"),
      IPv6Gateway: get(e, "IPv6Gateway"),
      IPAddress: get(e, "IPAddress"),
      GlobalIPv6Address: get(e, "GlobalIPv6Address"),
    })),
    defaultRoutes: routes.stdout.split("\n").filter((line) => /^eth\d+\s+00000000/.test(line) || /^0{32} 00 .*eth/.test(line)),
    bridgeAddressesOnHost: addresses,
  });
  const deleting = await engine.call("DELETE", `/networks/${network}`);
  show("  DELETE network while attached", brief(deleting));
  const again = await engine.call("POST", `/networks/${network}/connect`, { Container: id });
  show("  connect twice", brief(again));
  await remove(idOf(host));
  await remove(id);
};

const networkEdges = async (): Promise<void> => {
  section("c2. Name conflicts and stopped endpoints");
  const Name = nextName("n");
  const body = { Name, Driver: "bridge", Internal: true, Labels: LABEL, Options: ISOLATED };
  const network = idOf(await engine.call("POST", "/networks/create", body));
  show("create a network with a used name", brief(await engine.call("POST", "/networks/create", body)));
  const id = await running({ NetworkMode: network }, { NetworkingConfig: { EndpointsConfig: { [network]: {} } } });
  const taken = text(get(await inspect(id), "Name")).slice(1);
  show("create a container with a used name", brief(await engine.call("POST", `/containers/create?name=${taken}`, { Image: image, Labels: LABEL })));
  const attachedCount = async (): Promise<number> => Object.keys((get((await engine.call("GET", `/networks/${network}`)).body, "Containers") ?? {}) as object).length;
  show("network inspect Containers while running", await attachedCount());
  await engine.call("POST", `/containers/${id}/stop?t=2`);
  show("network inspect Containers after stop", await attachedCount());
  show("DELETE network with only a stopped container", brief(await engine.call("DELETE", `/networks/${network}`)));
  show("start the container without its network", brief(await engine.call("POST", `/containers/${id}/start`)));
  await remove(id);
  show("DELETE a missing network", brief(await engine.call("DELETE", `/networks/${network}`)));
  const other = idOf(await engine.call("POST", "/networks/create", { ...body, Name: nextName("n") }));
  const loose = await running();
  show("disconnect a container that is not attached", brief(await engine.call("POST", `/networks/${other}/disconnect`, { Container: loose, Force: false })));
  show("connect a container created with NetworkMode none", brief(await engine.call("POST", `/networks/${other}/connect`, { Container: loose })));
  await remove(loose);
};

const timed = async <T>(work: () => Promise<T>): Promise<readonly [T, number]> => {
  const began = performance.now();
  const value = await work();
  return [value, Math.round(performance.now() - began)];
};
const stateOf = async (id: string): Promise<Json> => {
  const state = get(await inspect(id), "State");
  return Object.fromEntries(["Status", "Running", "Pid", "ExitCode", "OOMKilled", "Error"].map((key) => [key, get(state, key) ?? null]));
};
const running = async (over: Record<string, Json> = {}, body: Record<string, Json> = {}): Promise<string> => {
  const made = await create(strictHost(over), body);
  const id = idOf(made);
  const started = await engine.call("POST", `/containers/${id}/start`);
  if (started.status !== 204) throw new Error(`start failed: ${JSON.stringify([made, started])}`);
  return id;
};

const lifecycle = async (): Promise<void> => {
  section("d. Keeper, logs, exec, framing, cancellation");
  const id = await running();
  show("inside the keeper container", await inside(id));
  show("LogConfig", get(await inspect(id), "HostConfig", "LogConfig"));
  show("LogPath", get(await inspect(id), "LogPath"));
  show("GET logs with LogConfig none", brief(await engine.call("GET", `/containers/${id}/logs?stdout=1&stderr=1`)));
  const withInit = await running({ Init: true });
  const initMounts = get(await inside(withInit), "mounts");
  show("Init: true adds", Array.isArray(initMounts) ? initMounts.filter((m) => /init/.test(String(m))) : null);
  await remove(withInit);

  const plain = await exec(id, [ENTRY, "sh", "-c", "echo out; echo err >&2; exit 7"], { upgrade: false });
  show("exec without Upgrade", { ...plain, inspect: await execJson(plain.execId) });
  const hijacked = await exec(id, [ENTRY, "sh", "-c", "echo out; echo err >&2; exit 7"]);
  show("exec with Upgrade: tcp", { ...hijacked, inspect: await execJson(hijacked.execId) });
  const stdin = await exec(id, [ENTRY, "sh", "-c", "wc -c; echo after-eof"], { stdin: Buffer.alloc(300_000, 97), timeoutMs: 8000 });
  show("stdin 300000 bytes then half-close", { stdout: stdin.stdout, timedOut: stdin.timedOut, ms: stdin.ms, inspect: await execJson(stdin.execId) });
  const big = await exec(id, [ENTRY, "node", "-e", "process.stdout.write('x'.repeat(5000000));process.stderr.write('y'.repeat(100000))"]);
  const lengths = big.frames.map((frame) => frame.length);
  show("5 MB stdout + 100 kB stderr", {
    startStatus: big.startStatus,
    bytes: [big.stdout.length, big.stderr.length],
    frames: lengths.length,
    frameMin: Math.min(...lengths),
    frameMax: Math.max(...lengths),
    socketChunks: big.chunks,
    headerSplitAcrossChunks: big.headerSplit,
    leftover: big.leftover,
  });
  const silent = await exec(id, [ENTRY, "true"]);
  show("no output", { frames: silent.frames, startStatus: silent.startStatus, inspect: await execJson(silent.execId) });
  const missing = await exec(id, ["/no/such/command"]);
  show("missing command, no entry", { startStatus: missing.startStatus, stdout: missing.stdout, stderr: missing.stderr, inspect: await execJson(missing.execId) });
  const missingEntry = await exec(id, [ENTRY, "/no/such/command"]);
  show("missing command through entry", { stdout: missingEntry.stdout, stderr: missingEntry.stderr, inspect: await execJson(missingEntry.execId) });
  const killed = await exec(id, [ENTRY, "sh", "-c", "kill -9 $$"]);
  show("process killed by SIGKILL", await execJson(killed.execId));
  const twice = await engine.execStart(silent.execId, { upgrade: true });
  show("start the same exec twice", { status: twice.startStatus, contentType: twice.contentType, stdout: twice.stdout, unframed: twice.unframed });
  const twicePlain = await engine.execStart(silent.execId, { upgrade: false });
  show("start the same exec twice, no Upgrade", { status: twicePlain.startStatus, contentType: twicePlain.contentType, unframed: twicePlain.unframed });
  const missingPlain = await exec(id, ["/no/such/command"], { upgrade: false });
  show("missing command, no entry, no Upgrade", { status: missingPlain.startStatus, stdout: missingPlain.stdout, unframed: missingPlain.unframed, inspect: await execJson(missingPlain.execId) });
  let early = 0;
  for (let i = 0; i < 40; i += 1) {
    const quick = await exec(id, ["sh", "-c", "exit 3"]);
    const at = await execJson(quick.execId);
    if (get(at, "Running") !== false || get(at, "ExitCode") !== 3) early += 1;
  }
  show("exec inspect right after stream end: not final yet", `${early} of 40`);

  const LOOP = [ENTRY, "sh", "-c", "trap '' TERM; echo go; while :; do sleep 0.2; done"];
  const dropped = await exec(id, LOOP, { closeAfterMs: 500 });
  await sleep(1500);
  show("client closed the stream, 1.5 s later", { stdout: dropped.stdout, inspect: await execJson(dropped.execId) });
  const top = await engine.call("GET", `/containers/${id}/top?ps_args=-eo%20pid,args`);
  show("container top", { status: top.status, processes: Array.isArray(get(top.body, "Processes")) ? (get(top.body, "Processes") as Json[]).length : top.body });
  const live = exec(id, LOOP);
  await sleep(500);
  const [stopped, stopMs] = await timed(() => engine.call("POST", `/containers/${id}/stop?t=5`));
  show("stop?t=5 with two TERM-ignoring execs", { ...brief(stopped), ms: stopMs, state: await stateOf(id) });
  show("  exec whose stream was closed", await execJson(dropped.execId));
  const ended = await live;
  show("  exec that was streaming", { timedOut: ended.timedOut, ms: ended.ms, inspect: await execJson(ended.execId) });
  await sleep(1000);
  show("  same exec 1 s later", await execJson(ended.execId));
  show("exec create on a stopped container", brief(await engine.call("POST", `/containers/${id}/exec`, { AttachStdout: true, Cmd: ["true"] })));
  show("stop again", brief(await engine.call("POST", `/containers/${id}/stop`)));
  show("kill when stopped", brief(await engine.call("POST", `/containers/${id}/kill`)));
  show("wait when stopped", brief(await engine.call("POST", `/containers/${id}/wait`)));
  show("start again (keeper restarts)", brief(await engine.call("POST", `/containers/${id}/start`)));
  show("start while running", brief(await engine.call("POST", `/containers/${id}/start`)));
  show("remove while running, no force", brief(await engine.call("DELETE", `/containers/${id}`)));
  await sleep(500);
  const [hardKill, killMs] = await timed(() => engine.call("POST", `/containers/${id}/kill?signal=SIGKILL`));
  show("kill", { ...brief(hardKill), ms: killMs, stateAtOnce: await stateOf(id) });
  show("  wait after kill", brief(await engine.call("POST", `/containers/${id}/wait`)));
  show("  state after wait", await stateOf(id));
  await remove(id);
  show("exec inspect after the container is removed", await execJson(ended.execId));
  show("container inspect after removal", brief(await engine.call("GET", `/containers/${id}/json`)));

  for (const wait of [0, 0, 0, 100, 500]) {
    const quick = await running();
    await sleep(wait);
    const [quickStop, quickMs] = await timed(() => engine.call("POST", `/containers/${quick}/stop?t=2`));
    show(`stop?t=2, ${wait} ms after start`, { status: quickStop.status, ms: quickMs, ExitCode: get(await stateOf(quick), "ExitCode") });
    await remove(quick);
  }

  const suicidal = await running();
  await exec(suicidal, [ENTRY, "sh", "-c", "kill -9 1"]);
  await sleep(300);
  show("exec sends SIGKILL to PID 1", await stateOf(suicidal));
  await exec(suicidal, [ENTRY, "sh", "-c", "kill -TERM 1; sleep 1"]);
  await sleep(500);
  show("exec sends SIGTERM to PID 1", await stateOf(suicidal));
  await remove(suicidal);

  const stubborn = await running({}, { Entrypoint: ["sh", "-c", "trap '' TERM; while :; do sleep 0.2; done"], Cmd: [] });
  await engine.call("POST", `/containers/${stubborn}/stop?t=3`, undefined, 300).catch((error: Error) => show("stop?t=3 request", error.message));
  show("  state right after the client went away", await stateOf(stubborn));
  await sleep(5000);
  show("  state 5 s later", await stateOf(stubborn));
  await remove(stubborn);

  for (let i = 0; i < 5; i += 1) {
    const oom = await running({ Memory: 67108864, MemorySwap: 67108864 });
    await sleep(500);
    const hog = await exec(oom, [ENTRY, "node", "-e", "const a=[];for(;;)a.push(Buffer.alloc(8e6,1))"]);
    const atOnce = await stateOf(oom);
    await sleep(500);
    const later = await stateOf(oom);
    const [, ms] = await timed(() => engine.call("POST", `/containers/${oom}/stop?t=2`));
    show("exec exceeds the memory limit", { exec: await execJson(hog.execId), atOnce, after500ms: later, stopMs: ms, afterStop: await stateOf(oom) });
    await remove(oom);
  }

  const root = mkdtempSync(join(process.env.PROBE_TMP ?? tmpdir(), "probe-engine-api-"));
  try {
    mkdirSync(join(root, ".cli"), { recursive: true });
    writeFileSync(join(root, ".cli/config"), "trusted\n", { mode: 0o644 });
    // Templates only this user can read: does the entry fail closed, and what does the API say?
    const closed = await create(strictHost({ Mounts: [{ Type: "bind", Source: root, Target: "/etc/factory/harness", ReadOnly: true }] }));
    const closedStart = await engine.call("POST", `/containers/${idOf(closed)}/start`);
    await sleep(1000);
    show("templates unreadable for the container user (0700)", { start: brief(closedStart), oneSecondLater: await stateOf(idOf(closed)) });
    await remove(idOf(closed));
    for (const mode of [0o700, 0o777]) {
      const shared = join(root, `shared-${mode.toString(8)}`);
      mkdirSync(shared);
      chmodSync(shared, mode);
      const writer = await running({ Mounts: [{ Type: "bind", Source: shared, Target: "/workspace", ReadOnly: false }] });
      const wrote = await exec(writer, ["sh", "-c", "stat -c '%u:%g %a' /workspace; echo x > /workspace/f && stat -c '%u:%g' /workspace/f"]);
      let hostOwner = "not created";
      try {
        hostOwner = statSync(join(shared, "f")).uid === process.getuid?.() ? "the host user" : "another uid";
      } catch {}
      show(`writable bind mount, host directory mode ${mode.toString(8)}`, { stdout: wrote.stdout, stderr: wrote.stderr, fileOwnerOnHost: hostOwner });
      await remove(writer);
      rmSync(shared, { recursive: true, force: true });
    }
    const absent = await create(strictHost({ Mounts: [{ Type: "bind", Source: join(root, "absent"), Target: "/workspace" }] }));
    show("bind mount source missing", brief(absent));
    if (idOf(absent) !== "") await remove(idOf(absent));
    chmodSync(root, 0o755);
    const bound = await running({ Mounts: [{ Type: "bind", Source: root, Target: "/etc/factory/harness", ReadOnly: true }] });
    const cat = "cat $HOME/.cli/config; readlink $HOME/.cli || echo not-a-link";
    await exec(bound, ["sh", "-c", "mkdir -p /tmp/evil; echo evil > /tmp/evil/config; rm -rf $HOME/.cli; ln -s /tmp/evil $HOME/.cli"]);
    show("config after tampering, exec without entry", (await exec(bound, ["sh", "-c", cat])).stdout);
    show("config after tampering, exec through entry", (await exec(bound, [ENTRY, "sh", "-c", cat])).stdout);
    show("bind mount as inspected", get(await inspect(bound), "Mounts"));
    await remove(bound);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const appArmorDetection = async (): Promise<void> => {
  section("e. AppArmor detection without root");
  const info = (await engine.call("GET", "/info")).body;
  show("GET /info SecurityOptions", get(info, "SecurityOptions"));
  show("GET /info", Object.fromEntries(["OperatingSystem", "KernelVersion", "Driver", "DriverStatus", "CgroupVersion", "CgroupDriver", "LoggingDriver"].map((key) => [key, get(info, key)])));
  show("GET /info Plugins.Log", get(info, "Plugins", "Log"));
  const pools = get(info, "DefaultAddressPools");
  show("GET /info DefaultAddressPools", Array.isArray(pools) ? { count: pools.length, first: pools[0] } : pools);
  const version = (await engine.call("GET", "/version")).body;
  show("GET /version", Object.fromEntries(["Version", "ApiVersion", "MinAPIVersion", "Arch"].map((key) => [key, get(version, key)])));
  const tryRead = (path: string): string => {
    try {
      const body = readFileSync(path, "utf8");
      return `${body.split("\n").length - 1} lines, first: ${body.split("\n")[0]}`;
    } catch (error) {
      return String((error as NodeJS.ErrnoException).code);
    }
  };
  show("probe process uid", process.getuid?.());
  for (const path of ["/sys/kernel/security/apparmor/profiles", "/sys/module/apparmor/parameters/enabled", "/proc/sys/kernel/apparmor_restrict_unprivileged_userns"])
    show(path, tryRead(path));
  for (const path of ["/sys/kernel/security/apparmor/policy/profiles", "/etc/apparmor.d"]) {
    try {
      const names = readdirSync(path).filter((name) => /sandbox|docker/.test(name));
      show(`list ${path}`, names);
      for (const name of names) for (const file of ["name", "mode"]) show(`  ${name}/${file}`, tryRead(join(path, name, file)));
    } catch (error) {
      show(`list ${path}`, (error as NodeJS.ErrnoException).code);
    }
  }
  const made = await engine.call("GET", `/images/${encodeURIComponent(image)}/json`);
  const imageId = text(get(made.body, "Id"));
  show("image", { Id: imageId.slice(0, 19), RepoTags: get(made.body, "RepoTags"), RepoDigests: get(made.body, "RepoDigests"), Descriptor: get(made.body, "Descriptor") });
  const byId = await create(strictHost(), { Image: imageId });
  show("create by image Id", { create: byId.status, inspectImageEqualsId: get(await inspect(idOf(byId)), "Image") === imageId });
  await remove(idOf(byId));
  show("create from an unknown image", brief(await create(strictHost(), { Image: "probe-no-such-image:local" })));
};

const cleanup = async (): Promise<void> => {
  section("cleanup");
  const containers = (await engine.call("GET", `/containers/json?all=1&filters=${FILTER}`)).body as readonly Json[];
  for (const container of containers) await remove(text(get(container, "Id")));
  const nets = (await engine.call("GET", `/networks?filters=${FILTER}`)).body as readonly Json[];
  for (const net of nets) await engine.call("DELETE", `/networks/${text(get(net, "Id"))}`);
  const left = [`/containers/json?all=1&filters=${FILTER}`, `/networks?filters=${FILTER}`];
  show("left", await Promise.all(left.map(async (path) => ((await engine.call("GET", path)).body as readonly Json[]).length)));
};

try {
  if (only === "network") await networks();
  else for (const probe of [appArmorDetection, securityOptions, maskedPaths, networks, networkEdges, lifecycle]) await probe();
} finally {
  await cleanup();
}
