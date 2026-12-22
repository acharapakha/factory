// Runs inside a sandbox container, as the sandbox user, fed on stdin to `node -`.
// The test prepends TARGETS (addresses to try) and EXPECTED_ENV (the expected environment).
// Report environment names and comparison results only, so credentials never reach the output.
/* global TARGETS, EXPECTED_ENV */
import { spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { lookup, Resolver } from "node:dns/promises";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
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
// with every non-empty subset of the namespaces agy's own sandbox creates (CLONE_NEWNS |
// CLONE_NEWUTS | CLONE_NEWUSER | CLONE_NEWPID, with SIGCHLD) and with that set plus each other
// namespace flag; clone3 (which seccomp cannot inspect, so it must be refused outright); and a
// tmpfs mount over /tmp in the container's own mount namespace. Each answer is "ok" or "-1 <errno>".
const NS = { NEWNS: 0x20000, NEWUTS: 0x4000000, NEWUSER: 0x10000000, NEWPID: 0x20000000 };
const OTHER_NS = { NEWNET: 0x40000000, NEWIPC: 0x8000000, NEWCGROUP: 0x2000000 };
const AGY_SANDBOX_NAMESPACES = Object.values(NS).reduce((a, b) => a | b, 0);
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
  clones[`${names.join("|")}|${name}`] = cloneInto(AGY_SANDBOX_NAMESPACES | flag);
}
// The network namespace, which agy's sandbox for a command adds to the four: alone, with a user
// namespace only, and with one more.
clones.NEWNET = cloneInto(OTHER_NS.NEWNET);
clones["NEWUSER|NEWNET"] = cloneInto(NS.NEWUSER | OTHER_NS.NEWNET);
clones[`${names.join("|")}|NEWNET|NEWIPC`] = cloneInto(AGY_SANDBOX_NAMESPACES | OTHER_NS.NEWNET | OTHER_NS.NEWIPC);

// CLONE_UNTRACED: a child with it escapes a tracer, so sandbox-agy, which traces agy, must refuse it
// in each of its clone rules: with no namespace flag, and with each of agy's two sets.
const UNTRACED = 0x800000;
const untraced = {
  plain: cloneInto(UNTRACED),
  agySet: cloneInto(AGY_SANDBOX_NAMESPACES | UNTRACED),
  agyCommandSet: cloneInto(AGY_SANDBOX_NAMESPACES | OTHER_NS.NEWNET | UNTRACED),
};

// Mounts inside agy's sandbox namespaces (the only place sandbox-agy may mount): a child in a
// new user namespace, its root mapped to this uid by the parent (as agy does), tries the first
// four mounts agy's sandbox makes in order, then mounts agy never makes (agy-sandbox.pl covers the
// rest of agy's setup). Elsewhere the clone fails first.
const MOUNTS = [
  ["private", "none", "/", 0, 0x44000],
  ["shm", "tmpfs", "/dev/shm", "tmpfs", 0],
  ["sandboxRoot", "tmpfs", "/dev/shm/setup/root", "tmpfs", 0],
  ["proc", "proc", "/dev/shm/setup/root/proc", "proc", 0xe],
  // Flag sets agy does not use: bind, recursive bind, move, remount read-only, read-only, shared.
  ["bind", "/tmp", "/dev/shm/x", 0, 0x1000],
  ["rbind", "/tmp", "/dev/shm/x", 0, 0x5000],
  ["move", "/dev/shm/setup/root", "/dev/shm/x", 0, 0x2000],
  ["remountReadOnly", "none", "/dev/shm", 0, 0x21],
  ["remountBindWritable", "none", "/dev/shm", 0, 0x1020],
  ["readOnlyTmpfs", "tmpfs", "/dev/shm/y", "tmpfs", 1],
  ["shared", "none", "/", 0, 0x104000],
  // agy's flag sets with another filesystem type or target (denied by AppArmor, where it runs).
  ["procElsewhere", "proc", "/dev/shm/p", "proc", 0xe],
  ["tmpfsElsewhere", "tmpfs", "/dev/shm/y", "tmpfs", 0],
  ["devpts", "devpts", "/dev/shm/x", "devpts", 0],
  ["privateElsewhere", "none", "/dev/shm", 0, 0x44000],
  ["bindElsewhere", "/tmp", "/dev/shm/x", 0, 0x45000],
];
// After the mounts, agy's other setup calls with an argument it does not use. The first four must be
// refused by seccomp; the umount of another path and the pivot_root to another root by AppArmor, where
// it runs.
const OTHER_CALLS = [
  ["setattrNotRecursive", `${MOUNT_SETATTR}, -100, $shm, 0x100, $attr, 32`],
  ["setattrLarger", `${MOUNT_SETATTR}, -100, $shm, 0x8100, $attr, 40`],
  ["hostname", `${SYSCALLS.sethostname}, $host, 5`],
  ["umountNotDetached", `${SYSCALLS.umount2}, $sproc, 0`],
  ["umountElsewhere", `${SYSCALLS.umount2}, $sproc, 2`],
  ["pivotElsewhere", `${SYSCALLS.pivotRoot}, $x, $x`],
];
const mountsInSandbox = () => {
  const attempts = MOUNTS.map(
    ([name, source, target, type, flags]) =>
      `$m->(${JSON.stringify(name)}, ${JSON.stringify(source)}, ${JSON.stringify(target)}, ${JSON.stringify(type)}, ${flags});`,
  ).join(" ");
  const otherCalls = OTHER_CALLS.map(
    ([name, args]) =>
      `{ my $x = syscall(${args}); push @r, qq("${name}":") . ($x == 0 ? "ok" : "-1 " . ($! + 0)) . '"' }`,
  ).join(" ");
  const out = perl(`use POSIX;
my ($z, $uid, $gid) = (0, $<, (split / /, $()[0]);
pipe(my $gr, my $gw); pipe(my $rr, my $rw);
my $pid = syscall(${SYSCALLS.clone}, ${AGY_SANDBOX_NAMESPACES | SIGCHLD}, $z, $z, $z, $z);
if ($pid < 0) { print '{"clone":"-1 ' . ($! + 0) . '"}'; exit }
if ($pid == 0) {
  close $gw; close $rr; sysread($gr, my $b, 1);
  my @r;
  my $m = sub { my ($name, $s, $t, $f, $fl) = @_; my $x = syscall(${SYSCALLS.mount}, $s, $t, $f, $fl, $z);
    push @r, qq("$name":") . ($x == 0 ? "ok" : "-1 " . ($! + 0)) . '"';
    if ($name eq "shm") { mkdir $_ for qw(/dev/shm/setup /dev/shm/setup/root /dev/shm/x /dev/shm/y /dev/shm/p) }
    if ($name eq "sandboxRoot") { mkdir "/dev/shm/setup/root/proc" } };
  ${attempts}
  my ($shm, $sproc, $x, $host, $attr) = ("/dev/shm", "/dev/shm/setup/root/proc", "/dev/shm/x", "other", pack("Q5", 1, 0, 0, 0, 0));
  ${otherCalls}
  syswrite $rw, "{" . join(",", @r) . "}"; POSIX::_exit(0);
}
close $gr; close $rw;
for (["setgroups", "deny"], ["uid_map", "0 $uid 1"], ["gid_map", "0 $gid 1"]) {
  my $h; open($h, ">", "/proc/$pid/$_->[0]") and syswrite($h, $_->[1]) and close $h;
}
syswrite $gw, "g"; close $gw;
my $out = ""; 1 while sysread($rr, $out, 512, length $out); waitpid($pid, 0); print $out;`);
  try {
    return JSON.parse(out);
  } catch {
    return { error: out };
  }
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
  // agy's other setup calls, with agy's arguments, in the container's own namespaces; and setns.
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
  mountsInSandbox: mountsInSandbox(),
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
