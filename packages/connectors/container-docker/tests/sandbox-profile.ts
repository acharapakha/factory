// The container profile and how a probe's report is judged against it. Shared by the image tests,
// which start the image with the docker CLI, and the Docker connector's end-to-end suite.
import { expect } from "bun:test";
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
  expect(report.uid).not.toBe(0);
  expect(`${report.uid}:${report.gid}`).toBe(profile.user);
  if (report.rootWrite !== "EROFS") expect.unreachable();
  const rootMount = report.mounts.find((m) => m.mountPoint === "/");
  expect(rootMount?.options ?? "").toMatch(/^ro(,|$)/);
  if (report.capEff !== "0000000000000000") expect.unreachable();
  if (report.noNewPrivs !== "1") expect.unreachable();
  expect(report.seccomp, "a seccomp filter is on").toBe("2");
  // Our policy is the one loaded: its marker rule answers EOPNOTSUPP (95), and its
  // Docker-default rules deny keyctl with EPERM (1). See probe.mjs.
  expect(report.seccompMarker, "the seccomp marker rule is not in force: not our policy").toBe("-1 95");
  expect(report.keyctl, "keyctl was not denied with EPERM").toBe("-1 1");
  // On a host with AppArmor the daemon's default profile applies (an unreadable label: no AppArmor).
  if (!report.appArmor.startsWith("unreadable"))
    if (report.appArmor !== "docker-default (enforce)") expect.unreachable();
  // No process may create a namespace: no clone with any set of their flags, no unshare, and no clone3, whose
  // flags seccomp cannot see (ENOSYS, 38, so callers fall back to clone). And none may mount.
  const { clones, untraced, setupHere, ...syscalls } = report.namespaces;
  expect(Object.keys(clones).length, "15 subsets of four namespaces, 3 supersets, 3 more with a network one").toBe(21);
  for (const [set, answer] of Object.entries(clones)) expect(answer, `a clone with ${set}`).toBe("-1 1");
  expect(untraced).toStrictEqual({ plain: "ok", namespaces: "-1 1", withNetwork: "-1 1" });
  expect(syscalls).toStrictEqual({ unshareUser: "-1 1", clone3: "-1 38", mountHere: "-1 1" });
  expect(setupHere).toStrictEqual({
    mountSetattr: "-1 1",
    pivotRoot: "-1 1",
    umount: "-1 1",
    sethostname: "-1 1",
    setns: "-1 1",
  });
  expect(report.pidsMax).toBe(String(limits.pids));
  expect(report.memoryMax).toBe(String(limits.memoryBytes));
  expect(report.cpuMax).toBe(`${limits.cpus * 100_000} 100000`);

  // The probe tried every resolver and target. An attempt it did not make proves nothing.
  expect(Object.keys(report.dns).sort()).toStrictEqual(["embedded", "observer", "public", "system"]);
  expect(Object.keys(report.egress).sort()).toStrictEqual(attempts(targets));
  for (const [resolver, answer] of Object.entries(report.dns)) {
    expect(String(answer), `the ${resolver} resolver answered example.com`).toMatch(/^no answer: /);
  }
  for (const [attempt, result] of Object.entries(report.egress)) {
    expect(result, `${attempt} reached a host-side service`).not.toBe("connected");
  }

  expect(Object.keys(report.env).sort()).toStrictEqual(Object.keys(expected).sort());
  for (const name of Object.keys(expected)) expect(report.env[name], name).toBe(true);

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
    if (expectedType !== undefined) expect(m.fsType, `${m.mountPoint} type`).toBe(expectedType);
    else if (!isMask(m)) expect.unreachable(`unexpected mount at ${m.mountPoint}: ${JSON.stringify(m)}`);
  }
  // Which of the /sys paths exist depends on the host's kernel, but some do everywhere.
  if (!report.mounts.some((m) => m.mountPoint.startsWith("/sys/") && kernel[m.mountPoint] === undefined))
    expect.unreachable("no /sys mask was seen");
  expect(
    Object.keys(kernel).filter((point) => !report.mounts.some((m) => m.mountPoint === point)),
    "a kernel mount is missing",
  ).toStrictEqual([]);
  expect(Number(size(report.mounts.find((m) => m.mountPoint === "/dev/shm")))).toBe(bytes(profile.limits.shm) / 1024);
  for (const t of profile.tmpfs) {
    const seen = report.mounts.find((m) => m.mountPoint === t.target);
    expect(seen?.fsType, `${t.target} is not a tmpfs`).toBe("tmpfs");
    for (const option of t.options.split(",").filter((o) => /^(rw|ro|nosuid|nodev|noexec)$/.test(o))) {
      if (!seen.options.split(",").includes(option)) expect.unreachable(`${t.target} lacks ${option}`);
    }
    const limit = /(?:^|,)size=(\w+)(?:,|$)/.exec(t.options)?.[1];
    expect(Number(size(seen)), `${t.target} size limit`).toBe(bytes(limit ?? "") / 1024);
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
  expect(visible).toStrictEqual(rule);
  for (const mount of mounts) {
    const seen = report.mounts.find((m) => m.mountPoint === mount.target);
    expect(/^ro(,|$)/.test(seen?.options ?? ""), `${mount.target} read-only flag`).toBe(mount.readOnly);
  }
}
