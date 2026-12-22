// RFC 8785 Appendix B number vectors, parsed from the RFC text passed as argv[2], through canonicalize 5.1.0.
import { readFileSync } from "node:fs";
import canonicalize from "canonicalize";

const rfcPath = process.argv[2];
if (rfcPath === undefined) throw new Error("usage: node c/probe.ts <rfc8785.txt>");
const text = readFileSync(rfcPath, "utf8");
const appB = text.slice(text.lastIndexOf("Appendix B.  Number Serialization Samples"), text.lastIndexOf("Appendix C."));
const rows = [...appB.matchAll(/^\s+\| ([0-9a-f]{16}) \| (\S*)\s+\|/gm)].map((m) => [m[1] ?? "", m[2] ?? ""] as const);

const fromHex = (hex: string): number => {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
};

let failed = 0;
for (const [hex, expected] of rows) {
  const value = fromHex(hex);
  let got: string;
  try {
    got = canonicalize(value) ?? "<undefined>";
  } catch (e) {
    got = `<throws: ${(e as Error).message}>`;
  }
  // Empty expected = NaN/Infinity: the RFC says these must be rejected.
  const pass = expected === "" ? got.startsWith("<throws") : got === expected;
  if (!pass) failed++;
  console.log(`${pass ? "OK  " : "FAIL"} ${hex} expected=${expected || "<error>"} got=${got}`);
}

// Key order by UTF-16 code units (RFC 8785 §3.2.3 example).
const obj = {
  "\u20ac": "Euro Sign",
  "\r": "Carriage Return",
  "\ufb33": "Hebrew Letter Dalet With Dagesh",
  "1": "One",
  "\ud83d\ude00": "Emoji: Grinning Face",
  "\u0080": "Control",
  "\u00f6": "Latin Small Letter O With Diaeresis",
};
// Read keys from the string itself: JSON.parse + Object.keys would hoist the integer-like key "1".
const canon = canonicalize(obj) ?? "";
const order = [...canon.matchAll(/"((?:[^"\\]|\\.)*)":/g)].map((m) =>
  [...(JSON.parse(`"${m[1] ?? ""}"`) as string)].map((c) => c.codePointAt(0)?.toString(16)).join("+"),
);
const expectedOrder = ["d", "31", "80", "f6", "20ac", "1f600", "fb33"];
const orderOk = JSON.stringify(order) === JSON.stringify(expectedOrder);
if (!orderOk) failed++;
console.log(`${orderOk ? "OK  " : "FAIL"} §3.2.3 key order ${order.join(",")}`);
console.log(`${rows.length} number vectors + 1 order check; failures=${failed}`);
process.exit(failed ? 1 : 0);
