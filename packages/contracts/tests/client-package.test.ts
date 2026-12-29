import { afterEach, beforeEach, describe, expect, it, jest, mock } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkVersion, lastReleased } from "../scripts/client-check.ts";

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
      expect(check("1.10.0", { words: { status } })).toThrow(/words\.status.* is lost .*new major/);
      check("2.0.0", { words: { status } })();
    }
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
