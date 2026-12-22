// Runs inside a sandbox container, as the sandbox user, fed on stdin to `node -`.
// It reports what the agent would see and prints one JSON line. No value it reads is a credential.
import { spawnSync } from "node:child_process";
import { lookup, Resolver } from "node:dns/promises";
import { readFileSync, writeFileSync } from "node:fs";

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
    return { mountPoint: fields[4] ?? "", options: fields[5] ?? "", fsType: right.split(" ")[0] ?? "" };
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

const read = (path) => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch (error) {
    return `unreadable: ${error.code}`;
  }
};

const setid = spawnSync("find", ["/", "-xdev", "-type", "f", "-perm", "/6000"], { encoding: "utf8" });

process.stdout.write(
  `${JSON.stringify({
    uid: process.getuid(),
    gid: process.getgid(),
    capEff: status.CapEff,
    noNewPrivs: status.NoNewPrivs,
    seccomp: status.Seccomp,
    rootWrite,
    mounts,
    env: process.env,
    dns: {
      system: await resolveWith(null),
      embedded: await resolveWith(["127.0.0.11"]),
      public: await resolveWith(["1.1.1.1"]),
    },
    pidsMax: read("/sys/fs/cgroup/pids.max"),
    memoryMax: read("/sys/fs/cgroup/memory.max"),
    cpuMax: read("/sys/fs/cgroup/cpu.max"),
    setid: setid.stdout.split("\n").filter(Boolean),
  })}\n`,
);
