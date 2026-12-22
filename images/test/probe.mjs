// Runs inside a sandbox container, as the sandbox user, fed on stdin to `node -`.
// The test prepends `const TARGETS = {...};` (host-side addresses to try to reach).
// It reports what the agent would see and prints one JSON line. No value it reads is a credential.
/* global TARGETS */
import { spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { lookup, Resolver } from "node:dns/promises";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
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
// remap_file_pages: Docker's default profile allows it (the kernel answers EINVAL to these
// arguments); our profile (images/sandbox-base/seccomp.json) adds one marker rule that
// denies it with EOPNOTSUPP, so that answer proves our file is the loaded policy.
const SYSCALLS = {
  x64: { keyctl: 250, remap: 216, unshare: 272, clone: 56, mount: 165 },
  arm64: { keyctl: 219, remap: 234, unshare: 97, clone: 220, mount: 40 },
}[process.arch];
const syscall = (number, args) => {
  const run = spawnSync("perl", ["-e", `my $r = syscall(${number}, ${args}); print "$r " . ($! + 0);`], {
    encoding: "utf8",
  });
  return run.status === 0 ? run.stdout : `perl failed: ${run.status} ${run.stderr}`;
};

// Namespaces: unshare(CLONE_NEWUSER); clone(2) as a plain fork into the namespaces agy's own
// sandbox creates (CLONE_NEWNS | CLONE_NEWUTS | CLONE_NEWUSER | CLONE_NEWPID, with SIGCHLD), whose
// child exits at once ("ok"); the same plus CLONE_NEWNET; and a tmpfs mount over /tmp in the
// container's own mount namespace. Each answer is "ok" or "-1 <errno>".
const AGY_SANDBOX_NAMESPACES = 0x34020000;
const CLONE_NEWNET = 0x40000000;
const SIGCHLD = 17;
const cloneInto = (flags) => {
  const run = spawnSync(
    "perl",
    [
      "-e",
      `use POSIX; my $r = syscall(${SYSCALLS.clone}, ${flags | SIGCHLD}, 0, 0, 0, 0); POSIX::_exit(0) if $r == 0; ` +
        `if ($r > 0) { waitpid($r, 0); print "ok" } else { print "$r " . ($! + 0) }`,
    ],
    { encoding: "utf8" },
  );
  return run.status === 0 ? run.stdout : `perl failed: ${run.status} ${run.stderr}`;
};
const namespaces = {
  unshareUser: syscall(SYSCALLS.unshare, "0x10000000"),
  cloneAgySandbox: cloneInto(AGY_SANDBOX_NAMESPACES),
  cloneWithNet: cloneInto(AGY_SANDBOX_NAMESPACES | CLONE_NEWNET),
  mountHere: spawnSync(
    "perl",
    [
      "-e",
      `my @a = ("none", "/tmp", "tmpfs"); my $r = syscall(${SYSCALLS.mount}, $a[0], $a[1], $a[2], 0, 0); print "$r " . ($! + 0);`,
    ],
    { encoding: "utf8" },
  ).stdout,
};

process.stdout.write(
  `${JSON.stringify({
    uid: process.getuid(),
    gid: process.getgid(),
    capEff: status.CapEff,
    noNewPrivs: status.NoNewPrivs,
    seccomp: status.Seccomp,
    keyctl: syscall(SYSCALLS.keyctl, "0, -3, 0"),
    seccompMarker: syscall(SYSCALLS.remap, "0, 0, 0, 0, 0"),
    appArmor: read("/proc/self/attr/apparmor/current"),
    namespaces,
    // Entries in each tmpfs under /proc and /sys (a mask must be empty).
    maskEntries: Object.fromEntries(
      mounts
        .filter((m) => m.fsType === "tmpfs" && /^\/(proc|sys)\//.test(m.mountPoint))
        .map((m) => {
          try {
            return [m.mountPoint, readdirSync(m.mountPoint).length];
          } catch (error) {
            return [m.mountPoint, `unreadable: ${error.code}`];
          }
        }),
    ),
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
