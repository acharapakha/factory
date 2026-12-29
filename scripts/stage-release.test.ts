import { afterEach, describe, expect, it } from "bun:test";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Answer, standInFor } from "@acharapakha/factory-testkit-processes";
import { readBuild } from "../deploy/local/build.ts";
import { stageRelease } from "./stage-release.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

interface Entry {
  mode: string;
  contents: string;
}

function tree(checkout: string, paths: Iterable<string>): Map<string, Entry> {
  return new Map(
    Array.from(paths, (path) => {
      const file = join(checkout, path);
      const stat = lstatSync(file);
      if (stat.isSymbolicLink()) return [path, { mode: "120000", contents: readlinkSync(file) }];
      return [path, { mode: stat.mode & 0o100 ? "100755" : "100644", contents: readFileSync(file, "utf8") }];
    }),
  );
}

function changed(before: ReadonlyMap<string, Entry>, after: ReadonlyMap<string, Entry>): string[] {
  return [...after]
    .filter(([path, entry]) => {
      const previous = before.get(path);
      return previous?.contents !== entry.contents || previous.mode !== entry.mode;
    })
    .map(([path]) => path);
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "stage-release-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const checkout = join(root, "checkout");
  const release = join(root, "release");
  mkdirSync(checkout);
  mkdirSync(release);
  writeFileSync(join(checkout, "tracked.txt"), "committed\n");
  writeFileSync(join(checkout, ".env"), "LOCAL_ONLY=example\n");
  writeFileSync(join(checkout, "untracked.txt"), "untracked\n");

  const commit = "0123456789abcdef0123456789abcdef01234567";
  let index = tree(checkout, ["tracked.txt"]);
  let committed = index;
  const stage = (...paths: string[]) => {
    index = tree(checkout, paths);
  };
  const save = () => {
    committed = index;
  };
  const unstaged = () => changed(index, tree(checkout, index.keys()));
  const staged = () => changed(committed, index);
  standInFor({
    git({ args, cwd }): Answer {
      expect(cwd).toBe(checkout);
      const blobs = [...committed].sort(([left], [right]) => (left < right ? -1 : Number(left !== right)));
      const [prefix, command, option, argument, revision] = args;
      if (prefix === "--no-replace-objects") {
        if (command === "rev-parse" && option === "--verify" && argument === "HEAD") {
          return { stdout: `${commit}\n` };
        }
        if (command === "status" && option === "--porcelain" && argument === "--untracked-files=no") {
          const inIndex = new Set(staged());
          const onDisk = new Set(unstaged());
          return {
            stdout: [...new Set([...inIndex, ...onDisk])]
              .map((path) => `${inIndex.has(path) ? "M" : " "}${onDisk.has(path) ? "M" : " "} ${path}\n`)
              .join(""),
          };
        }
        if (command === "ls-tree" && option === "-rz" && argument === "--full-tree" && revision === commit) {
          return { stdout: blobs.map(([path, { mode }], index) => `${mode} blob ${index}\t${path}\0`).join("") };
        }
        if (command === "cat-file" && option === "blob") {
          const blob = blobs[Number(argument)]?.[1];
          if (blob) return { stdout: blob.contents };
        }
      }
      throw new Error(`Unexpected git arguments: ${args.join(" ")}`);
    },
  });
  return { checkout, release, commit, stage, save, unstaged, staged };
}

describe("stage release", () => {
  it("stages the commit and records the installed release", async () => {
    const { checkout, release, commit } = fixture();

    stageRelease(release, {
      checkout,
      install(folder) {
        expect(folder).toBe(release);
        expect(readdirSync(folder)).toStrictEqual(["tracked.txt"]);
        expect(readFileSync(join(folder, "tracked.txt"), "utf8")).toBe("committed\n");
        mkdirSync(join(folder, "node_modules"));
        writeFileSync(join(folder, "node_modules", "installed"), "");
      },
    });

    expect(readdirSync(release).sort()).toStrictEqual(["build.json", "node_modules", "tracked.txt"]);
    expect(await readBuild(process.env, release)).toStrictEqual({ commit, build: commit.slice(0, 12) });
  });

  it("exports committed files verbatim despite archive and conversion attributes", () => {
    const { checkout, release, stage, save } = fixture();
    writeFileSync(
      join(checkout, ".gitattributes"),
      "tracked.txt export-subst eol=crlf\n.gitattributes export-ignore\n",
    );
    writeFileSync(join(checkout, "tracked.txt"), "$Format:%H$\n");
    chmodSync(join(checkout, "tracked.txt"), 0o755);
    symlinkSync("tracked.txt", join(checkout, "tracked-link"));
    stage(".gitattributes", "tracked.txt", "tracked-link");
    save();

    stageRelease(release, { checkout, install: () => {} });

    expect(readdirSync(release).sort()).toStrictEqual([".gitattributes", "build.json", "tracked-link", "tracked.txt"]);
    expect(readFileSync(join(release, "tracked.txt"), "utf8")).toBe("$Format:%H$\n");
    expect(statSync(join(release, "tracked.txt")).mode & 0o100).toBeTruthy();
    expect(readlinkSync(join(release, "tracked-link"))).toBe("tracked.txt");
  });

  it("refuses a destination with content", () => {
    const { checkout, release } = fixture();
    const existing = join(release, ".keep");
    writeFileSync(existing, "keep\n");
    expect(() => stageRelease(release, { checkout, install: () => expect.unreachable("installed") })).toThrow(
      /not empty/i,
    );
    expect(readdirSync(release)).toStrictEqual([".keep"]);
    expect(readFileSync(existing, "utf8")).toBe("keep\n");
  });

  it("refuses both unstaged and staged changes", () => {
    const { checkout, release, stage, staged, unstaged } = fixture();
    const options = { checkout, install: () => expect.unreachable("installed") };
    writeFileSync(join(checkout, "tracked.txt"), "changed\n");
    expect(() => stageRelease(release, options)).toThrow(/uncommitted changes/i);
    stage("tracked.txt");
    expect(unstaged()).toEqual([]);
    expect(staged()).toEqual(["tracked.txt"]);
    expect(() => stageRelease(release, options)).toThrow(/uncommitted changes/i);
    expect(readdirSync(release)).toStrictEqual([]);
  });

  it("leaves the release without a manifest when installation fails", () => {
    const { checkout, release } = fixture();
    expect(() =>
      stageRelease(release, {
        checkout,
        install: () => {
          throw new Error("Install failed");
        },
      }),
    ).toThrow(/Install failed/);
    expect(readdirSync(release)).toStrictEqual(["tracked.txt"]);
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
