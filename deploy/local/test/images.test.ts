import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { imageProgram, sandboxImage } from "../images.ts";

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
    if (inspecting) assert.match(args.join(" "), /\.RepoDigests/);
    else assert.equal(timeout, 30 * 60_000);
    calls.push([file, ...(inspecting ? args.slice(0, 3) : args)].join(" "));
    const answer = answers.shift();
    assert.ok(answer, `Unexpected call: ${calls.at(-1)}`);
    return answer;
  };
  return { calls, run };
}

// Docker can report several repositories for one image. Only the pinned reference counts.
test("a missing published image is pulled once by digest and inspected again", async (t) => {
  const { calls, run } = programs(absent, success(""), success(`${other}\n${published}\n`));
  const progress = t.mock.method(console, "log", (line: string) => {
    assert.deepEqual(calls, [inspect(published)]);
    assert.match(line, /Pulling .*few minutes/);
  });
  assert.equal((await sandboxImage(undefined, run, "get", published)).image, published);
  assert.equal(progress.mock.callCount(), 1);
  assert.deepEqual(calls, [inspect(published), pull, inspect(published)]);
});

// A cached digest must work offline, including on a checkout without a release.
test("a present image needs neither a pull nor a build", async () => {
  for (const pin of [published, ""]) {
    const { calls, run } = programs(success(published));
    assert.equal((await sandboxImage(undefined, run, "get", pin)).image, published);
    assert.deepEqual(calls, [inspect(pin || local)]);
  }
});

// Neither a local image nor the pull command's success proves what Docker stored.
test("a wrong digest after the pull refuses the start", async () => {
  const { calls, run } = programs(success(other), success(published), success(`${published}0\n${other}`));
  const result = await sandboxImage(undefined, run, "get", published);
  assert.equal(result.image, undefined);
  assert.ok(result.problem?.includes(published));
  assert.ok(result.problem?.includes(other));
  assert.deepEqual(calls, [inspect(published), pull, inspect(published)]);
});

// A costly failure should leave the owner the reason without a retry or a screenful of progress.
test("failed pulls and builds stop after one attempt and show the last lines", async () => {
  for (const pin of [published, ""]) {
    const { calls, run } = programs(absent, failed(`first line\n${"progress\n".repeat(30)}out of space\n`));
    const result = await sandboxImage(undefined, run, "get", pin);
    assert.equal(result.image, undefined);
    assert.match(result.problem ?? "", /out of space/);
    assert.doesNotMatch(result.problem ?? "", /first line/);
    assert.ok((result.problem ?? "").split("\n").length <= 21);
    assert.deepEqual(calls, [inspect(pin || local), pin ? pull : build]);
  }
});

// The checkout's script owns the build, and the launcher needs the resulting digest for setup.
test("a missing local image is built once and inspected again", async () => {
  const { calls, run } = programs(absent, success(""), success(other));
  assert.equal((await sandboxImage(undefined, run, "get", "")).image, other);
  assert.deepEqual(calls, [inspect(local), build, inspect(local)]);
});

// Rebuilding under the same store settings would still leave the image unusable.
test("a local image without a digest keeps the containerd advice", async () => {
  const { calls, run } = programs(success(""));
  const result = await sandboxImage(undefined, run, "get", "");
  assert.equal(
    result.problem,
    "Docker gives images built here no digest. Turn on its containerd image store and run: images/build.sh sandbox-base",
  );
  assert.deepEqual(calls, [inspect(local)]);
});

// A caller that has already chosen the image should need no access to the image store.
test("the environment override wins even over a release", async () => {
  const { run } = programs();
  assert.equal((await sandboxImage(other, run, "get", published)).image, other);
  assert.match((await sandboxImage("", run, "get", published)).problem ?? "", /FACTORY_SANDBOX_IMAGE is empty/);
});

// An update check or recovery must leave the image store alone.
test("a look only inspects and says how to get the missing image", async () => {
  for (const pin of [published, ""]) {
    const { calls, run } = programs(absent);
    const result = await sandboxImage(undefined, run, "look", pin);
    assert.match(
      result.problem ?? "",
      pin ? /Run: docker pull sandbox-base@sha256:a{64}/ : /Run: images\/build.sh sandbox-base/,
    );
    assert.deepEqual(calls, [inspect(pin || local)]);
  }
});

// A look must stay able to list everything that is missing, also when Docker hangs or isn't there.
test("a program that hangs or can't start has failed, and says so", async () => {
  const run = imageProgram({ PATH: "/bin:/usr/bin" });
  const hanging = await run("sleep", ["60"], 200);
  assert.equal(hanging.ok, false);
  assert.match(hanging.output, /Timed out after 0\.2 seconds/);
  // A silent Docker may have the image. A build would put another one in its place.
  const { calls, run: silent } = programs(hanging);
  assert.match((await sandboxImage(undefined, silent, "get", "")).problem ?? "", /Could not inspect.*\n.*Timed out/);
  assert.deepEqual(calls, [inspect(local)]);
  const absentProgram = await run("no-such-program", [], 1000);
  assert.equal(absentProgram.ok, false);
  assert.match(absentProgram.output, /ENOENT/);
});

// Only a start that can go ahead should make the owner wait for a build.
test("up builds once when only the image is missing and skips it without a project", async (t) => {
  const bin = mkdtempSync(join(tmpdir(), "image-tools-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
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
  const { at, root, env, run, put } = recoveryHome(t);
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
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /project\.yaml/);
  assert.doesNotMatch(missing.stderr, /sandbox-base/);
  assert.doesNotMatch(calls(), /buildx|pull/);

  renameSync(join(root, "project"), project);
  assert.match(run("resume").stderr, /There is no image sandbox-base:local/);
  assert.doesNotMatch(calls(), /buildx|pull/);

  put("fail-build", "");
  const update = run("up", "--after-update");
  assert.equal(update.status, 1);
  assert.match(update.stderr, /out of space/);
  assert.equal(calls().match(/^buildx build/gm)?.length, 1);

  rmSync(join(root, "fail-build"));
  put("calls", "");
  const start = run("up");
  assert.match(start.stdout, /Building .*few minutes/);
  assert.match(start.stderr, /No login can be made/);
  assert.deepEqual(calls().match(/^(image inspect|buildx build|pull)/gm), [
    "image inspect",
    "buildx build",
    "image inspect",
  ]);

  // Somebody starts the stack during the build. Taking it for this start's own would stop it at the end.
  rmSync(join(root, "../built"));
  put("other-stack", '{"Service":"postgres","Health":"starting"}');
  assert.match(run("up").stderr, /stack changed while the sandbox image was prepared/);
});
