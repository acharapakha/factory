import { expect, onTestFinished, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { factoryEnvironment, terminalServer } from "./terminal-fixture.ts";

const python = spawnSync("python3", ["--version"]);
expect(python.status, "Approval pseudo-terminal tests require python3 on PATH").toBe(0);

function approveInTerminal(env: NodeJS.ProcessEnv, answer: string) {
  const child = spawn(
    "python3",
    [
      fileURLToPath(new URL("./approval-pty.py", import.meta.url)),
      process.execPath,
      fileURLToPath(new URL("../src/main.ts", import.meta.url)),
      "approve",
      "appr-1",
      "--command-id",
      "decision-1",
    ],
    { env: { ...process.env, ...env } },
  );
  onTestFinished(() => {
    if (child.exitCode === null) child.kill();
  });
  child.stdin.end(answer);
  return child;
}

for (const [scenario, answer, status, message] of [
  [
    "pending",
    "937581\n",
    0,
    /Applied: .*Approved\. The decision is stored\. The worker ships the change.* status item-1\r?\n/,
  ],
  ["wrong", "937581\n", 1, /Wait for the next code/],
  ["stale", "937581\n", 1, /Approval changed\. Current state:[\s\S]*Replacement approval: appr-2/],
  ["expired", "937581\n", 1, /expired[\s\S]*Run the same approve command again/],
  ["replaced", "937581\n", 1, /a newer one replaced it[\s\S]*Run the same approve command again/],
  ["store-down", "937581\n", 1, /Try again with the same command ID\.[\s\S]*decision-1/],
  ["interrupted", "937581\x03", 2, /terminal input cancelled/],
  [
    "setup",
    "937581\n",
    1,
    /Nothing was approved\. If approvals here need a code: [\s\S]*configure a one-time approval code/,
  ],
] as const) {
  // A real terminal is the only seam that can detect kernel echo and verify restoration.
  test(`approval in a pseudo-terminal: ${scenario}`, async () => {
    const server = await terminalServer(scenario);
    const env = await factoryEnvironment(server.baseUrl);
    const child = approveInTerminal(env, answer);
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
    const [exit]: unknown[] = await once(child, "close");
    const output = Buffer.concat(chunks).toString();
    expect(output).not.toMatch(/937581|challenge-private/);
    expect(exit, output).toBe(status);
    expect(output).toMatch(message);
    expect(server.output()).not.toMatch(/937581|challenge-private/);
    const { applied, writes } = await server.observed();
    expect(applied).toBe(scenario === "pending" ? 1 : 0);
    const decisions = writes.filter(({ operationName }) => operationName === "SubmitApprovalDecision");
    if (scenario === "interrupted" || scenario === "setup") {
      expect(decisions).toStrictEqual([]);
    } else {
      if (decisions.length !== 1) expect.unreachable();
      const shown = /Digest: (sha256:[a-f0-9]{64})/.exec(output)?.[1];
      if (!shown) expect.unreachable();
      expect(decisions[0]?.payload).toStrictEqual({ expectedDigest: shown, decision: "approve" });
      expect(decisions[0]?.stepUp).toStrictEqual({ challengeId: "challenge-private", proof: "937581" });
    }
    const files = await readdir(env.FACTORY_STATE_DIR, { recursive: true, withFileTypes: true });
    for (const file of files.filter((entry) => entry.isFile())) {
      const content = await readFile(join(file.parentPath, file.name), "utf8");
      expect(content).not.toMatch(/937581|challenge-private/);
    }
  }, 12_000);
}

// Why: without a code the typed word is the owner's whole decision. Anything else must leave the change where it is.
for (const [answer, status, message, scenario] of [
  ["yes\n", 0, /Applied: .*Approved\./, "no-code"],
  ["y\n", 1, /Approval cancelled/, "no-code"],
  ["\n", 1, /Approval cancelled/, "no-code"],
  ["yes\n", 1, /unavailable to this login/, "no-code-refused"],
] as const)
  test(`approval with the code switched off: ${scenario} ${JSON.stringify(answer)}`, async () => {
    const server = await terminalServer(scenario);
    const child = approveInTerminal(await factoryEnvironment(server.baseUrl), answer);
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    const [exit]: unknown[] = await once(child, "close");
    expect(exit, output).toBe(status);
    expect(output).toMatch(message);
    // Nothing the owner reads may send them to look for a code. The question stands right under the digest.
    expect(output).not.toMatch(/\bcode\b/i);
    expect(output).toMatch(/Digest: sha256:[a-f0-9]{64}\r?\nType yes to approve this digest: /);
    const { applied, writes } = await server.observed();
    expect(applied).toBe(status === 0 ? 1 : 0);
    const decisions = writes.filter(({ operationName }) => operationName === "SubmitApprovalDecision");
    expect(decisions.map(({ stepUp }) => stepUp)).toStrictEqual(
      answer === "yes\n" ? [{ challengeId: "challenge-private", proof: "yes" }] : [],
    );
  }, 12_000);
