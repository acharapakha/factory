import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { SourceTextModule } from "node:vm";
import { WASI } from "node:wasi";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { wasmURL } from "@typescript/typescript-wasip1-wasm";
import release from "../client-release.json" with { type: "json" };
import { buildClient, CONTRACTS, ROOT } from "../scripts/client-build.ts";
import { checkVersion, lastReleased } from "../scripts/client-check.ts";
import type * as sdk from "../src/sdk.ts";
import type * as words from "../src/words/index.ts";
import { fakeFetch } from "./network.ts";

function compile(compiler: WebAssembly.Module, args: readonly string[], scratch: string) {
  const wasi = new WASI({
    version: "preview1",
    args: ["tsc", ...args],
    preopens: { "/": "/" },
    env: { PWD: scratch },
    returnOnExit: true,
  });
  const exit = new Error("compiler exited");
  let status = 0;
  const instance = new WebAssembly.Instance(compiler, {
    wasi_snapshot_preview1: Object.assign(wasi.wasiImport, {
      sock_accept: () => 52,
      proc_exit(code: number) {
        status = code;
        throw exit;
      },
    }),
  });
  try {
    wasi.start(instance);
  } catch (error) {
    if (error !== exit) throw error;
  }
  return status;
}

function archive(folder: string) {
  const entries: Record<string, Uint8Array> = {};
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    entries[join("package", relative(folder, path))] = readFileSync(path);
  }
  return new Bun.Archive(entries, { compress: "gzip" }).bytes();
}

describe("client package programs", () => {
  const makeFixture = () => mkdtempSync(join(tmpdir(), "factory-client-test-"));
  let clean: Awaited<ReturnType<typeof makeFixture>>;
  let closeFixture: (() => unknown) | undefined;
  beforeEach(() => {
    clean = makeFixture();
    closeFixture = () => rmSync(clean, { recursive: true, force: true });
  });
  afterEach(async () => {
    const close = closeFixture;
    closeFixture = undefined;
    await close?.();
  });
  it("the tarball installs with working HTTP and words entries, types, and Apple inputs", async () => {
    const compiler = await WebAssembly.compile(readFileSync(wasmURL));
    const typescript = join(ROOT, "node_modules/.bin/tsc");
    const appleScript = join(ROOT, "scripts/apple-words.ts");
    const apple = { swift: 'enum Words { static let nobody = "nobody" }\n', cases: '{"status":[]}\n' };
    standInFor({
      [typescript]: ({ args }) => ({ status: compile(compiler, args, clean) }),
      [process.execPath]: ({ args }) => {
        expect(args).toEqual([appleScript]);
        return { stdout: JSON.stringify(apple) };
      },
    });
    const built = join(clean, "built");
    await buildClient(built, clean, release.version);
    const tarball = await archive(built);
    const check = async (data: Uint8Array<ArrayBuffer>, path: string) => {
      mkdirSync(path);
      const digest = `sha256:${createHash("sha256").update(data).digest("hex")}`;
      const assets = [{ name: `factory-client-${release.version}.tgz`, digest }];
      const fetch = fakeFetch(async (url) =>
        url.startsWith("https://api.github.com/")
          ? Response.json([{ tag_name: `client-v${release.version}`, draft: false, assets }])
          : new Response(data),
      );
      try {
        const previous = await lastReleased(
          path,
          0,
          undefined,
          async (file, folder) => {
            await new Bun.Archive(Bun.file(file)).extract(folder);
          },
          {},
        );
        if (!previous) expect.unreachable("expected the published release");
        checkVersion(previous, built);
      } finally {
        fetch.mockRestore();
      }
    };
    await check(tarball, join(clean, "released"));
    const other = join(clean, "other");
    await new Bun.Archive(tarball).extract(other);
    writeFileSync(join(other, "package/cases/board.json"), "{}");
    await expect(check(await archive(join(other, "package")), join(clean, "changed"))).rejects.toThrow(
      /changed since its release/,
    );

    const scope = join(clean, "node_modules/@acharapakha");
    await new Bun.Archive(tarball).extract(scope);
    const folder = join(scope, "factory-client");
    renameSync(join(scope, "package"), folder);
    const file = (path: string) => readFileSync(join(folder, path), "utf8");
    const contractFile = (path: string) => readFileSync(join(CONTRACTS, path), "utf8");
    expect(file("http/openapi.public.v1.json")).toBe(contractFile("documents/openapi.public.v1.json"));
    expect(file("words/words.json")).toBe(contractFile("src/words/en.json"));
    expect(file("words/Words.swift")).toBe(apple.swift);
    expect(file("cases/words.json")).toBe(apple.cases);
    expect(file("cases/board.json")).toBe(contractFile("fixtures/clients/board-cases.json"));
    for (const example of [
      "bootstrap/VersionsResponse/two-families.json",
      "commands/CommandReceipt/accepted-pending.json",
      "work/WorkList/two-items.json",
      "human-desk/ApprovalMark/basic.json",
      "settings/ProjectEffectiveSettings/settings.json",
    ]) {
      expect(file(`examples/${example}`)).toBe(contractFile(`fixtures/valid/${example}`));
    }
    expect(existsSync(join(folder, "examples/session/SessionProbeResult"))).toBe(false);
    expect(existsSync(join(folder, "http/openapi.instance.v1.json"))).toBe(false);
    expect(JSON.parse(file("package.json")).dependencies).toBeUndefined();

    const manifest: { exports: Record<string, { default: string } | string> } = JSON.parse(file("package.json"));
    const modules = new Map<string, SourceTextModule>();
    function moduleAt(path: string) {
      if (!path.startsWith(folder + sep)) throw new Error(`Bundle chunk outside package: ${path}`);
      const existing = modules.get(path);
      if (existing) return existing;
      const bundle = new SourceTextModule(readFileSync(path, "utf8"), { identifier: path });
      modules.set(path, bundle);
      return bundle;
    }
    async function loadBundle(entry: string) {
      const target = manifest.exports[entry];
      if (typeof target !== "object") throw new Error(`Missing bundle entry ${entry}`);
      const bundle = moduleAt(resolve(folder, target.default));
      if (bundle.status === "unlinked") {
        await bundle.link((name, importer) => {
          if (!name.startsWith("./")) throw new Error(`Unexpected dependency ${name} in ${entry}`);
          return moduleAt(resolve(dirname(importer.identifier), name));
        });
      }
      await bundle.evaluate();
      return bundle.namespace;
    }
    const { ApiError, createClient, canonicalJson } = (await loadBundle("./sdk")) as typeof sdk;
    const { PROGRAM, reasonText } = (await loadBundle("./words")) as typeof words;
    expect(manifest.exports["./*.json"]).toBe("./*.json");
    const board: { cases: unknown[] } = JSON.parse(file("cases/board.json"));
    expect(board.cases.length).toBeGreaterThan(0);
    expect(ApiError).toBeFunction();
    const result: { value: object } = JSON.parse(file("examples/bootstrap/VersionsResponse/two-families.json"));
    const fetch = fakeFetch(async () => Response.json(result.value));
    try {
      const client = createClient({ baseUrl: "https://example.com" });
      expect<unknown>(await client.getVersions()).toEqual(result.value);
      fetch.mockImplementation(async () => Response.json({ ...result.value, unexpected: true }));
      expect<unknown>(await client.getVersions()).toEqual({ ...result.value, unexpected: true });
      fetch.mockImplementation(async () => Response.json({ ...result.value, families: undefined }));
      await expect(client.getVersions()).rejects.toThrow("Invalid API response to GetVersions");
    } finally {
      fetch.mockRestore();
    }
    expect(canonicalJson({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
    expect(reasonText("writer_finished")).toMatch(/writer has finished/);
    expect(PROGRAM).toMatch(/^node /);

    const consumer = join(clean, "consumer.mts");
    writeFileSync(
      consumer,
      `
import { ApiError, createClient, canonicalJson } from "@acharapakha/factory-client/sdk";
import { PROGRAM, reasonText } from "@acharapakha/factory-client/words";
const client = createClient({ baseUrl: "https://example.com" });
const work = await client.getWorkStatus("item");
const project: string = work.projectId;
const message: string = reasonText("writer_finished");
const program: string = PROGRAM;
const error: typeof ApiError = ApiError;
const json: string = canonicalJson({ project });
`,
    );
    expect(
      compile(
        compiler,
        ["--ignoreConfig", "--noEmit", "--strict", "--target", "es2024", "--module", "nodenext", consumer],
        clean,
      ),
    ).toBe(0);
  }, 120_000);
});
