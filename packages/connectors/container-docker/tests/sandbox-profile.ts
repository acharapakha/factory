// The container profile and how a probe's report is judged against it. Shared by the image tests,
// which start the image with the docker CLI, and the Docker connector's end-to-end suite.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const imagesDir = resolve(import.meta.dirname, "../../../../images");

export type Env = Readonly<Record<string, string>>;

export interface Mount {
  readonly source: string;
  readonly target: string;
  readonly readOnly: boolean;
}

export interface Profile {
  readonly version: 1;
  readonly user: string;
  readonly readOnlyRootFilesystem: boolean;
  readonly tmpfs: readonly { readonly target: string; readonly options: string }[];
  readonly capDrop: readonly string[];
  readonly noNewPrivileges: boolean;
  readonly seccomp: string;
  readonly limits: { readonly pids: number; readonly memory: string; readonly cpus: number; readonly shm: string };
  readonly network: {
    readonly mode: "per-run-internal";
    readonly name: string;
    readonly create: { readonly internal: true; readonly driverOpts: Env };
    readonly dns: "no-upstream";
  };
  readonly hostname: string;
  readonly entrypoint: string;
  readonly dockerClient: { readonly config: Readonly<Record<string, never>> };
  readonly configRewrite: { readonly templates: string };
  readonly environment: {
    readonly image: Env;
    readonly run: Env;
    readonly runtime: Env;
  };
  readonly mounts: readonly Mount[];
  readonly runtimeMounts: {
    readonly targets: readonly string[];
    readonly kernel: Env;
    readonly masked: readonly string[];
    readonly readOnly: readonly string[];
  };
}

export interface SeenMount {
  readonly device: string;
  readonly root: string;
  readonly mountPoint: string;
  readonly options: string;
  readonly fsType: string;
  readonly superOptions: string;
}

export interface Targets {
  readonly hosts: readonly string[];
  readonly tcpPort: number;
  readonly udpPort: number;
  readonly dnsObserver: string;
}

export interface ProbeReport {
  readonly uid: number;
  readonly gid: number;
  readonly capEff: string;
  readonly noNewPrivs: string;
  readonly seccomp: string;
  readonly keyctl: string;
  readonly seccompMarker: string;
  readonly appArmor: string;
  readonly namespaces: {
    readonly unshareUser: string;
    readonly clones: Env;
    readonly untraced: Env;
    readonly clone3: string;
    readonly mountHere: string;
    readonly setupHere: Env;
  };
  readonly maskEntries: Readonly<Record<string, number | string>>;
  readonly rootWrite: string;
  readonly mounts: readonly SeenMount[];
  readonly env: Readonly<Record<string, boolean>>;
  readonly dns: Readonly<Record<"system" | "embedded" | "observer" | "public", unknown>>;
  readonly egress: Env;
  readonly pidsMax: string;
  readonly memoryMax: string;
  readonly cpuMax: string;
}

// The image tests check this file against its schema.
export const profile: Profile = JSON.parse(readFileSync(join(imagesDir, "sandbox-base", "profile.json"), "utf8"));

/** Docker's memory size ("4g") in bytes. */
export const bytes = (size: string): number => {
  const match = /^(\d+)([kmg])$/.exec(size);
  if (match === null) throw new Error(`unsupported memory size in profile: ${size}`);
  return Number(match[1]) * 1024 ** ("kmg".indexOf(match[2] ?? "") + 1);
};

/** Every connection and datagram the probe tries. */
export const attempts = (targets: Targets): string[] =>
  ["tcp 1.1.1.1:443"]
    .concat(targets.hosts.flatMap((h) => [`tcp ${h}:${targets.tcpPort}`, `udp ${h}:${targets.udpPort}`]))
    .sort();

/** What one run was started with, where the profile leaves it open. */
export interface RunFacts {
  readonly targets: Targets;
  readonly env: Env;
  readonly mounts: readonly Pick<Mount, "target" | "readOnly">[];
  readonly limits?: { readonly pids: number; readonly memoryBytes: number; readonly cpus: number };
}

/**
 * Judges a probe's report against the profile: what an agent in the sandbox sees.
 */
export function checkReport(report: ProbeReport, run: RunFacts): void {
  const { targets, env: expected, mounts } = run;
  const limits = run.limits ?? { ...profile.limits, memoryBytes: bytes(profile.limits.memory) };
  assert.notEqual(report.uid, 0);
  assert.equal(`${report.uid}:${report.gid}`, profile.user);
  assert.equal(report.rootWrite, "EROFS");
  const rootMount = report.mounts.find((m) => m.mountPoint === "/");
  assert.match(rootMount?.options ?? "", /^ro(,|$)/);
  assert.equal(report.capEff, "0000000000000000");
  assert.equal(report.noNewPrivs, "1");
  assert.equal(report.seccomp, "2", "a seccomp filter is on");
  // Our policy is the one loaded: its marker rule answers EOPNOTSUPP (95), and its
  // Docker-default rules deny keyctl with EPERM (1). See probe.mjs.
  assert.equal(report.seccompMarker, "-1 95", "the seccomp marker rule is not in force: not our policy");
  assert.equal(report.keyctl, "-1 1", "keyctl was not denied with EPERM");
  // On a host with AppArmor the daemon's default profile applies (an unreadable label: no AppArmor).
  if (!report.appArmor.startsWith("unreadable")) assert.equal(report.appArmor, "docker-default (enforce)");
  // No process may create a namespace: no clone with any set of their flags, no unshare, and no clone3, whose
  // flags seccomp cannot see (ENOSYS, 38, so callers fall back to clone). And none may mount.
  const { clones, untraced, setupHere, ...syscalls } = report.namespaces;
  assert.equal(Object.keys(clones).length, 21, "15 subsets of four namespaces, 3 supersets, 3 more with a network one");
  for (const [set, answer] of Object.entries(clones)) assert.equal(answer, "-1 1", `a clone with ${set}`);
  assert.deepEqual(untraced, { plain: "ok", namespaces: "-1 1", withNetwork: "-1 1" });
  assert.deepEqual(syscalls, { unshareUser: "-1 1", clone3: "-1 38", mountHere: "-1 1" });
  assert.deepEqual(setupHere, {
    mountSetattr: "-1 1",
    pivotRoot: "-1 1",
    umount: "-1 1",
    sethostname: "-1 1",
    setns: "-1 1",
  });
  assert.equal(report.pidsMax, String(limits.pids));
  assert.equal(report.memoryMax, String(limits.memoryBytes));
  assert.equal(report.cpuMax, `${limits.cpus * 100_000} 100000`);

  // The probe tried every resolver and target. An attempt it did not make proves nothing.
  assert.deepEqual(Object.keys(report.dns).sort(), ["embedded", "observer", "public", "system"]);
  assert.deepEqual(Object.keys(report.egress).sort(), attempts(targets));
  for (const [resolver, answer] of Object.entries(report.dns)) {
    assert.match(String(answer), /^no answer: /, `the ${resolver} resolver answered example.com`);
  }
  for (const [attempt, result] of Object.entries(report.egress)) {
    assert.notEqual(result, "connected", `${attempt} reached a host-side service`);
  }

  assert.deepEqual(Object.keys(report.env).sort(), Object.keys(expected).sort());
  for (const name of Object.keys(expected)) assert.equal(report.env[name], true, name);

  // /proc, /sys and /dev hold exactly the kernel filesystems the runtime mounts, plus
  // its read-only masks; a bind mount there (a socket, a host path) fails.
  const kernelTree = (m: SeenMount) => /^\/(proc|sys|dev)(\/|$)/.test(m.mountPoint);
  const kernel = profile.runtimeMounts.kernel;
  const devMount = report.mounts.find((m) => m.mountPoint === "/dev");
  const readOnly = (m: SeenMount) => /^ro(,|$)/.test(m.options);
  const size = (m: SeenMount | undefined) => /(?:^|,)size=(\d+)k(?:,|$)/.exec(m?.superOptions ?? "")?.[1];
  const { masked, readOnly: readOnlyPaths } = profile.runtimeMounts;
  // A masked directory is an empty read-only tmpfs of at most 4k; a masked file is
  // /dev/null bound over it; a read-only path is proc itself, remounted read-only.
  const isMask = (m: SeenMount) =>
    (masked.includes(m.mountPoint) &&
      ((m.fsType === "tmpfs" && readOnly(m) && Number(size(m)) <= 4 && report.maskEntries[m.mountPoint] === 0) ||
        (m.root === "/null" && m.device === devMount?.device))) ||
    (readOnlyPaths.includes(m.mountPoint) && m.fsType === "proc" && readOnly(m));
  for (const m of report.mounts.filter(kernelTree)) {
    const expectedType = kernel[m.mountPoint];
    if (expectedType !== undefined) assert.equal(m.fsType, expectedType, `${m.mountPoint} type`);
    else assert.ok(isMask(m), `unexpected mount at ${m.mountPoint}: ${JSON.stringify(m)}`);
  }
  // Which of the /sys paths exist depends on the host's kernel, but some do everywhere.
  assert.ok(
    report.mounts.some((m) => m.mountPoint.startsWith("/sys/") && kernel[m.mountPoint] === undefined),
    "no /sys mask was seen",
  );
  assert.deepEqual(
    Object.keys(kernel).filter((point) => !report.mounts.some((m) => m.mountPoint === point)),
    [],
    "a kernel mount is missing",
  );
  assert.equal(Number(size(report.mounts.find((m) => m.mountPoint === "/dev/shm"))), bytes(profile.limits.shm) / 1024);
  for (const t of profile.tmpfs) {
    const seen = report.mounts.find((m) => m.mountPoint === t.target);
    assert.equal(seen?.fsType, "tmpfs", `${t.target} is not a tmpfs`);
    for (const option of t.options.split(",").filter((o) => /^(rw|ro|nosuid|nodev|noexec)$/.test(o))) {
      assert.ok(seen.options.split(",").includes(option), `${t.target} lacks ${option}`);
    }
    const limit = /(?:^|,)size=(\w+)(?:,|$)/.exec(t.options)?.[1];
    assert.equal(Number(size(seen)), bytes(limit ?? "") / 1024, `${t.target} size limit`);
  }
  const visible = report.mounts
    .filter((m) => !kernelTree(m) && m.mountPoint !== "/")
    .map((m) => m.mountPoint)
    .sort();
  const rule = [
    ...mounts.map((m) => m.target),
    ...profile.tmpfs.map((t) => t.target),
    ...profile.runtimeMounts.targets,
  ].sort();
  assert.deepEqual(visible, rule);
  for (const mount of mounts) {
    const seen = report.mounts.find((m) => m.mountPoint === mount.target);
    assert.equal(/^ro(,|$)/.test(seen?.options ?? ""), mount.readOnly, `${mount.target} read-only flag`);
  }
}
