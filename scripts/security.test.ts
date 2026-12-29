import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Call, standInFor } from "@acharapakha/factory-testkit-processes";
import { type RunScanner, runSecurityCli, scanDiff, verifyScannerBinary } from "./security.ts";

const neverRun: RunScanner = () => expect.unreachable("scanner should not run");
const base = "1".repeat(40);
const head = "2".repeat(40);

function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "security-diff-")));
  return root;
}

function scanGit(root: string, commits: number, reply: (args: readonly string[]) => string) {
  const net = "3".repeat(40);
  const answers = new Map([
    ["rev-parse --is-shallow-repository", "false\n"],
    ["rev-parse --show-toplevel", `${root}\n`],
    [`rev-parse --verify ${base}^{commit}`, `${base}\n`],
    [`rev-parse --verify ${head}^{commit}`, `${head}\n`],
    [`merge-base --is-ancestor ${base} ${head}`, ""],
    [`rev-list --count ${base}..${head}`, `${commits}\n`],
    ["ls-files -z -- .gitleaksignore */.gitleaksignore .gitleaks.toml */.gitleaks.toml", ""],
    ["rev-parse --path-format=absolute --git-path objects", `${root}/.git/objects\n`],
    [
      `-c user.name=Scanner -c user.email=scanner@example.invalid commit-tree ${head}^{tree} -p ${base} -m Net changes`,
      `${net}\n`,
    ],
  ]);
  return (args: readonly string[]) => Buffer.from(answers.get(args.join(" ")) ?? reply(args));
}

const testSecret = `${["sk", "ant", "oat01", "FAKE"].join("-")}${"Ab9Cd8Ef7Gh6Ij5Kl4Mn3Op2Qr1St0Uv9Wx8Yz7A"}`;
const blobSha = "a".repeat(40);
const zeroSha = "0".repeat(40);
const netSha = "3".repeat(40);
const scannerPath = "/test/gitleaks";

type Change = {
  path: string;
  body?: string;
  kind?: "omitted" | "deleted" | "gitlink" | "empty";
};

function gitMetadata(changes: readonly Change[], raw: boolean): string {
  return changes
    .map(({ path, kind }) => {
      if (!raw) {
        const counts = kind === "omitted" ? "-\t-" : kind === "deleted" ? "0\t1" : kind === "empty" ? "0\t0" : "1\t0";
        return `${counts}\t${path}\0`;
      }
      if (kind === "deleted") return `:100644 000000 ${blobSha} ${zeroSha} D\0${path}\0`;
      const mode = kind === "gitlink" ? "160000" : "100644";
      const sha = kind === "empty" ? "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391" : blobSha;
      return `:000000 ${mode} ${zeroSha} ${sha} A\0${path}\0`;
    })
    .join("");
}

function securityFixture(
  root: string,
  {
    commits = 1,
    regular = [],
    octopus = [],
    messages = "change\n",
    findings,
    diagnostic,
    subdirectory = false,
  }: {
    commits?: number;
    regular?: readonly Change[];
    octopus?: readonly Change[];
    messages?: string;
    findings?: "regular" | "octopus" | "message" | "blob";
    diagnostic?: string;
    subdirectory?: boolean;
  } = {},
) {
  const cwd = subdirectory ? join(root, "sub") : root;
  const calls: { call: Call; stage: string }[] = [];
  const preflights: Call[] = [];
  const gitCalls: Call[] = [];
  const readBlobs: string[] = [];
  const reply = scanGit(root, commits, (args) => {
    if (args[0] === "cat-file") {
      expect(args).toEqual(["cat-file", "blob", blobSha]);
      const omitted = [...regular, ...octopus].find(({ kind }) => kind === "omitted");
      if (omitted?.body === undefined) return expect.unreachable("unexpected blob read");
      readBlobs.push(omitted.body);
      return omitted.body;
    }
    expect(args[0]).toBe("log");
    if (args.includes("--format=%B")) {
      expect(args).toEqual(["log", "--encoding=UTF-8", "--no-show-signature", "--format=%B", `${base}..${head}`]);
      return messages;
    }
    const changes = args.includes("--min-parents=3") ? octopus : regular;
    if (args.includes("--raw")) return gitMetadata(changes, true);
    expect(args).toContain("--numstat");
    return gitMetadata(changes, false);
  });

  standInFor({
    git: (call) => {
      gitCalls.push({ ...call, env: { ...call.env } });
      const { args } = call;
      if (args[0] === "log" && args.includes("-p")) {
        preflights.push(call);
        const changes = args.includes("--min-parents=3") ? octopus : regular;
        const stdout = changes
          .filter(({ kind }) => kind !== "omitted")
          .map(({ path, body }) => `diff --git a/${path} b/${path}\n${body ?? ""}`)
          .join("\n");
        return { status: 0, stdout, stderr: diagnostic ?? "" };
      }
      if (args.join(" ") === "rev-parse --verify HEAD^{commit}") return { stdout: `${head}\n` };
      return { stdout: reply(args).toString() };
    },
    gitleaks: (call) => {
      const stage =
        call.args[0] === "git"
          ? call.args.some((arg) => arg.includes("--min-parents=3"))
            ? "octopus"
            : "regular"
          : readBlobs.length
            ? "blob"
            : "message";
      calls.push({ call, stage });
      return { status: stage === findings ? 1 : 0 };
    },
  });
  const scan = () => scanDiff({ cwd, base, head, binaryPath: scannerPath, verifyBinary: false });
  const cli = () =>
    runSecurityCli(["scan-diff", "--base", base, "--scanner", scannerPath], cwd, (options) =>
      scanDiff({ ...options, verifyBinary: false }),
    );

  const checkPatch = (stage: "regular" | "octopus") => {
    const { call } = calls.find((entry) => entry.stage === stage) ?? expect.unreachable(`missing ${stage} scan`);
    const logOpts = call.args.find((arg) => arg.startsWith("--log-opts="));
    const args = (logOpts ?? expect.unreachable("missing patch arguments")).slice("--log-opts=".length).split(" ");
    const mode =
      stage === "regular"
        ? ["--max-parents=2", "--remerge-diff", `${base}..${head}`, netSha]
        : ["--min-parents=3", "--diff-merges=separate", `${base}..${head}`];
    expect(args.slice(-mode.length - 1)).toEqual([...mode, "--"]);
    expect(args).toEqual(
      expect.arrayContaining([
        "--root",
        "--no-renames",
        "--no-textconv",
        "--no-ext-diff",
        "--ignore-submodules=none",
        "--no-relative",
        "--encoding=UTF-8",
      ]),
    );
    expect(args).not.toContain("--first-parent");
    expect(call.args.at(-1)).toBe(root);
    expect(preflights.map((patch) => patch.args)).toContainEqual(["log", "-p", "-U0", ...args]);
    const metadata = gitCalls.filter(
      ({ args }) => args.includes(mode[0] ?? "") && (args.includes("--raw") || args.includes("--numstat")),
    );
    expect(metadata.map(({ args }) => args.slice(args.indexOf("-z") + 1))).toEqual([args.slice(1), args.slice(1)]);
  };
  const checkStdin = (stage: "message" | "blob", body: string) => {
    const { call } = calls.find((entry) => entry.stage === stage) ?? expect.unreachable(`missing ${stage} scan`);
    expect(call.args[0]).toBe("stdin");
    expect(call.input.slice(0, 100_000)).toBe("\n".repeat(100_000));
    expect(call.input.slice(100_000)).toBe(body);
  };
  return { root, cwd, cli, scan, calls, preflights, gitCalls, checkPatch, checkStdin };
}

const digest = `"${"0123456789abcdef".repeat(4)}"`;

describe("security", () => {
  // Why: invalid scanner paths must return fixed error codes without leaking OS error text.
  describe("", () => {
    let dir: string;
    beforeEach(() => {
      dir = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "security-bin-")));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
    it("verifyScannerBinary returns fixed codes for invalid scanner paths", () => {
      const fakeBin = join(dir, "fake-gitleaks");
      const link = join(dir, "link-gitleaks");
      fs.writeFileSync(fakeBin, "#!/bin/sh\n", { mode: 0o755 });
      fs.symlinkSync(fakeBin, link);
      for (const [path, code] of [
        ["gitleaks", "binary_path_not_absolute"],
        [link, "binary_is_link"],
        [dir, "binary_not_file"],
        [join(dir, "missing"), "binary_unreadable"],
        [fakeBin, "binary_checksum_mismatch"],
      ] as const) {
        expect(verifyScannerBinary(path)).toBe(code);
      }
    });
  });

  describe("", () => {
    let root: string;
    beforeEach(() => {
      root = fixture();
    });
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
    // Why: shallow checkouts and unreadable, empty, or reversed commit ranges must fail closed before running the scanner.
    it("scanDiff refuses shallow repos and unreadable, empty, or invalid ranges", () => {
      for (const [from, to, shallow, code] of [
        [base, head, true, "shallow_repository"],
        [head, head, false, "empty_range"],
        [head, base, false, "unreadable_range"],
        ["deadbeef", head, false, "unreadable_range"],
        ["--bad", head, false, "invalid_revision"],
        ["0".repeat(40), head, false, "invalid_revision"],
      ] as const) {
        const git = (args: readonly string[]) => {
          switch (args[1]) {
            case "--is-shallow-repository":
              return Buffer.from(String(shallow));
            case "--show-toplevel":
              return Buffer.from(`${root}\n`);
            case "--verify": {
              const sha = args[2]?.split("^")[0];
              if (sha === base || sha === head) return Buffer.from(sha);
              throw Error("unknown revision");
            }
            case "--is-ancestor": {
              if (from === head && to === base) throw Error("not an ancestor");
              return Buffer.alloc(0);
            }
            case "--count":
              return Buffer.from(from === to ? "0" : "1");
            default:
              return expect.unreachable(args.join(" "));
          }
        };
        expect(
          scanDiff({
            cwd: root,
            base: from,
            head: to,
            git,
            binaryPath: "/bin/true",
            verifyBinary: false,
            run: neverRun,
          }).code,
        ).toBe(code);
      }
    });

    // Why: a checkout or commit in range must never be able to disable or reconfigure the scanner with control files.
    it("scanDiff rejects .gitleaksignore and .gitleaks.toml in worktree, index, or commit history", () => {
      let index = "";
      let raw = "";
      const check = () =>
        scanDiff({
          cwd: root,
          base,
          head,
          binaryPath: "/bin/true",
          verifyBinary: false,
          run: neverRun,
          git: (args) => {
            if (args[0] === "ls-files") return Buffer.from(index);
            if (args[0] === "log") return Buffer.from(args.includes("--raw") ? raw : "1\t0\t.gitleaksignore\0");
            if (args.includes("commit-tree")) return Buffer.from("3".repeat(40));
            switch (args[1]) {
              case "--is-shallow-repository":
                return Buffer.from("false");
              case "--show-toplevel":
                return Buffer.from(`${root}\n`);
              case "--verify":
                return Buffer.from(args[2]?.split("^")[0] ?? "");
              case "--is-ancestor":
                return Buffer.alloc(0);
              case "--count":
                return Buffer.from("1");
              case "--path-format=absolute":
                return Buffer.from(`${root}/.git/objects\n`);
              default:
                return expect.unreachable(args.join(" "));
            }
          },
        }).code;

      for (const name of [".gitleaksignore", ".gitleaks.toml"]) {
        fs.writeFileSync(join(root, name), "rule:line\n");
        expect(check()).toBe("ignore_file_forbidden");
        fs.rmSync(join(root, name));
      }
      fs.symlinkSync(join(root, "a.txt"), join(root, ".gitleaksignore"));
      expect(check()).toBe("ignore_file_forbidden");
      fs.rmSync(join(root, ".gitleaksignore"));

      raw = `:000000 100644 ${"0".repeat(40)} ${"a".repeat(40)} A\0.gitleaksignore\0`;
      expect(check()).toBe("ignore_file_forbidden");
      raw = "";
      index = "sub/.gitleaksignore\0";
      expect(check()).toBe("ignore_file_forbidden");
    });

    // Why: merged branches, renames, and -diff lockfiles must all be scanned, with stdin isolated and failures closed.
    it("scanDiff scans merged branches without --first-parent, disables renames, and scans -diff blobs via isolated stdin", () => {
      const blob = "a".repeat(40);
      const moved = "b".repeat(40);
      const ephemeral = "c".repeat(40);
      const absent = "0".repeat(40);
      const lockfile = "lockfileVersion: 9\n";
      const git = scanGit(root, 3, (args) => {
        if (args[0] === "cat-file" && args[1] === "blob" && args[2] === blob) return lockfile;
        if (args[0] !== "log") throw Error(`Unexpected git arguments: ${args.join(" ")}`);
        expect(args).toContain(`${base}..${head}`);
        if (args.includes("--format=%B")) return "merge feat\n\nbranch commit 2\n\nbranch commit 1\n\n";
        expect(args).toContain("--no-renames");
        expect(args).not.toContain("--first-parent");
        if (args.includes("--min-parents=3") || args.includes("-p")) return "";
        if (args.includes("--raw")) {
          return [
            `:100644 000000 ${ephemeral} ${absent} D\0temp.txt\0`,
            `:100644 000000 ${moved} ${absent} D\0keep.txt\0`,
            `:000000 100644 ${absent} ${moved} A\0renamed.txt\0`,
            `:000000 100644 ${absent} ${blob} A\0pnpm-lock.yaml\0`,
            `:000000 100644 ${absent} ${ephemeral} A\0temp.txt\0`,
          ].join("");
        }
        expect(args).toContain("--numstat");
        return [
          "0\t1\ttemp.txt",
          "0\t1\tkeep.txt",
          "1\t0\trenamed.txt",
          "-\t-\tpnpm-lock.yaml",
          "1\t0\ttemp.txt",
          "",
        ].join("\0");
      });

      const calls: {
        readonly args: readonly string[];
        readonly cwd: string;
        readonly input: string | Buffer | undefined;
        readonly config: string | undefined;
      }[] = [];
      const recorder =
        (failAt?: number | "spawn"): RunScanner =>
        (_bin, args, opts) => {
          calls.push({ args, cwd: opts.cwd, input: opts.input, config: opts.env.GITLEAKS_CONFIG_TOML });
          if (failAt === "spawn") return { status: null, spawnError: "ENOENT" };
          return { status: calls.length === failAt ? 1 : 0 };
        };
      const runWith = (failAt?: number | "spawn") => {
        calls.length = 0;
        return scanDiff({
          cwd: root,
          base,
          head,
          binaryPath: "/bin/true",
          verifyBinary: false,
          git,
          run: recorder(failAt),
        });
      };

      expect(runWith()).toStrictEqual({ ok: true, commits: 3, code: "clean" });
      expect(calls.map(({ args }) => args[0])).toStrictEqual(["git", "git", "stdin", "stdin"]);
      for (const { args, cwd, config } of calls) {
        expect(cwd).not.toBe(root);
        expect(args.includes("--redact=100") && args.includes("--ignore-gitleaks-allow")).toBeTruthy();
        expect(config ?? "").toMatch(/anthropic-oauth-token/);
      }
      for (const { args } of calls.slice(0, 2)) {
        const log = args.find((arg) => arg.startsWith("--log-opts=")) ?? "";
        expect(
          log.includes(`${base}..${head}`) && log.includes("--no-renames") && !log.includes("--first-parent"),
        ).toBeTruthy();
      }
      expect(String(calls[2]?.input)).toMatch(/branch commit 1/);
      expect(String(calls[3]?.input).trimStart()).toBe(lockfile);

      for (const [mode, code] of [
        [1, "diff_scan_failed"],
        [2, "diff_scan_failed"],
        [3, "message_scan_failed"],
        [4, "omitted_file_scan_failed"],
        ["spawn", "diff_scan_failed"],
      ] as const) {
        expect(runWith(mode).code).toBe(code);
      }
    });

    // Why: child stdout and stderr may carry sensitive text and must never appear in scan results.
    it("scanDiff never returns child process output on failure", () => {
      const git = scanGit(root, 1, (args) => {
        expect(args[0]).toBe("log");
        if (args.includes("--raw")) return `:100644 100644 ${base} ${head} M\0a.txt\0`;
        if (args.includes("--numstat")) return "1\t1\ta.txt\0";
        expect(args).toContain("-p");
        return "";
      });
      const canary = "CANARY_SECRET_OUTPUT_NEVER_ECHO";
      const binaryPath = join(root, "noisy-scanner");
      const answer = { status: 1, stdout: canary, stderr: canary };
      const scanner: RunScanner = () => answer;
      standInFor({ "noisy-scanner": () => answer });

      const options = { cwd: root, base, head, binaryPath, verifyBinary: false, git };
      for (const result of [scanDiff({ ...options, run: scanner }), scanDiff(options)]) {
        expect(result).toStrictEqual({ ok: false, commits: 1, code: "diff_scan_failed", exitCode: 1 });
        expect(JSON.stringify(result).includes(canary)).toBe(false);
      }
    });
  });

  const roots: string[] = [];
  afterEach(() => {
    const cleanup = new DisposableStack();
    for (const root of roots.splice(0)) cleanup.defer(() => fs.rmSync(root, { recursive: true, force: true }));
    cleanup.dispose();
  });
  const setupFixture = (options?: Parameters<typeof securityFixture>[1]) => {
    const root = fixture();
    roots.push(root);
    return securityFixture(root, options);
  };

  it("neither the job nor the scanner reads global or system Git configuration", () => {
    const setup = setupFixture({ regular: [{ path: "file", body: "clean" }] });
    expect(setup.cli().status).toBe(0);
    expect(setup.gitCalls.length).toBeGreaterThan(0);
    expect(setup.calls.length).toBeGreaterThan(0);
    for (const { env } of [...setup.gitCalls, ...setup.calls.map(({ call }) => call)]) {
      expect(env.GIT_CONFIG_GLOBAL).toBe("/dev/null");
      expect(env.GIT_CONFIG_NOSYSTEM).toBe("1");
      expect(env.GIT_CONFIG_SYSTEM).toBeUndefined();
    }
  });

  it("the CLI fails without echoing a diagnostic from an otherwise successful patch command", () => {
    const setup = setupFixture({ regular: [{ path: "a.txt", body: "after\n" }], diagnostic: "diagnostic" });
    expect(setup.cli()).toEqual({ status: 1, stdout: "", stderr: "security: failed (git_failed)\n" });
    expect(setup.preflights).toHaveLength(1);
    expect(setup.preflights[0]?.args.slice(0, 3)).toEqual(["log", "-p", "-U0"]);
    expect(setup.calls).toHaveLength(0);
  });

  it("real pinned gitleaks binary enforces diff, message, merge, rename, and -diff scanning", () => {
    const clean = setupFixture({ regular: [{ path: "a.ts", body: "export const a = 2;\n" }] });
    expect(clean.scan()).toStrictEqual({ ok: true, commits: 1, code: "clean" });
    clean.checkPatch("regular");
    clean.checkPatch("octopus");

    const file = setupFixture({ regular: [{ path: "a.ts", body: testSecret }], findings: "regular" });
    const fileLeak = file.scan();
    expect(fileLeak).toStrictEqual({ ok: false, commits: 1, code: "diff_scan_failed", exitCode: 1 });
    expect(JSON.stringify(fileLeak)).not.toContain(testSecret);
    file.checkPatch("regular");

    const message = setupFixture({ messages: `leaked ${testSecret}`, findings: "message" });
    expect(message.scan()).toStrictEqual({ ok: false, commits: 1, code: "message_scan_failed", exitCode: 1 });
    message.checkStdin("message", `leaked ${testSecret}`);

    const lockfile = `v: 9\n# ${testSecret}\n`;
    const omitted = setupFixture({
      regular: [{ path: "pnpm-lock.yaml", kind: "omitted", body: lockfile }],
      findings: "blob",
    });
    expect(omitted.scan()).toStrictEqual({ ok: false, commits: 1, code: "omitted_file_scan_failed", exitCode: 1 });
    omitted.checkStdin("blob", lockfile);

    const merged = setupFixture({
      commits: 3,
      regular: [
        { path: "leak.txt", kind: "deleted" },
        { path: "leak.txt", body: testSecret },
      ],
      findings: "regular",
    });
    expect(merged.scan().code).toBe("diff_scan_failed");
    merged.checkPatch("regular");

    for (const [own, findings] of [
      [[{ path: "a.ts", body: "both\n" }], undefined],
      [[{ path: "a.ts", body: `both ${testSecret}\n` }], "regular"],
      [
        [
          { path: "a.ts", body: "both\n" },
          { path: "new.txt", body: testSecret },
        ],
        "regular",
      ],
    ] as const) {
      const setup = setupFixture({ commits: 2, regular: own, ...(findings ? { findings } : {}) });
      const result = setup.scan();
      expect(result.code).toBe(findings ? "diff_scan_failed" : "clean");
      setup.checkPatch("regular");
      if (own.some(({ path }) => path === "new.txt")) {
        expect(result).toStrictEqual({ ok: false, commits: 2, code: "diff_scan_failed", exitCode: 1 });
        const { call } = setup.calls[0] ?? expect.unreachable("missing scan");
        const gitWrites = setup.gitCalls.filter(
          ({ args }) => args.includes("commit-tree") || args.includes("--remerge-diff"),
        );
        expect(gitWrites.some(({ args }) => args.includes("commit-tree"))).toBe(true);
        for (const { env } of [...gitWrites, call]) {
          expect(env.GIT_OBJECT_DIRECTORY).toBe(call.cwd);
          expect(env.GIT_OBJECT_DIRECTORY).not.toBe(join(setup.root, ".git", "objects"));
          expect(env.GIT_ALTERNATE_OBJECT_DIRECTORIES).toBe(JSON.stringify(join(setup.root, ".git", "objects")));
        }
      }
    }

    const renamed = setupFixture({
      regular: [
        { path: "old.txt", kind: "deleted" },
        { path: "moved.txt", body: testSecret },
      ],
      findings: "regular",
    });
    expect(renamed.scan().code).toBe("diff_scan_failed");
    renamed.checkPatch("regular");
  });

  it("octopus merges scan both the patch and omitted blobs", () => {
    for (const [octopus, findings, code] of [
      [[{ path: "main.txt", body: "main" }], undefined, "clean"],
      [[{ path: "main.txt", body: testSecret }], "octopus", "diff_scan_failed"],
      [[{ path: "new.txt", body: testSecret }], "octopus", "diff_scan_failed"],
      [[{ path: "new.bin", kind: "omitted", body: testSecret }], "blob", "omitted_file_scan_failed"],
    ] as const) {
      const setup = setupFixture({ commits: 3, octopus, ...(findings ? { findings } : {}) });
      expect(setup.scan().code).toBe(code);
      setup.checkPatch("regular");
      setup.checkPatch("octopus");
      if (findings === "blob") setup.checkStdin("blob", testSecret);
    }
  });

  it("two-parent merges scan the resolution and unrelated roots", () => {
    for (const [strategy, regular] of [
      ["ours", []],
      ["resolve", [{ path: "own.txt", body: testSecret }]],
      ["unrelated", [{ path: "side.txt", body: testSecret }]],
    ] as const) {
      const setup = setupFixture({ commits: 2, regular, ...(strategy === "ours" ? {} : { findings: "regular" }) });
      expect(setup.scan().code, strategy).toBe(strategy === "ours" ? "clean" : "diff_scan_failed");
      setup.checkPatch("regular");
    }
  });

  for (const [signature, offset] of [
    ["%PDF-1.7", 0],
    ["%!PS-Adobe-3.0", 0],
    ["DICM", 128],
    ["ustar", 257],
    ["CD001", 32769],
  ] as const) {
    it(`patch with ${signature} at byte ${offset} still scans later files`, () => {
      const setup = setupFixture({
        regular: [
          { path: "00.txt", body: "x".repeat(offset) + signature },
          { path: "src/file.ts", body: testSecret },
        ],
        findings: "regular",
      });
      expect(setup.scan().code).toBe("diff_scan_failed");
      setup.checkPatch("regular");
    });
  }

  it("a signature does not suppress additions in the same hunk", () => {
    const setup = setupFixture({
      regular: [{ path: "file.txt", body: `%PDF-1.7\n${testSecret}` }],
      findings: "regular",
    });
    expect(setup.scan().code).toBe("diff_scan_failed");
    setup.checkPatch("regular");
  });

  it("a signature in a later commit cannot hide an earlier addition", () => {
    const setup = setupFixture({
      commits: 2,
      regular: [
        { path: "00.txt", body: "%PDF-1.4\n" },
        { path: "file.txt", kind: "deleted" },
        { path: "file.txt", body: testSecret },
      ],
      findings: "regular",
    });
    expect(setup.scan().code).toBe("diff_scan_failed");
    setup.checkPatch("regular");
  });

  it("messages with a file signature still reach the scanner", () => {
    const messages = `%PDF-1.7\n${testSecret}`;
    const setup = setupFixture({ messages, findings: "message" });
    expect(setup.scan().code).toBe("message_scan_failed");
    setup.checkStdin("message", messages);
  });

  for (const header of ["%PDF-1.7", "\x7fELF", "PK\x03\x04"]) {
    it(`omitted blobs with signature ${JSON.stringify(header)} still reach the scanner`, () => {
      const body = `${header}\n${testSecret}`;
      const setup = setupFixture({ regular: [{ path: "file.bin", kind: "omitted", body }], findings: "blob" });
      expect(setup.scan().code).toBe("omitted_file_scan_failed");
      setup.checkStdin("blob", body);
    });
  }

  for (const conflict of ["content", "delete", "binary"] as const) {
    it(`restoring a secret from one side of a ${conflict} conflict fails`, () => {
      const body = `side\n${testSecret}\nthree\n`;
      const binary = conflict === "binary";
      const setup = setupFixture({
        commits: 2,
        regular: [
          { path: "file", body, ...(binary ? { kind: "omitted" } : {}) },
          ...(conflict === "content" ? [{ path: "file", kind: "deleted" } as const] : []),
        ],
        findings: binary ? "blob" : "regular",
      });
      expect(setup.scan().code).toBe(binary ? "omitted_file_scan_failed" : "diff_scan_failed");
      setup.checkPatch("regular");
      if (binary) setup.checkStdin("blob", body);
    });
  }

  for (const key of ["diff.clean.textconv", "diff.relative"]) {
    it(`scanning ignores ${key}`, () => {
      const setup = setupFixture({
        regular: [{ path: "file.txt", body: testSecret }],
        findings: "regular",
        subdirectory: true,
      });
      expect(setup.scan().code).toBe("diff_scan_failed");
      setup.checkPatch("regular");
      expect(setup.gitCalls[0]?.cwd).toBe(setup.cwd);
      expect(setup.preflights[0]?.cwd).toBe(setup.root);
    });
  }

  it("scanning ignores diff.ignoreSubmodules", () => {
    const setup = setupFixture({ regular: [{ path: "link", kind: "gitlink" }] });
    expect(setup.scan().code).toBe("unscanned_change");
    const metadata = setup.gitCalls.filter(({ args }) => args.includes("--raw") || args.includes("--numstat"));
    expect(metadata).toHaveLength(2);
    for (const { args } of metadata) expect(args).toContain("--ignore-submodules=none");
    expect(setup.calls).toHaveLength(0);
  });

  it("scanning ignores i18n.logOutputEncoding", () => {
    const setup = setupFixture({ messages: testSecret, findings: "message" });
    expect(setup.scan().code).toBe("message_scan_failed");
    setup.checkStdin("message", testSecret);
    expect(setup.gitCalls.find(({ args }) => args.includes("--format=%B"))?.args).toContain("--encoding=UTF-8");
  });

  for (const source of ["message", "blob"] as const) {
    it(`scans a token across a long ${source} read boundary`, () => {
      const line = `${"x".repeat(84_730)}"${testSecret}"`;
      const setup = setupFixture(
        source === "message"
          ? { messages: line, findings: source }
          : { regular: [{ path: "file.dat", kind: "omitted", body: line }], findings: source },
      );
      expect(setup.scan().code).toBe(source === "message" ? "message_scan_failed" : "omitted_file_scan_failed");
      setup.checkStdin(
        source,
        [line.slice(0, 24_576), line.slice(20_480, 45_056), line.slice(40_960, 65_536), line.slice(61_440)].join(
          "\n\n",
        ),
      );
    });
  }

  for (const [path, body, kind] of [
    ["store.p12", "\x30\x82\0\x01", "omitted"],
    ["store.pfx", "", "empty"],
    ["keys/store.JKS", "fixture", undefined],
    ["store.keystore", "\0", "omitted"],
  ] as const) {
    it(`refuses ${path} by name regardless of contents`, () => {
      const setup = setupFixture({ regular: [{ path, body, ...(kind ? { kind } : {}) }] });
      expect(setup.scan().code).toBe("key_store_forbidden");
      expect(setup.calls).toHaveLength(0);
    });
  }

  // Matching the path-specific rules is the scanner's responsibility. Exercise the job's delegation and result handling.
  for (const [path, body] of [
    ["config.yaml", `kind: Secret\ndata:\n  name: ${Buffer.from("sample value").toString("base64")}\n`],
    ["nuget.config", `<add key="ClearTextPassword" value="${"abcd".repeat(4)}" />`],
    ["config.php", `'secret_key' => 'sk_${"a".repeat(29)}'`],
    ["config.tf", `password = "${"abcde".repeat(2)}"`],
    ["package-lock.json", testSecret],
    ["pnpm-lock.yaml", testSecret],
    ["icon.svg", testSecret],
    ["jquery-3.7.1.min.js", testSecret],
    ["gitleaks.toml", testSecret],
    ["node_modules/@octokit/auth-token/README.md", `ghp_${testSecret.slice(-36)}`],
    ["key.bin", `-----BEGIN PRIVATE KEY-----\n${"x".repeat(80)}\n-----END PRIVATE KEY-----`],
  ] as const) {
    it(`applies scanner path rules to ${path}`, () => {
      const setup = setupFixture({ regular: [{ path, body }], findings: "regular" });
      expect(setup.scan().code).toBe("diff_scan_failed");
      setup.checkPatch("regular");
      const { call } = setup.calls[0] ?? expect.unreachable("missing scan");
      expect(call.env.GITLEAKS_CONFIG_TOML).toContain('id = "anthropic-oauth-token"');
      expect(call.args).toContain("--ignore-gitleaks-allow");
    });
  }

  it("the generic key rule accepts the test command UUID and ignores lockfile hashes", () => {
    const uuid = "0b0f6c1e-0c7c-5d1c-9d53-3d1f5a4a7c11";
    const setup = setupFixture({
      regular: [
        { path: "test.ts", body: `const cancelKey = "${uuid}";` },
        { path: "package-lock.json", body: `"token": ${digest}` },
      ],
    });
    expect(setup.scan().code).toBe("clean");
    setup.checkPatch("regular");
  });

  for (const [key, value] of [
    ["const heroku =", '"f47ac10b-58cc-4372-a567-0e02b2c3d479"'],
    ["export const token =", digest],
  ] as const) {
    it(`does not join ${key} to a different file`, () => {
      const setup = setupFixture({
        regular: [
          { path: "a.ts", body: key },
          { path: "b.ts", body: value },
        ],
      });
      expect(setup.scan().code).toBe("clean");
      setup.checkPatch("regular");
    });
  }

  it("does not join separate hunks of the same file", () => {
    const middle = "unchanged\n".repeat(16);
    const setup = setupFixture({
      regular: [{ path: "doc.ts", body: `export const apiKey =\n${middle}${digest}\n` }],
    });
    expect(setup.scan().code).toBe("clean");
    setup.checkPatch("regular");
  });
});
