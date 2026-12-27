// Black-box tests of scanExact through the package entry point.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type Encoding, type ExactFinding, scanExact } from "../src/index.ts";
import { filler } from "./support/fixtures.ts";

// A held value whose encodings differ from each other: `?` and `>` give `/` and `+` in base64,
// `-` and `_` in base64url, and need escaping in a URL.
const VALUE = `FAKE-held-value?>~${filler(7, 20)}`;
const OTHER = `FAKE-other-value-${filler(8, 20)}`;

const bytes = (value: string): Uint8Array => new TextEncoder().encode(value);

function exact(input: string, values: readonly string[] = [VALUE]): readonly ExactFinding[] {
  const result = scanExact(bytes(input), values);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

const encoded: Record<Encoding, (prefix: string) => string> = {
  raw: () => VALUE,
  // The value inside a larger encoded blob, at each byte alignment.
  base64: (prefix) => Buffer.from(`${prefix}${VALUE}!`).toString("base64"),
  base64url: (prefix) => Buffer.from(`${prefix}${VALUE}!`).toString("base64url"),
  hex: (prefix) => Buffer.from(`${prefix}${VALUE}`).toString("hex"),
  url: () => encodeURIComponent(VALUE),
};

describe("each encoding of a held value is found alone", () => {
  // One negative fixture per encoding: only that encoding of the value is in the input.
  for (const [encoding, encode] of Object.entries(encoded) as [Encoding, (prefix: string) => string][]) {
    for (const prefix of ["", "a", "ab"]) {
      test(`${encoding}, ${prefix.length} leading byte(s)`, () => {
        const input = `before ${encode(prefix)} after`;
        const found = exact(input);
        assert.equal(found.length, 1, JSON.stringify(found));
        assert.equal(found[0]?.encoding, encoding);
        assert.equal(found[0]?.value, 0);
        assert.ok(!JSON.stringify(found).includes(VALUE));
      });
    }
  }
});

const mixedCase = (text: string): string =>
  [...text].map((char, i) => (i % 2 === 0 ? char.toUpperCase() : char.toLowerCase())).join("");
const wrapLines = (text: string, width: number, eol: string, indent = ""): string =>
  (text.match(new RegExp(`.{1,${width}}`, "g")) ?? []).join(`${eol}${indent}`);
const longValue = `FAKE-long-held-value-${filler(15, 80)}`;

describe("normalised forms of a held value are found alone", () => {
  const cases: [string, string, Encoding, string][] = [
    ["eight-byte base64", Buffer.from("FAKE1234").toString("base64"), "base64", "FAKE1234"],
    ["plus-only form", "FAKE+held", "url", "FAKE held"],
    ["apostrophe with percent escape", "FAKE's%3Fvalue", "url", "FAKE's?value"],
    ["mixed-case hex", mixedCase(Buffer.from(VALUE).toString("hex")), "hex", VALUE],
    [
      "percent escapes in mixed case",
      encodeURIComponent(VALUE).replace(
        /%([0-9A-F])([0-9A-F])/g,
        (_, a: string, b: string) => `%${a}${b.toLowerCase()}`,
      ),
      "url",
      VALUE,
    ],
    ["partly percent-encoded", VALUE.replace("?", "%3F"), "url", VALUE],
    [
      "base64 wrapped at 76 with LF",
      wrapLines(Buffer.from(`x${longValue}`).toString("base64"), 76, "\n"),
      "base64",
      longValue,
    ],
    [
      "base64 wrapped at 64 with CRLF",
      wrapLines(Buffer.from(longValue).toString("base64"), 64, "\r\n"),
      "base64",
      longValue,
    ],
    [
      "base64 wrapped and indented",
      wrapLines(Buffer.from(`ab${longValue}`).toString("base64"), 40, "\n", "    "),
      "base64",
      longValue,
    ],
    ["URL-encoded base64", encodeURIComponent(Buffer.from(`ab${VALUE}`).toString("base64")), "url", VALUE],
  ];
  for (const [name, input, encoding, value] of cases) {
    test(name, () => {
      const found = exact(`before ${input} after`, [value]);
      assert.equal(found.length, 1, JSON.stringify(found));
      assert.equal(found[0]?.encoding, encoding);
    });
  }
});

describe("scanExact", () => {
  test("a twice-escaped value after a UTF-8 query parameter retains its offset", () => {
    const prefix = `p=${encodeURIComponent("é".repeat(20))}&t=`;
    assert.deepEqual(exact(prefix + encodeURIComponent(encodeURIComponent(VALUE))), [
      { kind: "exact", value: 0, encoding: "url", offset: prefix.length },
    ]);
  });

  for (const encoding of ["base64", "base64url", "hex"] as const) {
    test(`an escaped value next to UTF-8 text inside ${encoding} retains its offset`, () => {
      const prefix = "字🌍".repeat(12);
      const input = Buffer.from(prefix + encodeURIComponent(VALUE)).toString(encoding);
      const offset = Buffer.from(prefix).toString(encoding).length;
      assert.deepEqual(exact(input), [{ kind: "exact", value: 0, encoding, offset }]);
    });
  }

  test("nested base64 after an unrelated line retains its offset", () => {
    const inner = Buffer.from(VALUE).toString("base64");
    const outer = Buffer.from(inner).toString("base64");
    assert.deepEqual(exact(`${"A".repeat(80)}\n${outer}`), [
      { kind: "exact", value: 0, encoding: "base64", offset: 81 },
    ]);
  });

  test("reports the value's index and byte offset", () => {
    assert.deepEqual(exact(`é ${OTHER} ${VALUE}`, [VALUE, OTHER]), [
      { kind: "exact", value: 1, encoding: "raw", offset: 3 },
      { kind: "exact", value: 0, encoding: "raw", offset: 4 + OTHER.length },
    ]);
  });

  test("percent escapes match in either case", () => {
    const lower = encodeURIComponent(VALUE).replace(/%[0-9A-F]{2}/g, (code) => code.toLowerCase());
    assert.notEqual(lower, encodeURIComponent(VALUE));
    assert.equal(exact(lower)[0]?.encoding, "url");
  });

  test("form encoding (space as +) is found as url", () => {
    const value = `FAKE held (value) ~ ${filler(10, 12)}!`;
    const form = new URLSearchParams({ q: value }).toString().slice(2);
    assert.notEqual(form, encodeURIComponent(value));
    assert.deepEqual(exact(`a=1&q=${form}`, [value]), [{ kind: "exact", value: 0, encoding: "url", offset: 6 }]);
  });

  test("same input, same findings", () => {
    const input = [encoded.raw(""), encoded.hex("a"), encoded.base64("ab"), encoded.url("")].join(" | ");
    const first = exact(input);
    assert.equal(first.length, 4);
    assert.deepEqual(exact(input), first);
  });

  test("one multi-megabyte encoded run is decoded without overflowing", () => {
    const blob = Buffer.from(`${filler(16, 3 * 1024 * 1024)}${VALUE}`).toString("base64");
    const found = exact(blob);
    assert.deepEqual(
      found.map((f) => f.encoding),
      ["base64"],
    );
  });

  test("an input without the value gives no findings", () => {
    assert.deepEqual(exact(`FAKE-held-value ${filler(9, 200)}`), []);
  });

  test("a value too short to match safely is refused", () => {
    assert.deepEqual(scanExact(bytes("abc"), ["short"]), {
      ok: false,
      error: { kind: "value-too-short", value: 0, minimum: 8 },
    });
  });

  test("too many findings fail rather than truncate", () => {
    const result = scanExact(bytes(`${VALUE} `.repeat(1001)), [VALUE]);
    assert.deepEqual(result, { ok: false, error: { kind: "too-many-findings", limit: 1000 } });
  });

  test("errors name the value by index, never by content", () => {
    const result = scanExact(bytes("x"), [VALUE, "x".repeat(5000)]);
    assert.deepEqual(result, { ok: false, error: { kind: "value-too-long", value: 1, limit: 4096 } });
  });
});
