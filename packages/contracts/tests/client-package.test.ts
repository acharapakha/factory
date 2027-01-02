import { afterEach, beforeEach, describe, expect, it, jest, mock } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkVersion, lastReleased } from "../scripts/client-check.ts";
import { runClientPackage } from "../scripts/client-package.ts";

import { deadlines, expire, fakeFetch } from "./network.ts";

describe("client package", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "factory-client-versions-"));
  });
  afterEach(() => {
    try {
      mock.restore();
      jest.useRealTimers();
    } finally {
      if (root) rmSync(root, { recursive: true, force: true });
    }
  });

  // Clients pin a version. One that hides a change, or calls a new word a correction, misleads them.
  it("the version has to fit what changed since the last release", () => {
    const words = { prefixes: [{ start: "a", text: "A" }], status: { done: "Done in {time}", idle: "Idle" } };
    const state = { type: "string", enum: ["open", "shut"], properties: {} };
    const http = {
      paths: { "/v1/work": {} },
      components: { State: state, One: { oneOf: [{ $ref: "A" }, { $ref: "B", deprecated: true }] } },
    };
    const components = (changes: object) => ({ http: { components: { ...http.components, ...changes } } });
    const make = (name: string, version: string, changes: { words?: object; http?: object; example?: string } = {}) => {
      const folder = join(root, name);
      const put = (path: string, value: unknown) => {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), JSON.stringify(value));
      };
      put("package.json", { name: "client", version });
      put("words/words.json", { ...words, ...changes.words });
      put("http/openapi.public.v1.json", { ...http, ...changes.http });
      put("examples/one.json", changes.example ?? "one");
      return folder;
    };
    const released = make("released", "1.9.0");
    const check = (version: string, changes?: Parameters<typeof make>[2]) => () =>
      checkVersion(released, make("built", version, changes));

    check("1.9.0")();
    expect(check("1.8.9")).toThrow(/behind the released 1\.9\.0/);
    expect(check("1.9.0", { example: "two" })).toThrow(/changed since its release 1\.9\.0/);
    check("1.9.1", { example: "two" })();
    check("1.9.1", { words: { status: { ...words.status, done: "Ready in {time}" } } })();

    // Explanations and the order of a list change nothing for a client.
    const explained = { ...state, description: "The state", $comment: "Draft", examples: ["open"] };
    check("1.9.1", components({ State: explained }))();
    check("1.9.1", components({ One: { oneOf: [{ deprecated: true, $ref: "B" }, { $ref: "A" }] } }))();

    const additions = [
      { words: { status: { ...words.status, open: "Open" } } },
      { words: { prefixes: [...words.prefixes, { start: "b", text: "B" }] } },
      { http: { paths: { ...http.paths, "/v1/new": {} } } },
      components({ State: { ...state, enum: ["open", "shut", "new"] } }),
      components({ State: { ...state, enum: [null, "open"] } }),
      components({ State: { ...state, type: ["string", "null"] } }),
      components({ One: { oneOf: [{ $ref: "A" }, { $ref: "C", deprecated: true }] } }),
      // A field with the name of an explanation is a field.
      components({ State: { ...state, properties: { description: { type: "string" } } } }),
    ];
    for (const change of additions) {
      expect(check("1.9.1", change)).toThrow(/New since the release 1\.9\.0: .*1\.10\.0/);
      check("1.10.0", change)();
    }
    for (const status of [{}, null, { ...words.status, idle: null }, { ...words.status, done: "Done" }]) {
      for (const candidate of ["1.9.0", "1.9.1", "1.10.0"]) {
        expect(check(candidate, { words: { status } })).toThrow(
          /words\.status.* is lost since the release 1\.9\.0\. Restore it, or raise the version in packages\/contracts\/client-release\.json to a new major version\./,
        );
      }
      check("2.0.0", { words: { status } })();
    }
  });

  // Writers run the same comparison without a login, and an unreachable release reports one line instead of blocking.
  it("runs without login and skips cleanly in one line when the release cannot be fetched", async () => {
    const words = { prefixes: [{ start: "a", text: "A" }], status: { done: "Done in {time}", idle: "Idle" } };
    const http = { info: { version: "1.0.0" }, paths: { "/v1/work": {} }, components: {} };
    const contracts = join(root, "contracts");
    mkdirSync(contracts);
    writeFileSync(join(contracts, "client-release.json"), JSON.stringify({ version: "1.10.0" }));

    const releasedArchive = async (releasedWords = words) =>
      Buffer.from(
        await new Bun.Archive(
          {
            "package/package.json": JSON.stringify({ name: "@acharapakha/factory-client", version: "1.9.0" }),
            "package/words/words.json": JSON.stringify(releasedWords),
            "package/http/openapi.public.v1.json": JSON.stringify(http),
          },
          { compress: "gzip" },
        ).bytes(),
      );
    const extract = async (file: string, folder: string) => {
      await new Bun.Archive(Bun.file(file)).extract(folder);
    };
    const buildWith =
      (currentWords: object) =>
      async (folder: string, _scratch: string, version: string): Promise<void> => {
        mkdirSync(join(folder, "words"), { recursive: true });
        mkdirSync(join(folder, "http"), { recursive: true });
        writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "@acharapakha/factory-client", version }));
        writeFileSync(join(folder, "words/words.json"), JSON.stringify(currentWords));
        writeFileSync(join(folder, "http/openapi.public.v1.json"), JSON.stringify(http));
      };

    const tarball = await releasedArchive();
    const digest = `sha256:${createHash("sha256").update(tarball).digest("hex")}`;
    const seenHeaders: HeadersInit[] = [];
    fakeFetch(async (url: string, init?: RequestInit) => {
      seenHeaders.push(init?.headers ?? {});
      if (url.startsWith("https://api.github.com/"))
        return Response.json([
          { tag_name: "client-v1.9.0", draft: false, assets: [{ name: "factory-client-1.9.0.tgz", digest }] },
        ]);
      return new Response(tarball);
    });

    const kept = join(root, "ignored-archive.tgz");
    writeFileSync(kept, "stale");
    const addedWords = { ...words, status: { ...words.status, added: "Added text" } };
    const addedLog: string[] = [];
    await runClientPackage(["check", "--allow-unfetched"], {
      contracts,
      build: buildWith(addedWords),
      pause: 0,
      extract,
      env: { GH_TOKEN: "should-not-be-sent", CLIENT_ARCHIVE: kept },
      log: (line) => addedLog.push(line),
    });
    expect(addedLog).toStrictEqual(["Client version 1.10.0 fits its changes."]);
    for (const headers of seenHeaders) {
      expect(new Headers(headers).get("authorization")).toBeNull();
    }
    expect(readFileSync(kept, "utf8")).toBe("stale");

    // Removing a released text fails with the exact same finding as the pull request check, both at the released version and a higher minor.
    const removedWords = { prefixes: words.prefixes, status: { done: words.status.done } };
    for (const candidate of ["1.9.0", "1.10.0"]) {
      writeFileSync(join(contracts, "client-release.json"), JSON.stringify({ version: candidate }));
      let prError: unknown;
      let writerError: unknown;
      try {
        await runClientPackage(["check"], { contracts, build: buildWith(removedWords), pause: 0, extract });
      } catch (error) {
        prError = error;
      }
      try {
        await runClientPackage(["check", "--allow-unfetched"], {
          contracts,
          build: buildWith(removedWords),
          pause: 0,
          extract,
        });
      } catch (error) {
        writerError = error;
      }
      expect(prError).toBeInstanceOf(Error);
      expect(writerError).toBeInstanceOf(Error);
      expect((writerError as Error).message).toBe((prError as Error).message);
      expect((writerError as Error).message).toMatch(
        /^words\.status\.idle: words\.status\.idle is lost since the release 1\.9\.0\. Restore it, or raise the version in packages\/contracts\/client-release\.json to a new major version\.$/,
      );
    }

    // Without network, the pull request check still fails while --allow-unfetched logs one line and passes.
    fakeFetch(async () => {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error("offline"), { code: "ENETUNREACH" }) });
    });
    await expect(
      runClientPackage(["check"], { contracts, build: buildWith(removedWords), pause: 0, extract }),
    ).rejects.toThrow(/ENETUNREACH/);
    const offlineLog: string[] = [];
    await runClientPackage(["check", "--allow-unfetched"], {
      contracts,
      build: buildWith(removedWords),
      pause: 0,
      extract,
      log: (line) => offlineLog.push(line),
    });
    expect(offlineLog).toHaveLength(1);
    expect(offlineLog[0]).not.toContain("\n");
    expect(offlineLog[0]).toMatch(
      /^Skipped client package comparison with the last release \(Cannot read the last client release: ENETUNREACH from https:\/\/api\.github\.com\/.*\)\.$/,
    );

    // A downloaded archive whose checksum differs from the release still fails even with --allow-unfetched.
    fakeFetch(async (url: string) =>
      url.startsWith("https://api.github.com/")
        ? Response.json([
            { tag_name: "client-v1.9.0", draft: false, assets: [{ name: "factory-client-1.9.0.tgz", digest }] },
          ])
        : new Response("corrupted"),
    );
    await expect(
      runClientPackage(["check", "--allow-unfetched"], { contracts, build: buildWith(addedWords), pause: 0, extract }),
    ).rejects.toThrow(/The checksum of factory-client-1\.9\.0\.tgz/);
  });

  // The comparison is only worth something against the newest release, and nothing else may pass for "none yet".
  it("the newest release is the one to compare with", async () => {
    const tarball = Buffer.from(await new Bun.Archive({ "package/package.json": "{}" }, { compress: "gzip" }).bytes());
    const extract = async (file: string, folder: string) => {
      await new Bun.Archive(Bun.file(file)).extract(folder);
    };
    const digest = `sha256:${createHash("sha256").update(tarball).digest("hex")}`;
    const asked: string[] = [];
    const answer = (tags: string[], status = 200) =>
      fakeFetch(async (url: string) => {
        asked.push(url);
        if (url.startsWith("https://api.github.com/"))
          return Response.json(
            tags.map((tag_name) => ({
              tag_name,
              draft: tag_name === "client-v2.0.0",
              assets: [{ name: `factory-${tag_name.replace("-v", "-")}.tgz`, digest }],
            })),
            { status },
          );
        return new Response(tarball);
      });
    const folder = join(root, "released");
    mkdirSync(folder);
    answer([]);
    expect(await lastReleased(folder, 0, undefined, extract)).toBe(undefined);
    answer([], 403);
    await expect(lastReleased(folder, 0, undefined, extract)).rejects.toThrow(/HTTP 403/);
    answer(["client-v2.0.0", "client-v1.10.0", "client-v1.9.0", "client-vnext", "other-v3.0.0"]);
    expect(await lastReleased(folder, 0, undefined, extract)).toBe(join(folder, "package"));
    if (!existsSync(join(folder, "package/package.json"))) expect.unreachable();
    expect(asked.at(-1) ?? "").toMatch(/client-v1\.10\.0\/factory-client-1\.10\.0\.tgz$/);

    // CI keeps the package. One that differs from the release is never used.
    const kept = join(root, "kept.tgz");
    const env = { CLIENT_ARCHIVE: kept };
    for (const [before, downloads] of [
      [undefined, 1],
      [tarball, 0],
      ["other", 1],
    ] as const) {
      if (before) writeFileSync(kept, before);
      asked.length = 0;
      expect(await lastReleased(folder, 0, undefined, extract, env)).toBe(join(folder, "package"));
      if (asked.filter((url) => url.endsWith(".tgz")).length !== downloads) expect.unreachable();
      expect(readFileSync(kept)).toStrictEqual(tarball);
    }
    rmSync(kept);
    fakeFetch(async (url: string) =>
      url.startsWith("https://api.github.com/")
        ? Response.json([
            { tag_name: "client-v1.0.0", draft: false, assets: [{ name: "factory-client-1.0.0.tgz", digest }] },
          ])
        : new Response("other"),
    );
    await expect(lastReleased(folder, 0, undefined, extract, env)).rejects.toThrow(
      /The checksum of factory-client-1\.0\.0\.tgz/,
    );
    if (existsSync(kept)) expect.unreachable();
  });

  // One lost connection must not stop a change that has nothing to do with the client.
  it("a lost connection and a refusal are tried again, a missing release is not", async () => {
    let asked = 0;
    const answers = (...answer: (() => Response)[]) => {
      asked = 0;
      fakeFetch(async () => {
        const next = answer[asked++] ?? answer.at(-1);
        if (!next) expect.unreachable("unexpected fetch");
        return next();
      });
    };
    const lost = (): Response => {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error("secret"), { code: "ECONNRESET" }) });
    };
    answers(
      lost,
      () => new Response("", { status: 502 }),
      () => Response.json([]),
    );
    expect(await lastReleased("unused", 0)).toBe(undefined);
    if (asked !== 3) expect.unreachable();
    answers(lost);
    await expect(lastReleased("unused", 0)).rejects.toThrow(/ECONNRESET from https:\/\/api\.github\.com\//);
    expect<unknown>(asked).toBe(4);
    for (const [status, times] of [
      [403, 4],
      [429, 4],
      [404, 1],
    ] as const) {
      answers(() => new Response("", { status }));
      await expect(lastReleased("unused", 0)).rejects.toThrow(new RegExp(`HTTP ${status}`));
      expect<unknown>(asked).toBe(times);
    }
    // A broken token makes fetch quote it.
    answers(() => {
      throw new TypeError("secret is an invalid header value");
    });
    await expect(lastReleased("unused", 0)).rejects.toMatchObject({
      message: expect.stringMatching(/: TypeError from https/),
    });
    // A server that never answers is given up when the time for all requests is over.
    asked = 0;
    fakeFetch((_, { signal }) => {
      if (!signal) expect.unreachable("expected an abort signal");
      asked++;
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    });
    deadlines();
    expect(await expire(lastReleased("unused", 0, 50))).toMatchObject({
      message: expect.stringMatching(/TimeoutError from https/),
    });
    if (asked !== 1) expect.unreachable();
  });
});
