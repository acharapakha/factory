// Black-box tests of the format functions generated validators call, through the "." entry.

import { describe, expect, it } from "bun:test";
import { epochMilliseconds, formats } from "../src/index.ts";

describe("formats", () => {
  // Why: date-time is the instant's single spelling; a second accepted spelling (an offset, no
  // milliseconds) or an impossible date would give one moment two digests.
  it("date-time accepts only real UTC instants in the toISOString spelling", () => {
    const ok = formats["date-time"];
    expect(ok("2026-02-28T23:59:59.999Z")).toBe(true);
    expect(epochMilliseconds("1970-01-01T00:00:01.234Z")).toBe(1234);
    for (const bad of [
      "2026-02-30T00:00:00.000Z",
      "2026-01-01T24:00:00.000Z",
      "2026-01-01T00:00:00Z",
      "2026-01-01T01:00:00.000+01:00",
    ]) {
      expect(ok(bad), bad).toBe(false);
      expect(epochMilliseconds(bad), bad).toBe(undefined);
    }
  });

  // Why: Problem.type must be an absolute RFC 3986 URI; a relative reference, a malformed percent
  // escape, or a character RFC 3986 does not allow (space, non-ASCII, "<") is not one.
  it("uri accepts absolute URIs only", () => {
    expect(formats.uri("https://example.com/problems/conflict")).toBe(true);
    expect(formats.uri("about:blank")).toBe(true);
    for (const bad of [
      "/problems/conflict",
      "https://example.com/a b",
      "https://example.com/é",
      "https://example.com/%zz",
      "https://example.com/a<b",
    ]) {
      expect(formats.uri(bad), bad).toBe(false);
    }
  });

  // Why: a UUID has one spelling (lowercase, hyphenated), so it never hashes two ways.
  it("uuid accepts the lowercase hyphenated form only", () => {
    expect(formats.uuid("0190b7e2-7c1b-7d3e-9f00-123456789abc")).toBe(true);
    expect(formats.uuid("0190B7E2-7C1B-7D3E-9F00-123456789ABC")).toBe(false);
    expect(formats.uuid("0190b7e27c1b7d3e9f00123456789abc")).toBe(false);
  });
});
