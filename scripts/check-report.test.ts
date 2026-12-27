// The launcher learns from the runner's own words whether new tickets can start.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkReports } from "../apps/runner/src/bindings/session.ts";
import { checkReport } from "../deploy/local/launch.ts";
import { validateDigest, validateProjectId } from "../packages/contracts/src/index.ts";

const projectId: string = "11111111-1111-4111-8111-111111111111";

// Why: a changed text in the runner would leave the launcher waiting for a report that has long come.
test("the launcher understands what the runner says about its checks", async (t) => {
  assert.ok(validateProjectId(projectId));
  const folder = mkdtempSync(join(tmpdir(), "check-report-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const keyFile = join(folder, "key");
  writeFileSync(keyFile, "k".repeat(43), { mode: 0o600 });
  let up = true;
  t.mock.method(globalThis, "fetch", async () => {
    if (!up) throw new Error("no answer");
    return Response.json({ answer: true });
  });
  let said = Promise.withResolvers<string>();
  const next = async () => {
    const line = await said.promise;
    said = Promise.withResolvers();
    return line;
  };
  const reports = await checkReports({ url: "http://127.0.0.1:1", keyFile }, [projectId], (line) => said.resolve(line));
  const checks = reports.get(projectId) ?? assert.fail();
  const check = `sha256:${"1".repeat(64)}`;
  assert.ok(validateDigest(check));
  checks.passed.set("main", check);

  checks.connect();
  const confirmed = await next();
  assert.equal(checkReport(confirmed, projectId), "confirmed");
  assert.equal(checkReport(confirmed, projectId.replaceAll("1", "2")), undefined);
  checks.invalidate("main");
  assert.equal(checkReport(await next(), projectId), "closed");
  up = false;
  checks.connect();
  assert.equal(checkReport(await next(), projectId), "waiting");
  await checks.stop();
});
