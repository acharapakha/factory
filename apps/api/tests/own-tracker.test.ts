import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { acceptOwn, addOwn, findOwnConnector } from "@acharapakha/factory-platform/own";

const cwd = new URL("../", import.meta.url);

function run(args: string[], env: NodeJS.ProcessEnv) {
  const result = spawnSync(process.execPath, args, {
    cwd,
    env: { ...env, PATH: process.env.PATH },
    encoding: "utf8",
    timeout: 15_000,
  });
  assert.ifError(result.error);
  return result;
}

async function install(root: string, name: string, code: string, accepted = true) {
  await addOwn(root, {
    kind: "connector",
    name,
    why: "Install tracker",
    files: [
      { path: "connector.yaml", bytes: "kind: work-source\n" },
      { path: "index.ts", bytes: code },
    ],
  });
  if (accepted) {
    const found = await findOwnConnector(root, name);
    assert.ok(found);
    assert.ok(await acceptOwn(root, name, found.digest));
  }
}

const connector = (id: string) => `
export const connector = {
  id: "${id}",
  title: "Test tracker",
  open({ connectorInstanceId, allowedTeamIds, secret }) {
    return {
      async getIssue({ identifier }) {
        const name = identifier === "A-1" ? "token" : identifier;
        const authorized = await secret(name) === "fixture-login";
        return { ok: true, value: { identifier, teamId: allowedTeamIds[0], title: authorized ? connectorInstanceId : "Denied" } };
      },
    };
  },
};
`;

test("the API loads accepted trackers in order and uses the same list for checking a project", async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "api-own-tracker-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "own");
  const marker = join(home, "unexpected-import");
  const touched = `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "loaded");`;
  await install(root, "connector-a-broken", 'throw new Error("private diagnostic");');
  await install(root, "connector-jira", connector("connector-jira"));
  await install(root, "connector-linear", touched + connector("connector-linear"));
  await install(root, "connector-mismatch", connector("another-id"));
  await install(root, "connector-waiting", touched + connector("connector-waiting"), false);

  await install(root, "connector-oversized", touched + connector("connector-oversized"));
  writeFileSync(join(root, "connectors/connector-oversized/extra"), Buffer.alloc(1024 * 1024));
  mkdirSync(join(root, "skills", "notes"), { recursive: true });
  symlinkSync(marker, join(root, "skills", "notes", "link"));

  const env = { FACTORY_OWN_ROOT: root, FACTORY_OWN_SECRETS_ROOT: join(home, "secrets/own") };
  const waiting =
    "Own connector connector-waiting is waiting for acceptance until you run factory.ts own accept connector-waiting.";
  const start = (root: string) =>
    run(
      [
        "--input-type=module",
        "--eval",
        `
    import { serve } from "./src/bindings/serve.ts";
    await serve(process.env);
    process.emit("SIGTERM");
  `,
      ],
      { ...env, FACTORY_OWN_ROOT: root, FACTORY_API_PORT: "0" },
    );
  const { status, stderr } = start(root);
  assert.equal(status, 0, stderr);
  assert.ok(stderr.includes(waiting));
  for (const name of ["connector-a-broken", "connector-mismatch", "connector-linear"])
    assert.equal(stderr.split("\n").filter((line) => line.includes(name)).length, 1, stderr);
  assert.match(stderr, /^Own connector connector-oversized could not be loaded\.$/m);
  assert.doesNotMatch(stderr, /private diagnostic/);
  assert.throws(() => readFileSync(marker), { code: "ENOENT" });

  const text = readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
    .replace("<uuid>", crypto.randomUUID())
    .replaceAll(/<[^>]+>/g, "value");
  const file = join(home, "project.yaml");
  const check = (name: string) => {
    writeFileSync(file, text.replace("connector-linear", name));
    return run(["src/main.ts", "project", "check", file], env);
  };
  const accepted = check("connector-jira");
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(accepted.stdout.trim(), "The project file is well formed.");
  const builtIn = check("connector-linear");
  assert.equal(builtIn.status, 0, builtIn.stderr);
  const oversized = check("connector-oversized");
  assert.equal(oversized.status, 1);
  assert.equal(oversized.stderr.trim(), "Own connector connector-oversized could not be loaded.");
  const refused = check("connector-waiting");
  assert.equal(refused.status, 1);
  assert.equal(refused.stderr.trim(), waiting);

  const unreadable = start(file);
  assert.equal(unreadable.status, 0, unreadable.stderr);
  assert.match(unreadable.stderr, /^The own connectors folder could not be read\.$/m);
});

test("an own tracker reads only its own login, including one stored after startup", async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "api-own-login-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "own");
  await install(root, "connector-jira", connector("connector-jira"));
  const secrets = join(home, "own-logins");
  const { status, stderr } = run(
    [
      "--input-type=module",
      "--eval",
      String.raw`
    import assert from "node:assert/strict";
    import { mkdirSync } from "node:fs";
    import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
    import { loadTrackers, trackerNamed } from "./src/bindings/trackers.ts";

    const entries = await loadTrackers(process.env);
    assert.deepEqual(entries.map(({ id }) => id), ["connector-linear", "connector-tickets-folder", "connector-jira"]);
    const reader = trackerNamed(entries, "connector-jira")?.connect()({
      connectorInstanceId: "jira:example",
      allowedTeamIds: ["team-a"],
    });
    assert.ok(reader);
    const ticket = (identifier) => reader.getIssue({ kind: "identifier", identifier });
    await assert.rejects(ticket("A-1"), /factory\.ts own secret connector-jira token/);

    const root = process.env.FACTORY_OWN_SECRETS_ROOT;
    mkdirSync(root, { mode: 0o700 });
    const store = fileSecretStore({ root });
    assert.ok((await store.put("connector-other/token", "other-login")).ok);
    await assert.rejects(ticket("../connector-other/token"), /invalid secret name/i);
    await assert.rejects(ticket("connector-other/token"), /invalid secret name/i);
    await assert.rejects(ticket("A-1"), /factory\.ts own secret connector-jira token/);

    assert.ok((await store.put("connector-jira/token", "fixture-login")).ok);
    assert.deepEqual(await ticket("A-1"), {
      ok: true,
      value: { identifier: "A-1", teamId: "team-a", title: "jira:example" },
    });
  `,
    ],
    { FACTORY_OWN_ROOT: root, FACTORY_OWN_SECRETS_ROOT: secrets },
  );
  assert.equal(status, 0, stderr);
});
