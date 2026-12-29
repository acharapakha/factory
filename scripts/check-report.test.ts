// The launcher learns from the runner's own words whether new tickets can start.

import { afterEach, expect, jest, mock, onTestFinished, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkReports } from "../apps/runner/src/bindings/session.ts";
import { checkReport } from "../deploy/local/launch.ts";
import { validateDigest, validateProjectId } from "../packages/contracts/src/index.ts";

const webRequests: { fetch: (...args: Parameters<typeof fetch>) => Promise<Response> } = globalThis;

afterEach(() => {
  mock.restore();
  jest.useRealTimers();
});

const projectId: string = "11111111-1111-4111-8111-111111111111";

// Why: a changed text in the runner would leave the launcher waiting for a report that has long come.
test("the launcher understands what the runner says about its checks", async () => {
  jest.useFakeTimers();
  if (!validateProjectId(projectId)) expect.unreachable();
  const folder = mkdtempSync(join(tmpdir(), "check-report-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  const keyFile = join(folder, "key");
  writeFileSync(keyFile, "k".repeat(43), { mode: 0o600 });
  let up = true;
  spyOn(webRequests, "fetch").mockImplementation(async () => {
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
  const checks = reports.get(projectId) ?? expect.unreachable();
  const check = `sha256:${"1".repeat(64)}`;
  if (!validateDigest(check)) expect.unreachable();
  checks.passed.set("main", check);

  checks.connect();
  const confirmed = await next();
  expect(checkReport(confirmed, projectId)).toBe("confirmed");
  expect(checkReport(confirmed, projectId.replaceAll("1", "2"))).toBe(undefined);
  checks.invalidate("main");
  expect(checkReport(await next(), projectId)).toBe("closed");
  up = false;
  checks.connect();
  expect(checkReport(await next(), projectId)).toBe("waiting");
  await checks.stop();
});
