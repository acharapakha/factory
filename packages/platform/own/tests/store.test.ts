import assert from "node:assert/strict";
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
import { type TestContext, test } from "node:test";
import { addOwn, listOwn, readOwnText, undoOwn } from "@acharapakha/factory-platform/own";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const digestOf = (...lines: string[]) => `sha256:${createHash("sha256").update(lines.join("")).digest("hex")}`;
const oneSentence = (error: unknown) =>
  error instanceof Error && !error.message.includes("\n") && (error.message.match(/\.(\s|$)/g)?.length ?? 0) === 1;

function scratch(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "own-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Why: the user's own entries need versioned storage that creates a private repository, skips duplicates, and takes changes back safely.
test("addOwn, listOwn and undoOwn track versions, skip unchanged writes, and refuse conflicting undos", async (t) => {
  const dir = scratch(t);
  const root = join(dir, "own");

  assert.deepEqual(await listOwn(root), []);
  assert.equal(existsSync(root), false);

  // Poison global Git config so any leaked user setting or hook would fail or alter commits.
  const badGlobal = join(dir, "gitconfig");
  const hooks = join(dir, "hooks");
  mkdirSync(hooks);
  writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  writeFileSync(badGlobal, `[commit]\n\tgpgsign = true\n[core]\n\thooksPath = ${hooks}\n`);
  t.mock.property(process, "env", { ...process.env, GIT_CONFIG_GLOBAL: badGlobal });

  const first = await addOwn(root, {
    kind: "skill",
    name: "check-diff",
    files: [
      { path: "SKILL.md", bytes: "# Check diff\nRead every line.\n" },
      { path: "bin/run", bytes: "#!/bin/sh\necho ok\n", executable: true },
    ],
    why: "First skill version",
  });
  assert.ok(first);
  assert.equal(statSync(root).mode & 0o777, 0o700);

  const firstDigest = digestOf(
    `${sha("# Check diff\nRead every line.\n")} - SKILL.md\n`,
    `${sha("#!/bin/sh\necho ok\n")} x bin/run\n`,
  );
  const [listedFirst] = await listOwn(root);
  assert.ok(listedFirst);
  assert.equal(listedFirst.kind, "skill");
  assert.equal(listedFirst.name, "check-diff");
  assert.equal(listedFirst.digest, firstDigest);
  assert.equal(listedFirst.commit, first);
  assert.equal(listedFirst.why, "First skill version");
  assert.match(listedFirst.time, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

  const author = execFileSync("git", ["-C", root, "log", "-1", "--format=%an <%ae>"], { encoding: "utf8" }).trim();
  assert.equal(author, "Factory <factory@example.invalid>");

  const second = await addOwn(root, {
    kind: "skill",
    name: "check-diff",
    files: [{ path: "SKILL.md", bytes: "# Check diff\nRead the whole diff.\n" }],
    why: "Second skill version",
  });
  assert.ok(second && second !== first);
  assert.equal(existsSync(join(root, "skills", "check-diff", "bin", "run")), false);

  const secondDigest = digestOf(`${sha("# Check diff\nRead the whole diff.\n")} - SKILL.md\n`);
  assert.equal(
    await addOwn(root, {
      kind: "skill",
      name: "check-diff",
      files: [{ path: "SKILL.md", bytes: "# Check diff\nRead the whole diff.\n" }],
      why: "Same content again",
    }),
    undefined,
  );
  const [listedSecond] = await listOwn(root);
  assert.equal(listedSecond?.commit, second);
  assert.equal(listedSecond?.digest, secondDigest);
  assert.equal(listedSecond?.why, "Second skill version");

  // Later changes stand in the way of undoing the first commit directly.
  await assert.rejects(undoOwn(root, first), (error) => oneSentence(error));
  assert.equal(
    readFileSync(join(root, "skills", "check-diff", "SKILL.md"), "utf8"),
    "# Check diff\nRead the whole diff.\n",
  );
  assert.equal((await listOwn(root))[0]?.commit, second);

  // Undo the second version, then undo the first entry.
  const undoSecond = await undoOwn(root, second);
  const [restored] = await listOwn(root);
  assert.equal(restored?.digest, firstDigest);
  assert.equal(restored?.commit, undoSecond);
  assert.equal(readFileSync(join(root, "skills", "check-diff", "bin", "run"), "utf8"), "#!/bin/sh\necho ok\n");

  await undoOwn(root, first);
  assert.deepEqual(await listOwn(root), []);
  assert.equal(existsSync(join(root, "skills", "check-diff")), false);
});

function history(root: string, ...args: string[]) {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
}

// Why: undo must never give back a connector approval that the owner withdrew.
test("undoOwn refuses a change to accepted.yaml alone and leaves history clean", async (t) => {
  const root = scratch(t);
  const file = join(root, "accepted.yaml");
  writeFileSync(file, `tracker: sha256:${sha("tracker")}\n`);
  await listOwn(root);
  rmSync(file);
  await listOwn(root);
  const head = history(root, "rev-parse", "HEAD");
  await assert.rejects(undoOwn(root, head), oneSentence);
  assert.equal(existsSync(file), false);
  assert.equal(history(root, "rev-parse", "HEAD"), head);
  assert.equal(history(root, "status", "--porcelain"), "");
});

for (const removed of [false, true]) {
  test(`undoOwn reverts a mixed commit and leaves accepted.yaml ${removed ? "absent" : "unchanged"}`, async (t) => {
    const root = scratch(t);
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
    assert.ok(entry);

    const undo = await undoOwn(root, entry.commit);
    assert.equal(readFileSync(instruction, "utf8"), "Before\n");
    if (removed) assert.equal(existsSync(file), false);
    else assert.equal(readFileSync(file, "utf8"), approvals);
    assert.equal(history(root, "log", "-1", "--format=%H %P"), `${undo} ${entry.commit}`);
    assert.equal(history(root, "status", "--porcelain"), "");
  });
}

// Why: edits made directly in the folder—including pre-Git folders, ignored files, and nested clones—must never be silently lost.
test("changes made by hand are committed before listing or new entries and can be restored", async (t) => {
  const dir = scratch(t);
  const emptyRoot = join(dir, "empty-own");
  mkdirSync(emptyRoot);
  assert.deepEqual(await listOwn(emptyRoot), []);
  assert.equal(existsSync(join(emptyRoot, ".git")), false);

  const root = join(dir, "own");
  mkdirSync(join(root, "instructions"), { recursive: true, mode: 0o755 });
  writeFileSync(join(root, "instructions", "all.md"), "Written before Git\n");

  // listOwn on a pre-existing plain folder must initialize Git, commit hand-made entries, and return them.
  let entries = await listOwn(root);
  assert.equal(statSync(root).mode & 0o777, 0o700);
  assert.deepEqual(
    entries.map((e) => [e.kind, e.name, e.why]),
    [["instruction", "all", "Changed by hand"]],
  );

  const added = await addOwn(root, {
    kind: "work-type",
    name: "quick-check",
    files: [{ path: "quick-check.yaml", bytes: "id: quick_check\n" }],
    why: "Add quick check",
  });
  assert.ok(added);

  entries = await listOwn(root);
  assert.deepEqual(
    entries.map((e) => [e.kind, e.name, e.why]),
    [
      ["instruction", "all", "Changed by hand"],
      ["work-type", "quick-check", "Add quick check"],
    ],
  );

  // Modify an existing entry by hand, then overwrite it with addOwn; undoing addOwn must restore the hand edit.
  writeFileSync(join(root, "instructions", "all.md"), "Edited by hand\n");
  const replaced = await addOwn(root, {
    kind: "instruction",
    name: "all",
    files: [{ path: "all.md", bytes: "Replaced by tool\n" }],
    why: "Replace instruction",
  });
  assert.ok(replaced);
  assert.equal(await readOwnText(root, { roleId: "lead", stageId: "implement" }), "Replaced by tool");

  await undoOwn(root, replaced);
  assert.equal(await readOwnText(root, { roleId: "lead", stageId: "implement" }), "Edited by hand");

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
  assert.ok(replacedSkill);
  assert.equal(existsSync(join(root, "skills", "hand-skill", "weights.bin")), false);
  await undoOwn(root, replacedSkill);
  assert.equal(readFileSync(join(root, "skills", "hand-skill", "weights.bin"), "utf8"), "precious-bytes");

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

  await assert.rejects(
    addOwn(root, {
      kind: "skill",
      name: "cloned",
      files: [{ path: "SKILL.md", bytes: "# Overwrite attempt\n" }],
      why: "Overwrite cloned",
    }),
    (error) => oneSentence(error),
  );
  assert.equal(readFileSync(join(cloned, "SKILL.md"), "utf8"), "# Cloned by hand\n");
  assert.equal(existsSync(join(cloned, ".git")), true);
  rmSync(join(cloned, ".git"), { recursive: true, force: true });

  writeFileSync(join(root, "work-types", "quick-check.yaml"), "id: edited_by_hand\n");
  entries = await listOwn(root);
  assert.equal(entries.find((e) => e.name === "quick-check")?.why, "Changed by hand");
  assert.equal(entries.find((e) => e.name === "cloned")?.why, "Changed by hand");
});

// Why: unsafe paths, links, oversized entries, unreadable instructions, and concurrent Git locks must fail clearly in one sentence.
test("refuses escaping paths, links, bad names, oversized entries, bad instructions, and lock collisions", async (t) => {
  const dir = scratch(t);
  const root = join(dir, "own");

  for (const badPath of ["../outside.txt", "/etc/passwd", "sub/../../outside.txt", "a\\..\\b"]) {
    await assert.rejects(
      addOwn(root, {
        kind: "tool",
        name: "finder",
        files: [{ path: badPath, bytes: "no" }],
        why: "Escape",
      }),
      (error) => oneSentence(error),
    );
  }
  assert.equal(existsSync(join(dir, "outside.txt")), false);
  assert.equal(existsSync(root), false);

  for (const badName of ["Upper", "under_score", "-leading", "trailing-", "a/b", ""]) {
    await assert.rejects(
      addOwn(root, {
        kind: "connector",
        name: badName,
        files: [{ path: "connector.yaml", bytes: "ok: true\n" }],
        why: "Bad name",
      }),
      (error) => oneSentence(error),
    );
  }

  // Unknown instruction names list every name readOwnText accepts; oversize and non-UTF-8 texts match readOwnText's limit.
  await assert.rejects(
    addOwn(root, {
      kind: "instruction",
      name: "notes",
      files: [{ path: "notes.md", bytes: "ignored\n" }],
      why: "Unused instruction",
    }),
    (error) =>
      oneSentence(error) &&
      error instanceof Error &&
      ["all", "lead", "validator", "researcher", "implement", "review", "investigate"].every((n) =>
        error.message.includes(n),
      ),
  );
  await assert.rejects(
    addOwn(root, {
      kind: "instruction",
      name: "lead",
      files: [{ path: "lead.md", bytes: "a".repeat(64 * 1024 + 1) }],
      why: "Too long",
    }),
    { message: 'Own instruction "lead" can\'t be used: it is larger than 64 KiB.' },
  );
  await assert.rejects(
    addOwn(root, {
      kind: "instruction",
      name: "lead",
      files: [{ path: "lead.md", bytes: new Uint8Array([0xff]) }],
      why: "Binary",
    }),
    { message: "Own instruction \"lead\" can't be used: it isn't UTF-8." },
  );
  await assert.rejects(
    addOwn(root, {
      kind: "instruction",
      name: "lead",
      files: [{ path: "lead.md", bytes: "a\0b" }],
      why: "Nul",
    }),
    { message: "Own instruction \"lead\" can't be used: it isn't UTF-8 text." },
  );

  // More than 64 files and more than 1 MiB.
  const tooMany = Array.from({ length: 65 }, (_, i) => ({ path: `f-${i}.txt`, bytes: "x" }));
  await assert.rejects(addOwn(root, { kind: "tool", name: "many", files: tooMany, why: "Too many" }), (error) =>
    oneSentence(error),
  );
  await assert.rejects(
    addOwn(root, {
      kind: "connector",
      name: "huge",
      files: [
        { path: "a.bin", bytes: new Uint8Array(512 * 1024 + 1) },
        { path: "b.bin", bytes: new Uint8Array(512 * 1024) },
      ],
      why: "Too large",
    }),
    (error) => oneSentence(error),
  );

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
  assert.equal((await listOwn(root)).length, 2);

  const link = join(root, "tools", "linked");
  symlinkSync(dir, link);
  await assert.rejects(listOwn(root), (error) => oneSentence(error));
  rmSync(link);

  const lock = join(root, ".git", "index.lock");
  writeFileSync(lock, "");
  await assert.rejects(
    addOwn(root, {
      kind: "instruction",
      name: "review",
      files: [{ path: "review.md", bytes: "Check boundaries.\n" }],
      why: "Locked",
    }),
    { message: "Try again." },
  );
  assert.equal(existsSync(join(root, "instructions", "review.md")), false);
  rmSync(lock);

  // Ref lock collides only at commit/revert time: refused calls must roll back disk and index so nothing leaks as Changed by hand.
  const refLock = join(root, ".git", "refs", "heads", "main.lock");
  writeFileSync(refLock, "");
  await assert.rejects(
    addOwn(root, {
      kind: "instruction",
      name: "review",
      files: [{ path: "review.md", bytes: "Check boundaries.\n" }],
      why: "Ref locked new",
    }),
    { message: "Try again." },
  );
  await assert.rejects(
    addOwn(root, {
      kind: "tool",
      name: "finder",
      files: [{ path: "tool.yaml", bytes: "name: finder-v2\n" }],
      why: "Ref locked update",
    }),
    { message: "Try again." },
  );
  const latestCommit = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await assert.rejects(undoOwn(root, latestCommit), { message: "Try again." });
  assert.equal(existsSync(join(root, "instructions", "review.md")), false);
  assert.equal(readFileSync(join(root, "tools", "finder", "tool.yaml"), "utf8"), "name: finder\n");
  assert.equal(existsSync(join(root, "connectors", "linear-extra", "connector.yaml")), true);
  rmSync(refLock);
  assert.deepEqual(
    (await listOwn(root)).map((e) => [e.name, e.why]),
    [
      ["finder", "Add tool"],
      ["linear-extra", "Add connector"],
    ],
  );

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
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  const [won] = fulfilled;
  const [lost] = rejected;
  assert.ok(won?.value);
  assert.ok(lost);
  assert.equal((lost.reason as Error).message, "Try again.");

  const afterConcurrent = await listOwn(root);
  assert.equal(afterConcurrent.length, 3);
  assert.equal(
    afterConcurrent.some((e) => e.why === "Changed by hand"),
    false,
  );
  await undoOwn(root, won.value);
  assert.equal((await listOwn(root)).length, 2);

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
  assert.equal(firstRace.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(firstRace.filter((r) => r.status === "rejected").length, 1);
  assert.equal((await listOwn(freshRoot)).length, 1);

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
  t.after(() => {
    if (holder.pid) {
      try {
        process.kill(-holder.pid, "SIGKILL");
      } catch {}
    }
  });

  while (!existsSync(marker)) {
    assert.equal(holder.exitCode, null, `Holder exited early: ${holderErr}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await assert.rejects(listOwn(root), { message: "Try again." });

  assert.ok(holder.pid);
  process.kill(-holder.pid, "SIGKILL");
  await once(holder, "close");
  assert.equal(existsSync(join(root, ".git", "own.lock")), true);

  assert.equal((await listOwn(root)).length, 2);
  const afterKill = await addOwn(root, {
    kind: "instruction",
    name: "all",
    files: [{ path: "all.md", bytes: "After SIGKILL.\n" }],
    why: "Add after killed holder",
  });
  assert.ok(afterKill);
  await undoOwn(root, afterKill);
  assert.equal((await listOwn(root)).length, 2);

  // A damaged .git/own.lock file must fail with one sentence that names .git/own.lock rather than saying Try again.
  const ownLock = join(root, ".git", "own.lock");
  writeFileSync(ownLock, "not-sqlite");
  await assert.rejects(
    listOwn(root),
    (error) => oneSentence(error) && (error as Error).message.includes(".git/own.lock"),
  );
  rmSync(ownLock);
  assert.equal((await listOwn(root)).length, 2);
});
