import assert from "node:assert/strict";
import { test } from "node:test";
import { type ChangedFile, type CriticalGateFacts, criticalChange, criticalFindings } from "../src/index.ts";

const changed = (path: string, before: string, after: string): ChangedFile => ({
  path,
  change: "changed",
  before,
  after,
});
const added = (path: string, after = ""): ChangedFile => ({ path, change: "added", after });
const removed = (path: string, before = ""): ChangedFile => ({ path, change: "removed", before });
const rules = (files: readonly ChangedFile[], paths?: readonly string[]) =>
  criticalChange(files, paths).map(({ rule, subjects }) => [rule, ...subjects]);
const json = (value: unknown) => JSON.stringify(value);
const sha = (sign: string) => `sha256:${sign.repeat(64)}`;

// Why: nearly every change must get through without the owner, or nobody keeps the mode on.
test("an ordinary change is not critical", () => {
  const files = [
    changed("src/retry.ts", "a", "b"),
    removed("src/old.ts"),
    added("docs/published.md"),
    changed("package.json", json({ private: true, version: "1" }), json({ private: true, version: "2" })),
    changed("lib/package.json", json({ name: "a", version: "1" }), json({ name: "a", version: "1", type: "module" })),
    changed(".github/workflows/ci.yml", "jobs:\n  a:\n    timeout-minutes: 5", "jobs:\n  a:\n    timeout-minutes: 9"),
  ];
  assert.deepEqual(rules(files), []);
});

// Why: a revert brings back code, never data. A file that is renamed away is still a change of stored data.
test("stored data and the project's own paths are critical by their name alone", () => {
  const files = [removed("db/migrations/1.ts"), added("db/Setup.SQL"), added("infra/main.tf")];
  assert.deepEqual(rules(files), [["stored_data", "db/migrations/1.ts", "db/Setup.SQL"]]);
  assert.deepEqual(rules(files, ["infra/**"])[1], ["project_path", "infra/main.tf"]);
  // A pattern that can't be read must not silently protect nothing.
  assert.equal(rules([added("src/a.ts")], ["{src"]).length, 1);
});

// Why: others rely on what is published. Adding to it is everyday work and must stay free.
test("a published contract may grow, and nothing in it may go or change", () => {
  const path = "api/published/v1.json";
  const old = { digest: sha("a"), fields: { a: { type: "string" } }, names: ["x", "y"], list: [{ id: 1, kind: "k" }] };
  const grown = {
    list: [{ id: 0 }, { kind: "k", id: 1, more: true }],
    names: ["z", "y", "x"],
    fields: { b: {}, a: { type: "string" } },
    digest: sha("b"),
  };
  assert.deepEqual(rules([changed(path, json(old), json(grown)), added("api/published/v2.json", "{}")]), []);
  const { fields: _, ...without } = old;
  for (const other of [
    without,
    { ...old, fields: { a: { type: "number" } } },
    { ...old, names: ["x"] },
    { ...old, list: [{ id: 1, kind: "other" }] },
    { ...old, digest: "none" },
  ])
    assert.deepEqual(rules([changed(path, json(old), json(other))]), [["published_contract", path]], json(other));
  assert.deepEqual(rules([changed(path, json(old), "{")]), [["published_contract", path]]);
  assert.deepEqual(rules([removed(path)]), [["published_contract", path]]);
  const text = "api/published/v1.yaml";
  assert.deepEqual(rules([changed(text, "a: 1\nb: 2", "a: 1\nc: 3\nb: 2")]), []);
  assert.deepEqual(rules([changed(text, "a: 1\nb: 2", "a: 1\nb: 3")]), [["published_contract", text]]);
});

// Why: the text of a change is written by an agent. A file made to keep this busy must not pass or hang the gate.
test("a contract that takes too long to compare or is nested too deep counts as changed", () => {
  const path = "published/a.json";
  const many = (last: number) => json(Array.from({ length: 4000 }, (_, id) => ({ id, last })));
  assert.deepEqual(rules([changed(path, many(1), many(2))]), [["published_contract", path]]);
  const deep = (end: string) => `${"[".repeat(50_000)}${end}${"]".repeat(50_000)}`;
  assert.deepEqual(rules([changed(path, deep("1"), deep("2"))]), [["published_contract", path]]);
});

// Why: a version on a registry can't be taken back, and a release starts from this file alone.
test("a package is critical when it gets something new to publish", () => {
  const path = "lib/package.json";
  const at = (version: string, more = {}) => json({ name: "a", version, ...more });
  assert.deepEqual(rules([changed(path, at("1"), at("2"))]), [["published_package", path]]);
  assert.deepEqual(rules([changed(path, at("1", { private: true }), at("1"))]), [["published_package", path]]);
  assert.deepEqual(rules([added(path, at("1"))]), [["published_package", path]]);
  assert.deepEqual(rules([changed(path, at("1"), "{")]), [["published_package", path]]);
  assert.deepEqual(rules([changed(path, at("1"), at("2", { private: true }))]), []);
});

// Why: what a workflow does with a secret or a write token happens outside, before anybody can revert it.
test("a workflow is critical when a new line lets it reach out", () => {
  const path = ".github/workflows/a.yml";
  for (const line of [
    "token: secrets.KEY",
    "contents: write",
    'packages: "write"',
    "permissions: write-all",
    "id-token: none",
    "on: pull_request_target",
    "runs-on: self-hosted",
    "environment: npm",
    "- run: npm publish",
    "- run: git push origin main",
  ]) {
    assert.deepEqual(rules([changed(path, "a: 1", `a: 1\n  ${line}`)]), [["outside_effect", path]], line);
    assert.deepEqual(rules([changed(path, `  ${line}`, `b:\n    ${line}`)]), [], "moved");
    assert.deepEqual(rules([changed(path, line, "a: 1")]), [], "removed");
    assert.deepEqual(rules([changed(path, "a: 1", `a: 1\n# ${line}`)]), [], "a comment");
  }
});

// Why: a file that nobody could read must not look harmless.
test("a text that is missing where a rule needs it is critical", () => {
  for (const path of ["published/a.json", "package.json", ".github/workflows/a.yml"]) {
    assert.deepEqual(rules([{ path, change: "changed", before: "{}" }]), [["unreadable", path]]);
    assert.deepEqual(rules([{ path, change: "added" }]), [["unreadable", path]]);
  }
  assert.deepEqual(rules([{ path: "src/a.ts", change: "changed" }]), []);
  assert.ok(rules([{ path: "../a", change: "changed" }]).length > 0);
});

// Why: an agent that may approve must not first loosen, on its own, what it may approve.
test("a change to the rules themselves needs the owner, and says that it can be taken back", () => {
  const own = "packages/domain/policy/src/critical.ts";
  const [found, ...others] = criticalChange([changed(own, "a", "b")]);
  assert.deepEqual([found?.rule, found?.subjects, others], ["mode_guard", [own], []]);
  assert.match(found?.reason ?? "", /can be taken back/);
  const path = ".github/workflows/ci.yml";
  const flow = (needs: string) =>
    `jobs:\n  ci-ok:\n    # Needs all.\n    needs:${needs}\n    if: always()\n  b:\n    needs: [c]\n`;
  const all = flow(" [lint, test-a]");
  const long = flow("\n      [\n        test-a, # slow\n        lint,\n        more,\n      ]");
  assert.deepEqual(rules([changed(path, all, long)]), []);
  assert.deepEqual(rules([changed(path, all, flow("\n      - lint\n      - test-a"))]), []);
  assert.deepEqual(rules([changed(path, long, all)]), [["mode_guard", `${path}: ci-ok no longer needs more`]]);
  for (const after of ["jobs:\n", flow(" everything")])
    assert.deepEqual(rules([changed(path, all, after)]), [["mode_guard", `${path}: the list of ci-ok can't be read`]]);
});

const finding = (rule: string, code: string, ...subjects: string[]): CriticalGateFacts["findings"][number] => ({
  findingId: "f-1",
  rule,
  effect: "asks_owner",
  code,
  subjects,
  subjectCount: subjects.length,
  evidenceRefs: [],
});
const facts: CriticalGateFacts = {
  findings: [
    finding("O1", "policy_always_ask"),
    finding("O3", "tainted_change"),
    finding("O4", "protected_path", "src/a.ts"),
    finding("O7", "evidence_missing", "validation_report", "declared_scope"),
  ],
  labels: { untrusted: true, sensitive: false, uSources: ["ticket", "comment"], sSources: [] },
  ownSources: ["ticket", "comment"],
  ticketNamed: [],
  takenBack: false,
};

// Why: these findings stand on every change today, so counting them would make every change critical.
test("the usual findings of the gate are not critical, and every other open one is", () => {
  const said = (more: Partial<CriticalGateFacts>) =>
    criticalFindings({ ...facts, ...more }).map(({ rule, subjects }) => [rule, ...subjects]);
  assert.deepEqual(said({}), []);
  assert.deepEqual(said({ ownSources: ["ticket"] }), [["open_finding", "tainted_change: comment"]]);
  for (const [open, subject] of [
    [finding("O6", "steer_unresolved", "steer-1"), "steer_unresolved: steer-1"],
    [finding("O7", "evidence_missing", "validation_report", "ci_result"), "evidence_missing: ci_result"],
    [finding("O8", "out_of_scope_justified", "x.ts"), "out_of_scope_justified: x.ts"],
    [finding("O9", "something_new"), "something_new"],
  ] as const)
    assert.deepEqual(said({ findings: [open] }), [["open_finding", subject]]);
  assert.deepEqual(said({ ticketNamed: ["title: Fix EX-1"] }), [["private_text", "title: Fix EX-1"]]);
  const labels = { ...facts.labels, sensitive: true, sSources: ["s"] };
  assert.equal(said({ labels })[0]?.[0], "private_text");
  assert.equal(said({ takenBack: true })[0]?.[0], "taken_back");
});

// Why: the wire takes 50 subjects, and the owner must still see that there are more.
test("a long list is cut and keeps its count", () => {
  const files = Array.from({ length: 60 }, (_, index) => added(`migrations/${index}`));
  const [hit] = criticalChange(files);
  assert.deepEqual([hit?.subjects.length, hit?.subjectCount], [50, 60]);
});
