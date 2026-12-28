import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

/** Runs passes of the binding, which only the worker's own programs may import, on plain folders. */
const PROGRAM = `
  import assert from "node:assert/strict";
  import { randomUUID } from "node:crypto";
  import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
  import { rm } from "node:fs/promises";
  import { tmpdir } from "node:os";
  import { join } from "node:path";
  import { endedCopies } from "./src/bindings/joining.ts";
  import { sweepCompositions } from "./src/bindings/service.ts";
  const projectId = "11111111-aaaa-4111-8111-111111111111";
  const dataRoot = mkdtempSync(join(tmpdir(), "joining-cleanup-"));
  const folder = join(dataRoot, projectId, "joined");
  const copy = (item) => item + "." + randomUUID();
  const make = (...names) => { for (const name of names) mkdirSync(join(folder, name, "inside"), { recursive: true }); };
  const left = () => readdirSync(folder).sort();
  const lines = [];
  let asked = 0;
  let active = async () => ["open"];
  const options = { dataRoot, projectId, active: () => { asked++; return active(); }, report: (line) => lines.push(line) };
  try {
    const pass = endedCopies(options);
    // Without the folder, and without a copy in it, nobody is asked.
    await pass();
    make("notes");
    await pass();
    assert.equal(asked, 0);

    const [ended, work, open] = [copy("ended.1"), copy("ended.1") + ".work", copy("open")];
    const openWork = copy("open") + ".work";
    make(ended, work, open, openWork);
    const before = new Date(Date.now() - 3 * 60 * 60_000);
    for (const name of [open, openWork]) utimesSync(join(folder, name), before, before);

    active = async () => { throw new Error("database gone"); };
    await assert.rejects(pass(), /database gone/);
    assert.deepEqual(left(), ["notes", ended, work, open, openWork].sort());

    active = async () => ["open"];
    await pass();
    assert.deepEqual(left(), ["notes", open, openWork].sort());

    // A ticket that begins its join while the pass asks keeps its copy.
    const late = copy("late");
    make(ended);
    active = async () => { make(late); return ["open"]; };
    await pass();
    assert.deepEqual(left(), ["notes", open, openWork, late].sort());

    active = async () => ["open", "late"];
    const [stuck, other] = [copy("stuck"), copy("other")];
    make(stuck, other);
    let failures = 2;
    const retrying = endedCopies({
      ...options,
      remove: async (path) => {
        if (path.endsWith(stuck) && failures-- > 0) throw new Error("secret " + path);
        await rm(path, { recursive: true, force: true });
      },
    });
    assert.deepEqual(lines, []);
    await retrying();
    assert.deepEqual(left(), ["notes", open, openWork, late, stuck].sort());
    await retrying();
    assert.deepEqual(left(), ["notes", open, openWork, late, stuck].sort());
    await retrying();
    assert.deepEqual(left(), ["notes", open, openWork, late].sort());
    assert.deepEqual(lines, ["Cannot remove the joined copy " + stuck + ". Will retry."]);

    // Files in place of item folders cannot be removed. Report their names without paths or underlying errors.
    lines.length = 0;
    const root = join(dataRoot, projectId, "host");
    const composed = join(root, "composed");
    mkdirSync(composed, { recursive: true });
    const names = ["a".repeat(64), "b".repeat(64)];
    for (const name of names) writeFileSync(join(composed, name), "");
    await sweepCompositions(root, active, options.report);
    assert.equal(lines.length, 1);
    for (const name of names) assert.ok(lines[0].includes(name), lines[0]);
    assert.ok(!lines[0].includes(root));
    active = async () => { throw new AggregateError([new Error("private")]); };
    await sweepCompositions(root, active, options.report);
    assert.equal(lines[1], "Combined copies could not be checked. Will retry.");
  } finally {
    rmSync(dataRoot, { recursive: true, force: true });
  }
`;

// Why: a copy holds the repository on the owner's machine and has to go when its ticket ends. A ticket that is still
// at work needs its copy, also one that begins its join while a pass runs.
test("a pass removes the copies of ended items only, and retries a failed removal", () => {
  const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", PROGRAM], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.equal(status, 0, stderr);
});
