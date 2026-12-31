import { expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { type HostQuestions, serveHostQuestions } from "@acharapakha/factory-features/session/api";
import { askTicket } from "../src/bindings/service.ts";

// Why: the worker has no tracker of its own. A wrong key or an API that is away must end the call, never give a text.
it("the worker asks the API for the current ticket with the runner's key", async () => {
  const projectId = "11111111-aaaa-4111-8111-111111111111";
  if (!validateProjectId(projectId)) expect.unreachable();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "ask-ticket-")));
  const secretsRoot = join(root, "secrets");
  for (const path of [secretsRoot, join(secretsRoot, "runner")]) mkdirSync(path, { mode: 0o700 });
  const keep = (key: string) => {
    writeFileSync(join(secretsRoot, "runner/key"), `${key}\n`, { mode: 0o600 });
    chmodSync(join(secretsRoot, "runner/key"), 0o600);
  };
  const text = { text: "Current words", labels: { untrusted: true, sensitive: false, uSources: ["t"], sSources: [] } };
  const asked: unknown[] = [];
  const store = {
    async ticket(question) {
      asked.push(question);
      return text;
    },
  } satisfies Partial<HostQuestions>;
  const server = await serveHostQuestions(
    new Map([[projectId, store as Partial<HostQuestions> as HostQuestions]]),
    "k".repeat(43),
  );
  const place = { projectId, runnerUrl: server.url, database: { host: "", port: 1, database: "", secretsRoot } };
  try {
    keep("k".repeat(43));
    expect(await askTicket(place, "item-1")).toEqual(text);
    expect(asked).toEqual([{ projectId, itemId: "item-1" }]);
    keep("x".repeat(43));
    await expect(askTicket(place, "item-1")).rejects.toThrow("no_live_answer");
    expect(asked).toHaveLength(1);
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
  await expect(askTicket(place, "item-1")).rejects.toThrow();
});
