import { afterEach, expect, it } from "bun:test";
import {
  chmodSync,
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { readBuild, readInstalledRelease, writeBuild } from "../deploy/local/build.ts";
import { packRelease } from "./pack-release.ts";

const commit = "a".repeat(40);
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "pack-release-"));
  roots.push(root);
  const release = join(root, "release");
  const output = join(root, "output");
  const unpacked = join(root, "unpacked");
  const put = (path: string, text: string) => {
    const file = join(release, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  mkdirSync(output);
  put("packages/lib/index.mjs", "export default 42;\n");
  put("packages/lib/package.json", JSON.stringify({ exports: "./index.mjs" }));
  put("consumer.mjs", 'export { default } from "lib";\n');
  put("node_modules/.pnpm/dep@1/node_modules/dep/index.js", "module.exports = 1;\n");
  put("deploy/local/factory.ts", "");
  put("bin/factory", "#!/bin/sh\n");
  chmodSync(join(release, "bin/factory"), 0o755);
  symlinkSync("../packages/lib", join(release, "node_modules/lib"));
  return { root, release, output, unpacked, put };
}

it("packs the verified release with its checksum and preserves a relocated workspace link", async () => {
  const { release, output, unpacked, put } = fixture();
  writeBuild(release, commit);
  put("deploy/local/.env", "LOCAL_SECRET=example\n");
  const name = `factory-1.2.3-${process.platform}-${process.arch}.tar.gz`;

  await packRelease(release, "1.2.3", output, (root, paths, archive) => {
    expect(root).toBe(realpathSync.native(release));
    expect(paths).toContain("build.json");
    expect(paths).toContain("node_modules/lib");
    expect(paths).not.toContain("deploy/local/.env");
    // Model tar's explicit entry list: copy each file and symlink without following links.
    for (const path of paths) {
      const source = join(root, path);
      const target = join(unpacked, path);
      if (lstatSync(source).isDirectory()) {
        mkdirSync(target, { recursive: true });
      } else {
        cpSync(source, target, { verbatimSymlinks: true });
      }
    }
    writeFileSync(archive, "abc");
  });

  expect(readFileSync(join(output, name), "utf8")).toBe("abc");
  expect(readFileSync(join(output, `${name}.sha256`), "utf8")).toBe(
    `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  ${name}\n`,
  );
  expect((statSync(join(unpacked, "bin/factory")).mode & 0o111) > 0).toBe(true);
  expect(await readBuild({}, unpacked)).toEqual({ commit, build: commit.slice(0, 12), release: "1.2.3" });
  expect(readInstalledRelease(unpacked)).toEqual({ version: "1.2.3", commit, build: commit.slice(0, 12) });
  expect((await import(pathToFileURL(join(unpacked, "consumer.mjs")).href)).default).toBe(42);
});

it.each(["bin/factory", "node_modules/.pnpm/dep@1/node_modules/dep/index.js"])(
  "refuses a change to %s before writing either artifact",
  async (path) => {
    const { release, output, put } = fixture();
    writeBuild(release, commit);
    put(path, "changed");
    await expect(packRelease(release, "1.2.3", output, () => expect.unreachable())).rejects.toThrow(/changed/);
    expect(readdirSync(output)).toEqual([]);
  },
);

it.each(["bin/factory", "packages/lib"])("refuses changed permissions on %s", async (path) => {
  const { release, output } = fixture();
  const entry = join(release, path);
  chmodSync(entry, 0o755);
  writeBuild(release, commit);
  chmodSync(entry, 0o744);

  await expect(packRelease(release, "1.2.3", output, () => expect.unreachable())).rejects.toThrow(/changed/);
  expect(readdirSync(output)).toEqual([]);
});

it.each(["../../outside", "../../release/packages/lib", "relay/../outside"])(
  "refuses an unsafe link to %s even when it is recorded in the manifest",
  async (target) => {
    const { root, release, output } = fixture();
    writeFileSync(join(root, "outside"), "outside\n");
    symlinkSync("..", join(release, "node_modules/relay"));
    symlinkSync(target, join(release, "node_modules/escape"));
    writeBuild(release, commit);
    const before = readFileSync(join(release, "build.json"), "utf8");
    await expect(packRelease(release, "1.2.3", output, () => expect.unreachable())).rejects.toThrow(/link.*escape/i);
    expect(readFileSync(join(release, "build.json"), "utf8")).toBe(before);
    expect(readdirSync(output)).toEqual([]);
  },
);

it("refuses a folder without a build manifest", async () => {
  const { release, output } = fixture();
  await expect(packRelease(release, "1.2.3", output, () => expect.unreachable())).rejects.toThrow(/build\.json/);
  expect(readdirSync(output)).toEqual([]);
});
