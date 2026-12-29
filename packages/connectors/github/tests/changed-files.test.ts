import { expect, onTestFinished, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles } from "@acharapakha/factory-connectors/github";

function repository(format: "sha1" | "sha256") {
  const root = mkdtempSync(join(tmpdir(), "github-changed-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=test@example.com", ...args], {
      cwd: root,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  git("init", "--template=", "-b", "main", `--object-format=${format}`);
  const commit = () => {
    git("add", "--all");
    git("commit", "-m", "change");
    return git("rev-parse", "HEAD");
  };
  return { root, commit };
}

// Why: the rules judge by these names and texts. A side that is left out without a trace would look like no change.
test("every changed file is listed, with both texts where they are wanted and can be read", async () => {
  for (const format of ["sha1", "sha256"] as const) {
    const { root, commit } = repository(format);
    const at = (name: string) => join(root, name);
    mkdirSync(at("want"));
    writeFileSync(at("want/changed é\n.txt"), "old");
    writeFileSync(at("want/moved.txt"), "same");
    writeFileSync(at("want/linked.txt"), "text");
    writeFileSync(at("want/kept.txt"), "kept");
    writeFileSync(at("other.txt"), "old");
    // Attributes of the change must not alter what is read.
    writeFileSync(at(".gitattributes"), "* -diff filter=other\n");
    const base = commit();
    writeFileSync(at("want/changed é\n.txt"), "new\r\n");
    rmSync(at("want/moved.txt"));
    writeFileSync(at("want/moved-here.txt"), "same");
    rmSync(at("want/linked.txt"));
    symlinkSync("elsewhere", at("want/linked.txt"));
    writeFileSync(at("want/binary"), Buffer.from([0xff, 0xfe, 0]));
    writeFileSync(at("want/large"), "x".repeat(4 * 1024 * 1024 + 1));
    writeFileSync(at("other.txt"), "new");
    const head = commit();
    const wanted = (path: string) => path.startsWith("want/");
    const read = await changedFiles({ mirrorPath: root, baseSha: base, headSha: head }, wanted);
    if (!read.ok) expect.unreachable(JSON.stringify(read));
    expect<unknown>(new Map(read.value.map(({ path, ...file }) => [path, file]))).toStrictEqual(
      new Map<string, object>([
        ["other.txt", { change: "changed" }],
        ["want/binary", { change: "added" }],
        ["want/changed é\n.txt", { change: "changed", before: "old", after: "new\r\n" }],
        ["want/large", { change: "added" }],
        ["want/linked.txt", { change: "changed", before: "text" }],
        ["want/moved-here.txt", { change: "added", after: "same" }],
        ["want/moved.txt", { change: "removed", before: "same" }],
      ]),
    );
    const same = await changedFiles({ mirrorPath: root, baseSha: head, headSha: head }, wanted);
    expect(same).toStrictEqual({ ok: true, value: [] });
    const unknown = await changedFiles({ mirrorPath: root, baseSha: base, headSha: "1".repeat(head.length) }, wanted);
    if (unknown.ok !== false) expect.unreachable();
  }
});
