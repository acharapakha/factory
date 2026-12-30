import { afterEach, describe, expect, it, mock } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ChangeSummary } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import * as session from "../src/activities/host/index.ts";
import { git, gitInput, observeGit, runGit } from "./git.ts";
import { failRemovals, interruptGit } from "./interrupt-git.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

function fixture(format = "sha1") {
  const root = mkdtempSync(join(tmpdir(), "session-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const runPath = join(root, "run");
  mkdirSync(runPath);
  git(runPath, "init", "-q", "--template=", "--initial-branch=task", `--object-format=${format}`);
  function commit(files: Record<string, string | null>, message = "change") {
    for (const [name, content] of Object.entries(files)) {
      const file = join(runPath, name);
      mkdirSync(dirname(file), { recursive: true });
      if (content === null) rmSync(file);
      else writeFileSync(file, content);
    }
    git(runPath, "add", "-A");
    git(runPath, "commit", "-qm", message, "--allow-empty");
    return git(runPath, "rev-parse", "HEAD");
  }
  const baseRevision = commit({ old: "same\n", test: "before\n", ".agents/skills/a": "private\n" });
  const staged: { summary: ChangeSummary; bytes: Uint8Array }[] = [];
  const quarantined: Uint8Array[] = [];
  const incidents: string[] = [];
  const host: session.PushHost = {
    runGit,
    projectId: "example",
    activeValues: () => ({
      provider: [Buffer.from("synthetic-login")],
      rotated: [],
      runToken: Buffer.from("synthetic-bearer"),
    }),
    store: { list: async () => ok([]), get: async (name) => err({ kind: "not_found", name }) },
    scanner: { scan: async () => ok([]) },
    quarantine: async (bytes) => {
      quarantined.push(bytes);
    },
    contain: async (reason) => {
      incidents.push(reason);
    },
    stage: async (summary, bytes) => {
      staged.push({ summary, bytes });
    },
  };
  let attempt = 0;
  function input(headRevision: string): session.PushInput {
    return {
      runPath,
      mirrorPath: join(root, `mirror-${++attempt}`),
      baseRevision,
      headRevision,
      repository: "repo",
      diffRef: "diff",
      labels: { untrusted: true, uSources: ["run"], sensitive: false, sSources: [] },
      sourceBranch: "task",
      branch: "task",
      protectedPaths: [".github/**", "**/CHARTER.md", "**/policy/**", "**/evals/**"],
      contractTests: ["test"],
      amendedTests: [],
      maskedPaths: [".agents/skills"],
      poc: [],
    };
  }
  async function denied(request: session.PushInput, kind: string, overrides: Partial<session.PushHost> = {}) {
    const before = staged.length;
    const result = await session.checkPush({ ...host, ...overrides }, request);
    expect<unknown>(result).toStrictEqual(err({ kind }));
    if (staged.length !== before) expect.unreachable();
    expect(existsSync(request.mirrorPath)).toBe(false);
  }
  return { host, commit, input, denied, runPath, baseRevision, staged, quarantined, incidents };
}

// Why: many files already hold made-up keys or nested encodings. An unrelated change to one of them must pass.
const KEY = "key = fake-1";
const DEEP = [1, 2, 3].reduce((text) => Buffer.from(text).toString("base64"), "synthetic text in three layers");
/**
 * Like the real scanner: finds `key = fake-<n>` with its lines, also over line breaks, and fails on DEEP. It doesn't
 * know the end of a finding over several lines on a last line without a line break, and it finds nothing in a PDF.
 */
const rules: session.PushHost["scanner"] = {
  scan: async (bytes) => {
    const text = Buffer.from(bytes).toString();
    if (text.includes(DEEP)) return err({ kind: "decode-depth-exceeded", limit: 2 });
    const at = (index: number) => text.slice(0, index).split("\n").length;
    const found = text.startsWith("%PDF") ? [] : text.matchAll(/key =[\s+]*fake-\d/g);
    return ok(
      Array.from(found, ({ index, 0: match }) => {
        const [startLine, last] = [at(index), at(index + match.length)];
        const cut = last > startLine && !text.includes("\n", index + match.length);
        const [endLine, endColumn] = cut ? [startLine, 0] : [last, 2];
        return { kind: "rule", rule: "example", startLine, startColumn: 1, endLine, endColumn };
      }),
    );
  },
};
const scanCases: [name: string, before: string, pushes: Record<string, string | null>[], refused?: string][] = [
  ["an old match stays where it is", `a\n${KEY}\n`, [{ file: `b\n${KEY}\n` }]],
  ["old text is encoded too deeply", `${DEEP}\na\n`, [{ file: `${DEEP}\nb\n` }]],
  ["a match is new", `a\n${KEY}\n`, [{ file: `a\n${KEY}\nkey = fake-2\n` }], "secret_detected"],
  ["a match is new beside deep text", `${DEEP}\nx\n`, [{ file: `${DEEP}\nx\n${KEY}\n` }], "secret_detected"],
  ["a new value follows an old name", "key =\nnone\n", [{ file: "key =\nfake-2\n" }], "secret_detected"],
  [
    "a new value beside deep text follows an old name",
    `${DEEP}\nx\nkey =\n\nnone\n`,
    [{ file: `${DEEP}\nx\nkey =\n\nfake-2\n` }],
    "secret_detected",
  ],
  ["a new value ends the file", "key =\nnone", [{ file: "key =\nfake-2" }], "secret_detected"],
  ...[", ", "&", "_"].map((between): (typeof scanCases)[number] => [
    `a new value follows an old name behind deep text and "${between}"`,
    `${DEEP}${between}key =\nnone\n`,
    [{ file: `${DEEP}${between}key =\nfake-2\n` }],
    "secret_detected",
  ]),
  [
    "a new name beside deep text gets an old value",
    `${DEEP}\nx\nfake-1\n`,
    [{ file: `${DEEP}\nx\nkey =\nfake-1\n` }],
    "secret_detected",
  ],
  ["only the patch shows the match", "a\n", [{ file: `%PDF\n${KEY}\n` }], "secret_detected"],
  [
    "two commits bring the same content",
    "a\n",
    [{ file: `${KEY}\n` }, { file: `${KEY}\nb\n` }, { file: `${KEY}\n` }],
    "secret_detected",
  ],
  ["new text is encoded too deeply", "a\n", [{ file: `a\n${DEEP}\n` }], "scan_failed"],
  ["an old match moves to another file", `${KEY}\n`, [{ file: null, other: `${KEY}\n` }], "secret_detected"],
  ["a later commit removes the match again", "a\n", [{ file: `${KEY}\n` }, { file: "a\n" }], "secret_detected"],
];

/** Links made in Git alone, so that the checkout need not distinguish case. */
function stagedLinks(runPath: string) {
  return {
    stage(target: string, ...paths: string[]) {
      const id = gitInput(runPath, target, "hash-object", "-w", "--stdin");
      const entries = paths.map((path) => `120000 ${id}\t${path}\n`).join("");
      gitInput(runPath, entries, "-c", "core.ignorecase=false", "update-index", "--index-info");
    },
    commit() {
      git(runPath, "commit", "-qm", "links");
      return git(runPath, "rev-parse", "HEAD");
    },
  };
}

describe("push", () => {
  afterEach(() => {
    mock.restore();
  });

  // Why: the host must bind all four checks to the exact objects and report both sides of a rename.
  it("a packed SHA-256 clone yields a private diff, complete summary and content-free verdicts", async () => {
    const { host, commit, input, runPath, staged } = fixture("sha256");
    commit({ old: null, "new\tname": "same\n" });
    const request = input(commit({ test: "after\nmore\n", image: "\0binary" }));
    git(runPath, "repack", "-ad");
    const result = await session.checkPush(host, { ...request, amendedTests: ["test"] });
    if (!result.ok) expect.unreachable();
    const [saved] = staged;
    if (!saved) expect.unreachable();
    const diffDigest = `sha256:${createHash("sha256").update(saved.bytes).digest("hex")}`;
    expect(Buffer.from(saved.bytes).toString()).toMatch(/\+after/);
    expect<unknown>(saved.summary).toStrictEqual({
      repository: "repo",
      baseRevision: request.baseRevision,
      headRevision: request.headRevision,
      labels: request.labels,
      diffRef: "diff",
      diffDigest,
      commitCount: 2,
      truncated: false,
      files: [
        { path: "image", status: "added", additions: 0, deletions: 0, binary: true },
        { path: "new\tname", status: "added", additions: 1, deletions: 0, binary: false },
        { path: "old", status: "deleted", additions: 0, deletions: 1, binary: false },
        { path: "test", status: "modified", additions: 2, deletions: 1, binary: false },
      ],
    });
    expect(git(request.mirrorPath, "cat-file", "-t", request.headRevision)).toBe("commit");
    expect(Object.keys(result.value.verdicts).sort()).toStrictEqual(["fetch", "paths", "poc", "scan"]);
    for (const verdict of Object.values(result.value.verdicts)) {
      expect(verdict.headRevision).toBe(request.headRevision);
      expect(verdict.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
    if (result.value.diffDigest !== diffDigest) expect.unreachable();
    expect(JSON.stringify(result)).not.toMatch(/after|new|binary/);
  });

  // Why: deleting a workflow in a later commit still sends its earlier version.
  it("intermediate changes use the policy matcher", async () => {
    const { commit, input, denied } = fixture();
    commit({ ".GitHub/workflows/run.yml": "run" });
    await denied(input(commit({ ".GitHub/workflows/run.yml": null })), "protected_path");
  });

  // Why: an unrelated amendment must never authorize a test edit.
  it("a contract edit needs its own recorded amendment", async () => {
    const { commit, input, denied } = fixture();
    await denied({ ...input(commit({ test: "changed" })), amendedTests: ["other"] }, "contract_unamended");
  });

  // Why: the old path can disappear from the visible workspace under a mask.
  it("a masked rename source blocks the push", async () => {
    const { commit, input, denied } = fixture();
    await denied(input(commit({ ".agents/skills/a": null, visible: "private\n" })), "masked_path");
  });

  // Why: a recursive default rule only protects matching directories, even for links.
  it("default rules allow a relative link but protect nested policy", async () => {
    const { commit, input, host, denied, runPath } = fixture();
    mkdirSync(join(runPath, "docs"));
    symlinkSync("../old", join(runPath, "docs/latest"));
    const head = commit({});
    symlinkSync("latest", join(runPath, "docs/policy"));
    await denied(input(commit({})), "protected_path");
    if (!(await session.checkPush(host, input(head))).ok) expect.unreachable();
  });

  // Why: whoever approves reads the names of the files. They would not see that a link stands for a protected one.
  it("a link that is protected or leads to something protected stays here", async () => {
    const { commit, input, host, denied, runPath } = fixture();
    mkdirSync(join(runPath, "docs"));
    const linked = async (name: string, target: string) => {
      const baseRevision = git(runPath, "rev-parse", "HEAD");
      symlinkSync(target, join(runPath, name));
      return { ...input(commit({})), baseRevision, protectedPaths: ["**/CHARTER.md", "rules/**"] };
    };
    await denied(await linked("CHARTER.md", "old"), "protected_path");
    await denied(await linked("notes", "docs/CHARTER.md"), "protected_path");
    await denied(await linked("docs/more", "../rules/one"), "protected_path");
    await denied(await linked("folder", "rules"), "protected_path");
    if (!(await session.checkPush(host, await linked("docs/fine", "../old"))).ok) expect.unreachable();
  });

  // Why: the pushed target can differ from the link in the checkout, and `up/..` leaves the repo when `up` is a link.
  for (const target of ["/outside", "../../outside", "up/../outside"]) {
    it(`refuse a pushed link to ${target}`, async () => {
      const { commit, input, denied, runPath } = fixture();
      const link = join(runPath, "docs/latest");
      mkdirSync(dirname(link));
      symlinkSync(target, link);
      const head = commit({});
      rmSync(link);
      symlinkSync("../old", link);
      await denied(input(head), "protected_path");
    });
  }

  // Why: an intermediate symlink can redirect a whole directory without editing its children.
  it("symlink ancestors follow the same rules as masked, protected and contract paths", async () => {
    const { commit, input, denied, runPath, host } = fixture();
    symlinkSync("target", join(runPath, "Alias"));
    commit({ "target/skills/file": "change" });
    const head = commit({ Alias: null });
    await denied({ ...input(head), maskedPaths: ["alias/skills"] }, "masked_path");
    await denied({ ...input(head), protectedPaths: ["a*/skills/**"] }, "protected_path");
    await denied({ ...input(head), contractTests: ["alias/**/file"] }, "contract_unamended");
    await denied({ ...input(head), contractTests: ["Alias"], amendedTests: ["Alias"] }, "contract_unamended");
    if (!(await session.checkPush(host, { ...input(head), maskedPaths: ["aliases/skills"] })).ok) expect.unreachable();
  });

  // Why: a retargeted link can also stand for several segments of a recursive glob.
  it("changing a symlink under a recursive protected rule redirects its descendants", async () => {
    const { commit, input, denied, runPath } = fixture();
    const link = join(runPath, "src", "alias");
    mkdirSync(dirname(link));
    symlinkSync("before", link);
    const baseRevision = commit({});
    rmSync(link);
    symlinkSync("after", link);
    await denied({ ...input(commit({})), baseRevision, protectedPaths: ["src/**/locked"] }, "protected_path");
  });

  // Why: Git omits empty subtrees from both the patch and the changed file list.
  it("an empty subtree in an intermediate commit invalidates the mirror", async () => {
    const { input, denied, runPath, baseRevision } = fixture("sha256");
    const empty = git(runPath, "mktree");
    const entries = git(runPath, "ls-tree", baseRevision);
    const tree = gitInput(runPath, `${entries}\n040000 tree ${empty}\tsynthetic-login\n`, "mktree");
    const middle = git(runPath, "commit-tree", tree, "-p", baseRevision, "-m", "add");
    const head = git(runPath, "commit-tree", "HEAD^{tree}", "-p", middle, "-m", "remove");
    await denied(input(head), "untrusted_fetch");
  });

  // Why: formatted tree listings can quote unchanged names even with -z, hiding held values.
  for (const name of ["synthetic-ø", 'synthetic"login']) {
    it(`the scan includes unchanged ${name}`, async () => {
      const { commit, input, denied, host } = fixture();
      const baseRevision = commit({ [`${name}/file`]: "clean" });
      await denied({ ...input(commit({})), baseRevision }, "exact_match", {
        activeValues: () => ({ ...host.activeValues(), provider: [Buffer.from(name)] }),
      });
    });
  }

  // Why: each scanner call starts a process, even for one deleted name.
  it("deleted names share one scanner call", async () => {
    const { commit, input, host } = fixture();
    const baseRevision = commit({ a: "", b: "", c: "" });
    const request = { ...input(commit({ a: null, b: null, c: null })), baseRevision };
    const scan = mock(host.scanner.scan);
    if (!(await session.checkPush({ ...host, scanner: { scan } }, request)).ok) expect.unreachable();
    expect(scan.mock.calls.length).toBe(4); // Patch, commit, tree names, deleted names.
    if (!scan.mock.calls.some(([part]) => Buffer.from(part).toString() === "a\nb\nc")) expect.unreachable();
  });

  // Why: several whole blobs can exceed the budget for one scan even when the patch is small.
  for (const [description, outcome] of [
    ["passes when every portion is clean", "clean"],
    ["withholds a contained value in the last portion", "exact_match"],
    ["refuses when the last comparison fails", "values_unavailable"],
    ["withholds the last portion when its scan keeps timing out", "scan_failed"],
  ] as const) {
    it(`a multi-portion push ${description}`, async () => {
      const { host, commit, input, denied, staged, quarantined, incidents } = fixture();
      const padding = " ".repeat((EXACT_LIMITS.maxInputBytes * 5) / 8);
      const first = "first-portion-marker";
      const last = "last-portion-marker";
      const fullPart = `\0${last}`.padEnd(EXACT_LIMITS.maxInputBytes, " ");
      const request = input(commit({ a: `\0${first}${padding}`, b: fullPart }));
      const scan = mock<session.PushHost["scanner"]["scan"]>(async (bytes) =>
        outcome === "scan_failed" && Buffer.from(bytes).includes(last) ? err({ kind: "timeout", limitMs: 1 }) : ok([]),
      );
      const scanner = { scan };
      const store = {
        ...host.store,
        list: mock(async () => ok(outcome === "exact_match" ? ["contained/example/key"] : [])),
        get: async () =>
          ok({
            reveal: () => Buffer.from(last),
            revealText: () => last,
            toJSON: () => "[secret]",
            toString: () => "[secret]",
          }),
      };
      if (outcome === "values_unavailable") {
        store.list.mockResolvedValueOnce(ok([])).mockImplementationOnce(async () => {
          throw new Error("private store failure");
        });
      }
      if (outcome === "clean") {
        const result = await session.checkPush({ ...host, store, scanner }, request);
        if (!result.ok) expect.unreachable();
        const hash = createHash("sha256");
        for (const [part] of scan.mock.calls) hash.update(part).update("\n");
        const { repository, baseRevision, headRevision, branch, sourceBranch } = request;
        expect(result.value.verdicts.scan.digest).toBe(
          digest({
            repository,
            baseRevision,
            headRevision,
            branch,
            sourceBranch,
            diffDigest: result.value.diffDigest,
            step: "scan",
            evidence: `sha256:${hash.digest("hex")}`,
          }),
        );
        if (staged.length !== 1) expect.unreachable();
        expect([quarantined, incidents]).toStrictEqual([[], []]);
      } else {
        await denied(request, outcome, { store, scanner });
        expect(incidents).toStrictEqual([outcome]);
        if (quarantined.length !== 1) expect.unreachable();
        const bytes = Buffer.concat(quarantined);
        if (!bytes.includes(last)) expect.unreachable();
        if (bytes.includes(first)) expect.unreachable();
        if (!(bytes.length <= EXACT_LIMITS.maxInputBytes)) expect.unreachable();
      }
      expect(store.list.mock.calls.length).toBe(outcome === "scan_failed" ? 3 : 2);
    });
  }

  // Why: both a collection of small parts and a single Git read can exceed the scan budget.
  for (const [source, files] of [
    [
      "aggregate",
      () =>
        Object.fromEntries(
          Array.from({ length: 9 }, (_, i) => [`data-${i}`, `\0marker${i}${"x".repeat(7.5 * 1024 * 1024)}`]),
        ),
    ],
    ["Git output", () => ({ data: `marker${"x".repeat(EXACT_LIMITS.maxInputBytes + 1)}` })],
  ] as const) {
    it(`oversized ${source} is contained with bounded evidence`, async () => {
      const { host, commit, input, staged, quarantined, incidents } = fixture();
      const request = input(commit(files()));
      const reports: string[] = [];
      expect(await session.checkPush(host, request, (code) => reports.push(code))).toStrictEqual(
        err({ kind: "scan_failed" }),
      );
      expect(reports).toStrictEqual(["scan_failed:input-too-large"]);
      if (staged.length !== 0) expect.unreachable();
      expect(existsSync(request.mirrorPath)).toBe(false);
      expect(incidents).toStrictEqual(["scan_failed"]);
      if (quarantined.length !== 1) expect.unreachable();
      const bytes = Buffer.concat(quarantined);
      if (!bytes.includes("marker")) expect.unreachable();
      if (!(bytes.length <= EXACT_LIMITS.maxInputBytes)) expect.unreachable();
      if (source === "Git output") expect(bytes.length).toBe(EXACT_LIMITS.maxInputBytes);
    });
  }

  // Why: a binary file can hide a contained value from the textual patch and later be removed.
  it("contained bytes from history stay in private quarantine", async () => {
    const { commit, input, denied, quarantined, incidents } = fixture();
    const text = "synthetic-contained";
    commit({ data: `\0${Buffer.from(text).toString("base64")}` });
    await denied(input(commit({ data: null })), "exact_match", {
      store: {
        list: async () => ok(["contained/example/key"]),
        get: async () =>
          ok({
            reveal: () => Buffer.from(text),
            revealText: () => text,
            toJSON: () => "[secret]",
            toString: () => "[secret]",
          }),
      },
    });
    if (quarantined.length !== 1) expect.unreachable();
    if (!Buffer.concat(quarantined).includes(Buffer.from(text).toString("base64"))) expect.unreachable();
    expect(incidents).toStrictEqual(["exact_match"]);
  });

  // Why: a credential in the commit message leaves with the objects even for an empty patch.
  it("the active login check covers commit metadata", async () => {
    const { commit, input, denied } = fixture();
    await denied(input(commit({}, "synthetic-login")), "exact_match");
  });

  // Why: provider patterns outside the known values require the rule engine on the actual patch.
  it("scanner hits quarantine the full history and request containment even on storage failure", async () => {
    const { commit, input, denied, incidents } = fixture();
    let privateCopy = "";
    commit({ note: "marker\n", earlier: "history-only\n" });
    await denied(input(commit({ earlier: null })), "quarantine_failed", {
      scanner: {
        scan: async (bytes) =>
          ok(
            Buffer.from(bytes).includes("+marker")
              ? [
                  {
                    kind: "rule",
                    rule: "fixture",
                    startLine: 1,
                    endLine: 1,
                    startColumn: 1,
                    endColumn: 2,
                  },
                ]
              : [],
          ),
      },
      quarantine: async (bytes) => {
        privateCopy = Buffer.from(bytes).toString();
        throw new Error("private");
      },
    });
    expect(privateCopy).toMatch(/\+marker/);
    expect(privateCopy).toMatch(/history-only/);
    expect(incidents).toStrictEqual(["secret_detected"]);
  });

  for (const [name, before, pushes, refused] of scanCases) {
    it(`the rules judge only what a push adds: ${name}`, async () => {
      const { host, commit, input, denied } = fixture();
      const baseRevision = commit({ file: before });
      let head = baseRevision;
      for (const files of pushes) head = commit(files);
      const request = { ...input(head), baseRevision };
      if (refused) await denied(request, refused, { scanner: rules });
      else if (!(await session.checkPush({ ...host, scanner: rules }, request)).ok) expect.unreachable();
    });
  }

  // Why: a value in use must never leave, not even from a line that the target branch already has.
  it("a value in use is found on an unchanged line", async () => {
    const { commit, input, denied } = fixture();
    const baseRevision = commit({ file: "synthetic-login\na\n" });
    await denied({ ...input(commit({ file: "synthetic-login\nb\n" })), baseRevision }, "exact_match");
  });

  // Why: neither a missing secret list nor an unavailable rule engine proves a clean push.
  it("scan failures expose only fixed denials", async () => {
    const { host, commit, input, denied } = fixture();
    const head = commit({ note: "clean" });
    await denied(input(head), "values_unavailable", {
      store: {
        ...host.store,
        list: async () => {
          throw new Error("private");
        },
      },
    });
    await denied(input(head), "scan_failed", {
      scanner: { scan: async () => err({ kind: "workspace-failed", code: "private" }) },
    });
  });

  // Why: Git must see only objects, never the run's hooks, includes, replacement refs or index.
  it("hostile metadata cannot run code or hide a change", async () => {
    const { commit, input, denied, runPath, baseRevision } = fixture();
    const head = commit({ test: "tampered" });
    const dir = join(runPath, ".git");
    mkdirSync(join(dir, "hooks"));
    mkdirSync(join(dir, "refs", "replace"));
    writeFileSync(join(dir, "refs", "replace", head), `${baseRevision}\n`);
    const hook = join(dir, "hooks", "post-checkout");
    writeFileSync(hook, "untrusted");
    writeFileSync(
      join(dir, "config"),
      `[include]\n path = /missing\n[core]\n fsmonitor = ${hook}\n[diff]\n external = ${hook}\n`,
    );
    await denied(input(head), "contract_unamended");
  });

  // Why: corrupt objects, alternate stores and gitlinks defeat a self-contained verification.
  it("untrusted object sources and submodules fail before scanning", async () => {
    const { commit, input, denied, runPath, baseRevision } = fixture();
    const head = commit({ note: "clean" });
    git(runPath, "update-index", "--add", "--cacheinfo", `160000,${baseRevision},child`);
    git(runPath, "commit", "-qm", "child");
    await denied(input(git(runPath, "rev-parse", "HEAD")), "untrusted_fetch");
    const objects = join(runPath, ".git", "objects");
    const alternate = join(objects, "info", "alternates");
    writeFileSync(alternate, "/missing\n");
    await denied(input(head), "untrusted_fetch");
    rmSync(alternate);
    const object = join(objects, head.slice(0, 2), head.slice(2));
    rmSync(object);
    writeFileSync(object, "corrupt");
    await denied(input(head), "untrusted_fetch");
  });

  // Why: a revision expression or a non-ancestor base can exclude history from the checks.
  it("only a range rooted at the trusted commit is accepted", async () => {
    const { commit, input, denied, baseRevision } = fixture();
    const head = commit({ note: "clean" });
    await denied(input("--all"), "untrusted_fetch");
    await denied({ ...input(baseRevision), baseRevision: head }, "untrusted_fetch");
  });

  // Why: a prototype can supply its own guard job, even if a later commit removes the workflow.
  it("a poc push refuses workflow changes anywhere in the range", async () => {
    const { commit, input, denied } = fixture();
    const file = ".github/workflows/other.yml";
    const branch = "poc/trial";
    const added = commit({ [file]: "on: push\njobs:\n  poc-merge-guard: {}\n" });
    await denied({ ...input(added), branch }, "poc_workflow_change");
    const reverted = commit({ [file]: null, note: "trial" });
    await denied({ ...input(reverted), branch, protectedPaths: ["policy/**"] }, "poc_workflow_change");
  });

  // Why: patch comparison alone cannot see empty exploratory commits carried into shipping history.
  it("exploratory source refs and recorded ancestry block ordinary branches", async () => {
    const { commit, input, denied, host } = fixture();
    const head = commit({});
    const sourceBranch = "poc/trial";
    const record = await session.checkPush(host, { ...input(head), sourceBranch, branch: sourceBranch });
    if (!(record.ok && record.value.poc)) expect.unreachable();
    const next = commit({ other: "ok" });
    await denied({ ...input(next), sourceBranch }, "poc_branch");
    await denied({ ...input(next), poc: [record.value.poc] }, "poc_ancestry");
  });

  // Why: imported commits and squashes change object IDs. Compare individual and combined diffs in both directions.
  it("stable patch IDs block copied work while an unmatched partial squash reaches assessment", async () => {
    const { commit, input, denied, host, runPath, baseRevision } = fixture();
    commit({ one: "one\n" });
    commit({ two: "two\n" });
    const trial = commit({ three: "three\n" });
    const record = await session.checkPush(host, { ...input(trial), sourceBranch: "poc/trial", branch: "poc/trial" });
    if (!(record.ok && record.value.poc)) expect.unreachable();
    const poc = [record.value.poc];
    const restart = () => git(runPath, "checkout", "-q", "--detach", baseRevision);
    restart();
    commit({ one: "one \n" }, "import");
    await denied({ ...input(commit({ extra: "extra" })), poc }, "poc_patch");
    restart();
    commit({ one: "one\n", two: "two\n", three: "three\n" }, "squash");
    await denied({ ...input(commit({ extra: "extra" })), poc }, "poc_patch");
    restart();
    commit({ one: "o\n" });
    await denied({ ...input(commit({ one: "one\n" })), poc }, "poc_patch");
    restart();
    const partial = commit({ one: "one\n", two: "two\n" }, "partial");
    if (!(await session.checkPush(host, { ...input(partial), poc })).ok) expect.unreachable();
    await denied(
      { ...input(commit({ three: "draft\n" })), poc: [{ ...record.value.poc, branchPatchId: "bad" }] },
      "untrusted_fetch",
    );
    await denied({ ...input(commit({ three: "three\n" })), poc }, "poc_patch");
  });

  // Why: whoever approves the merge sees the final change and is asked about each protected file in it. Stopping here would
  // end the work before anybody could be asked.
  it("a protected file in the final change goes on to the gate, also when only a merge changes it", async () => {
    const { commit, input, host, runPath, baseRevision } = fixture();
    const file = ".github/workflows/check.yml";
    const base = commit({ [file]: "check" });
    const edited = await session.checkPush(host, input(base));
    if (!edited.ok) expect.unreachable();
    const tree = git(runPath, "rev-parse", `${baseRevision}^{tree}`);
    const merge = git(runPath, "commit-tree", tree, "-p", baseRevision, "-p", base, "-m", "merge");
    if (!(await session.checkPush(host, { ...input(merge), baseRevision: base })).ok) expect.unreachable();
  });

  // Why: submodule configuration can change a future checkout even when no gitlink changed.
  it("a submodule declaration alone is untrusted", async () => {
    const { commit, input, denied } = fixture();
    const head = commit({ ".gitmodules": '[submodule "child"]\n path = child\n url = ../child\n' });
    await denied(input(head), "untrusted_fetch");
  });

  // Why: a helper symlink whose target traverses an existing symlink in the commit tree (including case-folded aliases)
  // or forms a cycle must be refused by checkPush scope enforcement while plain in-scope links remain allowed.
  it("helper scope refuses links through existing case-folded tree links and cycles", async () => {
    const { commit, input, host, denied, runPath } = fixture();
    mkdirSync(join(runPath, "inside"), { recursive: true });
    mkdirSync(join(runPath, "outside"), { recursive: true });
    writeFileSync(join(runPath, "inside", "a.txt"), "ok\n");
    writeFileSync(join(runPath, "outside", "secret.txt"), "out\n");
    symlinkSync("../outside", join(runPath, "inside", "Alias"));
    const startHead = commit({});
    const scope = { startHead, allowedPaths: ["inside/**"] };

    symlinkSync("alias/secret.txt", join(runPath, "inside", "via-folded"));
    await denied({ ...input(commit({})), scope }, "out_of_scope");

    git(runPath, "reset", "--hard", startHead);
    symlinkSync("b", join(runPath, "inside", "a"));
    symlinkSync("a", join(runPath, "inside", "b"));
    await denied({ ...input(commit({})), scope }, "out_of_scope");

    git(runPath, "reset", "--hard", startHead);
    symlinkSync("a.txt", join(runPath, "inside", "plain"));
    if (!(await session.checkPush(host, { ...input(commit({})), scope })).ok) expect.unreachable();
  });

  // Why: a new link pointing to an existing link in main reaches the protected target without naming it in the diff.
  it("a new link reaching a protected folder through an existing link is refused from the committed tree", async () => {
    const { commit, input, denied, runPath } = fixture();
    symlinkSync("rules/private", join(runPath, "alias"));
    const baseRevision = commit({});
    mkdirSync(join(runPath, "docs"));
    symlinkSync("../alias", join(runPath, "docs/latest"));
    const head = commit({});
    // Altering the working folder afterward must not hide what the committed tree resolves to.
    rmSync(join(runPath, "alias"));
    symlinkSync("old", join(runPath, "alias"));
    await denied({ ...input(head), baseRevision, protectedPaths: ["rules/**"] }, "protected_path");
  });

  // Why: whoever corrects the change needs the link. Its destination can be a file that the change doesn't touch.
  it("a refusal names the links that lead to a protected file, also when a helper's scope refuses them first", async () => {
    const { commit, input, denied, runPath } = fixture();
    mkdirSync(join(runPath, "docs"));
    symlinkSync("../rules/private", join(runPath, "docs/latest"));
    symlinkSync("/etc", join(runPath, "docs/outside"));
    symlinkSync("../old", join(runPath, "docs/fine"));
    const request = { ...input(commit({})), protectedPaths: ["rules/**"] };
    const found: unknown[] = [];
    const refused = (paths: unknown) => found.push(paths);
    await denied(request, "protected_path", { refused });
    const scope = { startHead: request.baseRevision, allowedPaths: ["docs/**"] };
    await denied({ ...request, mirrorPath: `${request.mirrorPath}-scope`, scope }, "out_of_scope", { refused });
    const named = { hidden: [], links: ["docs/outside", "docs/latest"] };
    expect(found).toStrictEqual([named, named]);
  });

  // Why: resolving many links keeps timers from firing, so the look has to let the end of its time in.
  it("the look for a writer ends between two links when its time is over", async () => {
    const { commit, input, host, runPath } = fixture();
    for (let i = 0; i < 20; i++) symlinkSync("../old", join(runPath, `link-${i}`));
    const request = input(commit({}));
    expect(await session.findRefusedPaths(host.runGit, request, new AbortController().signal)).toBeDefined();
    const over = new AbortController();
    const look = session.findRefusedPaths(
      (command, done) => {
        // The last read before the links are resolved.
        if (command.args.includes("ls-tree")) setImmediate(() => setImmediate(() => over.abort()));
        host.runGit?.(command, done);
      },
      request,
      over.signal,
    );
    await expect(look).rejects.toThrow("aborted");
    expect(existsSync(request.mirrorPath)).toBe(false);
  });

  // Why: matching many paths against the rules keeps timers from firing too.
  it("the look for a writer ends between two steps of matching when its time is over", async () => {
    const { commit, input, host } = fixture();
    const request = input(commit(Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`many/${i}`, "x"]))));
    let commands = 0;
    const counted: typeof host.runGit = (command, done) => {
      commands++;
      host.runGit?.(command, done);
    };
    await session.findRefusedPaths(counted, request, new AbortController().signal);
    let left = commands;
    const over = new AbortController();
    const look = session.findRefusedPaths(
      (command, done) => {
        // After the last read only the matching is left. Its first step still runs.
        if (--left === 0) setImmediate(() => setImmediate(() => over.abort()));
        host.runGit?.(command, done);
      },
      request,
      over.signal,
    );
    await expect(look).rejects.toThrow("aborted");
  });

  // Why: symlinks in the middle of a path, multi-hop chains, cycles and overly deep chains must all be resolved strictly.
  it("links in the middle, multi-hop chains, cycles and deep chains are refused", async () => {
    const { commit, input, denied, runPath } = fixture();
    symlinkSync("rules", join(runPath, "alias"));
    symlinkSync("hop2", join(runPath, "hop1"));
    symlinkSync("rules/private", join(runPath, "hop2"));
    const baseRevision = commit({});

    // Link in the middle of a path.
    mkdirSync(join(runPath, "docs"));
    symlinkSync("../alias/deep", join(runPath, "docs/latest"));
    await denied({ ...input(commit({})), baseRevision, protectedPaths: ["rules/**"] }, "protected_path");

    // Two links in a row.
    git(runPath, "reset", "--hard", baseRevision);
    mkdirSync(join(runPath, "docs"));
    symlinkSync("../hop1", join(runPath, "docs/latest"));
    await denied({ ...input(commit({})), baseRevision, protectedPaths: ["rules/**"] }, "protected_path");

    // Passing through a protected place on the way to an unprotected one (neither direct target nor end is protected).
    git(runPath, "reset", "--hard", baseRevision);
    mkdirSync(join(runPath, "rules"));
    symlinkSync("../old", join(runPath, "rules/hop"));
    symlinkSync("rules/hop", join(runPath, "via-protected"));
    const midBase = commit({});
    mkdirSync(join(runPath, "docs"));
    symlinkSync("../via-protected", join(runPath, "docs/latest"));
    await denied({ ...input(commit({})), baseRevision: midBase, protectedPaths: ["rules/**"] }, "protected_path");

    // A circle.
    git(runPath, "reset", "--hard", baseRevision);
    symlinkSync("b", join(runPath, "a"));
    symlinkSync("a", join(runPath, "b"));
    await denied({ ...input(commit({})), baseRevision, protectedPaths: ["rules/**"] }, "protected_path");

    // Too many steps.
    git(runPath, "reset", "--hard", baseRevision);
    for (let i = 0; i < 42; i++) symlinkSync(i === 41 ? "old" : `step-${i + 1}`, join(runPath, `step-${i}`));
    await denied({ ...input(commit({})), baseRevision, protectedPaths: ["rules/**"] }, "protected_path");
  });

  // Why: redirecting an existing link can make an unchanged link lead into a protected folder, while untouched links in main stay allowed.
  it("redirecting a link on an unchanged link's way is refused, while untouched links in main and ordinary links pass", async () => {
    const { commit, input, host, denied, runPath } = fixture();
    mkdirSync(join(runPath, "docs"));
    symlinkSync("safe", join(runPath, "alias"));
    symlinkSync("../alias/private", join(runPath, "docs/latest"));
    symlinkSync("rules/private/preexisting", join(runPath, "legacy"));
    symlinkSync("old", join(runPath, "plain-alias"));
    const baseRevision = commit({});

    // Redirecting alias changes what unchanged docs/latest leads to, even though alias itself targets rules, not rules/private/**.
    rmSync(join(runPath, "alias"));
    symlinkSync("rules", join(runPath, "alias"));
    await denied({ ...input(commit({})), baseRevision, protectedPaths: ["rules/private/**"] }, "protected_path");

    // Adding an ordinary link to an unprotected file (directly or through an unprotected link) passes despite untouched legacy link in main.
    git(runPath, "reset", "--hard", baseRevision);
    symlinkSync("../old", join(runPath, "docs/direct"));
    symlinkSync("../plain-alias", join(runPath, "docs/chained"));
    if (
      !(await session.checkPush(host, { ...input(commit({})), baseRevision, protectedPaths: ["rules/private/**"] })).ok
    )
      expect.unreachable();
  });

  // Why: a link back to its own directory still has a filename to resolve.
  it("a link through docs/here to a file is finite", async () => {
    const { commit, input, host, runPath } = fixture();
    mkdirSync(join(runPath, "docs"));
    symlinkSync(".", join(runPath, "docs/here"));
    // This invalid link never reaches latest because the first directory is absent.
    symlinkSync("missing/../latest", join(runPath, "unrelated"));
    const baseRevision = commit({ "docs/file": "ok" });
    symlinkSync("docs/here/file", join(runPath, "latest"));
    if (!(await session.checkPush(host, { ...input(commit({})), baseRevision })).ok) expect.unreachable();
  });

  // Why: even a target that cannot be validated can depend on a link later in the path.
  for (const [target, alias, protectedPath] of [
    ["docs/here/alias/policy", "docs/alias", "docs/rules/policy"],
    ["dir/../alias/policy", "alias", "rules/policy"],
    ["d\uff0fx/../alias/policy", "alias", "rules/policy"],
  ] as const) {
    it(`an unchanged link to ${target} follows the redirected alias`, async () => {
      const { commit, input, denied, runPath } = fixture();
      mkdirSync(join(runPath, "docs"));
      symlinkSync(".", join(runPath, "docs/here"));
      symlinkSync(target, join(runPath, "latest"));
      symlinkSync("safe", join(runPath, alias));
      const baseRevision = commit({ "dir/file": "ok", "d\uff0fx/file": "ok" });
      rmSync(join(runPath, alias));
      symlinkSync("rules", join(runPath, alias));
      const request = { ...input(commit({})), baseRevision };
      await denied({ ...request, protectedPaths: [protectedPath] }, "protected_path");
      if (target.includes("..")) await denied({ ...request, protectedPaths: ["unrelated"] }, "protected_path");
    });
  }

  // Why: a folder link often ends with a slash, also when it leads through another link.
  it("redirecting a link below a link with a slash at its end is allowed when nothing protected is reached", async () => {
    const { commit, input, host, runPath } = fixture();
    symlinkSync("alias/sub/", join(runPath, "latest"));
    symlinkSync("safe1", join(runPath, "alias"));
    const baseRevision = commit({ "safe1/sub/file": "ok", "safe2/sub/file": "ok" });
    rmSync(join(runPath, "alias"));
    symlinkSync("safe2", join(runPath, "alias"));
    const request = { ...input(commit({})), baseRevision, protectedPaths: ["rules/**"] };
    if (!(await session.checkPush(host, request)).ok) expect.unreachable();
  });

  // Why: replacing a link also changes the links that used to pass through it.
  for (const replacement of ["file", "folder"]) {
    it(`replacing a link with a ${replacement} changes policy/current even for a scoped helper`, async () => {
      const { commit, input, denied, runPath } = fixture();
      for (const dir of ["policy", "inside"]) mkdirSync(join(runPath, dir));
      symlinkSync("../inside/alias", join(runPath, "policy/current"));
      symlinkSync("other", join(runPath, "inside/alias"));
      const baseRevision = commit({});
      rmSync(join(runPath, "inside/alias"));
      const head = commit({ [replacement === "file" ? "inside/alias" : "inside/alias/file"]: "new" });
      const request = { ...input(head), baseRevision };
      await denied(request, "protected_path");
      await denied({ ...request, scope: { startHead: baseRevision, allowedPaths: ["inside/**"] } }, "out_of_scope");
    });
  }

  // Why: two ways at each of 30 steps are a billion, and the check would never end.
  it("links that double their ways at each step are refused in time", async () => {
    const { input, runPath, denied } = fixture();
    const { stage, commit } = stagedLinks(runPath);
    for (let i = 0; i < 30; i++) {
      stage(`l${i + 1}/p`, `l${i}`);
      stage(`l${i + 1}/q`, `L${i}`);
    }
    await denied({ ...input(commit()), protectedPaths: ["rules/**"] }, "protected_path");
  }, 60_000);

  // Why: every chain has six links even when case folding gives two choices at each step.
  it("case alternatives share the same remaining chain without consuming its depth", async () => {
    const { input, host, runPath, denied } = fixture();
    const { stage, commit } = stagedLinks(runPath);
    const chain = "abcde";
    for (const [i, name] of [...chain].entries()) stage(chain[i + 1] ?? "old", name, name.toUpperCase());
    stage("rules", "ab", "Ab/alias");
    const baseRevision = commit();
    stage("a", "latest");
    if (!(await session.checkPush(host, { ...input(commit()), baseRevision })).ok) expect.unreachable();
    // A real directory beside a folded match must also be followed.
    stage("Ab/alias/file", "through-dir");
    await denied({ ...input(commit()), baseRevision, protectedPaths: ["Ab/rules/file"] }, "protected_path");
  });

  // Why: a single new link must not start a Git process per existing target.
  it("existing link blobs share one batch read", async () => {
    const { commit, input, host, runPath } = fixture("sha256");
    for (let i = 0; i < 300; i++) symlinkSync(`file-\n${i}`, join(runPath, `link-${i}`));
    const baseRevision = commit({});
    symlinkSync("link-1", join(runPath, "latest"));
    const request = { ...input(commit({})), baseRevision };
    let batches = 0;
    let singles = 0;
    observeGit((args) => {
      const command = args[args.indexOf("cat-file") + 1];
      if (command === "--batch") batches++;
      if (command === "blob") singles++;
    });
    if (!(await session.checkPush(host, request)).ok) expect.unreachable();
    if (singles !== 1) expect.unreachable(); // The new blob was already read for scanning.
    if (batches !== 1) expect.unreachable();
  });

  // Why: a finished turn can survive a stopped Git, but a host that keeps failing must give up without a secret incident.
  for (const stops of [1, Infinity]) {
    it(`a turn tries the check at most three times when fsck stops ${stops === 1 ? "once" : "every time"}`, async () => {
      const { host, commit, input, quarantined, incidents, staged } = fixture();
      const request = input(commit({ file: "a" }));
      const calls = interruptGit("fsck", stops);
      const reports: string[] = [];
      const result = await session.checkPush(host, request, (code) => reports.push(code));
      expect(reports).toStrictEqual(stops === 1 ? [] : ["untrusted_fetch:fsck"]);
      expect(calls()).toBe(stops === 1 ? 2 : 3);
      if (stops === 1) {
        if (!result.ok) expect.unreachable();
      } else expect<unknown>(result).toStrictEqual(err({ kind: "untrusted_fetch" }));
      expect(existsSync(request.mirrorPath)).toBe(result.ok);
      expect(staged.length).toBe(result.ok ? 1 : 0);
      expect([quarantined, incidents]).toStrictEqual([[], []]);
    });
  }

  // Why: a slow scanner or a busy disk must not cost a finished turn. Content that no try could scan is still withheld, once.
  for (const failing of ["scan", "stage"] as const) {
    for (const stops of [1, Infinity]) {
      it(`a turn tries again when ${failing} fails ${stops === 1 ? "once" : "every time"}`, async () => {
        const { host, commit, input, quarantined, incidents, staged } = fixture();
        const request = input(commit({ file: "unseen marker" }));
        let calls = 0;
        const fails = () => ++calls <= stops;
        const flaky: session.PushHost = {
          ...host,
          ...(failing === "scan" && {
            scanner: { scan: async () => (fails() ? err({ kind: "timeout", limitMs: 1 }) : ok([])) },
          }),
          ...(failing === "stage" && {
            stage: async (summary, bytes) => {
              if (fails()) throw new Error("private location");
              await host.stage(summary, bytes);
            },
          }),
        };
        const result = await session.checkPush(flaky, request);
        if (stops === 1) {
          if (!result.ok) expect.unreachable();
        } else {
          expect<unknown>(result).toStrictEqual(err({ kind: `${failing}_failed` }));
          if (calls !== 3) expect.unreachable();
        }
        expect(existsSync(request.mirrorPath)).toBe(result.ok);
        expect(staged.length).toBe(result.ok ? 1 : 0);
        const withheld = failing === "scan" && !result.ok;
        if (withheld) if (!Buffer.from(quarantined[0] ?? []).includes("unseen marker")) expect.unreachable();
        expect([quarantined.length, incidents]).toStrictEqual(withheld ? [1, ["scan_failed"]] : [0, []]);
      });
    }
  }

  // Why: a later interruption elsewhere says nothing about content that the first scan did not get through.
  for (const kills of [1, 2]) {
    it(`content of an unfinished scan is ${kills === 1 ? "released by a later scan" : "withheld when Git stops the later tries"}`, async () => {
      const { host, commit, input, quarantined, incidents } = fixture();
      const request = input(commit({ file: "unseen marker" }));
      let scans = 0;
      const scanner: session.PushHost["scanner"] = {
        scan: async () => {
          if (++scans > 1) return ok([]);
          interruptGit("fsck", kills);
          return err({ kind: "timeout", limitMs: 1 });
        },
      };
      const reports: string[] = [];
      const result = await session.checkPush({ ...host, scanner }, request, (code) => reports.push(code));
      if (kills === 1) {
        if (!result.ok) expect.unreachable();
        expect([reports, quarantined, incidents]).toStrictEqual([[], [], []]);
        return;
      }
      expect(result).toStrictEqual(err({ kind: "scan_failed" }));
      expect([reports, incidents]).toStrictEqual([["untrusted_fetch:fsck", "scan_failed:timeout"], ["scan_failed"]]);
      if (quarantined.length !== 1) expect.unreachable();
      if (!Buffer.from(quarantined[0] ?? []).includes("unseen marker")) expect.unreachable();
    });
  }

  // Why: a later scan decides by itself. What it finds is refused at once, and what it cleared is not withheld later.
  for (const found of [true, false]) {
    it(`after an unfinished scan ${found ? "a finding refuses at once" : "clean content that can't be stored isn't withheld"}`, async () => {
      const { host, commit, input, quarantined, incidents, staged } = fixture();
      let scans = 0;
      const finding = {
        kind: "rule",
        rule: "example",
        startLine: 1,
        startColumn: 1,
        endLine: 1,
        endColumn: 2,
      } as const;
      const flaky: session.PushHost = {
        ...host,
        scanner: {
          scan: async () => {
            if (++scans === 1) return err({ kind: "engine-failed", exitCode: 2, signal: null });
            return ok(found ? [{ ...finding, scanDigest: "0".repeat(64) }] : []);
          },
        },
        stage: async () => {
          throw new Error("private location");
        },
      };
      const result = await session.checkPush(flaky, input(commit({ file: "a" })));
      expect(result).toStrictEqual(err({ kind: found ? "secret_detected" : "stage_failed" }));
      if (found) if (scans !== 2) expect.unreachable();
      expect([quarantined.length, incidents]).toStrictEqual(found ? [1, ["secret_detected"]] : [0, []]);
      expect(staged).toStrictEqual([]);
    });
  }

  // Why: the next try needs the folder of the last one. Without it the turn would end, and name the wrong step.
  for (const failures of [1, 2]) {
    it(`a folder that stays ${failures === 1 ? "once is removed before the next try" : "ends the tries at the step that stopped"}`, async () => {
      const { host, commit, input } = fixture();
      const calls = interruptGit("fsck");
      failRemovals(failures);
      const reports: string[] = [];
      const result = await session.checkPush(host, input(commit({ file: "a" })), (code) => reports.push(code));
      expect(result.ok).toBe(failures === 1);
      expect(calls()).toBe(failures === 1 ? 2 : 1);
      expect(reports).toStrictEqual(failures === 1 ? [] : ["untrusted_fetch:fsck"]);
    });
  }

  // Why: the time that is kept for sealing a turn must not go to more tries of a turn that was stopped.
  for (const late of [false, true]) {
    it(`a turn stopped ${late ? "while its folder is removed" : "during a try"} begins no further one`, async () => {
      const { host, commit, input } = fixture();
      const calls = interruptGit("fsck");
      const stop = new AbortController();
      if (late) failRemovals(1, "", () => stop.abort());
      else stop.abort();
      const result = await session.checkPush(host, input(commit({ file: "a" })), undefined, stop.signal);
      expect(result).toStrictEqual(err({ kind: "untrusted_fetch" }));
      expect(calls()).toBe(1);
    });
  }

  // Why: the content of a withheld commit is gone, so only this line can still say why no scan came to a result.
  for (const [name, content, scanner, cause] of [
    [
      "text that is encoded too deeply",
      "unseen marker",
      async () => err({ kind: "decode-depth-exceeded", limit: 2 }),
      "decode-depth-exceeded",
    ],
    ["text that is too large", `unseen marker${"x".repeat(EXACT_LIMITS.maxInputBytes)}`, undefined, "input-too-large"],
    ["a scan whose time was over", "unseen marker", async () => err({ kind: "timeout", limitMs: 1 }), "timeout"],
    [
      "a scan that could open no more files",
      "unseen marker",
      async () => err({ kind: "workspace-failed", code: "EMFILE" }),
      "workspace-failed",
    ],
    [
      "a scanner that throws",
      "unseen marker",
      async () => {
        throw new Error("unseen marker");
      },
      "threw",
    ],
    [
      "an answer without a list",
      "unseen marker",
      async () => Object.defineProperty(ok([]), "value", { value: undefined }),
      "report-malformed",
    ],
  ] as const satisfies readonly (readonly [
    string,
    string,
    session.PushHost["scanner"]["scan"] | undefined,
    string,
  ])[]) {
    it(`${name} is reported once as ${cause}, without the content`, async () => {
      const { host, commit, input } = fixture();
      const reports: string[] = [];
      const result = await session.checkPush(
        { ...host, ...(scanner && { scanner: { scan: scanner } }) },
        input(commit({ "unseen-name": content }, "unseen message")),
        (code) => reports.push(code),
      );
      expect(result).toStrictEqual(err({ kind: "scan_failed" }));
      expect(reports).toStrictEqual([`scan_failed:${cause}`]);
    });
  }

  // Why: a line about a failed scan would be wrong for a commit that a scan decided.
  for (const found of [false, true]) {
    it(`${found ? "a found secret" : "a clean commit"} reports no cause`, async () => {
      const { host, commit, input } = fixture();
      const finding = {
        kind: "rule",
        rule: "example",
        startLine: 1,
        startColumn: 1,
        endLine: 1,
        endColumn: 2,
      } as const;
      let scans = 0;
      // An interrupted try before the decision must not leave a line behind.
      const scanner: session.PushHost["scanner"] = {
        scan: async () => {
          if (++scans === 1) return err({ kind: "timeout", limitMs: 1 });
          return ok(found ? [{ ...finding, scanDigest: "0".repeat(64) }] : []);
        },
      };
      const reports: string[] = [];
      const result = await session.checkPush({ ...host, scanner }, input(commit({ file: "a" })), (code) =>
        reports.push(code),
      );
      expect(result.ok).toBe(!found);
      expect(reports).toStrictEqual([]);
    });
  }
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
