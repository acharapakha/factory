import { afterEach, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { Resources } from "../../packages/features/session/src/activities/host/cleanup.ts";
import { freshStarts } from "../../packages/features/session/src/activities/host/fresh-start.ts";
import { closeHostFixtures, fixtureHost } from "../../packages/features/session/tests/host-fixture.ts";

afterEach(closeHostFixtures);

it("restores a one-line edit when the unchanged base packs to more than 8 MiB", async () => {
  const { root, workspace, options, receipt } = fixtureHost();
  const kept = join(root, "kept");
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: workspace, env });
  const image = randomBytes(9 * 1024 * 1024);
  for (const dir of [workspace, kept]) {
    mkdirSync(dir);
    writeFileSync(join(dir, "image"), image);
  }
  writeFileSync(join(workspace, "file"), "before\n");
  writeFileSync(join(kept, "file"), "after\n");
  git("init", "-q", "--template=");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "base");
  const base = git("rev-parse", "HEAD").toString().trim();

  // Run only the workspace commands locally. Leave container cleanup to the fixture.
  const { containers } = options;
  const { exec } = containers;
  containers.exec = async (id, scope, command) => {
    const result = await exec(id, scope, command);
    if (!result.ok || command.workdir !== "/workspace") return result;
    const [program, ...args] = command.argv;
    const input = command.stdin;
    if (!program || (input && !(input instanceof Uint8Array))) expect.unreachable();
    const local = args.map((arg) => arg.replaceAll("/workspace", workspace).replaceAll("/kept", kept));
    const stdout = execFileSync(program, local, { cwd: workspace, env, input, maxBuffer: 16 * 1024 * 1024 });
    return { ...result, value: { ...result.value, stdout: Readable.from([stdout]) } };
  };
  const resources = new Resources(options, { receipt, image: options.image, workspace: "isolated_clone" });
  const { projectId, runId } = receipt;
  resources.network = { id: "network", name: "network", scope: { kind: "sandbox-network", projectId, runId } };
  const box = { runtime: containers, containerId: "writer", scope: resources.scope };
  const output = {
    ...options.output(receipt),
    projectId,
    activeValues: () => ({ provider: [], rotated: [], runToken: Buffer.from("test-token") }),
    quarantine: async () => {},
  };
  await freshStarts(options).recoverWork(resources, base, kept, base, { box, output });
  expect(readFileSync(join(workspace, "file"), "utf8")).toBe("after\n");
});
