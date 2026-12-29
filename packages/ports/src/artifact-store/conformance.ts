// The artifact-store conformance suite. A connector's test file calls `artifactStoreConformance`
// with a factory for a fresh, empty store; every case goes through the port and nothing else.
// Dev-only: registers node:test cases.

import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { ArtifactStore, ArtifactStoreError, ArtifactStoreResult } from "./index.ts";

/** A fresh, empty artifact store and its cleanup callback. */
export interface ConformanceArtifactStore {
  readonly store: ArtifactStore;
  readonly dispose: () => Promise<void>;
}

const PROJECT_A = "11111111-aaaa-4111-8111-111111111111";
const PROJECT_B = "22222222-bbbb-4222-8222-222222222222";

const sha256 = (bytes: Uint8Array): string => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

function value<T>(result: ArtifactStoreResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failure<T>(result: ArtifactStoreResult<T>): ArtifactStoreError {
  if (result.ok) expect.unreachable("expected failure, got success");
  return result.error;
}

/** Registers the artifact-store conformance suite under `label`. */
export function artifactStoreConformance(label: string, open: () => Promise<ConformanceArtifactStore>): void {
  describe(`artifact-store conformance: ${label}`, () => {
    let opened: ConformanceArtifactStore[] = [];
    const fresh = async (): Promise<ArtifactStore> => {
      const entry = await open();
      opened.push(entry);
      return entry.store;
    };
    afterEach(async () => {
      for (const entry of opened) await entry.dispose();
      opened = [];
    });

    // Why: callers rely on capabilities and health before storing or reading project artifacts.
    test("capabilities and health report a ready content-addressed store", async () => {
      const store = await fresh();
      const caps = store.capabilities();
      expect(caps.port).toBe("artifact-store");
      expect(caps.contentAddressed).toBe(true);
      expect(caps.atomicPublish).toBe(true);
      expect(caps.connector).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(await store.health()).toStrictEqual({ status: "ok" });
    });

    // Why: core contract; binary and empty payloads round-trip with exact bytes and SHA-256 digest.
    test("put and get round-trip binary and empty payloads", async () => {
      const store = await fresh();
      const payloads = [Uint8Array.from([0x00, 0xff, 0x10, 0x42, 0x99]), new Uint8Array(0)];
      for (const bytes of payloads) {
        const expected = sha256(bytes);
        const ref = value(await store.put(PROJECT_A, bytes));
        expect(ref).toStrictEqual({ projectId: PROJECT_A, digest: expected, size: bytes.byteLength });
        expect(value(await store.has(PROJECT_A, expected))).toBe(true);
        expect(value(await store.get(PROJECT_A, expected))).toStrictEqual(bytes);
      }
    });

    // Why: callers pin an expected digest so corrupted uploads fail before publication.
    test("put checks expectedDigest and leaves nothing readable on mismatch", async () => {
      const store = await fresh();
      const bytes = new TextEncoder().encode("payload-a");
      const actual = sha256(bytes);
      const wrong = sha256(new TextEncoder().encode("payload-b"));

      expect(failure(await store.put(PROJECT_A, bytes, wrong))).toStrictEqual({
        kind: "digest_mismatch",
        expected: wrong,
        actual,
      });
      expect(value(await store.has(PROJECT_A, actual))).toBe(false);
      expect(value(await store.has(PROJECT_A, wrong))).toBe(false);

      const okRef = value(await store.put(PROJECT_A, bytes, actual));
      expect(okRef.digest).toBe(actual);
    });

    // Why: missing artifacts must return typed not_found, not throw or return empty bytes.
    test("get and has on an absent digest fail cleanly", async () => {
      const store = await fresh();
      const digest = sha256(new TextEncoder().encode("absent"));
      expect(value(await store.has(PROJECT_A, digest))).toBe(false);
      expect(failure(await store.get(PROJECT_A, digest))).toStrictEqual({
        kind: "not_found",
        projectId: PROJECT_A,
        digest,
      });
    });

    // Why: content addressing must never become a cross-project oracle or shared store.
    test("same digest in another project gives no access", async () => {
      const store = await fresh();
      const bytes = new TextEncoder().encode("shared-content-canary");
      const digest = sha256(bytes);
      value(await store.put(PROJECT_A, bytes));

      expect(value(await store.has(PROJECT_B, digest))).toBe(false);
      expect(failure(await store.get(PROJECT_B, digest))).toStrictEqual({
        kind: "not_found",
        projectId: PROJECT_B,
        digest,
      });

      value(await store.put(PROJECT_B, bytes));
      expect(value(await store.get(PROJECT_B, digest))).toStrictEqual(bytes);
    });

    // Why: project IDs become path segments; traversal, absolute paths and non-UUIDs must fail before IO.
    test("invalid project IDs are refused on put, get and has", async () => {
      const store = await fresh();
      const digest = sha256(new TextEncoder().encode("x"));
      const badProjects = [
        "",
        "..",
        "../other",
        "/etc/passwd",
        `${PROJECT_A}/../${PROJECT_B}`,
        `${PROJECT_A}-sibling`,
        PROJECT_A.toUpperCase(),
        `${PROJECT_A}\0`,
        `${PROJECT_A}\\x`,
        "not-a-uuid",
      ];
      for (const bad of badProjects) {
        expect(failure(await store.put(bad, new Uint8Array([1])))).toStrictEqual({
          kind: "invalid_project",
          projectId: bad,
        });
        expect(failure(await store.get(bad, digest))).toStrictEqual({ kind: "invalid_project", projectId: bad });
        expect(failure(await store.has(bad, digest))).toStrictEqual({ kind: "invalid_project", projectId: bad });
      }
    });

    // Why: digests become file names; malformed or traversal-shaped digests must fail before IO.
    test("invalid digests are refused on put, get and has", async () => {
      const store = await fresh();
      const validHex = "a".repeat(64);
      const badDigests = [
        "",
        validHex,
        `sha256:${"A".repeat(64)}`,
        `sha256:${"a".repeat(63)}`,
        `sha256:${"a".repeat(65)}`,
        `sha256:../${validHex}`,
        `sha256:/${validHex}`,
        `sha512:${validHex}`,
        `sha256:${validHex}\0`,
      ];
      for (const bad of badDigests) {
        expect(failure(await store.put(PROJECT_A, new Uint8Array([1]), bad))).toStrictEqual({
          kind: "invalid_digest",
          digest: bad,
        });
        expect(failure(await store.get(PROJECT_A, bad))).toStrictEqual({ kind: "invalid_digest", digest: bad });
        expect(failure(await store.has(PROJECT_A, bad))).toStrictEqual({ kind: "invalid_digest", digest: bad });
      }
    });

    // Why: duplicate and concurrent puts of the same artifact must converge cleanly to readable bytes.
    test("concurrent puts of the same artifact succeed and leave intact bytes", async () => {
      const store = await fresh();
      const bytes = new Uint8Array(64 * 1024).fill(0x5a);
      const digest = sha256(bytes);
      const results = await Promise.all(Array.from({ length: 6 }, () => store.put(PROJECT_A, bytes, digest)));
      for (const r of results) expect(value(r).digest).toBe(digest);
      expect(value(await store.get(PROJECT_A, digest))).toStrictEqual(bytes);
    });
  });
}
