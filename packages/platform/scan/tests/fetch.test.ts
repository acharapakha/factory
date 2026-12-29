import { afterAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GITLEAKS, gitleaksTarget } from "@acharapakha/factory-platform/scan";
import { fetchGitleaks } from "../scripts/fetch-gitleaks.ts";
import { binaryPath } from "./support/fixtures.ts";

const target = gitleaksTarget(process.platform, process.arch);
if (target === undefined) throw new Error("no pinned gitleaks for this platform");
const pin = GITLEAKS.targets[target];
const sub = `gitleaks-${GITLEAKS.version}`;
const realArchive = join(binaryPath, "..", pin.archive);

const dir = realpathSync(mkdtempSync(join(tmpdir(), "platform-scan-fetch-")));

const download = async () => new Response(readFileSync(realArchive));
const fetchInto = (cache: string, mkdir?: Parameters<typeof fetchGitleaks>[2]) => fetchGitleaks(cache, download, mkdir);

describe("fetch", () => {
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("several starts at once on an empty cache all get the same checked binary", async () => {
    const cache = join(dir, "together");
    const allDownloading = Promise.withResolvers<void>();
    let starts = 0;
    let races = 0;
    const createAsOtherStart = (path: string, options: { mode: number }) => {
      mkdirSync(path, options);
      races++;
      mkdirSync(path, options);
    };
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        fetchGitleaks(
          cache,
          async () => {
            if (++starts === 4) allDownloading.resolve();
            await allDownloading.promise;
            return download();
          },
          createAsOtherStart,
        ),
      ),
    );
    expect(races).toBe(2);
    const binary = join(cache, sub, "gitleaks");
    expect(results).toStrictEqual([binary, binary, binary, binary]);
    expect(createHash("sha256").update(readFileSync(binary)).digest("hex")).toBe(pin.binarySha256);
    expect(readdirSync(join(cache, sub)).sort()).toStrictEqual(["gitleaks", pin.archive].sort());
  });

  it("a link or a file that takes the folder's place after the check is refused", async () => {
    const putLink = (path: string) => {
      symlinkSync(dir, path);
      return mkdirSync(path, { recursive: false });
    };
    const putFile = (path: string) => {
      writeFileSync(path, "");
      return mkdirSync(path, { recursive: false });
    };
    await expect(fetchInto(join(dir, "late-link"), putLink)).rejects.toThrow(/refusing a link/);
    await expect(fetchInto(join(dir, "late-file"), putFile)).rejects.toThrow(/not a folder/);
  });

  it("a linked cache folder is refused", async () => {
    mkdirSync(join(dir, "elsewhere"));
    symlinkSync(join(dir, "elsewhere"), join(dir, "linked-cache"));
    await expect(fetchInto(join(dir, "linked-cache"))).rejects.toThrow(/refusing a link/);
  });

  it("a linked binary in the cache is refused", async () => {
    const cache = join(dir, "cache-with-link");
    mkdirSync(join(cache, sub), { recursive: true });
    symlinkSync(binaryPath, join(cache, sub, "gitleaks"));
    await expect(fetchInto(cache)).rejects.toThrow(/refusing a link/);
  });

  it("the archive is unpacked in-process: a tar on PATH is never run", async () => {
    const cache = join(dir, "cache-shadowed");
    mkdirSync(join(cache, sub), { recursive: true });
    copyFileSync(realArchive, join(cache, sub, pin.archive));
    const bin = join(dir, "shadow-bin");
    mkdirSync(bin);
    const tar = join(bin, "tar");
    mkdirSync(tar);
    const previous = process.env.PATH;
    process.env.PATH = bin;
    try {
      expect(await fetchInto(cache)).toBe(join(cache, sub, "gitleaks"));
      expect(readdirSync(tar)).toStrictEqual([]);
    } finally {
      if (previous === undefined) delete process.env.PATH;
      else process.env.PATH = previous;
    }
    const binary = readFileSync(join(cache, sub, "gitleaks"));
    expect(createHash("sha256").update(binary).digest("hex")).toBe(pin.binarySha256);
  });

  it("a linked ancestor of an otherwise valid cache is refused", async () => {
    const parent = join(dir, "parent");
    const link = join(dir, "linked-parent");
    mkdirSync(join(parent, "cache", sub), { recursive: true });
    copyFileSync(binaryPath, join(parent, "cache", sub, "gitleaks"));
    symlinkSync(parent, link);
    await expect(fetchInto(join(link, "cache"))).rejects.toThrow(/refusing a link/);
  });

  it("a linked archive in the cache is refused", async () => {
    const cache = join(dir, "linked-archive");
    mkdirSync(join(cache, sub), { recursive: true });
    copyFileSync(binaryPath, join(cache, sub, "gitleaks"));
    symlinkSync(realArchive, join(cache, sub, pin.archive));
    await expect(fetchInto(cache)).rejects.toThrow(/refusing a link/);
  });
});
