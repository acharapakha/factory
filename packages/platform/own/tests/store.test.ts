import { afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addOwn, listOwn, readOwnText, undoOwn } from "@acharapakha/factory-platform/own";

afterEach(() => {
  mock.restore();
});

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const digestOf = (...lines: string[]) => `sha256:${createHash("sha256").update(lines.join("")).digest("hex")}`;
const oneSentence = (error: unknown) =>
  error instanceof Error && !error.message.includes("\n") && (error.message.match(/\.(\s|$)/g)?.length ?? 0) === 1;

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "own-store-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Why: the user's own entries need versioned storage that creates a private repository, skips duplicates, and takes changes back safely.
test("addOwn, listOwn and undoOwn track versions, skip unchanged writes, and refuse conflicting undos", async () => {
  const dir = scratch();
  const root = join(dir, "own");

  expect(await listOwn(root)).toStrictEqual([]);
  expect(existsSync(root)).toBe(false);

  // Poison global Git config so any leaked user setting or hook would fail or alter commits.
  const badGlobal = join(dir, "gitconfig");
  const hooks = join(dir, "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  writeFileSync(badGlobal, `[commit]\n\tgpgsign = true\n[core]\n\thooksPath = ${hooks}\n`);
  Object.assign(process, { ["env"]: { ...process.env, GIT_CONFIG_GLOBAL: badGlobal } });

  const first = await addOwn(root, {
    kind: "skill",
    name: "check-diff",
    files: [
      { path: "SKILL.md", bytes: "# Check diff\nRead every line.\n" },
      { path: "bin/run", bytes: "#!/bin/sh\necho ok\n", executable: true },
    ],
    why: "First skill version",
  });
  if (!first) expect.unreachable();
  if ((statSync(root).mode & 0o777) !== 0o700) expect.unreachable();

  const firstDigest = digestOf(
    `${sha("# Check diff\nRead every line.\n")} - SKILL.md\n`,
    `${sha("#!/bin/sh\necho ok\n")} x bin/run\n`,
  );
  const [listedFirst] = await listOwn(root);
  if (!listedFirst) expect.unreachable();
  if (listedFirst.kind !== "skill") expect.unreachable();
  if (listedFirst.name !== "check-diff") expect.unreachable();
  if (listedFirst.digest !== firstDigest) expect.unreachable();
  if (listedFirst.commit !== first) expect.unreachable();
  if (listedFirst.why !== "First skill version") expect.unreachable();
  expect(listedFirst.time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

  const author = execFileSync("git", ["-C", root, "log", "-1", "--format=%an <%ae>"], { encoding: "utf8" }).trim();
  if (author !== "Factory <factory@example.invalid>") expect.unreachable();

  const second = await addOwn(root, {
    kind: "skill",
    name: "check-diff",
    files: [{ path: "SKILL.md", bytes: "# Check diff\nRead the whole diff.\n" }],
    why: "Second skill version",
  });
  if (!(second && second !== first)) expect.unreachable();
  expect(existsSync(join(root, "skills", "check-diff", "bin", "run"))).toBe(false);

  const secondDigest = digestOf(`${sha("# Check diff\nRead the whole diff.\n")} - SKILL.md\n`);
  expect(
    await addOwn(root, {
      kind: "skill",
      name: "check-diff",
      files: [{ path: "SKILL.md", bytes: "# Check diff\nRead the whole diff.\n" }],
      why: "Same content again",
    }),
  ).toBe(undefined);
  const [listedSecond] = await listOwn(root);
  if (listedSecond?.commit !== second) expect.unreachable();
  if (listedSecond?.digest !== secondDigest) expect.unreachable();
  if (listedSecond?.why !== "Second skill version") expect.unreachable();

  // Later changes stand in the way of undoing the first commit directly.
  await expect(undoOwn(root, first)).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
  expect(readFileSync(join(root, "skills", "check-diff", "SKILL.md"), "utf8")).toBe(
    "# Check diff\nRead the whole diff.\n",
  );
  if ((await listOwn(root))[0]?.commit !== second) expect.unreachable();

  // Undo the second version, then undo the first entry.
  const undoSecond = await undoOwn(root, second);
  const [restored] = await listOwn(root);
  if (restored?.digest !== firstDigest) expect.unreachable();
  if (restored?.commit !== undoSecond) expect.unreachable();
  expect(readFileSync(join(root, "skills", "check-diff", "bin", "run"), "utf8")).toBe("#!/bin/sh\necho ok\n");

  await undoOwn(root, first);
  expect(await listOwn(root)).toStrictEqual([]);
  expect(existsSync(join(root, "skills", "check-diff"))).toBe(false);
});

function history(root: string, ...args: string[]) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
}

// Why: undo must never give back a connector approval that the owner withdrew.
test("undoOwn refuses a change to accepted.yaml alone and leaves history clean", async () => {
  const root = scratch();
  const file = join(root, "accepted.yaml");
  writeFileSync(file, `tracker: sha256:${sha("tracker")}\n`);
  await listOwn(root);
  rmSync(file);
  await listOwn(root);
  const head = history(root, "rev-parse", "HEAD");
  await expect(undoOwn(root, head)).rejects.toMatchObject(oneSentence);
  expect(existsSync(file)).toBe(false);
  expect(history(root, "rev-parse", "HEAD")).toBe(head);
  expect(history(root, "status", "--porcelain")).toBe("");
});

for (const removed of [false, true]) {
  test(`undoOwn reverts a mixed commit and leaves accepted.yaml ${removed ? "absent" : "unchanged"}`, async () => {
    const root = scratch();
    const file = join(root, "accepted.yaml");
    const instruction = join(root, "instructions", "all.md");
    const approvals = `tracker: sha256:${sha("tracker")}\n`;
    mkdirSync(join(root, "instructions"));
    writeFileSync(instruction, "Before\n");
    if (removed) writeFileSync(file, approvals);
    await listOwn(root);
    writeFileSync(instruction, "After\n");
    if (removed) rmSync(file);
    else writeFileSync(file, approvals);
    const [entry] = await listOwn(root);
    if (!entry) expect.unreachable();

    const undo = await undoOwn(root, entry.commit);
    expect(readFileSync(instruction, "utf8")).toBe("Before\n");
    if (removed) expect(existsSync(file)).toBe(false);
    else expect(readFileSync(file, "utf8")).toBe(approvals);
    expect(history(root, "log", "-1", "--format=%H %P")).toBe(`${undo} ${entry.commit}`);
    expect(history(root, "status", "--porcelain")).toBe("");
  });
}

// Why: edits made directly in the folder—including pre-Git folders, ignored files, and nested clones—must never be silently lost.
test("changes made by hand are committed before listing or new entries and can be restored", async () => {
  const dir = scratch();
  const emptyRoot = join(dir, "empty-own");
  mkdirSync(emptyRoot);
  expect(await listOwn(emptyRoot)).toStrictEqual([]);
  expect(existsSync(join(emptyRoot, ".git"))).toBe(false);

  const root = join(dir, "own");
  mkdirSync(join(root, "instructions"), { recursive: true, mode: 0o755 });
  writeFileSync(join(root, "instructions", "all.md"), "Written before Git\n");

  // listOwn on a pre-existing plain folder must initialize Git, commit hand-made entries, and return them.
  let entries = await listOwn(root);
  if ((statSync(root).mode & 0o777) !== 0o700) expect.unreachable();
  expect(entries.map((e) => [e.kind, e.name, e.why])).toStrictEqual([["instruction", "all", "Changed by hand"]]);

  const added = await addOwn(root, {
    kind: "work-type",
    name: "quick-check",
    files: [{ path: "quick-check.yaml", bytes: "id: quick_check\n" }],
    why: "Add quick check",
  });
  if (!added) expect.unreachable();

  entries = await listOwn(root);
  expect(entries.map((e) => [e.kind, e.name, e.why])).toStrictEqual([
    ["instruction", "all", "Changed by hand"],
    ["work-type", "quick-check", "Add quick check"],
  ]);

  // Modify an existing entry by hand, then overwrite it with addOwn; undoing addOwn must restore the hand edit.
  writeFileSync(join(root, "instructions", "all.md"), "Edited by hand\n");
  const replaced = await addOwn(root, {
    kind: "instruction",
    name: "all",
    files: [{ path: "all.md", bytes: "Replaced by tool\n" }],
    why: "Replace instruction",
  });
  if (!replaced) expect.unreachable();
  expect(await readOwnText(root, { roleId: "lead", stageId: "implement" })).toBe("Replaced by tool");

  await undoOwn(root, replaced);
  expect(await readOwnText(root, { roleId: "lead", stageId: "implement" })).toBe("Edited by hand");

  // Hand-made files matched by .gitignore must still be committed and restorable after addOwn replaces the entry.
  writeFileSync(join(root, ".gitignore"), "*.bin\n");
  mkdirSync(join(root, "skills", "hand-skill"), { recursive: true });
  writeFileSync(join(root, "skills", "hand-skill", "SKILL.md"), "# Hand skill\n");
  writeFileSync(join(root, "skills", "hand-skill", "weights.bin"), "precious-bytes");
  const replacedSkill = await addOwn(root, {
    kind: "skill",
    name: "hand-skill",
    files: [{ path: "SKILL.md", bytes: "# Replaced skill\n" }],
    why: "Replace hand skill",
  });
  if (!replacedSkill) expect.unreachable();
  expect(existsSync(join(root, "skills", "hand-skill", "weights.bin"))).toBe(false);
  await undoOwn(root, replacedSkill);
  expect(readFileSync(join(root, "skills", "hand-skill", "weights.bin"), "utf8")).toBe("precious-bytes");

  // A hand-cloned entry with its own .git must be refused before addOwn removes its folder.
  const cloned = join(root, "skills", "cloned");
  mkdirSync(cloned, { recursive: true });
  execFileSync("git", ["-C", cloned, "init", "--quiet", "--template=", "--initial-branch=main"], {
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });
  writeFileSync(join(cloned, "SKILL.md"), "# Cloned by hand\n");
  execFileSync(
    "git",
    ["-c", "user.name=User", "-c", "user.email=user@example.invalid", "-C", cloned, "add", "SKILL.md"],
    { env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } },
  );
  execFileSync(
    "git",
    [
      "-c",
      "user.name=User",
      "-c",
      "user.email=user@example.invalid",
      "-C",
      cloned,
      "commit",
      "--quiet",
      "-m",
      "Clone commit",
    ],
    { env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } },
  );

  await expect(
    addOwn(root, {
      kind: "skill",
      name: "cloned",
      files: [{ path: "SKILL.md", bytes: "# Overwrite attempt\n" }],
      why: "Overwrite cloned",
    }),
  ).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
  expect(readFileSync(join(cloned, "SKILL.md"), "utf8")).toBe("# Cloned by hand\n");
  expect(existsSync(join(cloned, ".git"))).toBe(true);
  rmSync(join(cloned, ".git"), { recursive: true, force: true });

  writeFileSync(join(root, "work-types", "quick-check.yaml"), "id: edited_by_hand\n");
  entries = await listOwn(root);
  if (entries.find((e) => e.name === "quick-check")?.why !== "Changed by hand") expect.unreachable();
  if (entries.find((e) => e.name === "cloned")?.why !== "Changed by hand") expect.unreachable();
});

// Why: unsafe paths, links, oversized entries, unreadable instructions, and concurrent Git locks must fail clearly in one sentence.
test("refuses escaping paths, links, bad names, oversized entries, bad instructions, and lock collisions", async () => {
  const dir = scratch();
  const root = join(dir, "own");

  for (const badPath of ["../outside.txt", "/etc/passwd", "sub/../../outside.txt", "a\\..\\b"]) {
    await expect(
      addOwn(root, {
        kind: "tool",
        name: "finder",
        files: [{ path: badPath, bytes: "no" }],
        why: "Escape",
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
  }
  expect(existsSync(join(dir, "outside.txt"))).toBe(false);
  expect(existsSync(root)).toBe(false);

  for (const badName of ["Upper", "under_score", "-leading", "trailing-", "a/b", ""]) {
    await expect(
      addOwn(root, {
        kind: "connector",
        name: badName,
        files: [{ path: "connector.yaml", bytes: "ok: true\n" }],
        why: "Bad name",
      }),
    ).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
  }

  // Unknown instruction names list every name readOwnText accepts; oversize and non-UTF-8 texts match readOwnText's limit.
  await expect(
    addOwn(root, {
      kind: "instruction",
      name: "notes",
      files: [{ path: "notes.md", bytes: "ignored\n" }],
      why: "Unused instruction",
    }),
  ).rejects.toThrow(
    expect.toSatisfy(
      (error) =>
        oneSentence(error) &&
        error instanceof Error &&
        ["all", "lead", "validator", "researcher", "implement", "review", "investigate"].every((n) =>
          error.message.includes(n),
        ),
    ),
  );
  await expect(
    addOwn(root, {
      kind: "instruction",
      name: "lead",
      files: [{ path: "lead.md", bytes: "a".repeat(64 * 1024 + 1) }],
      why: "Too long",
    }),
  ).rejects.toMatchObject({ message: 'Own instruction "lead" can\'t be used: it is larger than 64 KiB.' });
  await expect(
    addOwn(root, {
      kind: "instruction",
      name: "lead",
      files: [{ path: "lead.md", bytes: new Uint8Array([0xff]) }],
      why: "Binary",
    }),
  ).rejects.toMatchObject({ message: "Own instruction \"lead\" can't be used: it isn't UTF-8." });
  await expect(
    addOwn(root, {
      kind: "instruction",
      name: "lead",
      files: [{ path: "lead.md", bytes: "a\0b" }],
      why: "Nul",
    }),
  ).rejects.toMatchObject({ message: "Own instruction \"lead\" can't be used: it isn't UTF-8 text." });

  // More than 64 files and more than 1 MiB.
  const tooMany = Array.from({ length: 65 }, (_, i) => ({ path: `f-${i}.txt`, bytes: "x" }));
  await expect(addOwn(root, { kind: "tool", name: "many", files: tooMany, why: "Too many" })).rejects.toThrow(
    expect.toSatisfy((error) => oneSentence(error)),
  );
  await expect(
    addOwn(root, {
      kind: "connector",
      name: "huge",
      files: [
        { path: "a.bin", bytes: new Uint8Array(512 * 1024 + 1) },
        { path: "b.bin", bytes: new Uint8Array(512 * 1024) },
      ],
      why: "Too large",
    }),
  ).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));

  // Valid tool & connector entries, then a symbolic link and a Git lock collision.
  await addOwn(root, {
    kind: "tool",
    name: "finder",
    files: [{ path: "tool.yaml", bytes: "name: finder\n" }],
    why: "Add tool",
  });
  await addOwn(root, {
    kind: "connector",
    name: "linear-extra",
    files: [{ path: "connector.yaml", bytes: "name: linear-extra\n" }],
    why: "Add connector",
  });
  if ((await listOwn(root)).length !== 2) expect.unreachable();

  const link = join(root, "tools", "linked");
  symlinkSync(dir, link);
  await expect(listOwn(root)).rejects.toThrow(expect.toSatisfy((error) => oneSentence(error)));
  rmSync(link);

  const lock = join(root, ".git", "index.lock");
  writeFileSync(lock, "");
  await expect(
    addOwn(root, {
      kind: "instruction",
      name: "review",
      files: [{ path: "review.md", bytes: "Check boundaries.\n" }],
      why: "Locked",
    }),
  ).rejects.toMatchObject({ message: "Try again." });
  expect(existsSync(join(root, "instructions", "review.md"))).toBe(false);
  rmSync(lock);

  // Ref lock collides only at commit/revert time: refused calls must roll back disk and index so nothing leaks as Changed by hand.
  const refLock = join(root, ".git", "refs", "heads", "main.lock");
  writeFileSync(refLock, "");
  await expect(
    addOwn(root, {
      kind: "instruction",
      name: "review",
      files: [{ path: "review.md", bytes: "Check boundaries.\n" }],
      why: "Ref locked new",
    }),
  ).rejects.toMatchObject({ message: "Try again." });
  await expect(
    addOwn(root, {
      kind: "tool",
      name: "finder",
      files: [{ path: "tool.yaml", bytes: "name: finder-v2\n" }],
      why: "Ref locked update",
    }),
  ).rejects.toMatchObject({ message: "Try again." });
  const latestCommit = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await expect(undoOwn(root, latestCommit)).rejects.toMatchObject({ message: "Try again." });
  expect(existsSync(join(root, "instructions", "review.md"))).toBe(false);
  expect(readFileSync(join(root, "tools", "finder", "tool.yaml"), "utf8")).toBe("name: finder\n");
  expect(existsSync(join(root, "connectors", "linear-extra", "connector.yaml"))).toBe(true);
  rmSync(refLock);
  expect((await listOwn(root)).map((e) => [e.name, e.why])).toStrictEqual([
    ["finder", "Add tool"],
    ["linear-extra", "Add connector"],
  ]);

  // Two concurrent addOwn calls must not combine commits or leave the loser's files on disk.
  const concurrent = await Promise.allSettled([
    addOwn(root, {
      kind: "instruction",
      name: "lead",
      files: [{ path: "lead.md", bytes: "Lead rules.\n" }],
      why: "Add lead instruction",
    }),
    addOwn(root, {
      kind: "instruction",
      name: "review",
      files: [{ path: "review.md", bytes: "Review rules.\n" }],
      why: "Add review instruction",
    }),
  ]);
  const fulfilled = concurrent.filter((r): r is PromiseFulfilledResult<string | undefined> => r.status === "fulfilled");
  const rejected = concurrent.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  if (fulfilled.length !== 1) expect.unreachable();
  if (rejected.length !== 1) expect.unreachable();
  const [won] = fulfilled;
  const [lost] = rejected;
  if (!won?.value) expect.unreachable();
  if (!lost) expect.unreachable();
  if ((lost.reason as Error).message !== "Try again.") expect.unreachable();

  const afterConcurrent = await listOwn(root);
  if (afterConcurrent.length !== 3) expect.unreachable();
  expect(afterConcurrent.some((e) => e.why === "Changed by hand")).toBe(false);
  await undoOwn(root, won.value);
  if ((await listOwn(root)).length !== 2) expect.unreachable();

  // Concurrent first-time addOwn calls on a missing folder must also serialize via the lock and refuse one cleanly.
  const freshRoot = join(dir, "fresh-own");
  const firstRace = await Promise.allSettled([
    addOwn(freshRoot, {
      kind: "instruction",
      name: "all",
      files: [{ path: "all.md", bytes: "First race A.\n" }],
      why: "First A",
    }),
    addOwn(freshRoot, {
      kind: "instruction",
      name: "lead",
      files: [{ path: "lead.md", bytes: "First race B.\n" }],
      why: "First B",
    }),
  ]);
  if (firstRace.filter((r) => r.status === "fulfilled").length !== 1) expect.unreachable();
  if (firstRace.filter((r) => r.status === "rejected").length !== 1) expect.unreachable();
  if ((await listOwn(freshRoot)).length !== 1) expect.unreachable();

  // A process killed with SIGKILL mid-call leaves .git/own.lock behind without running finally, and must not wedge later calls.
  const fakeBin = join(dir, "fake-bin");
  const marker = join(dir, "in-git");
  mkdirSync(fakeBin);
  writeFileSync(join(fakeBin, "git"), `#!/bin/sh\n: > "${marker}"\nsleep 30\n`, { mode: 0o700 });

  const entryUrl = new URL("../src/index.ts", import.meta.url).href;
  const holder = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { listOwn } from ${JSON.stringify(entryUrl)}; await listOwn(${JSON.stringify(root)});`,
    ],
    {
      detached: true,
      env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  let holderErr = "";
  holder.stderr?.on("data", (chunk: Buffer) => {
    holderErr += chunk.toString("utf8");
  });
  onTestFinished(() => {
    if (holder.pid) {
      try {
        process.kill(-holder.pid, "SIGKILL");
      } catch {}
    }
  });

  while (!existsSync(marker)) {
    expect(holder.exitCode, `Holder exited early: ${holderErr}`).toBe(null);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await expect(listOwn(root)).rejects.toMatchObject({ message: "Try again." });

  if (!holder.pid) expect.unreachable();
  process.kill(-holder.pid, "SIGKILL");
  await once(holder, "close");
  expect(existsSync(join(root, ".git", "own.lock"))).toBe(true);

  if ((await listOwn(root)).length !== 2) expect.unreachable();
  const afterKill = await addOwn(root, {
    kind: "instruction",
    name: "all",
    files: [{ path: "all.md", bytes: "After SIGKILL.\n" }],
    why: "Add after killed holder",
  });
  if (!afterKill) expect.unreachable();
  await undoOwn(root, afterKill);
  if ((await listOwn(root)).length !== 2) expect.unreachable();

  // A damaged .git/own.lock file must fail with one sentence that names .git/own.lock rather than saying Try again.
  const ownLock = join(root, ".git", "own.lock");
  writeFileSync(ownLock, "not-sqlite");
  await expect(listOwn(root)).rejects.toThrow(
    expect.toSatisfy((error) => oneSentence(error) && (error as Error).message.includes(".git/own.lock")),
  );
  rmSync(ownLock);
  if ((await listOwn(root)).length !== 2) expect.unreachable();
});
