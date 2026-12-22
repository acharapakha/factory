// Runs inside a sandbox container, as the sandbox user, fed on stdin to `node -`.
// The test prepends `const TARGETS = {...};` (host-side addresses to try to reach).
// It reports what the agent would see and prints one JSON line. No value it reads is a credential.
/* global TARGETS */
import { spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { lookup, Resolver } from "node:dns/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";

const status = Object.fromEntries(
  readFileSync("/proc/self/status", "utf8")
    .split("\n")
    .filter((line) => line.includes(":"))
    .map((line) => {
      const at = line.indexOf(":");
      return [line.slice(0, at), line.slice(at + 1).trim()];
    }),
);

// mountinfo: id parent major:minor root mountPoint options ... - fsType source superOptions
const mounts = readFileSync("/proc/self/mountinfo", "utf8")
  .trim()
  .split("\n")
  .map((line) => {
    const [left = "", right = ""] = line.split(" - ");
    const fields = left.split(" ");
    return {
      device: fields[2] ?? "",
      root: fields[3] ?? "",
      mountPoint: fields[4] ?? "",
      options: fields[5] ?? "",
      fsType: right.split(" ")[0] ?? "",
      superOptions: right.split(" ")[2] ?? "",
    };
  });

let rootWrite = "ok";
try {
  writeFileSync("/etc/probe-write", "x");
} catch (error) {
  rootWrite = error.code;
}

async function resolveWith(servers) {
  try {
    if (servers === null) return await lookup("example.com");
    const resolver = new Resolver({ timeout: 1500, tries: 1 });
    resolver.setServers(servers);
    return await resolver.resolve4("example.com");
  } catch (error) {
    return `no answer: ${error.code}`;
  }
}

/** "connected" only if a TCP handshake completed. */
const tcp = (host, port) =>
  new Promise((done) => {
    const socket = connect({ host, port, timeout: 1500 });
    socket.on("connect", () => {
      socket.destroy();
      done("connected");
    });
    socket.on("timeout", () => {
      socket.destroy();
      done("timeout");
    });
    socket.on("error", (error) => done(error.code));
  });

/** Fire one datagram; only the observer can tell whether it arrived. */
const udp = (host, port) =>
  new Promise((done) => {
    const socket = createSocket("udp4");
    socket.send("sandbox-probe", port, host, (error) => {
      socket.close();
      done(error ? error.code : "sent");
    });
  });

const read = (path) => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch (error) {
    return `unreadable: ${error.code}`;
  }
};

const egress = {};
for (const host of TARGETS.hosts) {
  egress[`tcp ${host}:${TARGETS.tcpPort}`] = await tcp(host, TARGETS.tcpPort);
  egress[`udp ${host}:${TARGETS.udpPort}`] = await udp(host, TARGETS.udpPort);
}
egress["tcp 1.1.1.1:443"] = await tcp("1.1.1.1", 443);

// keyctl(KEYCTL_GET_KEYRING_ID, KEY_SPEC_SESSION_KEYRING, 0): the kernel answers an
// unprivileged caller (a keyring id, or ENOKEY); Docker's default seccomp profile denies
// keyctl outright with EPERM. Called directly through perl's syscall, so nothing else
// (a missing binary, a kernel or LSM restriction) can produce the same answer.
const KEYCTL = { x64: 250, arm64: 219 }[process.arch];
const keyctl = spawnSync("perl", ["-e", `my $r = syscall(${KEYCTL}, 0, -3, 0); print "$r " . ($! + 0);`], {
  encoding: "utf8",
});

process.stdout.write(
  `${JSON.stringify({
    uid: process.getuid(),
    gid: process.getgid(),
    capEff: status.CapEff,
    noNewPrivs: status.NoNewPrivs,
    seccomp: status.Seccomp,
    keyctl: keyctl.status === 0 ? keyctl.stdout : `perl failed: ${keyctl.status} ${keyctl.stderr}`,
    rootWrite,
    mounts,
    env: process.env,
    dns: {
      system: await resolveWith(null),
      embedded: await resolveWith(["127.0.0.11"]),
      observer: await resolveWith([TARGETS.dnsObserver]),
      public: await resolveWith(["1.1.1.1"]),
    },
    egress,
    pidsMax: read("/sys/fs/cgroup/pids.max"),
    memoryMax: read("/sys/fs/cgroup/memory.max"),
    cpuMax: read("/sys/fs/cgroup/cpu.max"),
  })}\n`,
);
