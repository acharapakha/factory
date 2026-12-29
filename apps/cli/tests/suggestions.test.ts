import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./terminal-fixture.ts";

test("the terminal lists and answers retro suggestions", async (t) => {
  const { run } = await setup(t, "suggestions");
  const list = await run("suggestions");
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /item-1\.1.*open/);
  assert.match(list.stdout, /agent.*untrusted/);
  assert.match(list.stdout, /"Shorten checks"/);
  assert.match(list.stdout, /skill.*"checks"/);
  assert.match(list.stdout, /"First line\\nLast line"/);

  for (const [choice, id] of [
    ["accept", "item-1.1"],
    ["decline", "item-1.2"],
  ] as const) {
    const answer = await run("suggestions", choice, id);
    assert.equal(answer.status, 0, answer.stderr);
  }
  const repeated = await run("suggestions", "decline", "item-1.1");
  assert.notEqual(repeated.status, 0);
  assert.match(repeated.stderr, /stale_revision/);
  assert.equal((await run("suggestions")).stdout.trim(), "No suggestions.");
  const all = await run("suggestions", "--all");
  assert.match(all.stdout, /item-1\.1.*accepted/);
  assert.match(all.stdout, /item-1\.2.*declined/);
});

test("the terminal says when there are no suggestions", async (t) => {
  const { run } = await setup(t, "no-suggestions");
  const list = await run("suggestions", "--all");
  assert.equal(list.status, 0, list.stderr);
  assert.equal(list.stdout.trim(), "No suggestions.");
});
