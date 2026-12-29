import { afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { imageProgram, sandboxImage } from "../images.ts";

afterEach(() => {
  mock.restore();
});

const published = `sandbox-base@sha256:${"a".repeat(64)}`;
const other = `sandbox-base@sha256:${"b".repeat(64)}`;
const local = "sandbox-base:local";
const inspect = (name: string) => `docker image inspect ${name}`;
const pull = `docker pull ${published}`;
const build = "images/build.sh sandbox-base";
const success = (stdout: string) => ({ ok: true, stdout, output: stdout });
const failed = (output: string) => ({ ok: false, stdout: "", output });
const absent = failed("No such image");

function programs(...answers: Awaited<ReturnType<ReturnType<typeof imageProgram>>>[]) {
  const calls: string[] = [];
  const run = async (file: string, args: string[], timeout: number) => {
    const inspecting = args[0] === "image";
    if (inspecting) expect(args.join(" ")).toMatch(/\.RepoDigests/);
    else expect(timeout).toBe(30 * 60_000);
    calls.push([file, ...(inspecting ? args.slice(0, 3) : args)].join(" "));
    const answer = answers.shift();
    if (!answer) expect.unreachable(`Unexpected call: ${calls.at(-1)}`);
    return answer;
  };
  return { calls, run };
}

// Docker can report several repositories for one image. Only the pinned reference counts.
test("a missing published image is pulled once by digest and inspected again", async () => {
  const { calls, run } = programs(absent, success(""), success(`${other}\n${published}\n`));
  const progress = spyOn(console, "log").mockImplementation((line: string) => {
    expect(calls).toStrictEqual([inspect(published)]);
    expect(line).toMatch(/Pulling .*few minutes/);
  });
  if ((await sandboxImage(undefined, run, "get", published)).image !== published) expect.unreachable();
  expect(progress.mock.calls.length).toBe(1);
  expect(calls).toStrictEqual([inspect(published), pull, inspect(published)]);
});

// A cached digest must work offline, including on a checkout without a release.
test("a present image needs neither a pull nor a build", async () => {
  for (const pin of [published, ""]) {
    const { calls, run } = programs(success(published));
    if ((await sandboxImage(undefined, run, "get", pin)).image !== published) expect.unreachable();
    expect(calls).toStrictEqual([inspect(pin || local)]);
  }
});

// Neither a local image nor the pull command's success proves what Docker stored.
test("a wrong digest after the pull refuses the start", async () => {
  const { calls, run } = programs(success(other), success(published), success(`${published}0\n${other}`));
  const result = await sandboxImage(undefined, run, "get", published);
  if (result.image !== undefined) expect.unreachable();
  if (!result.problem?.includes(published)) expect.unreachable();
  if (!result.problem?.includes(other)) expect.unreachable();
  expect(calls).toStrictEqual([inspect(published), pull, inspect(published)]);
});

// A costly failure should leave the owner the reason without a retry or a screenful of progress.
test("failed pulls and builds stop after one attempt and show the last lines", async () => {
  for (const pin of [published, ""]) {
    const { calls, run } = programs(absent, failed(`first line\n${"progress\n".repeat(30)}out of space\n`));
    const result = await sandboxImage(undefined, run, "get", pin);
    if (result.image !== undefined) expect.unreachable();
    expect(result.problem ?? "").toMatch(/out of space/);
    expect(result.problem ?? "").not.toMatch(/first line/);
    if (!((result.problem ?? "").split("\n").length <= 21)) expect.unreachable();
    expect(calls).toStrictEqual([inspect(pin || local), pin ? pull : build]);
  }
});

// The checkout's script owns the build, and the launcher needs the resulting digest for setup.
test("a missing local image is built once and inspected again", async () => {
  const { calls, run } = programs(absent, success(""), success(other));
  if ((await sandboxImage(undefined, run, "get", "")).image !== other) expect.unreachable();
  expect(calls).toStrictEqual([inspect(local), build, inspect(local)]);
});

// Rebuilding under the same store settings would still leave the image unusable.
test("a local image without a digest keeps the containerd advice", async () => {
  const { calls, run } = programs(success(""));
  const result = await sandboxImage(undefined, run, "get", "");
  if (
    result.problem !==
    "Docker gives images built here no digest. Turn on its containerd image store and run: images/build.sh sandbox-base"
  )
    expect.unreachable();
  expect(calls).toStrictEqual([inspect(local)]);
});

// A caller that has already chosen the image should need no access to the image store.
test("the environment override wins even over a release", async () => {
  const { run } = programs();
  if ((await sandboxImage(other, run, "get", published)).image !== other) expect.unreachable();
  expect((await sandboxImage("", run, "get", published)).problem ?? "").toMatch(/FACTORY_SANDBOX_IMAGE is empty/);
});

// An update check or recovery must leave the image store alone.
test("a look only inspects and says how to get the missing image", async () => {
  for (const pin of [published, ""]) {
    const { calls, run } = programs(absent);
    const result = await sandboxImage(undefined, run, "look", pin);
    expect(result.problem ?? "").toMatch(
      pin ? /Run: docker pull sandbox-base@sha256:a{64}/ : /Run: images\/build.sh sandbox-base/,
    );
    expect(calls).toStrictEqual([inspect(pin || local)]);
  }
});

// A look must stay able to list everything that is missing, also when Docker hangs or isn't there.
test("a program that hangs or can't start has failed, and says so", async () => {
  const run = imageProgram({ PATH: "/bin:/usr/bin" });
  const hanging = await run("sleep", ["60"], 200);
  if (hanging.ok !== false) expect.unreachable();
  expect(hanging.output).toMatch(/Timed out after 0\.2 seconds/);
  // A silent Docker may have the image. A build would put another one in its place.
  const { calls, run: silent } = programs(hanging);
  expect((await sandboxImage(undefined, silent, "get", "")).problem ?? "").toMatch(/Could not inspect.*\n.*Timed out/);
  expect(calls).toStrictEqual([inspect(local)]);
  const absentProgram = await run("no-such-program", [], 1000);
  if (absentProgram.ok !== false) expect.unreachable();
  expect(absentProgram.output).toMatch(/ENOENT/);
});

// Only a start that can go ahead should make the owner wait for a build.
test("up builds once when only the image is missing and skips it without a project", async () => {
  const bin = mkdtempSync(join(tmpdir(), "image-tools-"));
  onTestFinished(() => rmSync(bin, { recursive: true, force: true }));
  // The disposable checkout reads Compose settings when its module loads.
  const config = {
    services: {
      postgres: { environment: { POSTGRES_DB: "test" }, ports: [{ published: "5432" }] },
      temporal: { ports: [{ published: "7233" }] },
      "postgres-bootstrap": { environment: {} },
    },
    volumes: { "postgres-data": { name: "test" } },
  };
  writeFileSync(join(bin, "docker"), `#!/bin/sh\necho '${JSON.stringify(config)}'\n`, { mode: 0o700 });
  const path = process.env.PATH;
  process.env.PATH = bin;
  const { recoveryHome, repository, IMAGE } = await import("./home.ts").finally(() => {
    process.env.PATH = path;
  });
  const { at, root, env, run, put } = recoveryHome();
  Reflect.deleteProperty(env, "FACTORY_SANDBOX_IMAGE");
  Object.assign(env, { DOCKER_CONTEXT: "test", FACTORY_TOKEN: "private" });
  mkdirSync(join(root, "images"));
  copyFileSync(join(repository, "images/build.sh"), join(root, "images/build.sh"));
  put(
    "bin/docker",
    `#!/bin/sh
echo "$*" >> "$HOME/checkout/calls"
case "$1" in
  image|buildx) test "$DOCKER_CONTEXT" = test && test -z "$FACTORY_TOKEN" || exit 1 ;;
esac
case "$1 $2" in
  "compose config") cat "$HOME/checkout/config" ;;
  "compose ps") if test -f "$HOME/built" && test -f "$HOME/checkout/other-stack"; then cat "$HOME/checkout/other-stack"; fi ;;
  "context inspect") echo unix:///socket ;;
  "image inspect") test -f "$HOME/built" || exit 1; echo "${IMAGE}" ;;
  "buildx build")
    test "$PWD" = "$HOME/checkout/images" || exit 1
    if test -f "$HOME/checkout/fail-build"; then echo "out of space" >&2; exit 1; fi
    touch "$HOME/built" ;;
esac
`,
  );
  put("apps/api/src/main.ts", 'if (process.argv[2] === "login") process.exit(1);');
  const project = join(at.home, "project.yaml");
  renameSync(project, join(root, "project"));
  put("calls", "");
  const calls = () => readFileSync(join(root, "calls"), "utf8");
  const missing = run("up");
  if (missing.status !== 1) expect.unreachable();
  expect(missing.stderr).toMatch(/project\.yaml/);
  expect(missing.stderr).not.toMatch(/sandbox-base/);
  expect(calls()).not.toMatch(/buildx|pull/);

  renameSync(join(root, "project"), project);
  expect(run("resume").stderr).toMatch(/There is no image sandbox-base:local/);
  expect(calls()).not.toMatch(/buildx|pull/);

  put("fail-build", "");
  const update = run("up", "--after-update");
  if (update.status !== 1) expect.unreachable();
  expect(update.stderr).toMatch(/out of space/);
  if (calls().match(/^buildx build/gm)?.length !== 1) expect.unreachable();

  rmSync(join(root, "fail-build"));
  put("calls", "");
  const start = run("up");
  expect(start.stdout).toMatch(/Building .*few minutes/);
  expect(start.stderr).toMatch(/No login can be made/);
  expect(calls().match(/^(image inspect|buildx build|pull)/gm)).toStrictEqual([
    "image inspect",
    "buildx build",
    "image inspect",
  ]);

  // Somebody starts the stack during the build. Taking it for this start's own would stop it at the end.
  rmSync(join(root, "../built"));
  put("other-stack", '{"Service":"postgres","Health":"starting"}');
  expect(run("up").stderr).toMatch(/stack changed while the sandbox image was prepared/);
});
