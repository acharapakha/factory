// Runs inside a sandbox container, as the sandbox user, fed on stdin to `node -`.
// The test prepends TARGETS (addresses to try) and EXPECTED_ENV (the expected environment).
// Report environment names and comparison results only, so credentials never reach the output.
/* global TARGETS, EXPECTED_ENV */
import { spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { lookup, Resolver } from "node:dns/promises";
import { lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";

const environment = () =>
  Object.fromEntries(
    Object.entries(process.env).map(([name, value]) => [
      name,
      Object.hasOwn(EXPECTED_ENV, name) && (EXPECTED_ENV[name] === "*" || EXPECTED_ENV[name] === value),
    ]),
  );
if (process.argv[2] === "--environment-only") {
  process.stdout.write(`${JSON.stringify(environment())}\n`);
  process.exit(0);
}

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
  x64: {
    keyctl: 250,
    remap: 216,
    unshare: 272,
    clone: 56,
    mount: 165,
    umount2: 166,
    sethostname: 170,
    pivotRoot: 155,
    setns: 308,
  },
  arm64: {
    keyctl: 219,
    remap: 234,
    unshare: 97,
    clone: 220,
    mount: 40,
    umount2: 39,
    sethostname: 161,
    pivotRoot: 41,
    setns: 268,
  },
}[process.arch];
const syscall = (number, args) => {
  const run = spawnSync("perl", ["-e", `my $r = syscall(${number}, ${args}); print "$r " . ($! + 0);`], {
    encoding: "utf8",
  });
  return run.status === 0 ? run.stdout : `perl failed: ${run.status} ${run.stderr}`;
};

// Namespaces: unshare(CLONE_NEWUSER); clone(2) as a plain fork, whose child exits at once ("ok"),
// with every non-empty subset of the namespaces a sandbox of its own would need (CLONE_NEWNS |
// CLONE_NEWUTS | CLONE_NEWUSER | CLONE_NEWPID, with SIGCHLD) and with that set plus each other
// namespace flag; clone3 (which seccomp cannot inspect, so it must be refused outright); and a
// tmpfs mount over /tmp in the container's own mount namespace. Each answer is "ok" or "-1 <errno>".
const NS = { NEWNS: 0x20000, NEWUTS: 0x4000000, NEWUSER: 0x10000000, NEWPID: 0x20000000 };
const OTHER_NS = { NEWNET: 0x40000000, NEWIPC: 0x8000000, NEWCGROUP: 0x2000000 };
const ALL_FOUR = Object.values(NS).reduce((a, b) => a | b, 0);
const SIGCHLD = 17;
const CLONE3 = 435; // the same number on x64 and arm64
const MOUNT_SETATTR = 442; // likewise
const perl = (source) => {
  const run = spawnSync("perl", ["-e", source], { encoding: "utf8" });
  return run.status === 0 ? run.stdout : `perl failed: ${run.status} ${run.stderr}`;
};
const cloneInto = (flags) =>
  perl(
    `use POSIX; my $r = syscall(${SYSCALLS.clone}, ${flags | SIGCHLD}, 0, 0, 0, 0); POSIX::_exit(0) if $r == 0; ` +
      `if ($r > 0) { waitpid($r, 0); print "ok" } else { print "$r " . ($! + 0) }`,
  );
const names = Object.keys(NS);
const clones = {};
for (let set = 1; set < 1 << names.length; set++) {
  const chosen = names.filter((_, i) => set & (1 << i));
  clones[chosen.join("|")] = cloneInto(chosen.reduce((flags, name) => flags | NS[name], 0));
}
for (const [name, flag] of Object.entries(OTHER_NS)) {
  clones[`${names.join("|")}|${name}`] = cloneInto(ALL_FOUR | flag);
}
// The network namespace: alone, with a user namespace only, and with the four and one more.
clones.NEWNET = cloneInto(OTHER_NS.NEWNET);
clones["NEWUSER|NEWNET"] = cloneInto(NS.NEWUSER | OTHER_NS.NEWNET);
clones[`${names.join("|")}|NEWNET|NEWIPC`] = cloneInto(ALL_FOUR | OTHER_NS.NEWNET | OTHER_NS.NEWIPC);

// CLONE_UNTRACED changes nothing for a plain fork, and must not get a namespace past the filter.
const UNTRACED = 0x800000;
const untraced = {
  plain: cloneInto(UNTRACED),
  namespaces: cloneInto(ALL_FOUR | UNTRACED),
  withNetwork: cloneInto(ALL_FOUR | OTHER_NS.NEWNET | UNTRACED),
};

const namespaces = {
  unshareUser: syscall(SYSCALLS.unshare, "0x10000000"),
  clones,
  untraced,
  // struct clone_args: flags 0, exit_signal SIGCHLD, the rest 0 (64 bytes).
  clone3: perl(
    `use POSIX; my $a = pack("Q8", 0, 0, 0, 0, ${SIGCHLD}, 0, 0, 0); my $r = syscall(${CLONE3}, $a, 64); ` +
      `POSIX::_exit(0) if $r == 0; waitpid($r, 0) if $r > 0; print "$r " . ($! + 0)`,
  ),
  mountHere: perl(
    `my @a = ("none", "/tmp", "tmpfs"); my $r = syscall(${SYSCALLS.mount}, $a[0], $a[1], $a[2], 0, 0); print "$r " . ($! + 0);`,
  ),
  // The other calls that would set up a sandbox, in the container's own namespaces; and setns.
  setupHere: Object.fromEntries(
    [
      ["mountSetattr", `${MOUNT_SETATTR}, -100, $tmp, 0x8100, $attr, 32`],
      ["pivotRoot", `${SYSCALLS.pivotRoot}, $tmp, $tmp`],
      ["umount", `${SYSCALLS.umount2}, $tmp, 2`],
      ["sethostname", `${SYSCALLS.sethostname}, $host, 7`],
      ["setns", `${SYSCALLS.setns}, fileno($ns), 0`],
    ].map(([name, args]) => [
      name,
      perl(
        `my ($tmp, $host, $attr) = ("/tmp", "sandbox", pack("Q4", 1, 0, 0, 0)); open my $ns, "<", "/proc/self/ns/uts"; ` +
          `my $r = syscall(${args}); print "$r " . ($! + 0);`,
      ),
    ]),
  ),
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
    nullDevices: Object.fromEntries(
      mounts
        .filter((m) => m.root === "/null")
        .map((m) => {
          try {
            const stat = lstatSync(m.mountPoint, { bigint: true });
            // Linux encodes major 1, minor 3 as 0x103.
            return [m.mountPoint, stat.isCharacterDevice() && stat.rdev === 0x103n];
          } catch {
            return [m.mountPoint, false];
          }
        }),
    ),
    rootWrite,
    mounts,
    env: environment(),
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
