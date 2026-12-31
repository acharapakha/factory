import { afterEach, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { digestBytes } from "../../packages/contracts/src/digest.ts";
import { Resources } from "../../packages/features/session/src/activities/host/cleanup.ts";
import { freshStarts } from "../../packages/features/session/src/activities/host/fresh-start.ts";
import { mirror, reviewChanges } from "../../packages/features/session/src/activities/host/git.ts";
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

// Why: a patch can't be laid over a file that the target deleted or renamed, and the finished work was then lost.
it("lays a finished change over its new target as a merge with every conflict in it", async () => {
  const { workspace, options, receipt } = fixtureHost();
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: workspace, env }).toString().trim();
  const write = (name: string, text: string) => writeFileSync(join(workspace, name), text);
  const commit = (message: string) => {
    git("add", ".");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  mkdirSync(workspace);
  git("init", "-q", "--template=");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  const lines = ["one", "two", "three", "four", "five", "six"];
  write("file", "base\n");
  write("gone", "base\n");
  write("old-name", `${lines.join("\n")}\n`);
  const kept = commit("base");
  write("dropped", "dropped by the target\n");
  const base = commit("dropped");
  write("file", "mine\n");
  write("gone", "mine\n");
  write("old-name", `${lines.join("\n")}\nseven\n`);
  write("new", "new\n");
  const finished = commit("Finished work");
  git("update-ref", "refs/factory/finished", finished);
  // The target was rewritten and no longer holds the commit that the change began with.
  git("reset", "-q", "--hard", kept);
  write("file", "theirs\n");
  git("rm", "-q", "gone");
  git("mv", "old-name", "new-name");
  const target = commit("target");

  const { containers } = options;
  const { exec } = containers;
  containers.exec = async (id, scope, command) => {
    const result = await exec(id, scope, command);
    // Every other command is the container's own clean-up, which must not run here.
    if (!result.ok || command.workdir !== "/workspace") return result;
    const [program, ...args] = command.argv;
    const input = command.stdin;
    if (!program || (input && !(input instanceof Uint8Array))) expect.unreachable();
    const stdout = execFileSync(program, args, { cwd: workspace, env, input });
    return { ...result, value: { ...result.value, stdout: Readable.from([stdout]) } };
  };
  const { scope } = new Resources(options, { receipt, image: options.image, workspace: "isolated_clone" });
  const box = { runtime: containers, containerId: "writer", scope };
  const { result, note } = await freshStarts(options).goOn(box, target, digestBytes(Buffer.from("diff")), base);
  expect(result).toEqual({ variant: "applied" });
  expect(note).toContain("Leave the rest of the change as it is and commit.");
  expect(git("status", "--porcelain").split("\n").sort()).toEqual(["A  new", "DU gone", "M  new-name", "UU file"]);
  expect(readFileSync(join(workspace, "file"), "utf8")).toMatch(/<<<<<<<.*theirs.*mine.*>>>>>>>/s);
  expect(readFileSync(join(workspace, "new-name"), "utf8")).toEndWith("six\nseven\n");

  // The resolution is one commit on the target, without the commits of the finished change.
  // The file that the target deleted stays as the change left it.
  write("file", "theirs and mine\n");
  const resolved = commit("resolved");
  expect(git("rev-list", "--parents", "-1", "HEAD")).toBe(`${resolved} ${target}`);

  const path = join(workspace, ".git");
  const previous = { path, head: finished, base };
  const { files, conflictTree } = await reviewChanges(previous, { path, head: resolved, target });
  expect(files?.map(({ path }) => path)).toEqual(["file", "gone"]);
  // The reviewer's clone has to arrive at the same tree, without touching its index or files.
  const clone = mirror(path, target.length);
  const merged = await clone.merge(target, finished, base);
  if (!("clashes" in merged)) expect.unreachable();
  expect(await clone.markClashes(target, finished, resolved, merged.tree, merged.clashes)).toBe(conflictTree ?? "");
  expect(git("status", "--porcelain")).toBe("");
});
