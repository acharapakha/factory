// Starts each sandbox image with images/sandbox-base/profile.json, as the container runtime
// will, and checks from inside what an agent would see (P04-T01 done-when, P04 §7).
// Needs docker and the images built by images/build.sh (tagged <name>:local).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const imagesDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const IMAGES = ["sandbox-base", "sandbox-agy", "sandbox-claude", "sandbox-codex"] as const;
type ImageName = (typeof IMAGES)[number];
const MODES = ["native_isolated", "proxy_injected"] as const;
type Mode = (typeof MODES)[number];
type PerImage<T> = Readonly<Record<ImageName, T>>;
type Env = Readonly<Record<string, string>>;

interface Mount {
  readonly source: string;
  readonly target: string;
  readonly readOnly: boolean;
}

interface Profile {
  readonly user: string;
  readonly readOnlyRootFilesystem: boolean;
  readonly tmpfs: readonly { readonly target: string; readonly options: string }[];
  readonly capDrop: readonly string[];
  readonly noNewPrivileges: boolean;
  readonly seccomp: "default";
  readonly limits: { readonly pids: number; readonly memory: string; readonly cpus: number };
  readonly network: { readonly mode: "per-run-internal"; readonly name: string; readonly dns: "none" };
  readonly hostname: string;
  readonly entrypoint: string;
  readonly configRewrite: { readonly templates: string; readonly files: PerImage<readonly string[]> };
  readonly environment: {
    readonly image: PerImage<Env>;
    readonly run: Env;
    readonly placeholders: Readonly<Record<Mode, PerImage<readonly string[]>>>;
    readonly runtime: Env;
  };
  readonly mounts: readonly Mount[];
  readonly runtimeMounts: { readonly targets: readonly string[] };
}

interface ProbeReport {
  readonly uid: number;
  readonly gid: number;
  readonly capEff: string;
  readonly noNewPrivs: string;
  readonly seccomp: string;
  readonly rootWrite: string;
  readonly mounts: readonly { readonly mountPoint: string; readonly options: string; readonly fsType: string }[];
  readonly env: Env;
  readonly dns: Readonly<Record<"system" | "embedded" | "public", unknown>>;
  readonly pidsMax: string;
  readonly memoryMax: string;
  readonly cpuMax: string;
  readonly setid: readonly string[];
}

const profile: Profile = JSON.parse(readFileSync(join(imagesDir, "sandbox-base", "profile.json"), "utf8"));

const fill = (template: string, values: Env): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`profile placeholder {${key}} has no value`);
    return value;
  });

const docker = (args: readonly string[], input?: string): string => {
  const run = spawnSync("docker", args, { encoding: "utf8", input, timeout: 120_000 });
  assert.equal(run.status, 0, `docker ${args.slice(0, 2).join(" ")} failed: ${run.stderr}`);
  return run.stdout;
};

/** The run's environment: exactly the profile's allowlist, never the parent's. */
const runEnv = (image: ImageName, mode: Mode, values: Env): Env => ({
  ...Object.fromEntries(Object.entries(profile.environment.run).map(([name, v]) => [name, fill(v, values)])),
  ...Object.fromEntries(profile.environment.placeholders[mode][image].map((name) => [name, `PLACEHOLDER-${name}`])),
});

/** `docker run` arguments for the profile (the container runtime's translation, P17). */
const runArgs = (image: ImageName, mode: Mode, values: Env): string[] => [
  "run",
  "--rm",
  "-i",
  "--user",
  profile.user,
  ...(profile.readOnlyRootFilesystem ? ["--read-only"] : []),
  ...profile.tmpfs.flatMap((t) => ["--tmpfs", `${t.target}:${t.options}`]),
  ...profile.capDrop.flatMap((cap) => ["--cap-drop", cap]),
  ...(profile.noNewPrivileges ? ["--security-opt", "no-new-privileges"] : []),
  "--pids-limit",
  String(profile.limits.pids),
  "--memory",
  profile.limits.memory,
  "--cpus",
  String(profile.limits.cpus),
  "--network",
  fill(profile.network.name, values),
  "--hostname",
  profile.hostname,
  "--entrypoint",
  profile.entrypoint,
  ...profile.mounts.flatMap((m) => [
    "--mount",
    `type=bind,source=${fill(m.source, values)},target=${m.target}${m.readOnly ? ",readonly" : ""}`,
  ]),
  ...Object.entries(runEnv(image, mode, values)).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
  `${image}:local`,
  "node",
  "--input-type=module",
  "-",
];

/** Docker's memory size ("4g") in bytes. */
const bytes = (size: string): number => {
  const match = /^(\d+)([kmg])$/.exec(size);
  if (match === null) throw new Error(`unsupported memory size in profile: ${size}`);
  return Number(match[1]) * 1024 ** ("kmg".indexOf(match[2] ?? "") + 1);
};

const runId = randomUUID().slice(0, 8);
const root = mkdtempSync(join(tmpdir(), "sandbox-test-"));
const probe = readFileSync(join(imagesDir, "test", "probe.mjs"), "utf8");
const network = fill(profile.network.name, { runId });

// Every directory the sandbox user writes to is world-writable here; in production,
// provisioning creates them owned by that uid.
const dir = (path: string): string => {
  mkdirSync(path, { recursive: true });
  chmodSync(path, 0o777);
  return path;
};

before(() => {
  docker(["network", "create", "--internal", network]);
});

after(() => {
  // On Linux the host user cannot remove what the sandbox uid wrote into directories it
  // created: this test-only cleanup container runs as root, with the temp folder only.
  const mount = `type=bind,source=${root},target=/r`;
  spawnSync("docker", [
    "run",
    "--rm",
    "--user",
    "0:0",
    "--mount",
    mount,
    "--entrypoint",
    "rm",
    "sandbox-base:local",
    "-rf",
    "/r/runs",
    "/r/homes",
  ]);
  rmSync(root, { recursive: true, force: true });
  spawnSync("docker", ["network", "rm", network]);
});

for (const image of IMAGES) {
  describe(image, () => {
    for (const mode of MODES) {
      const assignmentId = `${image}-${mode}`;
      const values: Env = {
        runId,
        runsRoot: root,
        harnessHomeRoot: join(root, "homes"),
        provider: image,
        assignmentId,
        caBundle: join(root, "bundle.pem"),
        runToken: "run-token-placeholder",
        proxyIp: "192.0.2.10",
        gatewayUrl: "http://192.0.2.10:8443/mcp",
      };

      // Why: this is P04-T01's done-when. Each property is the sandbox boundary an agent
      // must not cross (§7): a root uid, a writable root, any capability, setuid paths,
      // a resolver for chosen names (SR-09), an inherited environment (SR-01) or an
      // extra mount (A8 §3.5) would each open a credential vector of §8.
      test(`${mode}: the profile holds from inside the container`, () => {
        const workspace = dir(join(root, "runs", runId, "workspace"));
        const home = dir(join(root, "homes", image, assignmentId));
        writeFileSync(values.caBundle ?? "", "test bundle, not a certificate\n");
        // An agent's earlier edit to each rewritten config file, which must not survive a start.
        // native_isolated runs plant an edited file; proxy_injected runs plant the file's top
        // directory as a symlink into the workspace, which the hook must remove, not follow.
        const decoys: string[] = [];
        for (const file of profile.configRewrite.files[image]) {
          if (mode === "native_isolated") {
            dir(dirname(join(home, file)));
            writeFileSync(join(home, file), "mutated by the agent\n", { mode: 0o666 });
          } else {
            const [top = "", ...rest] = file.split("/");
            const decoy = `decoy-${image}-${top}`;
            const decoyFile = join(workspace, decoy, ...rest);
            dir(dirname(decoyFile));
            writeFileSync(decoyFile, "planted by the agent\n", { mode: 0o666 });
            symlinkSync(`/workspace/${decoy}`, join(home, top));
            decoys.push(decoyFile);
          }
        }

        const report: ProbeReport = JSON.parse(docker(runArgs(image, mode, values), probe));

        assert.notEqual(report.uid, 0);
        assert.equal(`${report.uid}:${report.gid}`, profile.user);
        assert.equal(report.rootWrite, "EROFS");
        const rootMount = report.mounts.find((m) => m.mountPoint === "/");
        assert.match(rootMount?.options ?? "", /^ro(,|$)/);
        assert.equal(report.capEff, "0000000000000000");
        assert.equal(report.noNewPrivs, "1");
        assert.equal(report.seccomp, "2", "the default seccomp filter is on");
        assert.deepEqual(report.setid, []);
        assert.equal(report.pidsMax, String(profile.limits.pids));
        assert.equal(report.memoryMax, String(bytes(profile.limits.memory)));
        assert.equal(report.cpuMax, `${profile.limits.cpus * 100_000} 100000`);

        for (const [resolver, answer] of Object.entries(report.dns)) {
          assert.match(String(answer), /^no answer: /, `the ${resolver} resolver answered example.com`);
        }

        const imageEnv = { ...profile.environment.image["sandbox-base"], ...profile.environment.image[image] };
        const expected = { ...imageEnv, ...runEnv(image, mode, values), ...profile.environment.runtime };
        assert.deepEqual(Object.keys(report.env).sort(), Object.keys(expected).sort());
        for (const [name, value] of Object.entries(expected)) {
          if (value !== "*") assert.equal(report.env[name], value, name);
        }

        // Bind mounts and tmpfs outside the kernel's own /proc, /sys and /dev trees.
        // Under /proc, /sys and /dev only the kernel's own filesystems may appear (a bind
        // mount there, such as a socket or a host path, has its host's type and fails).
        const kernelTree = (m: { readonly mountPoint: string }) => /^\/(proc|sys|dev)(\/|$)/.test(m.mountPoint);
        const kernelTypes = new Set(["proc", "sysfs", "cgroup", "cgroup2", "devpts", "mqueue", "tmpfs"]);
        assert.deepEqual(
          report.mounts.filter((m) => kernelTree(m) && !kernelTypes.has(m.fsType)),
          [],
          "unexpected mount under /proc, /sys or /dev",
        );
        const visible = report.mounts
          .filter((m) => !kernelTree(m) && m.mountPoint !== "/")
          .map((m) => m.mountPoint)
          .sort();
        const rule = [
          ...profile.mounts.map((m) => m.target),
          ...profile.tmpfs.map((t) => t.target),
          ...profile.runtimeMounts.targets,
        ].sort();
        assert.deepEqual(visible, rule);
        for (const mount of profile.mounts) {
          const seen = report.mounts.find((m) => m.mountPoint === mount.target);
          assert.equal(/^ro(,|$)/.test(seen?.options ?? ""), mount.readOnly, `${mount.target} read-only flag`);
        }

        for (const file of profile.configRewrite.files[image]) {
          assert.equal(
            readFileSync(join(home, file), "utf8"),
            readFileSync(join(imagesDir, image, "harness", file), "utf8"),
            `${file} was not rewritten before the process started`,
          );
          assert.ok(
            lstatSync(join(home, file.split("/")[0] ?? "")).isDirectory(),
            `${file}: a planted symlink survived`,
          );
        }
        for (const decoy of decoys) {
          assert.equal(readFileSync(decoy, "utf8"), "planted by the agent\n", `${decoy} was written through a symlink`);
        }
      });
    }
  });
}
