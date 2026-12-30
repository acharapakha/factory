import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { type GitExec, gitExecutor, githubCodeHost } from "@acharapakha/factory-connectors/github";

const repo = { owner: "octo", name: "widget" };
const url = "https://github.com/octo/widget.git";
const login = "gho_synthetic_canary";
const secrets = [login, Buffer.from(`x-access-token:${login}`).toString("base64")];

function setup(format = "sha1") {
  const root = mkdtempSync(join(tmpdir(), "github-mirror-"));
  const upstream = join(root, "upstream");
  mkdirSync(upstream);
  let next = 0;
  let revision = "";
  const commit = (_message: string, ..._args: string[]) => {
    revision = (++next).toString(16).padStart(format === "sha1" ? 40 : 64, "0");
    return revision;
  };
  const branch = "refs/heads/main";
  const config = (path: string, key: string, value: string) =>
    appendFileSync(join(path, "config"), `${key}\n${value}\0`);
  const seen: Parameters<GitExec>[0][] = [];
  const hooks: { config?: GitExec; fetched?: (() => Promise<unknown>) | undefined } = {};
  const gitExec: GitExec = async (command) => {
    const { args } = command;
    if (args.includes("clone") || args.includes("fetch")) {
      expect(readFileSync(command.env.GIT_CONFIG_GLOBAL ?? "", "utf8")).toBe(
        `[http "https://github.com/"]\nextraHeader = Authorization: Basic ${secrets[1]}\n`,
      );
    }
    seen.push(command);
    const repoPath = args.find((arg) => arg.startsWith("--git-dir="))?.slice("--git-dir=".length);
    const at = (ref: string) => join(repoPath ?? "", ref);
    const setRef = (ref: string, value: string) => {
      mkdirSync(dirname(at(ref)), { recursive: true });
      writeFileSync(at(ref), `${value}\n`);
    };
    const last = args.at(-1) ?? "";
    let stdout = "";
    if (args.includes("clone")) {
      expect(args).toEqual(expect.arrayContaining(["--bare", "--no-tags", "--single-branch", "--branch", "main", url]));
      if (!existsSync(upstream)) return { code: 128, stdout };
      config(last, "remote.origin.url", url);
    } else if (args.includes("config")) {
      if (hooks.config) return hooks.config(command);
      stdout = readFileSync(at("config"), "utf8");
    } else if (args.includes("fetch")) {
      if (!existsSync(upstream)) return { code: 128, stdout };
      const [source, target] = last.split(":");
      expect(source).toBe(`+${branch}`);
      if (!target) expect.unreachable();
      setRef(target, revision);
      const fetched = hooks.fetched;
      hooks.fetched = undefined;
      await fetched?.();
    } else if (args.includes("rev-parse")) {
      expect(last).toEndWith("^{commit}");
      stdout = readFileSync(at(last.slice(0, -"^{commit}".length)), "utf8");
    } else if (args.includes("update-ref")) {
      if (args.includes("-d")) rmSync(at(last), { force: true });
      else {
        expect(args.at(-2)).toBe(branch);
        setRef(branch, last);
      }
    } else expect.unreachable(args.join(" "));
    return { code: 0, stdout };
  };
  const options: Parameters<typeof githubCodeHost>[0] = {
    gh: { hostname: "github.com", account: "octo", allowedRepos: [repo], exec: async () => `${login}\n` },
    transport: async (request) =>
      request.url.endsWith("/user")
        ? Response.json({ login: "octo" })
        : Response.json({
            url: request.url,
            full_name: "octo/widget",
            permissions: { pull: true },
            visibility: "private",
          }),
  };
  const host = githubCodeHost({ ...options, gitExec });
  const path = join(root, "data", "sources", "widget");
  return { root, upstream, config, commit, seen, hooks, host, path, mirror: { repo, branch: "main", path } };
}

const files = (path: string) =>
  readdirSync(path, { recursive: true, encoding: "utf8" })
    .map((name) => join(path, name))
    .filter((name) => statSync(name).isFile());

describe("mirror", () => {
  // Why: runs start from this copy, so it must follow the remote branch in both object formats, also after a rewrite.
  for (const format of ["sha1", "sha256"]) {
    describe(format, () => {
      let fixture: ReturnType<typeof setup>;
      beforeEach(() => {
        fixture = setup(format);
      });
      afterEach(async () => {
        try {
          await fixture.host.dispose();
        } finally {
          rmSync(fixture.root, { recursive: true, force: true });
        }
      });
      it(`makes and updates a bare ${format} copy of one branch`, async () => {
        const { commit, host, mirror, path } = fixture;
        const first = commit("one");
        expect(await host.mirrorRepository(mirror)).toStrictEqual({ ok: true, value: { revision: first } });
        const refs = () => readFileSync(join(path, "refs/heads/main"), "utf8");
        expect(readdirSync(join(path, "refs/heads"))).toStrictEqual(["main"]);
        expect(refs()).toBe(`${first}\n`);
        expect(statSync(path).mode & 0o077).toBe(0);
        expect(readdirSync(join(path, ".."))).toStrictEqual(["widget"]);
        const second = commit("two");
        expect(await host.mirrorRepository(mirror)).toStrictEqual({ ok: true, value: { revision: second } });
        const rewritten = commit("rewritten", "--amend");
        expect(await host.mirrorRepository(mirror)).toStrictEqual({ ok: true, value: { revision: rewritten } });
        expect(refs()).toBe(`${rewritten}\n`);
      });
    });
  }

  describe("mirror behavior", () => {
    let fixture: ReturnType<typeof setup>;
    const restores: (() => void)[] = [];
    beforeEach(() => {
      fixture = setup();
    });
    afterEach(async () => {
      try {
        try {
          for (const restore of restores.splice(0).reverse()) restore();
        } finally {
          await fixture.host.dispose();
        }
      } finally {
        rmSync(fixture.root, { recursive: true, force: true });
      }
    });

    // Why: an outage must stop the start. The last known commit would look like the current one.
    it("a failed fetch is an error and leaves no half copy", async () => {
      const { commit, host, mirror, path, upstream } = fixture;
      commit("one");
      renameSync(upstream, `${upstream}-away`);
      const missing = await host.mirrorRepository(mirror);
      expect(!missing.ok && missing.error.kind === "unavailable").toBeTruthy();
      expect(readdirSync(join(path, ".."))).toStrictEqual([]);
      renameSync(`${upstream}-away`, upstream);
      expect((await host.mirrorRepository(mirror)).ok).toBeTruthy();
      renameSync(upstream, `${upstream}-away`);
      const stale = await host.mirrorRepository(mirror);
      expect(!stale.ok && stale.error.kind === "unavailable").toBeTruthy();
    });

    // Why: a run starts from the revision this call reports. A call at the same time must not change it.
    it("a second update at the same time doesn't change what the first one reports", async () => {
      const { commit, hooks, host, mirror, path } = fixture;
      const first = commit("one");
      expect((await host.mirrorRepository(mirror)).ok).toBeTruthy();
      let second = "";
      hooks.fetched = async () => {
        second = commit("two");
        expect(await host.mirrorRepository(mirror)).toStrictEqual({ ok: true, value: { revision: second } });
      };
      expect(await host.mirrorRepository(mirror)).toStrictEqual({ ok: true, value: { revision: first } });
      expect(second).not.toBe("");
      expect(files(join(path, "refs"))).toStrictEqual([join(path, "refs/heads/main")]);
    });

    // Why: a folder of another repository or a stranger's folder must never be overwritten or served as this one.
    it("refuses a folder that holds something else and a repository outside the login's list", async () => {
      const { commit, host, mirror, path, seen, config } = fixture;
      commit("one");
      expect((await host.mirrorRepository(mirror)).ok).toBeTruthy();
      writeFileSync(join(path, "config"), "");
      config(path, "remote.origin.url", "https://github.com/octo/other.git");
      const taken = await host.mirrorRepository(mirror);
      expect(!taken.ok && taken.error.kind === "precondition_failed").toBeTruthy();
      // Git fetches from the first of two addresses and reports the last one, and a rewrite hides the real address.
      for (const [key, value] of [
        ["remote.origin.url", url],
        ["url.https://github.com/octo/other.git.insteadOf", url],
        ["include.path", "elsewhere"],
      ] as const) {
        rmSync(path, { recursive: true });
        expect((await host.mirrorRepository(mirror)).ok).toBeTruthy();
        config(path, key, value);
        const changed = await host.mirrorRepository(mirror);
        expect(!changed.ok && changed.error.kind === "precondition_failed", key).toBeTruthy();
      }
      seen.length = 0;
      const other = await host.mirrorRepository({ ...mirror, repo: { owner: "octo", name: "other" } });
      expect(!other.ok && other.error.kind === "permission_denied").toBeTruthy();
      for (const change of [
        { path: "relative" },
        { branch: "--upload-pack=x" },
        { repo: { owner: "octo", name: ".." } },
      ]) {
        const bad = await host.mirrorRepository({ ...mirror, ...change });
        expect(!bad.ok && bad.error.kind === "invalid_spec").toBeTruthy();
      }
      expect(seen.length).toBe(0);
    });

    it("keeps the login out of arguments, environments, the copy and local steps", async () => {
      const { commit, host, mirror, path, seen } = fixture;
      commit("one");
      expect((await host.mirrorRepository(mirror)).ok).toBeTruthy();
      expect(existsSync(path)).toBeTruthy();
      for (const file of files(path))
        for (const secret of secrets) expect(!readFileSync(file).includes(secret), file).toBeTruthy();
      for (const { args, env: given } of seen) {
        for (const secret of secrets) expect(JSON.stringify({ args, given })).not.toContain(secret);
        const remote = args.includes("clone") || args.includes("fetch");
        if (remote) {
          expect(given.GIT_ALLOW_PROTOCOL).toBe("https");
          expect(existsSync(dirname(given.GIT_CONFIG_GLOBAL ?? ""))).toBe(false);
        } else expect(given.GIT_CONFIG_GLOBAL).toBe("/dev/null");
      }
    });

    // Why: an interrupted read cannot establish that the copy belongs to a different repository.
    it("a config timeout makes the copy unavailable, a foreign address refuses it", async () => {
      const { commit, host, mirror, path, hooks, config } = fixture;
      commit("one");
      expect((await host.mirrorRepository(mirror)).ok).toBeTruthy();
      hooks.config = async () => ({ code: null, timedOut: true, stdout: "" });
      const stopped = await host.mirrorRepository(mirror);
      expect(!stopped.ok && stopped.error.kind === "unavailable").toBeTruthy();
      delete hooks.config;
      writeFileSync(join(path, "config"), "");
      config(path, "remote.origin.url", "https://github.com/octo/other.git");
      const foreign = await host.mirrorRepository(mirror);
      expect(!foreign.ok && foreign.error.kind === "precondition_failed").toBeTruthy();
    });

    // Why: a configuration too long to read is never a plain copy. Taken for an interruption, it would be tried for hours.
    it("a copy with an overlong configuration is refused", async () => {
      const { commit, host, mirror, path, config, hooks } = fixture;
      commit("one");
      expect((await host.mirrorRepository(mirror)).ok).toBeTruthy();
      // Every key is one that a plain copy may have, so only the length can refuse it.
      for (let index = 0; index < 3_000; index++) config(path, "remote.origin.tagopt", "--no-tags");
      const kill = spyOn(process, "kill").mockReturnValue(true);
      restores.push(() => kill.mockRestore());
      hooks.config = gitExecutor((_file, args) => {
        expect(args).toContain("--list");
        const stdout = new PassThrough();
        const child = Object.assign(new EventEmitter(), { pid: 100, stdin: null, stdout });
        queueMicrotask(() => {
          stdout.end(readFileSync(join(path, "config")));
          child.emit("exit", null);
          child.emit("close", null);
        });
        return child;
      });
      const refused = await host.mirrorRepository(mirror);
      expect(!refused.ok && refused.error.kind === "precondition_failed").toBeTruthy();
      expect(kill).toHaveBeenCalledWith(-100, "SIGKILL");
    });
  });
});
