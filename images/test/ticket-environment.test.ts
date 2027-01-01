import { expect, it } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { projectImages } from "../../apps/runner/src/bindings/environment.ts";
import { dockerRuntime } from "../../packages/connectors/container-docker/src/index.ts";
import { workspaceClone } from "../../packages/connectors/workspace-clone/src/index.ts";
import { environmentOfFile } from "../../packages/features/projects/src/activities/host/index.ts";
import {
  environmentBuildFile,
  parseEnvironmentBuild,
  requestEnvironment,
  ticketEnvironment,
} from "../../packages/features/session/src/activities/host/index.ts";
import { fixtureHost } from "../../packages/features/session/tests/host-fixture.ts";
import type { ContainerRuntimeResult } from "../../packages/ports/src/container-runtime/index.ts";

const node = "node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e";
const available = spawnSync("docker", ["info"]).status === 0;
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
function value<T>(answer: ContainerRuntimeResult<T>) {
  if (!answer.ok) throw Error(JSON.stringify(answer.error));
  return answer.value;
}

function repository(path: string, base: string) {
  mkdirSync(path);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", path, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    }).trim();
  git("init", "--quiet", "--template=", "--initial-branch=main");
  return (command: string) => {
    writeFileSync(join(path, "Dockerfile"), `FROM ${base}\nUSER 0:0\nRUN ${command}\n`);
    git("add", "Dockerfile");
    git("commit", "-qm", "Change the sandbox");
    return git("rev-parse", "HEAD");
  };
}

async function startProxy(settings: string, cleanup: AsyncDisposableStack) {
  mkdirSync(settings);
  chmodSync(settings, 0o755);
  const containerId = docker(
    ...["run", "-d", "--user", "10002:10002", "--read-only", "--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges", "--sysctl", "net.ipv4.ip_forward=0"],
    ...["-v", `${join(import.meta.dirname, "../../apps/proxy")}:/app:ro`, "-v", `${settings}:/settings:ro`],
    ...["-e", "FACTORY_PROXY_SETTINGS=/settings", node, "node", "/app/src/main.ts"],
  );
  cleanup.defer(() => {
    docker("rm", "-f", containerId);
  });
  for (let i = 0; i < 100; i++) {
    if (docker("logs", containerId).includes('"ready":true'))
      return { containerId, settingsFile: join(settings, "settings.json") };
    await pause(100);
  }
  throw Error(docker("logs", containerId));
}

// Why: the image built for admission must actually start under the runner's sandbox policy after the branch moves.
it.skipIf(!available && !process.env.CI)(
  "pins a Git revision through the runner and reports the end of a refused Docker build",
  async () => {
    if (!available) throw Error("The images job requires a running Docker daemon.");
    const base = docker("image", "inspect", "--format", "{{index .RepoDigests 0}}", "sandbox-base:local");
    const dockerSocket = docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}").replace(
      /^unix:\/\//,
      "",
    );
    await using cleanup = new AsyncDisposableStack();
    const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "ticket-live-")));
    cleanup.defer(() => rmSync(dataRoot, { recursive: true, force: true }));
    const proxy = await startProxy(join(dataRoot, "settings"), cleanup);
    const instanceId = randomUUID();
    const runtime = (image: string) =>
      dockerRuntime({
        instanceId,
        dataRoot,
        socketPath: dockerSocket,
        proxyContainerId: proxy.containerId,
        profileDir: join(import.meta.dirname, "../sandbox-base"),
        imagePolicy: { mode: "manifest", approvedDigests: { "sandbox-base": [image] } },
      });
    const path = join(dataRoot, "repo");
    const commit = repository(path, base);
    const target = { itemId: "work", repository: "repo", baseRevision: commit(`echo ${instanceId} > /marker`) };
    const { options, root, receipt, pins, launch } = fixtureHost(join(dataRoot, "host"));
    const log: string[] = [];
    const report = (line: string) => log.push(line);
    const environmentSettings = { run: "container", dockerfile: "Dockerfile" } as const;
    const imagesFor = (
      environment: typeof environmentSettings & { instructions?: string } = environmentSettings,
      projectFile?: string,
    ) =>
      projectImages(
        {
          image: base,
          dockerSocket,
          environment,
          ...(projectFile && { proxy: { projectFile, hosts: [], idFile: "", settingsFile: proxy.settingsFile } }),
        },
        root,
        {
          readLaunch: async () => ({
            ...pins,
            itemId: target.itemId,
            receipt,
            content: launch,
            profileId: "profile",
            factoryTools: [],
          }),
        },
        runtime,
        report,
      );
    let checkouts = 0;
    const host = {
      ...options,
      image: base,
      containers: value(runtime(base)),
      workspace: workspaceClone({ dataRoot }),
      proxy,
      async repository() {
        checkouts++;
        return { path, hosts: [] as string[] };
      },
      report,
      progress: report,
    };
    const scanner = { scan: async () => ({ ok: true as const, value: [] }) };
    const images = imagesFor();
    await using service = new AsyncDisposableStack();
    await images.serve(host, scanner, randomUUID(), service);
    expect(await requestEnvironment(root, target), log.join("\n")).toBe(true);
    const pin = await ticketEnvironment(root, target.itemId);
    if (!pin?.image.startsWith("factory-environment-")) expect.unreachable("Missing built image");
    cleanup.defer(() => {
      docker("image", "rm", pin.image);
    });
    const baseRevision = commit("for i in $(seq 1 30); do echo build-line-$i; done; exit 1");
    expect(await requestEnvironment(root, target)).toBe(true);
    expect(await requestEnvironment(root, { ...target, baseRevision })).toBe(false);
    expect(checkouts).toBe(1);
    expect(await ticketEnvironment(root, target.itemId)).toEqual(pin);
    expect(await images.image(target.itemId)).toBe(pin.image);
    const { environment } = await images.readLaunch(receipt);
    if (!environment) expect.unreachable("Missing launch environment");
    const { containers, image } = environment;
    expect(image).toBe(pin.image);
    const { projectId } = options;
    const runId = randomUUID();
    const network = value(
      await containers.createNetwork({ operationId: "network", scope: { kind: "sandbox-network", projectId, runId } }),
    );
    cleanup.defer(async () => value(await containers.removeNetwork(network.id, network.scope)));
    const scope = { kind: "sandbox", projectId, runId, assignmentId: "check" } as const;
    const box = value(
      await containers.createSandbox({
        operationId: "create",
        scope,
        image,
        networkId: network.id,
        workspace: "none",
        temporaryHome: true,
        env: {},
        profileClass: "sandbox-base",
        provider: "claude",
      }),
    );
    cleanup.defer(async () => value(await containers.remove(box.id, scope, { force: true })));
    value(await containers.start(box.id, scope));
    expect(docker("exec", box.id, "cat", "/marker")).toBe(instanceId);

    log.length = 0;
    expect(await requestEnvironment(root, { ...target, itemId: "broken", baseRevision })).toBe(false);
    expect(log).toContain("environment_refused");
    expect(log.join("\n")).toContain("build-line-29\\nbuild-line-30");
    expect(log.join("\n")).not.toContain("build-line-10");
    expect(await ticketEnvironment(root, "broken")).toBeUndefined();

    await service.disposeAsync();
    const file = join(dataRoot, "project.yaml");
    const save = (extra = "") => {
      const text = `projectId: ${projectId}
configuration:
  configId: config
  repos: [{ repoId: repo, codeHostInstanceId: host, externalRepoId: remote, baseRef: main }]
  connectors: []
  profileImports: []
environment: { dockerfile: Dockerfile${extra} }
`;
      writeFileSync(file, text, { mode: 0o600 });
      const revision = environmentOfFile(text, projectId)?.revision;
      if (!revision) throw new Error("Missing environment revision");
      return revision;
    };
    const status = (revision: string) => {
      try {
        return parseEnvironmentBuild(readFileSync(join(root, environmentBuildFile), "utf8"), revision);
      } catch {
        return undefined;
      }
    };
    async function finished(revision: string) {
      for (let attempt = 0; attempt < 400; attempt++) {
        const result = status(revision);
        if (result?.state === "failed" || result?.state === "built") return result;
        await pause(100);
      }
      throw new Error("The saved environment build did not finish.");
    }
    const broken = save();
    await using failedRunner = new AsyncDisposableStack();
    await imagesFor(environmentSettings, file).serve(host, scanner, randomUUID(), failedRunner);
    expect(await finished(broken)).toMatchObject({
      state: "failed",
      untrustedOutput: expect.stringContaining("Failed step"),
    });
    expect(await requestEnvironment(root, { ...target, itemId: "blocked", baseRevision })).toBe(false);
    expect(await ticketEnvironment(root, target.itemId)).toEqual(pin);

    await failedRunner.disposeAsync();
    const repairedRevision = commit(`echo ${instanceId} > /marker`);
    const fixed = save(', instructions: "# checked repair"');
    expect(status(fixed)).toBeUndefined();
    await using repairedRunner = new AsyncDisposableStack();
    await imagesFor({ ...environmentSettings, instructions: "# checked repair" }, file).serve(
      host,
      scanner,
      randomUUID(),
      repairedRunner,
    );
    expect(await finished(fixed)).toMatchObject({ state: "built" });
    expect(await requestEnvironment(root, { ...target, itemId: "repaired", baseRevision: repairedRevision })).toBe(
      true,
    );
    const repairedPin = await ticketEnvironment(root, "repaired");
    if (repairedPin && repairedPin.image !== pin.image)
      cleanup.defer(() => {
        docker("image", "rm", repairedPin.image);
      });
  },
  120_000,
);
