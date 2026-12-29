import { afterEach, describe, expect, it } from "bun:test";
import { createHash, createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import decodeQR from "qr/decode.js";
import type { HiddenInputStream, StepUpTerminal } from "../src/bindings/step-up.ts";
import {
  createProcessTerminal,
  enrollStepUp,
  loadStepUpCredentials,
  readStepUpCredentials,
  STEP_UP_SECRET_NAME,
  StepUpSetupError,
} from "../src/bindings/step-up.ts";
import { runMain } from "./fixtures/main.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const ESC = "\u001b";
const SECRET_REL_PATH = "stepup/owner";

const assert = {
  ok: (value: unknown, detail?: string) => expect(value, detail).toBeTruthy(),
  equal: (value: unknown, expected: unknown) => expect(value).toBe(expected),
  notEqual: (value: unknown, expected: unknown) => expect(value).not.toBe(expected),
  deepEqual: (value: unknown, expected: unknown) => expect(value).toStrictEqual(expected),
  match: (value: unknown, pattern: RegExp) => expect(value).toMatch(pattern),
  doesNotMatch: (value: unknown, pattern: RegExp, detail?: string) => expect(value, detail).not.toMatch(pattern),
  async rejects(action: Promise<unknown> | (() => Promise<unknown>), matches: (error: unknown) => boolean) {
    await expect(typeof action === "function" ? action() : action).rejects.toSatisfy(matches);
  },
};

function makeRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "stepup-")));
  chmodSync(root, 0o700);
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

const MADE_UP_SEED_1 = new Uint8Array(Buffer.from("12345678901234567890", "ascii"));
const MADE_UP_SEED_2 = new Uint8Array(Buffer.from("abcdefghijklmnopqrst", "ascii"));
const [KEY_1, KEY_2] = ["GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U"] as const;
const FIXED_NOW = 1_234_567_890_000;
function totpFor(seed: Uint8Array, atMs: number) {
  const step = Math.floor(atMs / 30_000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", seed).update(counter).digest();
  const offset = mac.readUInt8(19) & 15;
  const digits = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(digits).padStart(6, "0");
}
function scan(screen: string) {
  const lines = screen.split("\n").filter((line) => line.startsWith("\u001b["));
  const rows = lines.flatMap((line) => {
    const match = new RegExp(`^${ESC}\\[38;5;16;48;5;231m([ ▀▄█]+)${ESC}\\[0m$`).exec(line);
    const pixels = match?.[1] ?? expect.unreachable("each line sets both colours and resets them");
    return ["▀█", "▄█"].map((dark) => [...pixels].map((ch) => dark.includes(ch)));
  });
  assert.ok(
    rows.every((row, y) =>
      row.every((dark, x) => !dark || (Math.min(x, y) >= 4 && x < row.length - 4 && y < row.length - 4)),
    ),
    "a light edge",
  );
  const scale = 4;
  const [width, height] = [(rows[0]?.length ?? 0) * scale, rows.length * scale];
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (rows[Math.floor(y / scale)]?.[Math.floor(x / scale)])
        data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return { text: decodeQR({ width, height, data }), columns: rows[0]?.length ?? 0, lines: lines.length };
}
function fakeTerminal(
  answers: readonly string[],
  isTTY = true,
  size: Pick<StepUpTerminal, "columns" | "rows"> = { columns: 80, rows: 24 },
) {
  const writes: string[] = [];
  const prompts: string[] = [];
  const beforePrompt: number[] = [];
  let index = 0;
  const terminal = {
    isTTY,
    ...size,
    write(text: string) {
      writes.push(text);
    },
    async readHidden(prompt: string) {
      prompts.push(prompt);
      beforePrompt.push(writes.length);
      const next = answers[index++];
      if (next === undefined) throw new StepUpSetupError("cancelled");
      return next;
    },
  };
  return { terminal, writes, prompts, beforePrompt };
}

describe("step up", () => {
  // First-time enrollment must show the secret once, confirm one code, store via secrets-file, and hash recovery codes.
  it("enrolls a made-up secret after one valid code and stores only hashed recovery codes", async () => {
    const root = makeRoot();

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
    assert.match(output, new RegExp(`Name: +Factory [A-Z2-7]{4}\n +Key: +${base32}\n +Type: +time-based\n`));

    const recoveryCodes = (writes[1] ?? "")
      .split("\n")
      .filter((line) => /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/.test(line));
    assert.equal(recoveryCodes.length, 10);
    assert.equal(new Set(recoveryCodes).size, 10);

    assert.match(writes[1], /lose the app or the device/);
    // The setup alone protects nothing: a factory that takes a yes goes on taking it.
    assert.match(
      output,
      /^Approval code saved\.[\s\S]*approvalCode: false, a plain yes still approves[\s\S]*approvalCode: true there and start the factory\s+again/m,
    );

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
  });

  // The owner may never have set up an authenticator. The screen alone has to bring them through, on a default terminal.
  it("the screen says what the code is for, and its QR code gives an app the same key", async () => {
    const base32 = KEY_1;
    async function screen(size: Pick<StepUpTerminal, "columns" | "rows">) {
      const { terminal, writes, prompts } = fakeTerminal([], true, size);
      await assert.rejects(
        () =>
          enrollStepUp({
            store: {
              ...fileSecretStore({ root: "/unused" }),
              health: async () => ({ status: "ok" }),
              get: async () => ({ ok: false, error: { kind: "not_found", name: STEP_UP_SECRET_NAME } }),
            },
            terminal,
            now: () => FIXED_NOW,
            generateSeed: () => MADE_UP_SEED_1,
          }),
        (error) => error instanceof StepUpSetupError && error.code === "cancelled",
      );
      return { text: writes[0], after: writes.slice(1).join(""), prompt: prompts[0] };
    }
    const { text, after, prompt } = await screen({ columns: 80, rows: 24 });
    const order = [
      /confirm each merge[\s\S]*approvalCode: true/,
      /secret/,
      /\n1\. /,
      /\n2\. .*QR code/,
      /Key:/,
      /\n3\. .*6-digit code/,
      /[▀▄█]/,
    ];
    const found = order.map((part) => (text ?? "").search(part));
    assert.ok(
      found.every((at, i) => at >= 0 && (i === 0 || at > (found[i - 1] ?? -1))),
      String(found),
    );
    assert.match(prompt, /hidden/);
    // An app on this computer can't point a camera at the screen.
    assert.match(text, /on your phone or on this computer[\s\S]*app is on this computer[\s\S]*by hand[\s\S]*Key:/);
    // A key that was shown and is not used stays in the app, so the owner has to hear that it is worthless.
    const label = /Name: +Factory ([A-Z2-7]{4})\n/.exec(text ?? "")?.[1];
    assert.match(after, new RegExp(`Delete the entry Factory ${label}`));

    const code = scan(text ?? "");
    assert.equal(code.text, `otpauth://totp/${label}?secret=${base32}&issuer=Factory`);
    // The code, an empty line and the prompt have to be visible together.
    assert.ok(code.columns <= 80 && code.lines + 2 <= 24, JSON.stringify(code));
    for (const line of (text ?? "").split("\n"))
      assert.ok(line.replace(new RegExp(`${ESC}\\[[0-9;]*m`, "g"), "").length <= 80, line);

    for (const size of [{ columns: code.columns - 1, rows: 24 }, { columns: 80, rows: code.lines + 1 }, {}]) {
      const { text } = await screen(size);
      // The entry's random name may hold the letters "QR", too.
      assert.doesNotMatch(text, /[▀▄█]|QR code/, "no code, and no word about one");
      assert.match(text, new RegExp(`Key: +${base32}`));
    }
  });

  // Without a second try, one slip makes the new entry worthless. The key may stay for a few tries, because it opens
  // nothing until a right code has confirmed it.
  it("a wrong code can be repeated with the same key, and nothing is stored before the right one", async () => {
    const root = makeRoot();

    let seeds = 0;
    const answers = ["000000", "", totpFor(MADE_UP_SEED_1, FIXED_NOW)];
    const stored: boolean[] = [];
    const { terminal, writes } = fakeTerminal(answers);
    const readHidden = terminal.readHidden;
    terminal.readHidden = (prompt) => {
      stored.push(existsSync(join(root, STEP_UP_SECRET_NAME)));
      return readHidden(prompt);
    };
    await enrollStepUp({
      root,
      terminal,
      now: () => FIXED_NOW,
      generateSeed: () => {
        seeds++;
        return MADE_UP_SEED_1;
      },
    });
    assert.deepEqual(stored, [false, false, false]);
    assert.equal(seeds, 1);
    assert.match(writes[1], /2 tries left/);
    assert.match(writes[2], /1 try left/);
    assert.deepEqual((await loadStepUpCredentials(root)).seed, MADE_UP_SEED_1);
  });

  // The last wrong confirmation code must abort without writing to the store or revealing recovery codes.
  it("three wrong confirmation codes store nothing and show no recovery codes", async () => {
    const root = makeRoot();

    const right = totpFor(MADE_UP_SEED_1, FIXED_NOW);
    const { terminal, writes, prompts } = fakeTerminal(["000000", "000001", "000002", right]);

    await assert.rejects(
      () =>
        enrollStepUp({
          root,
          terminal,
          now: () => FIXED_NOW,
          generateSeed: () => MADE_UP_SEED_1,
          generateRecoveryCodes: () => ["made-up-recovery"],
        }),
      (error) => error instanceof StepUpSetupError && error.code === "invalid_code",
    );

    assert.equal(existsSync(join(root, STEP_UP_SECRET_NAME)), false);
    assert.equal(prompts.length, 3);
    assert.doesNotMatch([...writes, ...prompts].join(""), /recovery codes|made-up-recovery/i);
    assert.match(writes.at(-1), /Delete the entry Factory/);
    assert.equal(await readStepUpCredentials(fileSecretStore({ root })), undefined);
  });

  // Non-interactive invocations must be refused before generating or writing anything.
  it("refuses when input or output is not a terminal", async () => {
    const root = makeRoot();
    const result = await runMain({ FACTORY_SECRETS_ROOT: root, FACTORY_STEPUP_CODE: "123456" }, ["stepup", "enroll"]);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("Approval code setup requires an interactive terminal.\n");
    expect(existsSync(join(root, SECRET_REL_PATH))).toBe(false);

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
  });

  // Extra arguments or unknown subcommands must be rejected without echoing their values.
  it("rejects stepup arguments without echoing them or touching the store", async () => {
    const root = makeRoot();
    const canary = "canary-secret-arg";
    for (const args of [
      ["stepup"],
      ["stepup", "enroll", canary],
      ["stepup", "enroll", "--secret", canary],
      ["stepup", "status"],
    ]) {
      const result = await runMain({ FACTORY_SECRETS_ROOT: root }, args);
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe(
        'Invalid step-up command. Use: FACTORY_LOGIN_ROOT="$HOME/.factory/logins" FACTORY_SECRETS_ROOT="$HOME/.factory/secrets" node apps/api/src/main.ts stepup enroll\n',
      );
      expect(!result.stderr.includes(canary)).toBeTruthy();
    }
    expect(existsSync(join(root, SECRET_REL_PATH))).toBe(false);
  });

  // Hidden input must never echo typed characters and must always restore terminal raw mode.
  it("hidden input suppresses echo, handles backspace and escape sequences, and restores raw mode", async () => {
    const emitter = new EventEmitter();
    const rawCalls: boolean[] = [];
    const written: string[] = [];
    const input: HiddenInputStream = {
      isTTY: true,
      isRaw: false,
      setRawMode(mode) {
        rawCalls.push(mode);
      },
      setEncoding() {},
      resume() {},
      pause() {},
      on: (event, listener) => emitter.on(event, listener),
      off: (event, listener) => emitter.off(event, listener),
    };
    const terminal = createProcessTerminal(input, {
      isTTY: true,
      write(chunk) {
        written.push(chunk);
      },
    });

    const reading = terminal.readHidden("Code: ");
    emitter.emit("data", "12\u001b[A9\u007f3456\r");
    const value = await reading;
    assert.equal(value, "123456");
    assert.deepEqual(written, ["Code: ", "\n"]);
    assert.deepEqual(rawCalls, [true, false]);

    const cancelled = terminal.readHidden("Code: ");
    emitter.emit("data", "99\u0003");
    await assert.rejects(
      () => cancelled,
      (error) => error instanceof StepUpSetupError && error.code === "cancelled",
    );
    assert.deepEqual(rawCalls, [true, false, true, false]);
  });

  // Re-enrollment must require a valid code of the existing enrollment before revealing or storing a new secret.
  it("second setup requires a valid code of the first and rejects wrong codes without leaking a new secret", async () => {
    const root = makeRoot();

    const firstCode = totpFor(MADE_UP_SEED_1, FIXED_NOW);
    const first = fakeTerminal([firstCode]);
    await enrollStepUp({ root, terminal: first.terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_1 });

    const denied = fakeTerminal(["999999", firstCode]);
    await assert.rejects(
      () =>
        enrollStepUp({
          root,
          terminal: denied.terminal,
          now: () => FIXED_NOW,
          generateSeed: () => MADE_UP_SEED_2,
          generateRecoveryCodes: () => ["made-up-recovery"],
        }),
      (error) => error instanceof StepUpSetupError && error.code === "invalid_code",
    );
    // The owner has to know what going on destroys, and how to stop, before any code is asked for.
    // The code that is already set up gets one try.
    assert.deepEqual(denied.beforePrompt, [1]);
    assert.match(
      denied.writes.join(""),
      /replaces it:[\s\S]*all your recovery codes stop working[\s\S]*press Ctrl-C now/,
    );
    // Neither as text nor as a picture.
    const seen = [...denied.writes, ...denied.prompts].join("");
    assert.ok(!seen.includes(KEY_2) && !seen.includes("made-up-recovery"));
    assert.doesNotMatch(seen, new RegExp(`[▀▄█${ESC}]`));
    assert.deepEqual((await loadStepUpCredentials(root)).seed, MADE_UP_SEED_1);

    const secondCode = totpFor(MADE_UP_SEED_2, FIXED_NOW);
    const rotated = fakeTerminal([firstCode, secondCode]);
    await enrollStepUp({ root, terminal: rotated.terminal, now: () => FIXED_NOW, generateSeed: () => MADE_UP_SEED_2 });
    assert.deepEqual((await loadStepUpCredentials(root)).seed, MADE_UP_SEED_2);

    // Both entries stay in the app until the owner deletes one, so their names have to differ.
    const [old, kept] = [first, rotated].map(
      ({ writes }) => /Name: +(Factory [A-Z2-7]{4})\n/.exec(writes.join(""))?.[1],
    );
    assert.notEqual(old, kept);
    const end = rotated.writes.join("").split("\nApproval code saved.")[1];
    assert.match(end, new RegExp(`keep the entry ${kept} .*delete the older one`));
    assert.match(
      end,
      /approvalCode: false, a plain yes still approves[\s\S]*approvalCode: true there and start the factory\s+again/,
    );

    const secondRecoveryCodes = (rotated.writes[2] ?? "")
      .split("\n")
      .filter((line) => /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/.test(line));
    assert.equal(secondRecoveryCodes.length, 10);
    const rotatedByRecovery = fakeTerminal([secondRecoveryCodes[0] ?? "", firstCode]);
    await enrollStepUp({
      root,
      terminal: rotatedByRecovery.terminal,
      now: () => FIXED_NOW,
      generateSeed: () => MADE_UP_SEED_1,
    });
    assert.deepEqual((await loadStepUpCredentials(root)).seed, MADE_UP_SEED_1);
  });

  // Why: the new file ends the old recovery codes. A break right then must not leave the owner with none that work.
  it("the recovery codes are shown before the file is replaced, and saved is said only afterwards", async () => {
    for (const saves of [true, false]) {
      const { terminal, writes } = fakeTerminal([totpFor(MADE_UP_SEED_1, FIXED_NOW)]);
      let before = "";
      const enrolled = enrollStepUp({
        store: {
          ...fileSecretStore({ root: "/unused" }),
          health: async () => ({ status: "ok" }),
          get: async () => ({ ok: false, error: { kind: "not_found", name: STEP_UP_SECRET_NAME } }),
          put: async () => {
            before = writes.join("");
            return saves
              ? { ok: true, value: undefined }
              : { ok: false, error: { kind: "io", name: STEP_UP_SECRET_NAME, message: "Synthetic failure" } };
          },
        },
        terminal,
        now: () => FIXED_NOW,
        generateSeed: () => MADE_UP_SEED_1,
        generateRecoveryCodes: () => ["made-up-recovery"],
      });
      if (saves) await enrolled;
      else await assert.rejects(enrolled, (error) => error instanceof StepUpSetupError && error.code === "store");
      assert.match(before, /made-up-recovery/);
      assert.doesNotMatch(before, /^Approval code saved/m);
      const after = writes.join("").slice(before.length);
      // The store may have replaced the file even when it reports a failure.
      assert.match(after, saves ? /^Approval code saved\./m : /may or may not be saved[\s\S]*Keep/);
      if (!saves) assert.doesNotMatch(after, /Approval code saved/);
    }
  });

  // Why: a code drawn for a window that has become smaller wraps, and no app can read it.
  it("the QR code goes by the window's size at the time it is drawn", async () => {
    const output = { isTTY: true, columns: 80, rows: 24, write() {} };
    const terminal = createProcessTerminal(
      Object.assign(new EventEmitter(), { isTTY: true, setRawMode() {}, setEncoding() {}, resume() {}, pause() {} }),
      output,
    );
    output.columns = 40;
    output.rows = 10;
    assert.deepEqual([terminal.columns, terminal.rows], [40, 10]);
  });

  // Loose permissions or damaged stored records must fail closed without overwriting the file.
  it("insecure permissions and damaged stored records fail closed", async () => {
    const root = makeRoot();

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
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
