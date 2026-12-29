// The workspace tools on a real Docker Engine, as an agent's CLI calls them: over HTTP with the run's token.
// It needs sandbox-base:local from images/build.sh. No login of any kind is used.
import { afterEach, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dockerRuntime } from "../../packages/connectors/container-docker/src/index.ts";
import { workspaceClone } from "../../packages/connectors/workspace-clone/src/index.ts";
import {
  emptyRunFolders,
  serveWorkspaceTools,
  type WorkspaceToolsOptions,
} from "../../packages/features/session/src/activities/host/index.ts";
import type { SandboxCreateSpec, SkillMount } from "../../packages/ports/src/container-runtime/index.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const socketPath =
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: this test runs directly, not as a cached task
  process.env.DOCKER_HOST?.replace(/^unix:\/\//, "") ??
  (process.platform === "darwin" ? join(homedir(), ".orbstack/run/docker.sock") : "/var/run/docker.sock");
const image = (name: string) => ({ tag: `${name}:local` });

function value<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown }) {
  if (!result.ok) expect.unreachable(JSON.stringify(result.error));
  return result.value;
}

function client(url: string, token: string) {
  let id = 0;
  const post = (body: unknown, signal?: AbortSignal) =>
    fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal && { signal }),
    });
  async function call(name: string, args: object, signal?: AbortSignal) {
    const reply = await post(
      { jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } },
      signal,
    );
    const { result } = JSON.parse(await reply.text());
    const text: unknown = result.content[0].text;
    if (!(typeof text === "string" && typeof result.isError === "boolean")) expect.unreachable();
    return { text, isError: Boolean(result.isError) };
  }
  /** What the frame holds, for a call that must succeed. */
  async function output(name: string, args: object) {
    const { text, isError } = await call(name, args);
    expect(isError, text).toBe(false);
    const inner = /<untrusted-output id="(\w+)">\n([\s\S]*)\n<\/untrusted-output id="\1">$/.exec(text)?.[2];
    if (!(inner !== undefined)) expect.unreachable(text);
    return inner;
  }
  async function refused(name: string, args: object, reason: RegExp) {
    const { text, isError } = await call(name, args);
    expect(isError, text).toBe(true);
    expect(text).toMatch(reason);
  }
  return { post, call, output, refused, lastId: () => id };
}

/** An engine with its own name and data folder, and runs that are removed with it. */
function engine() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "workspace-tools-")));
  const dataRoot = join(base, "data");
  const source = join(base, "source");
  for (const path of [dataRoot, source]) mkdirSync(path, { mode: 0o700 });
  const git = (...args: string[]) => execFileSync("git", ["-C", source, ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet");
  writeFileSync(join(source, "a.txt"), "one\ntwo\nthree\n");
  git("add", ".");
  git("-c", "user.name=a", "-c", "user.email=a@example.invalid", "commit", "--quiet", "-m", "one");
  const revision = git("rev-parse", "HEAD");
  const instanceId = `workspace-tools-${randomUUID()}`;
  const runtime = value(
    dockerRuntime({
      socketPath,
      dataRoot,
      instanceId,
      profileDir: resolve(import.meta.dirname, "../sandbox-base"),
      imagePolicy: {
        mode: "local_dev",
        localTrustedImages: {
          "sandbox-base": image("sandbox-base"),
        },
      },
    }),
  );
  const workspace = workspaceClone({ dataRoot });
  const ends: (() => Promise<unknown>)[] = [];
  registerTestCleanup(async () => {
    for (const end of ends.reverse()) await end();
    rmSync(base, { recursive: true, force: true });
  });

  async function start(
    runId: string,
    options: {
      readonly scan?: WorkspaceToolsOptions["scan"];
      readonly review?: WorkspaceToolsOptions["review"];
      readonly access?: SandboxCreateSpec["workspace"];
      readonly skills?: (folder: string) => readonly SkillMount[];
    } = {},
  ) {
    const ids = { projectId: "p", runId, assignmentId: "a" };
    const scope = { kind: "sandbox", ...ids } as const;
    const access = options.access ?? "isolated_clone";
    const { review } = options;
    const baseRevision = review?.headRevision ?? revision;
    const repository = access === "none" ? {} : { repository: { path: source, baseRevision } };
    const folders = value(await workspace.prepare({ scope: ids, ...repository }));
    const skills = options.skills?.(folders.skills);
    const network = value(
      await runtime.createNetwork({ operationId: "net", scope: { kind: "sandbox-network", projectId: "p", runId } }),
    );
    ends.push(() => runtime.removeNetwork(network.id, network.scope, { force: true }));
    const sandbox = {
      scope,
      provider: "claude",
      profileClass: "sandbox-base",
      image: "sandbox-base:local",
      networkId: network.id,
      workspace: access,
    } as const;
    const box = value(
      await runtime.createSandbox({
        ...sandbox,
        operationId: "box",
        env: {},
        limits: { memoryBytes: 512 * 1024 * 1024 },
        ...(skills && { skills }),
      }),
    );
    const { id } = box;
    ends.push(() => runtime.remove(id, scope, { force: true }));
    value(await runtime.start(id, scope));
    const token = randomBytes(32).toString("base64url");
    const scan = options.scan ?? (async () => undefined);
    const server = value(
      await serveWorkspaceTools({ runtime, containerId: id, scope, token, scan, ...(review && { review }) }),
    );
    ends.push(() => server.close());

    /** A program beside the tools, to look at the container or to interfere. */
    async function inside(script: string) {
      const handle = value(await runtime.exec(id, scope, { argv: ["bash", "-c", script], workdir: "/" }));
      let text = "";
      for await (const chunk of handle.stdout) text += Buffer.from(chunk).toString();
      return text.trim();
    }
    const processes = () =>
      inside(`for p in /proc/[0-9]*; do case \${p#/proc/} in 1|$$) ;; *) tr '\\0' ' ' < $p/cmdline; echo;; esac; done`);
    const alive = async () => value(await runtime.inspect(id, scope)).state === "running";
    return { ...client(server.url, token), server, token, folders, scope, id, sandbox, inside, processes, alive };
  }
  return { runtime, workspace, source, start, git };
}

const escapee = `setsid bash -c 'trap "" TERM INT HUP; while :; do sleep 1; done' &
(env -i setsid sleep 1001 &) ; nohup sleep 1002 >/dev/null 2>&1 & echo started; wait; sleep 1003`;

describe("workspace tools", () => {
  // A reviewer can't recover removed lines from the checkout when the middle of the diff is missing.
  it("a reviewer can read a large change in full one literal path at a time", async () => {
    const { source, start, git } = engine();
    const paths = ["*.txt", "--stat", `a long ${"name".repeat(20)}.txt`];
    function commit(text: string) {
      for (const path of paths) writeFileSync(join(source, path), text);
      git("add", ".");
      git("-c", "user.name=a", "-c", "user.email=a@example.invalid", "commit", "--quiet", "-m", "change");
      return git("rev-parse", "HEAD");
    }
    const baseRevision = commit("removed line\n".repeat(1500));
    const headRevision = commit("new\n");
    const run = await start("review", { access: "read_only_clone", review: { baseRevision, headRevision } });
    const pins = `${baseRevision} ${headRevision}`;
    const diff = `git diff ${pins}`;
    const whole = await run.call("run", { command: diff });
    expect(whole.text.split("\n")[0] ?? "").toMatch(/CUT:.*file by file/);
    const stat = await run.output("run", { command: `git diff --stat ${pins}` });
    let change = "";
    for (const path of paths) {
      if (!stat.includes(path)) expect.unreachable(stat);
      change += await run.output("run", { command: `${diff} -- ${path}` });
    }
    expect(change).toBe(`${git("diff", baseRevision, headRevision)}\n`);
  });

  // A change can mark its own source as binary. Reviewers still need both sides of the diff.
  it("a reviewer sees changes despite attributes, binary bytes and unusual paths", async () => {
    const { source, start, git } = engine();
    const commit = () => {
      git("-c", "user.name=a", "-c", "user.email=a@example.invalid", "commit", "--quiet", "-m", "change");
      return git("rev-parse", "HEAD");
    };
    writeFileSync(join(source, "café.ts"), "before\n");
    git("add", ".");
    const baseRevision = commit();
    writeFileSync(join(source, ".gitattributes"), "*.ts -diff\n");
    writeFileSync(join(source, "café.ts"), "after\n");
    writeFileSync(join(source, "nul.txt"), "left\0right\n");
    writeFileSync(join(source, "bytes.bin"), Buffer.from([0, 255, 0]));
    symlinkSync("a.txt", join(source, "link"));
    git("add", ".");
    git("update-index", "--chmod=+x", "a.txt");
    const headRevision = commit();
    const run = await start("review", { access: "read_only_clone", review: { baseRevision, headRevision } });
    const pins = `${baseRevision} ${headRevision}`;
    const diff = `git diff ${pins}`;
    const file = (path: string) => run.output("run", { command: `${diff} -- ${path}` });
    const whole = await run.output("run", { command: diff });
    expect(whole).toMatch(/-before\n\+after/);
    expect(whole).toMatch(/\+left\0right/);
    expect(await file("café.ts")).toMatch(/-before\n\+after/);
    expect(await file(".gitattributes")).toMatch(/\+\*\.ts -diff/);
    expect(await file("nul.txt")).toMatch(/\+left\0right/);
    expect(await file("bytes.bin")).toMatch(/\+\0\uFFFD\0/);
    expect(await file("a.txt")).toMatch(/old mode 100644\nnew mode 100755/);
    expect(await file("link")).toMatch(/new file mode 120000[\s\S]*\+a\.txt/);
    expect(await run.output("run", { command: `git diff --stat ${pins}` })).toMatch(/café\.ts/);
    expect(whole).toMatch(/a\/café\.ts/);
    await run.refused("run", { command: `${diff} -- cafe.ts` }, /no changed file.*ask_owner.*unsure/);
    await run.refused("run", { command: `${diff} -- ../outside` }, /Exit code 128/);
  });

  it("an agent works on its files through the tools and gets clear errors", async () => {
    const { output, call, refused } = await engine().start("r");
    expect(await output("read_file", { path: "a.txt" })).toBe("one\ntwo\nthree\n");
    if ((await call("write_file", { path: "new/deep/b.ts", content: "const a = 1;\n" })).text !== "Written.")
      expect.unreachable();
    // Replacement patterns such as $& must stay as they are.
    await call("edit_file", { path: "/workspace/new/deep/b.ts", old_text: "1", new_text: "'$&$1'" });
    expect(await output("run", { command: "cat new/deep/b.ts; git status --porcelain" })).toBe(
      "const a = '$&$1';\n?? new/\n",
    );
    expect(await output("search", { pattern: "t(wo|en)" })).toBe("./a.txt:2:two\n");
    expect(await output("search", { pattern: "a", files: "*.ts", path: "new" })).toBe(
      "./deep/b.ts:1:const a = '$&$1';\n",
    );
    if ((await call("search", { pattern: "nowhere" })).text !== "No line matches.") expect.unreachable();
    await refused("search", { pattern: "(" }, /not a valid/);
    await refused("read_file", { path: "gone.txt" }, /no such file/);
    await refused("read_file", { path: "new" }, /not a regular file/);
    await refused("edit_file", { path: "a.txt", old_text: "four", new_text: "" }, /does not occur/);
    await refused("edit_file", { path: "a.txt", old_text: "o", new_text: "" }, /more than once/);
    expect(await output("run", { command: "cat a.txt" })).toBe("one\ntwo\nthree\n");
    const failed = await call("run", { command: "echo out; echo err >&2; exit 3" });
    if (failed.isError !== true) expect.unreachable();
    expect((await call("run", { command: "-v" })).text.includes("option requires an argument")).toBe(false);
    expect(failed.text).toMatch(/^Exit code 3\.[\s\S]*\nout\nerr\n/);
  });

  // Why: one token per run is all that separates two agents on the same machine.
  it("a run's token opens only its own workspace, and the container holds no secret", async () => {
    const { start, source } = engine();
    const [one, two] = [await start("one"), await start("two")];
    await one.call("write_file", { path: "mine", content: "of run one" });
    await two.refused("read_file", { path: "mine" }, /no such file/);
    const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    if ((await client(one.server.url, two.token).post(list)).status !== 401) expect.unreachable();
    if ((await one.post(list)).status !== 200) expect.unreachable();

    const seen = await one.inside("env; ls -A /home/sandbox; cat /proc/self/mountinfo; cat /workspace/.git/config");
    for (const secret of [one.token, two.token, "sock", "insteadOf"])
      if (seen.includes(secret)) expect.unreachable(secret);
    // The kernel's own mount list names host folders, and nothing hides it. Nothing else may.
    const told = await one.inside("env; cat /etc/hosts; cd /workspace; find .git -type f -exec cat {} +");
    expect(told).toMatch(/refs\/heads\/work/);
    for (const path of [homedir(), one.folders.home, source]) if (told.includes(path)) expect.unreachable(path);
    expect(await one.inside("env | cut -d= -f1 | sort | tr '\\n' ' '")).toBe(
      "HOME HOSTNAME LANG NODE_COMPILE_CACHE NODE_VERSION PATH PWD SHLVL _",
    );
    expect(await one.inside("ls -A /home/sandbox")).toBe("");
  });

  // Why: a repository can carry any link, and its author chooses where it leads.
  it("no path leaves the workspace, also not through a link", async () => {
    const { output, call, refused, inside } = await engine().start("r");
    await inside(`cd /workspace && ln -s /etc/hostname file && ln -s /tmp folder && ln -s /tmp/new dangling &&
    ln -s a.txt good && ln -s loop loop && mkfifo pipe && echo old > /tmp/old && ln -s /tmp/old old`);
    const outside = /leads outside/;
    for (const path of ["../etc/hostname", "/etc/hostname", "file", "folder/old", "/proc/self/environ", "loop", "a\0b"])
      await refused("read_file", { path }, outside);
    for (const path of ["/tmp/x", "folder/x", "folder/deep/x", "dangling", "old", "../x", "/etc/factory/skills/x"])
      await refused("write_file", { path, content: "escaped" }, outside);
    await refused("edit_file", { path: "old", old_text: "old", new_text: "escaped" }, outside);
    await refused("search", { path: "folder", pattern: "." }, outside);
    await refused("read_file", { path: "pipe" }, /not a regular file/);
    expect(await inside("ls /tmp; cat /tmp/old")).toBe("node-compile-cache\nold\nold");
    // The search doesn't follow links either, and a link inside the workspace is fine.
    expect(await output("search", { pattern: "^o" })).toBe("./a.txt:1:one\n");
    await call("edit_file", { path: "good", old_text: "one", new_text: "1" });
    expect(await inside("cat /workspace/a.txt; readlink /workspace/good")).toBe("1\ntwo\nthree\na.txt");
  });

  // Why: a check of the path before its use loses against a process that swaps a folder for a link in between.
  it("a folder swapped for a link during a write never leads outside", async () => {
    const { runtime, start } = engine();
    const { call, inside, processes, id, scope } = await start("r");
    await inside("mkdir /tmp/out /workspace/real; ln -s /tmp/out /workspace/link");
    // While "dir" is missing, a write makes that folder itself. The swap then puts it away and goes on.
    const swap = `const fs=require("fs");process.chdir("/workspace");for(;;)try{
    fs.renameSync("real","dir");fs.renameSync("dir","real");fs.renameSync("link","dir");fs.renameSync("dir","link")
  }catch{try{fs.rmSync("dir",{recursive:true,force:true})}catch{}}`;
    value(await runtime.exec(id, scope, { argv: ["node", "-e", swap], workdir: "/" }));
    const answers = new Set<string>();
    // A slow machine can need many writes until one meets the swap.
    const end = Date.now() + 30_000;
    for (let i = 0; i < 60 || (answers.size < 2 && Date.now() < end); i++)
      answers.add((await call("write_file", { path: `dir/f${i}`, content: "x" })).text.slice(0, 40));
    expect(await inside("ls /tmp/out")).toBe("");
    expect(await processes(), "the swap has ended").toMatch(/renameSync/);
    if (!(answers.size > 1)) expect.unreachable(`the swap was never met: ${[...answers].join()}`);
  });

  // Why: ending the container is the engine's only way to end a command. It would end the agent's whole run.
  it("a time limit ends the command and all it started, and the container goes on", async () => {
    const { call, output, processes, alive } = await engine().start("r");
    const begun = Date.now();
    const { text, isError } = await call("run", { command: escapee, timeout_seconds: 2 });
    if (isError !== true) expect.unreachable();
    expect(text).toMatch(/^Error: the command was stopped at the time limit of 2 seconds[\s\S]*\nstarted\n/);
    if (!(Date.now() - begun < 10_000)) expect.unreachable();
    expect(await processes()).toBe("");
    if (!(await alive())) expect.unreachable();
    expect(await output("run", { command: "echo next" })).toBe("next\n");
  });

  for (const how of ["a cancel notice", "a lost connection", "closing the server"] as const) {
    it(`${how} ends the command and all it started, and the container goes on`, async () => {
      const run = await engine().start("r");
      const connection = new AbortController();
      const answer = run.call("run", { command: escapee }, connection.signal).catch(() => undefined);
      while (!(await run.processes()).includes("sleep 1002")) await new Promise((done) => setTimeout(done, 50));
      if (how === "closing the server") await run.server.close();
      else if (how === "a lost connection") connection.abort();
      else {
        const params = { requestId: run.lastId() };
        await run.post({ jsonrpc: "2.0", method: "notifications/cancelled", params });
        expect((await answer)?.text ?? "").toMatch(/cancelled/);
      }
      // A call waits for the one before it. Without a server there is nothing to wait for.
      if (how === "a lost connection") expect(await run.output("run", { command: "echo next" })).toBe("next\n");
      expect(await run.processes()).toBe("");
      if (!(await run.alive())) expect.unreachable();
      await answer;
    });
  }

  // Why: a process left behind could change files under a later call. Dead entries nobody collects would add up to the
  // process limit, and then no command could start.
  it("nothing outlives a finished command, however many it started", async () => {
    const { output, processes } = await engine().start("r");
    for (let i = 0; i < 4; i++)
      expect(
        await output("run", { command: "for i in {1..400}; do setsid sleep 1000 >/dev/null 2>&1 & done; echo done" }),
      ).toBe("done\n");
    expect(await processes()).toBe("");
  });

  it("a command that attacks the tools harms only its own container", async () => {
    const { start } = engine();
    const run = await start("r");
    const other = await start("other");
    if (
      (await run.call("run", { command: "sleep 1000 & kill -9 -1; sleep 1000", timeout_seconds: 2 })).isError !== true
    )
      expect.unreachable();
    expect(await run.processes()).toBe("");
    expect(await run.output("run", { command: "echo next" })).toBe("next\n");
    // It ends every program that comes to end it, so only the container's stop is left.
    const fight = "for i in 1 2 3 4; do setsid bash -c 'while :; do kill -9 -1; done' & done; wait";
    const { text } = await run.call("run", { command: `trap '' TERM; ${fight}`, timeout_seconds: 2 });
    if (await run.alive()) expect(await run.processes()).toBe("");
    else {
      expect(text).toMatch(/container is stopped/);
      await run.refused("read_file", { path: "a.txt" }, /container is stopped/);
    }
    await other.call("run", { command: "kill 1; sleep 5" });
    await other.refused("read_file", { path: "a.txt" }, /container is stopped/);
  });

  // Why: one endless output or huge file would fill the model's context and the host's memory.
  it("what is too large is cut or refused, and the answer says so", async () => {
    const { call, output, refused, alive } = await engine().start("r");
    const cut = await call("run", { command: "seq 1 100000" });
    expect(cut.text).toMatch(/^Exit code 0\. CUT: [\s\S]*\n1\n2\n[\s\S]*bytes are cut here[\s\S]*\n99999\n100000\n/);
    if (!(cut.text.length < 41_000)) expect.unreachable();
    const begun = Date.now();
    await refused("run", { command: "yes" }, /too much output/);
    if (!(Date.now() - begun < 60_000)) expect.unreachable();
    if (!(await alive())) expect.unreachable();

    await output("run", {
      command: "seq 1 20000 > long; head -c 1048577 /dev/zero | tr '\\0' x > big; printf '\\0' > bin; echo",
    });
    const part = await call("read_file", { path: "long" });
    const next = Number(/Go on with start_line (\d+)/.exec(part.text)?.[1]);
    if (!(part.text.includes(`\n${next - 1}\n`) && !part.text.includes(`\n${next}\n`))) expect.unreachable();
    expect(await output("read_file", { path: "long", start_line: next })).toMatch(new RegExp(`^${next}\n`));
    await refused("read_file", { path: "long", start_line: 99_999 }, /has only/);
    await refused("read_file", { path: "big" }, /larger than/);
    await refused("read_file", { path: "bin" }, /not UTF-8/);
    expect((await call("search", { pattern: "1" })).text).toMatch(/^CUT: /);
  });

  // Why: "no line matches" about a file that was never searched sends the agent the wrong way.
  it("a search that could not see everything says so", async () => {
    const { call, output } = await engine().start("r");
    await output("run", { command: "echo needle > z; echo needle > closed; chmod 000 closed; echo" });
    expect((await call("search", { pattern: "needle" })).text).toMatch(/^CUT: [\s\S]*z:1:needle/);
    expect((await call("search", { pattern: "nowhere" })).text).toMatch(/^CUT: /);
    // Just over the size limit, grep can be done before it is killed, and nobody can tell whether all of it arrived.
    // Far over it, the line is cut. The part is not shown, since the scan would not know half a value.
    for (const [size, expected] of [
      [1_055_000, /^CUT: /],
      [3_000_000, /^CUT: [^\n]*\n<[^\n]*>\n\n</],
    ] as const) {
      await output("run", { command: `mkdir -p l; head -c ${size} /dev/zero | tr '\\0' y > l/long; echo` });
      for (let i = 0; i < 3; i++) expect((await call("search", { pattern: "y", path: "l" })).text).toMatch(expected);
    }
    await output("run", { command: "rm -f closed z; mkdir d; head -c 700M /dev/zero | tr '\\0' x > d/a; echo" });
    expect((await call("search", { pattern: "needle", path: "d" })).text).toMatch(/^(CUT|Error): /);
  });

  it("a protected value is withheld from every tool's answer", async () => {
    const secret = `protected-${randomUUID()}`;
    const { call, refused } = await engine().start("r", {
      scan: async (bytes) => (Buffer.from(bytes).includes(secret) ? "exact_match" : undefined),
    });
    await call("write_file", { path: "s", content: `${"x\n".repeat(30_000)}${secret}\n` });
    // The value is past what would be shown of the file and of the output.
    for (const [name, args] of [
      ["read_file", { path: "s" }],
      ["search", { pattern: "protected" }],
      ["run", { command: "cat s; seq 1 6000" }],
    ] as const)
      await refused(name, args, /withheld/);
  });

  it("a checking run can't write, and skills are read but never changed", async () => {
    const { start } = engine();
    const sha = (text: string) => createHash("sha256").update(text).digest("hex");
    const run = await start("r", {
      access: "read_only_clone",
      skills: (folder) => {
        mkdirSync(join(folder, "review"), { mode: 0o755 });
        writeFileSync(join(folder, "review/SKILL.md"), "read me\n", { mode: 0o444 });
        return [{ skillId: "review", digest: `sha256:${sha(`${sha("read me\n")} - SKILL.md\n`)}` }];
      },
    });
    for (const path of ["a.txt", "new.txt", "new/a.txt"])
      await run.refused("write_file", { path, content: "" }, /read-only/);
    const skill = "/etc/factory/skills/review/SKILL.md";
    expect(await run.output("read_file", { path: skill })).toBe("read me\n");
    const attack = `chmod 777 ${skill}; echo x > ${skill}; echo x > a.txt; rm -rf ${skill}`;
    if ((await run.call("run", { command: attack })).isError !== true) expect.unreachable();
    expect(readFileSync(join(run.folders.skills, "review/SKILL.md"), "utf8")).toBe("read me\n");
    expect(readFileSync(join(run.folders.workspace ?? "", "a.txt"), "utf8")).toBe("one\ntwo\nthree\n");
  });

  // Why: the host can't open a folder the agent made private, and what stays there stays on the host.
  it("after a run its folders are emptied as the sandbox user and removed", async () => {
    const { runtime, workspace, start } = engine();
    const run = await start("r");
    const lock = "mkdir -p x/y && touch x/y/z && chmod 500 x/y && chmod 000 x && ln -s / link";
    await run.output("run", { command: `(${lock}) && cd ~ && (${lock}); echo` });
    await run.server.close();
    value(await runtime.remove(run.id, run.scope, { force: true }));
    expect(await workspace.remove(run.scope)).toStrictEqual({ ok: false, error: { kind: "not_emptied" } });
    value(await emptyRunFolders(runtime, run.sandbox));
    expect(readdirSync(run.folders.home)).toStrictEqual([]);
    value(await workspace.remove(run.scope));
    if (existsSync(run.folders.home)) expect.unreachable();
    expect(value(await runtime.listManaged({ projectId: "p", kind: "sandbox" })).containers).toStrictEqual([]);
  });

  // Why: without a repository there is no workspace folder to mount, and the home still has to go.
  it("a run without a workspace is emptied and removed too", async () => {
    const { runtime, workspace, start } = engine();
    const run = await start("r", { access: "none" });
    await run.inside("mkdir -p ~/x/y && touch ~/x/y/z && chmod 000 ~/x");
    value(await run.server.close());
    value(await runtime.remove(run.id, run.scope, { force: true }));
    expect(await workspace.remove(run.scope)).toStrictEqual({ ok: false, error: { kind: "not_emptied" } });
    value(await emptyRunFolders(runtime, run.sandbox));
    value(await workspace.remove(run.scope));
    if (existsSync(run.folders.home)) expect.unreachable();
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
