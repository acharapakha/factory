import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { imageProgram, sandboxImage } from "../images.ts";
import { cleanHomes } from "./home.ts";
import { startCommand } from "./start-command.ts";
import { startMachine } from "./start-machine.ts";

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

describe("images", () => {
  afterEach(async () => {
    try {
      await cleanHomes();
    } finally {
      mock.restore();
    }
  });

  // Docker can report several repositories for one image. Only the pinned reference counts.
  it("a missing published image is pulled once by digest and inspected again", async () => {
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
  it("a present image needs neither a pull nor a build", async () => {
    for (const pin of [published, ""]) {
      const { calls, run } = programs(success(published));
      if ((await sandboxImage(undefined, run, "get", pin)).image !== published) expect.unreachable();
      expect(calls).toStrictEqual([inspect(pin || local)]);
    }
  });

  // Neither a local image nor the pull command's success proves what Docker stored.
  it("a wrong digest after the pull refuses the start", async () => {
    const { calls, run } = programs(success(other), success(published), success(`${published}0\n${other}`));
    const result = await sandboxImage(undefined, run, "get", published);
    if (result.image !== undefined) expect.unreachable();
    if (!result.problem?.includes(published)) expect.unreachable();
    if (!result.problem?.includes(other)) expect.unreachable();
    expect(calls).toStrictEqual([inspect(published), pull, inspect(published)]);
  });

  // A costly failure should leave the owner the reason without a retry or a screenful of progress.
  it("failed pulls and builds stop after one attempt and show the last lines", async () => {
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
  it("a missing local image is built once and inspected again", async () => {
    const { calls, run } = programs(absent, success(""), success(other));
    if ((await sandboxImage(undefined, run, "get", "")).image !== other) expect.unreachable();
    expect(calls).toStrictEqual([inspect(local), build, inspect(local)]);
  });

  // Rebuilding under the same store settings would still leave the image unusable.
  it("a local image without a digest keeps the containerd advice", async () => {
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
  it("the environment override wins even over a release", async () => {
    const { run } = programs();
    if ((await sandboxImage(other, run, "get", published)).image !== other) expect.unreachable();
    expect((await sandboxImage("", run, "get", published)).problem ?? "").toMatch(/FACTORY_SANDBOX_IMAGE is empty/);
  });

  // An update check or recovery must leave the image store alone.
  it("a look only inspects and says how to get the missing image", async () => {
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
  it("a program that hangs or can't start has failed, and says so", async () => {
    const child = Object.assign(new EventEmitter(), { pid: 123, stdout: new PassThrough(), stderr: new PassThrough() });
    const run = imageProgram(
      {},
      {
        start(file) {
          if (file === "no-such-program")
            queueMicrotask(() => {
              child.emit("error", new Error("ENOENT"));
              child.emit("close", null);
            });
          return child;
        },
        kill(pid, signal) {
          expect([pid, signal]).toStrictEqual([-123, "SIGKILL"]);
          child.emit("close", null, signal);
        },
      },
    );
    jest.useFakeTimers();
    let hanging: Awaited<ReturnType<typeof run>>;
    try {
      const pending = run("sleep", ["60"], 200);
      jest.advanceTimersByTime(200);
      hanging = await pending;
    } finally {
      jest.useRealTimers();
    }
    if (hanging.ok !== false) expect.unreachable();
    expect(hanging.output).toMatch(/Timed out after 0\.2 seconds/);
    // A silent Docker may have the image. A build would put another one in its place.
    const { calls, run: silent } = programs(hanging);
    expect((await sandboxImage(undefined, silent, "get", "")).problem ?? "").toMatch(
      /Could not inspect.*\n.*Timed out/,
    );
    expect(calls).toStrictEqual([inspect(local)]);
    const absentProgram = await run("no-such-program", [], 1000);
    if (absentProgram.ok !== false) expect.unreachable();
    expect(absentProgram.output).toMatch(/ENOENT/);
  });

  // Only a start that can go ahead should make the owner wait for a build.
  it("up builds once when only the image is missing and skips it without a project", async () => {
    const { at, root, env: base, system, calls, setRunning } = startMachine();
    const env = { ...base, FACTORY_SANDBOX_IMAGE: undefined, DOCKER_CONTEXT: "test", FACTORY_TOKEN: "private" };
    let built = false;
    let fail = false;
    let changesStack = false;
    system.image = (settings) => async (file, args) => {
      expect(settings.DOCKER_CONTEXT).toBe("test");
      expect(settings.FACTORY_TOKEN).toBeUndefined();
      if (args[0] === "image") {
        calls.push("image inspect");
        return built ? success(published) : absent;
      }
      expect([file, ...args]).toStrictEqual(["images/build.sh", "sandbox-base"]);
      calls.push("buildx build");
      if (fail) return failed("out of space");
      built = true;
      if (changesStack) setRunning('{"Service":"postgres","Health":"starting"}');
      return success("");
    };
    const run = (...args: string[]) => startCommand(args, env, system);
    const project = join(at.home, "project.yaml");
    const saved = join(root, "project");
    renameSync(project, saved);
    const missing = await run("up");
    expect(missing.status).toBe(1);
    expect(missing.stderr).toMatch(/project\.yaml/);
    expect(missing.stderr).not.toMatch(/sandbox-base/);
    expect(calls.join("\n")).not.toMatch(/buildx|pull/);

    renameSync(saved, project);
    expect((await run("resume")).stderr).toMatch(/There is no image sandbox-base:local/);
    expect(calls.join("\n")).not.toMatch(/buildx|pull/);

    fail = true;
    const update = await run("up", "--after-update");
    expect(update.status).toBe(1);
    expect(update.stderr).toMatch(/out of space/);
    expect(calls.filter((call) => call === "buildx build")).toHaveLength(1);

    fail = false;
    calls.length = 0;
    const start = await run("up");
    expect(start.stdout).toMatch(/Building .*few minutes/);
    expect(start.stderr).toMatch(/No login can be made/);
    expect(calls.filter((call) => /^(image inspect|buildx build|pull)/.test(call))).toStrictEqual([
      "image inspect",
      "buildx build",
      "image inspect",
    ]);

    built = false;
    changesStack = true;
    expect((await run("up")).stderr).toMatch(/stack changed while the sandbox image was prepared/);
  });
});
