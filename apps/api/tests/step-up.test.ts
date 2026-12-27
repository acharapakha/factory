import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

const cwd = new URL("../", import.meta.url);
const SECRET_REL_PATH = "stepup/owner";

function makeRoot(t: TestContext): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "stepup-")));
  chmodSync(root, 0o700);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function runWithStepUp(code: string, env: Record<string, string> = {}) {
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      [
        'import assert from "node:assert/strict";',
        'import { createHash, createHmac } from "node:crypto";',
        'import { EventEmitter } from "node:events";',
        'import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";',
        'import { join } from "node:path";',
        'import decodeQR from "qr/decode.js";',
        'import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";',
        'import { createProcessTerminal, enrollStepUp, loadStepUpCredentials, readStepUpCredentials, STEP_UP_SECRET_NAME, StepUpSetupError } from "./src/bindings/step-up.ts";',
        // Made-up test seeds only (RFC 6238 Appendix B ASCII test seed and a second synthetic seed).
        'const MADE_UP_SEED_1 = new Uint8Array(Buffer.from("12345678901234567890", "ascii"));',
        'const MADE_UP_SEED_2 = new Uint8Array(Buffer.from("abcdefghijklmnopqrst", "ascii"));',
        // Their Base32 as another program made it, so a broken encoder can't confirm itself.
        'const [KEY_1, KEY_2] = ["GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U"];',
        "const FIXED_NOW = 1_234_567_890_000;",
        "function totpFor(seed, atMs) {",
        "  const step = Math.floor(atMs / 30_000);",
        "  const counter = Buffer.alloc(8);",
        "  counter.writeBigUInt64BE(BigInt(step));",
        '  const mac = createHmac("sha1", seed).update(counter).digest();',
        "  const offset = mac.readUInt8(19) & 15;",
        "  const digits = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;",
        '  return String(digits).padStart(6, "0");',
        "}",
        // What a camera sees: the colours that the terminal is told to use, without a look at how they were made.
        "function scan(screen) {",
        '  const lines = screen.split("\\n").filter((line) => line.startsWith("\\u001b["));',
        "  const rows = lines.flatMap((line) => {",
        "    const match = /^\\u001b\\[38;5;16;48;5;231m([ ▀▄█]+)\\u001b\\[0m$/.exec(line);",
        '    assert.ok(match, "each line sets both colours and resets them");',
        '    return ["▀█", "▄█"].map((dark) => [...match[1]].map((ch) => dark.includes(ch)));',
        "  });",
        '  assert.ok(rows.every((row, y) => row.every((dark, x) => !dark || (Math.min(x, y) >= 4 && x < row.length - 4 && y < row.length - 4))), "a light edge");',
        "  const scale = 4;",
        "  const [width, height] = [rows[0].length * scale, rows.length * scale];",
        "  const data = new Uint8Array(width * height * 4).fill(255);",
        "  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)",
        "    if (rows[Math.floor(y / scale)][Math.floor(x / scale)]) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);",
        "  return { text: decodeQR({ width, height, data }), columns: rows[0].length, lines: lines.length };",
        "}",
        "function fakeTerminal(answers, isTTY = true, size = { columns: 80, rows: 24 }) {",
        "  const writes = [];",
        "  const prompts = [];",
        "  const beforePrompt = [];",
        "  let index = 0;",
        "  const terminal = {",
        "    isTTY,",
        "    ...size,",
        "    write(text) { writes.push(text); },",
        "    async readHidden(prompt) {",
        "      prompts.push(prompt);",
        "      beforePrompt.push(writes.length);",
        "      const next = answers[index++];",
        '      if (next === undefined) throw new StepUpSetupError("cancelled");',
        "      return next;",
        "    },",
        "  };",
        "  return { terminal, writes, prompts, beforePrompt };",
        "}",
        code,
      ].join("\n"),
    ],
    { cwd, env, encoding: "utf8", timeout: PROGRAM_LIMIT_MS },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

// First-time enrollment must show the secret once, confirm one code, store via secrets-file, and hash recovery codes.
test("enrolls a made-up secret after one valid code and stores only hashed recovery codes", (t) => {
  const root = makeRoot(t);
  runWithStepUp(
    `
    const root = process.env.TEST_ROOT;
    const code = totpFor(MADE_UP_SEED_1, FIXED_NOW);
    const { terminal, writes, prompts } = fakeTerminal([code]);

    await enrollStepUp({
      root,
      terminal,
      now: () => FIXED_NOW,
      generateSeed: () => MADE_UP_SEED_1,
    });

    assert.equal(prompts.length, 1);
    const output = writes.join("");
    const base32 = KEY_1;
    assert.equal(output.split(base32).length - 1, 1);
    assert.match(output, new RegExp("Name: +Factory [A-Z2-7]{4}\\n +Key: +" + base32 + "\\n +Type: +time-based\\n"));

    const recoveryCodes = (writes[1] ?? "")
      .split("\\n")
      .filter((line) => /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/.test(line));
    assert.equal(recoveryCodes.length, 10);
    assert.equal(new Set(recoveryCodes).size, 10);

    assert.match(writes[1], /lose the app or the device/);
    // The setup alone protects nothing: a factory that takes a yes goes on taking it.
    assert.match(output, /^Approval code saved\\.[^]*approvalCode: false, a plain yes still approves[^]*approvalCode: true there and start the factory\\s+again/m);

    const secretPath = join(root, STEP_UP_SECRET_NAME);
    assert.equal(statSync(secretPath).mode & 0o7777, 0o600);
    const persisted = readFileSync(secretPath, "utf8");
    for (const recoveryCode of recoveryCodes) {
      assert.ok(!persisted.includes(recoveryCode));
      assert.ok(persisted.includes(createHash("sha256").update(recoveryCode).digest("hex")));
    }

    const loaded = await loadStepUpCredentials(root);
    assert.deepEqual(loaded.seed, MADE_UP_SEED_1);
    assert.deepEqual(
      loaded.recoveryHashes,
      recoveryCodes.map((c) => createHash("sha256").update(c).digest("hex")),
    );
    `,
    { TEST_ROOT: root },
  );
});

// The owner may never have set up an authenticator. The screen alone has to bring them through, on a default terminal.
test("the screen says what the code is for, and its QR code gives an app the same key", () => {
  runWithStepUp(`
    const base32 = KEY_1;
    async function screen(size) {
      const { terminal, writes, prompts } = fakeTerminal([], true, size);
      await assert.rejects(() => enrollStepUp({
        store: { health: async () => ({ status: "ok" }), get: async () => ({ ok: false, error: { kind: "not_found" } }) },
        terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_1,
      }), (error) => error.code === "cancelled");
      return { text: writes[0], after: writes.slice(1).join(""), prompt: prompts[0] };
    }
    const { text, after, prompt } = await screen({ columns: 80, rows: 24 });
    const order = [/confirm each merge[^]*approvalCode: true/, /secret/, /\\n1\\. /, /\\n2\\. .*QR code/, /Key:/, /\\n3\\. .*6-digit code/, /[▀▄█]/];
    const found = order.map((part) => text.search(part));
    assert.ok(found.every((at, i) => at >= 0 && (i === 0 || at > found[i - 1])), String(found));
    assert.match(prompt, /hidden/);
    // An app on this computer can't point a camera at the screen.
    assert.match(text, /on your phone or on this computer[^]*app is on this computer[^]*by hand[^]*Key:/);
    // A key that was shown and is not used stays in the app, so the owner has to hear that it is worthless.
    const label = /Name: +Factory ([A-Z2-7]{4})\\n/.exec(text)?.[1];
    assert.match(after, new RegExp("Delete the entry Factory " + label));

    const code = scan(text);
    assert.equal(code.text, "otpauth://totp/" + label + "?secret=" + base32 + "&issuer=Factory");
    // The code, an empty line and the prompt have to be visible together.
    assert.ok(code.columns <= 80 && code.lines + 2 <= 24, JSON.stringify(code));
    for (const line of text.split("\\n")) assert.ok(line.replace(/\\u001b\\[[0-9;]*m/g, "").length <= 80, line);

    for (const size of [{ columns: code.columns - 1, rows: 24 }, { columns: 80, rows: code.lines + 1 }, {}]) {
      const { text } = await screen(size);
      // The entry's random name may hold the letters "QR", too.
      assert.doesNotMatch(text, /[▀▄█]|QR code/, "no code, and no word about one");
      assert.match(text, new RegExp("Key: +" + base32));
    }
  `);
});

// Without a second try, one slip makes the new entry worthless. The key may stay for a few tries, because it opens
// nothing until a right code has confirmed it.
test("a wrong code can be repeated with the same key, and nothing is stored before the right one", (t) => {
  const root = makeRoot(t);
  runWithStepUp(
    `
    const root = process.env.TEST_ROOT;
    let seeds = 0;
    const answers = ["000000", "", totpFor(MADE_UP_SEED_1, FIXED_NOW)];
    const stored = [];
    const { terminal, writes } = fakeTerminal(answers);
    const readHidden = terminal.readHidden;
    terminal.readHidden = (prompt) => {
      stored.push(existsSync(join(root, STEP_UP_SECRET_NAME)));
      return readHidden(prompt);
    };
    await enrollStepUp({ root, terminal, now: () => FIXED_NOW, generateSeed: () => { seeds++; return MADE_UP_SEED_1; } });
    assert.deepEqual(stored, [false, false, false]);
    assert.equal(seeds, 1);
    assert.match(writes[1], /2 tries left/);
    assert.match(writes[2], /1 try left/);
    assert.deepEqual((await loadStepUpCredentials(root)).seed, MADE_UP_SEED_1);
    `,
    { TEST_ROOT: root },
  );
});

// The last wrong confirmation code must abort without writing to the store or revealing recovery codes.
test("three wrong confirmation codes store nothing and show no recovery codes", (t) => {
  const root = makeRoot(t);
  runWithStepUp(
    `
    const root = process.env.TEST_ROOT;
    const right = totpFor(MADE_UP_SEED_1, FIXED_NOW);
    const { terminal, writes, prompts } = fakeTerminal(["000000", "000001", "000002", right]);

    await assert.rejects(
      () => enrollStepUp({
        root, terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_1,
        generateRecoveryCodes: () => ["made-up-recovery"],
      }),
      (error) => error instanceof StepUpSetupError && error.code === "invalid_code",
    );

    assert.equal(existsSync(join(root, STEP_UP_SECRET_NAME)), false);
    assert.equal(prompts.length, 3);
    assert.doesNotMatch([...writes, ...prompts].join(""), /recovery codes|made-up-recovery/i);
    assert.match(writes.at(-1), /Delete the entry Factory/);
    assert.equal(await readStepUpCredentials(fileSecretStore({ root })), undefined);
    `,
    { TEST_ROOT: root },
  );
});

// Non-interactive invocations must be refused before generating or writing anything.
test("refuses when input or output is not a terminal", (t) => {
  const root = makeRoot(t);
  const result = spawnSync(process.execPath, ["src/main.ts", "stepup", "enroll"], {
    cwd,
    env: { FACTORY_SECRETS_ROOT: root, FACTORY_STEPUP_CODE: "123456" },
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "Approval code setup requires an interactive terminal.\n");
  assert.equal(existsSync(join(root, SECRET_REL_PATH)), false);

  runWithStepUp(
    `
    const root = process.env.TEST_ROOT;
    const { terminal, writes } = fakeTerminal([], false);
    await assert.rejects(
      () => enrollStepUp({ root, terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_1 }),
      (error) => error instanceof StepUpSetupError && error.code === "tty",
    );
    assert.equal(writes.length, 0);

    const halfTtyIn = createProcessTerminal(
      Object.assign(new EventEmitter(), {
        isTTY: true,
        setRawMode() {},
        setEncoding() {},
        resume() {},
        pause() {},
      }),
      { isTTY: false, write() {} },
    );
    assert.equal(halfTtyIn.isTTY, false);
    await assert.rejects(
      () => halfTtyIn.readHidden("Code: "),
      (error) => error instanceof StepUpSetupError && error.code === "tty",
    );
    `,
    { TEST_ROOT: root },
  );
});

// Extra arguments or unknown subcommands must be rejected without echoing their values.
test("rejects stepup arguments without echoing them or touching the store", (t) => {
  const root = makeRoot(t);
  const canary = "canary-secret-arg";
  for (const args of [
    ["stepup"],
    ["stepup", "enroll", canary],
    ["stepup", "enroll", "--secret", canary],
    ["stepup", "status"],
  ]) {
    const result = spawnSync(process.execPath, ["src/main.ts", ...args], {
      cwd,
      env: { FACTORY_SECRETS_ROOT: root },
      encoding: "utf8",
      timeout: PROGRAM_LIMIT_MS,
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(
      result.stderr,
      'Invalid step-up command. Use: FACTORY_LOGIN_ROOT="$HOME/.factory/logins" FACTORY_SECRETS_ROOT="$HOME/.factory/secrets" node apps/api/src/main.ts stepup enroll\n',
    );
    assert.ok(!result.stderr.includes(canary));
  }
  assert.equal(existsSync(join(root, SECRET_REL_PATH)), false);
});

// Hidden input must never echo typed characters and must always restore terminal raw mode.
test("hidden input suppresses echo, handles backspace and escape sequences, and restores raw mode", () => {
  runWithStepUp(`
    const emitter = new EventEmitter();
    const rawCalls = [];
    const written = [];
    const input = {
      isTTY: true,
      isRaw: false,
      setRawMode(mode) { rawCalls.push(mode); },
      setEncoding() {},
      resume() {},
      pause() {},
      on: (event, listener) => emitter.on(event, listener),
      off: (event, listener) => emitter.off(event, listener),
    };
    const terminal = createProcessTerminal(input, {
      isTTY: true,
      write(chunk) { written.push(chunk); },
    });

    const reading = terminal.readHidden("Code: ");
    emitter.emit("data", "12\\u001b[A9\\u007f3456\\r");
    const value = await reading;
    assert.equal(value, "123456");
    assert.deepEqual(written, ["Code: ", "\\n"]);
    assert.deepEqual(rawCalls, [true, false]);

    const cancelled = terminal.readHidden("Code: ");
    emitter.emit("data", "99\\u0003");
    await assert.rejects(
      () => cancelled,
      (error) => error instanceof StepUpSetupError && error.code === "cancelled",
    );
    assert.deepEqual(rawCalls, [true, false, true, false]);
  `);
});

// Re-enrollment must require a valid code of the existing enrollment before revealing or storing a new secret.
test("second setup requires a valid code of the first and rejects wrong codes without leaking a new secret", (t) => {
  const root = makeRoot(t);
  runWithStepUp(
    `
    const root = process.env.TEST_ROOT;
    const firstCode = totpFor(MADE_UP_SEED_1, FIXED_NOW);
    const first = fakeTerminal([firstCode]);
    await enrollStepUp({ root, terminal: first.terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_1 });

    const denied = fakeTerminal(["999999", firstCode]);
    await assert.rejects(
      () => enrollStepUp({
        root, terminal: denied.terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_2,
        generateRecoveryCodes: () => ["made-up-recovery"],
      }),
      (error) => error instanceof StepUpSetupError && error.code === "invalid_code",
    );
    // The owner has to know what going on destroys, and how to stop, before any code is asked for.
    // The code that is already set up gets one try.
    assert.deepEqual(denied.beforePrompt, [1]);
    assert.match(denied.writes.join(""), /replaces it:[^]*all your recovery codes stop working[^]*press Ctrl-C now/);
    // Neither as text nor as a picture.
    const seen = [...denied.writes, ...denied.prompts].join("");
    assert.ok(!seen.includes(KEY_2) && !seen.includes("made-up-recovery"));
    assert.doesNotMatch(seen, /[▀▄█\\u001b]/);
    assert.deepEqual((await loadStepUpCredentials(root)).seed, MADE_UP_SEED_1);

    const secondCode = totpFor(MADE_UP_SEED_2, FIXED_NOW);
    const rotated = fakeTerminal([firstCode, secondCode]);
    await enrollStepUp({ root, terminal: rotated.terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_2 });
    assert.deepEqual((await loadStepUpCredentials(root)).seed, MADE_UP_SEED_2);

    // Both entries stay in the app until the owner deletes one, so their names have to differ.
    const [old, kept] = [first, rotated].map(({ writes }) => /Name: +(Factory [A-Z2-7]{4})\\n/.exec(writes.join(""))?.[1]);
    assert.notEqual(old, kept);
    const end = rotated.writes.join("").split("\\nApproval code saved.")[1];
    assert.match(end, new RegExp("keep the entry " + kept + " .*delete the older one"));
    assert.match(end, /approvalCode: false, a plain yes still approves[^]*approvalCode: true there and start the factory\\s+again/);

    const secondRecoveryCodes = (rotated.writes[2] ?? "")
      .split("\\n")
      .filter((line) => /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/.test(line));
    assert.equal(secondRecoveryCodes.length, 10);
    const rotatedByRecovery = fakeTerminal([secondRecoveryCodes[0], firstCode]);
    await enrollStepUp({
      root,
      terminal: rotatedByRecovery.terminal,
      now: () => FIXED_NOW,
      generateSeed: () => MADE_UP_SEED_1,
    });
    assert.deepEqual((await loadStepUpCredentials(root)).seed, MADE_UP_SEED_1);
    `,
    { TEST_ROOT: root },
  );
});

// Why: the new file ends the old recovery codes. A break right then must not leave the owner with none that work.
test("the recovery codes are shown before the file is replaced, and saved is said only afterwards", () => {
  runWithStepUp(`
    for (const saves of [true, false]) {
      const { terminal, writes } = fakeTerminal([totpFor(MADE_UP_SEED_1, FIXED_NOW)]);
      let before;
      const enrolled = enrollStepUp({
        store: {
          health: async () => ({ status: "ok" }),
          get: async () => ({ ok: false, error: { kind: "not_found" } }),
          put: async () => {
            before = writes.join("");
            return saves ? { ok: true } : { ok: false, error: { kind: "io" } };
          },
        },
        terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_1,
        generateRecoveryCodes: () => ["made-up-recovery"],
      });
      if (saves) await enrolled;
      else await assert.rejects(enrolled, (error) => error.code === "store");
      assert.match(before, /made-up-recovery/);
      assert.doesNotMatch(before, /^Approval code saved/m);
      const after = writes.join("").slice(before.length);
      // The store may have replaced the file even when it reports a failure.
      assert.match(after, saves ? /^Approval code saved\\./m : /may or may not be saved[^]*Keep/);
      if (!saves) assert.doesNotMatch(after, /Approval code saved/);
    }
  `);
});

// Why: a code drawn for a window that has become smaller wraps, and no app can read it.
test("the QR code goes by the window's size at the time it is drawn", () => {
  runWithStepUp(`
    const output = { isTTY: true, columns: 80, rows: 24, write() {} };
    const terminal = createProcessTerminal(Object.assign(new EventEmitter(), { isTTY: true, setRawMode() {} }), output);
    output.columns = 40;
    output.rows = 10;
    assert.deepEqual([terminal.columns, terminal.rows], [40, 10]);
  `);
});

// Loose permissions or damaged stored records must fail closed without overwriting the file.
test("insecure permissions and damaged stored records fail closed", (t) => {
  const root = makeRoot(t);
  runWithStepUp(
    `
    const root = process.env.TEST_ROOT;
    const firstCode = totpFor(MADE_UP_SEED_1, FIXED_NOW);
    await enrollStepUp({
      root,
      terminal: fakeTerminal([firstCode]).terminal,
      now: () => FIXED_NOW,
      generateSeed: () => MADE_UP_SEED_1,
    });

    const secretPath = join(root, STEP_UP_SECRET_NAME);
    chmodSync(secretPath, 0o644);
    await assert.rejects(
      () => loadStepUpCredentials(root),
      (error) => error instanceof StepUpSetupError && error.code === "store",
    );
    chmodSync(secretPath, 0o600);

    const damaged = '{"version":1,"seedHex":"not-hex","recoveryHashes":[]}';
    writeFileSync(secretPath, damaged, { mode: 0o600 });
    await assert.rejects(
      () =>
        enrollStepUp({
          root,
          terminal: fakeTerminal([firstCode]).terminal,
          now: () => FIXED_NOW,
          generateSeed: () => MADE_UP_SEED_2,
        }),
      (error) => error instanceof StepUpSetupError && error.code === "store",
    );
    assert.equal(readFileSync(secretPath, "utf8"), damaged);
    `,
    { TEST_ROOT: root },
  );
});
