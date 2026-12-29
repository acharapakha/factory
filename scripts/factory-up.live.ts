// `pnpm factory:up` in an empty home, from the list of what is missing to a running factory and back.
// Run with node --test scripts/factory-up.live.ts after building sandbox-base:local. It needs Docker. Claude, GitHub
// and Linear are stand-ins.

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { type IncomingMessage, request } from "node:http";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { factoryHome, run } from "./factory-up-home.ts";
import { inRepository, repository } from "./first-ticket-machine.ts";

/** A request as the board's own page sends it. Not with fetch, which sets the host's name itself. */
async function askBoard(address: string, path: string, headers: Record<string, string>, body?: object) {
  const { port } = new URL(address);
  const name = `factory.localhost:${port}`;
  const asked = request(`${address}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Host: name,
      Origin: `http://${name}`,
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      ...headers,
    },
  });
  asked.end(body && JSON.stringify(body));
  const [response]: IncomingMessage[] = await once(asked, "response");
  assert.ok(response);
  return { status: response.statusCode, headers: response.headers, body: await text(response) };
}

// Why: this is all that the owner sees of the start. A step that nothing asks for, or a message that comes only after
// the step before it is done, costs them a round each, and what a stop leaves behind is in the way of the next start.
test("an empty home is told everything it lacks, and once it has it the factory starts, stops and starts again", {
  timeout: 1_500_000,
}, async (t) => {
  const { env, at, steps, stack, linearPlugin, seed, said, started, assertNoSecrets } = await factoryHome(t);
  const { FACTORY_BOARD_APP: realBoard } = process.env;
  const boardApp = realBoard || inRepository("scripts/stand-in-board");
  const boardEnv = { ...env, FACTORY_BOARD_APP: boardApp };

  /** One start by the real command. Gives the lines that name what is missing. */
  const refused = async () => {
    const child = spawn(process.execPath, ["deploy/local/factory.ts", "up"], { cwd: repository, env });
    let text = "";
    child.stderr.on("data", (chunk) => {
      text += String(chunk);
    });
    const [code]: unknown[] = await once(child, "close");
    assert.equal(code, 1, text);
    const [first, ...missing] = text.trimEnd().split("\n  - ");
    assert.equal(first, "The factory can't start yet:", text);
    return missing;
  };
  const says = (missing: readonly string[], ...expected: RegExp[]) => {
    for (const each of expected)
      assert.ok(
        missing.some((line) => each.test(line)),
        `${each}: ${missing.join("\n")}`,
      );
    assert.equal(missing.length, expected.length, missing.join("\n"));
  };

  const project = /There is no project file/;
  const linear = /No Claude plugin brings Linear/;
  // Without a project nothing names a tracker, so nothing asks for its needs yet.
  says(await refused(), project);

  steps.account();
  chmodSync(join(at.runner, "account"), 0o644);
  writeFileSync(join(at.home, "project.yaml"), readFileSync(inRepository("deploy/local/project.example.yaml")), {
    mode: 0o600,
  });
  says(await refused(), /chmod 600/, /angle brackets/);

  chmodSync(join(at.runner, "account"), 0o600);
  steps.project();
  // The project's tracker is Linear.
  says(await refused(), linear);

  linearPlugin();
  await seed();

  const running = () =>
    execFileSync("docker", ["ps", "-q", "--filter", `label=com.docker.compose.project=${env.COMPOSE_PROJECT_NAME}`], {
      env,
      encoding: "utf8",
    }).trim();

  // The first setup leaves this note with the project that it made.
  const note = join(at.home, ".starts-tickets");
  writeFileSync(note, /^projectId: (\S+)/m.exec(readFileSync(join(at.home, "project.yaml"), "utf8"))?.[1] ?? "");
  const stop = await started("", boardApp);
  while (existsSync(note)) await setTimeout(500);
  const mode = await run(process.execPath, ["apps/cli/src/main.ts", "admission"], { cwd: repository, env });
  assert.match(mode.stdout, /Mode: auto\. Open items: 0 of 1/);
  const versions = await fetch(`http://127.0.0.1:${env.FACTORY_PORT}/versions`);
  assert.equal(versions.status, 200);
  // The board repo also runs this against its built server.
  const printed = await run(process.execPath, ["deploy/local/factory.ts", "board"], { cwd: repository, env: boardEnv });
  if (!realBoard) assert.equal(printed.stdout.trim(), `Stand-in code for port ${Number(env.FACTORY_PORT) + 3}`);
  else {
    const board = `http://127.0.0.1:${Number(env.FACTORY_PORT) + 3}`;
    const code = /[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(printed.stdout)?.[0] ?? assert.fail(printed.stdout);
    const entered = await askBoard(board, "/login", {}, { code });
    assert.equal(entered.status, 200);
    const Cookie = entered.headers["set-cookie"]?.[0]?.split(";")[0] ?? "";
    const shown = await askBoard(board, "/data/board", { Cookie, "X-Board-Key": JSON.parse(entered.body).key });
    assert.equal(shown.status, 200, shown.body);
    assert.deepEqual(JSON.parse(shown.body).items, []);
  }
  const second = await run(process.execPath, ["deploy/local/factory.ts", "up"], { cwd: repository, env }).then(
    () => "started",
    (error: { stderr: string }) => error.stderr,
  );
  assert.match(second, /Another start of the factory runs/);
  await stop();
  assert.equal(said.at(-1), "The factory is stopped.");
  assert.equal(running(), "", "the stack still runs");
  assert.equal(readFileSync(at.running, "utf8"), "[]");

  // A stack that someone started stays, also after the factory's stop.
  await stack("up");
  // The factory works without a board, too.
  const before = said.length;
  const stopAgain = await started();
  await stopAgain();
  assert.match(said.slice(before).join("\n"), /cannot check the board/);
  assert.notEqual(running(), "", "the factory stopped a stack that it did not start");

  assertNoSecrets();
});
