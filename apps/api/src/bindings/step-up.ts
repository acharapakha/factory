import { createHash, randomBytes } from "node:crypto";
import { isAbsolute } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { localStepUp, memoryStepUpStore } from "@acharapakha/factory-connectors/stepup-local";
import { formats, type ProjectId, validateProjectId } from "@acharapakha/factory-contracts";
import type { SecretStore } from "@acharapakha/factory-ports/secret-store";
import { encodeQR } from "qr";
import { StartError } from "./database.ts";

export const STEP_UP_SECRET_NAME = "stepup/owner";

const SEED_BYTES = 20;
const MIN_SEED_BYTES = 16;
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_BYTES = 10;
const MAX_INPUT_LENGTH = 128;
const NEW_CODE_TRIES = 3;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const HEX_DIGEST = /^[a-f0-9]{64}$/;
const HEX_SEED = /^[a-f0-9]+$/;

export interface StepUpCredentials {
  readonly seed: Uint8Array;
  readonly recoveryHashes: readonly string[];
}

export interface StepUpTerminal {
  readonly isTTY: boolean;
  /** The size in characters, where the terminal tells it. */
  readonly columns?: number | undefined;
  readonly rows?: number | undefined;
  write(text: string): void;
  readHidden(prompt: string): Promise<string>;
}

export interface HiddenInputStream {
  readonly isTTY?: boolean;
  readonly isRaw?: boolean;
  setRawMode?: (mode: boolean) => unknown;
  setEncoding(encoding: BufferEncoding): unknown;
  resume(): unknown;
  pause(): unknown;
  on(event: "data", listener: (chunk: string) => void): unknown;
  on(event: "end" | "close", listener: () => void): unknown;
  off(event: "data", listener: (chunk: string) => void): unknown;
  off(event: "end" | "close", listener: () => void): unknown;
}

export interface OutputStream {
  readonly isTTY?: boolean;
  readonly columns?: number;
  readonly rows?: number;
  write(chunk: string): unknown;
}

export type StepUpSetupErrorCode =
  "tty" | "store" | "clock" | "invalid_code" | "cancelled" | "not_enrolled" | "invalid_command";

export class StepUpSetupError extends Error {
  readonly code: StepUpSetupErrorCode;

  constructor(code: StepUpSetupErrorCode) {
    super(code);
    this.code = code;
  }
}

const errorMessages: Record<StepUpSetupErrorCode, string> = {
  tty: "Approval code setup requires an interactive terminal.",
  store: "Secrets store is unavailable, insecure, or damaged. Set FACTORY_SECRETS_ROOT to a 0700 folder.",
  clock: "Cannot set up approval code. Check the system clock.",
  invalid_code: "Invalid approval code. Nothing was changed.",
  cancelled: "Approval code setup cancelled. Nothing was changed.",
  not_enrolled: "Approval code is not set up.",
  invalid_command:
    'Invalid step-up command. Use: FACTORY_SECRETS_ROOT="$HOME/.factory/secrets" node apps/api/src/main.ts stepup enroll',
};

const REPLACES = `Your approval code is already set up. Going on replaces it:
- the Factory entry in your authenticator stops working, and you add a new one
- all your recovery codes stop working, and you get new ones
To keep what you have, press Ctrl-C now. Nothing changes until you have entered a code from the new entry.
`;

const deleteEntry = (name: string) =>
  `Delete the entry ${name} from your app.\nIt is worthless: the next run makes a new key.\n`;

/** The first screen. The QR code stands last, so that it and the prompt are visible together. */
function setupScreen(name: string, key: string, qrCode: string | undefined): string {
  const byHand = `     Name:  ${name}
     Key:   ${key}
     Type:  time-based
`;
  const add = qrCode
    ? `2. In the app, add an entry and scan the QR code below.
   If the app is on this computer, or can't scan it, enter this by hand instead:
${byHand}`
    : `2. In the app, add an entry by hand (often called "enter a setup key"):
${byHand}`;
  return `
Set up your approval code

An authenticator app will show a 6-digit code that keeps changing.
You confirm each merge with it if the project file says approvalCode: true.
Only you have it, so nobody else can approve then.
Everything on this screen is secret. Share it with nobody, also not an AI agent.

1. Open an authenticator app, on your phone or on this computer, such as Google
   Authenticator or Apple's Passwords.
${add}3. Type the 6-digit code that the app shows for ${name}, then press Enter.
   Your typing stays hidden: nothing appears while you type.

${qrCode ? `${qrCode}\n` : ""}`;
}

/** Shown before the file is replaced, so that a break right after that can't leave the owner without a working one. */
function recoveryScreen(recoveryCodes: readonly string[]): string {
  return `
Your new recovery codes. They count once "Approval code saved." stands below.
If it doesn't appear, keep any older ones too.
If you lose the app or the device, one of them replaces the 6-digit code. Each
approves once, but even a used one still allows a new setup, so keep all of them
secret. Store them safely and not only on that device: they are shown only now.

${recoveryCodes.join("\n")}
`;
}

const NOT_SURELY_SAVED = `
The new code may or may not be saved. Keep the new entry and these recovery codes,
and any older ones too. Then run the command again.
`;

function savedScreen(name: string, replaced: boolean): string {
  const old = replaced
    ? `In your app, keep the entry ${name} and delete the older one.\nDelete your old recovery codes too.\n\n`
    : "";
  return `
Approval code saved.

${old}While the project file says approvalCode: false, a plain yes still approves a
merge. To need the code, write approvalCode: true there and start the factory
again.
When you have stored the recovery codes, close this window, so that nobody can
read it.
`;
}

/**
 * The address as a QR code of half blocks, two rows of squares to a line, or undefined when it and the prompt don't
 * fit. It sets fixed colours, because a scanner needs dark on light and a terminal's theme can be either.
 */
function qrLines(address: string, { columns = 0, rows = 0 }: StepUpTerminal): string | undefined {
  const squares = encodeQR(address, "raw", { ecc: "low", border: 4 });
  const lines: string[] = [];
  for (let y = 0; y < squares.length; y += 2) {
    const line = (squares[y] ?? []).map((upper, x) => {
      const lower = squares[y + 1]?.[x] ?? false;
      if (upper) return lower ? "█" : "▀";
      return lower ? "▄" : " ";
    });
    lines.push(`\u001b[38;5;16;48;5;231m${line.join("")}\u001b[0m`);
  }
  return squares.length <= columns && lines.length + 2 <= rows ? lines.join("\n") : undefined;
}

export function stepUpError(error: StepUpSetupError): string {
  return errorMessages[error.code];
}

interface StoredStepUpRecord {
  readonly version: 1;
  readonly seedHex: string;
  readonly recoveryHashes: readonly string[];
}

function isValidTime(time: number): boolean {
  return Number.isSafeInteger(time) && time >= 0;
}

/** RFC 4648 Base32 without padding, matching otpauth TOTP URIs. */
export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += BASE32_ALPHABET[(value >>> bits) & 31];
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/** The connector that checks approvals answers here too, so setup accepts exactly what an approval accepts. */
async function accepts({ seed, recoveryHashes }: StepUpCredentials, code: string, at: number): Promise<boolean> {
  const stepUp = localStepUp({ seed, recoveryHashes, store: memoryStepUpStore(), now: () => at });
  const challenge = await stepUp.challenge("setup", "setup");
  return challenge.ok && (await stepUp.verify(challenge.value, code, "setup")).ok;
}

function defaultRecoveryCodes(): readonly string[] {
  const codes: string[] = [];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i += 1) {
    const raw = encodeBase32(randomBytes(RECOVERY_CODE_BYTES));
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`);
  }
  return codes;
}

function decodeStoredRecord(text: string): StepUpCredentials {
  try {
    const data: unknown = JSON.parse(text);
    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      Object.keys(data).length !== 3 ||
      !("version" in data) ||
      !("seedHex" in data) ||
      !("recoveryHashes" in data)
    ) {
      throw new StepUpSetupError("store");
    }
    if (data.version !== 1) throw new StepUpSetupError("store");
    if (
      typeof data.seedHex !== "string" ||
      data.seedHex.length < MIN_SEED_BYTES * 2 ||
      data.seedHex.length % 2 !== 0 ||
      !HEX_SEED.test(data.seedHex)
    ) {
      throw new StepUpSetupError("store");
    }
    if (!Array.isArray(data.recoveryHashes) || data.recoveryHashes.length === 0) {
      throw new StepUpSetupError("store");
    }
    const hashes: string[] = [];
    for (const item of data.recoveryHashes) {
      if (typeof item !== "string" || !HEX_DIGEST.test(item)) throw new StepUpSetupError("store");
      hashes.push(item);
    }
    if (new Set(hashes).size !== hashes.length) throw new StepUpSetupError("store");
    return {
      seed: new Uint8Array(Buffer.from(data.seedHex, "hex")),
      recoveryHashes: hashes,
    };
  } catch (error) {
    if (error instanceof StepUpSetupError) throw error;
    throw new StepUpSetupError("store");
  }
}

export async function readStepUpCredentials(store: SecretStore): Promise<StepUpCredentials | undefined> {
  const result = await store.get(STEP_UP_SECRET_NAME);
  if (!result.ok) {
    if (result.error.kind === "not_found") return undefined;
    throw new StepUpSetupError("store");
  }
  return decodeStoredRecord(result.value.revealText());
}

function openSecretsStore(root?: string): SecretStore {
  const resolved = root ?? process.env.FACTORY_SECRETS_ROOT ?? "";
  if (!resolved || !isAbsolute(resolved)) throw new StepUpSetupError("store");
  try {
    return fileSecretStore({ root: resolved });
  } catch {
    throw new StepUpSetupError("store");
  }
}

export async function loadStepUpCredentials(root?: string): Promise<StepUpCredentials> {
  const credentials = await readStepUpCredentials(openSecretsStore(root));
  if (!credentials) throw new StepUpSetupError("not_enrolled");
  return credentials;
}

/** The owner's approval code as it is stored now, or null while none is set up. */
export async function readApprovalCode(env: NodeJS.ProcessEnv): Promise<StepUpCredentials | null> {
  return (await readStepUpCredentials(openSecretsStore(env.FACTORY_SECRETS_ROOT))) ?? null;
}

/**
 * Whether the owner confirms a merge with a code. Only `FACTORY_APPROVAL_CODE` decides that, so a lost file never turns
 * the code off. Without it a code is needed. When it says so itself, the code must be ready before anything starts.
 */
export async function approvalNeedsCode(env: NodeJS.ProcessEnv, host: string): Promise<boolean> {
  const setting = env.FACTORY_APPROVAL_CODE;
  if (setting === undefined) return true;
  if (setting === "false") {
    // A name, also localhost, can lead to any address.
    if (host !== "127.0.0.1" && host !== "::1")
      throw new StartError("Without an approval code FACTORY_API_HOST must be 127.0.0.1 or ::1");
    return false;
  }
  if (setting !== "true") throw new StartError("FACTORY_APPROVAL_CODE must be true or false");
  if (!(await readApprovalCode(env).catch(() => null)))
    throw new StartError(
      "The approval code is required, but it is not set up or its file can't be used. Set it up with stepup enroll, " +
        "or write approvalCode: false into the project file and start again",
    );
  return true;
}

/**
 * The project in which a program with its own login may approve what no rule calls critical. None unless
 * `FACTORY_PASSTHROUGH` names one, because the switch stands in the file of one project. Together with a code it is refused, because a line in a file would then replace the code.
 */
export function programsMayApprove(env: NodeJS.ProcessEnv, needsCode: boolean): ProjectId | undefined {
  const setting = env.FACTORY_PASSTHROUGH ?? "false";
  if (setting === "false") return undefined;
  if (!validateProjectId(setting) || !formats.uuid(setting))
    throw new StartError("FACTORY_PASSTHROUGH must be false or the ID of the project");
  if (needsCode)
    throw new StartError(
      "Programs can't approve while each approval needs a code: passthrough needs approvalCode: false",
    );
  return setting;
}

export function createProcessTerminal(
  input: HiddenInputStream = process.stdin,
  output: OutputStream = process.stdout,
): StepUpTerminal {
  const isTTY = Boolean(input.isTTY && output.isTTY && typeof input.setRawMode === "function");
  return {
    isTTY,
    // The window can change until something is drawn.
    get columns() {
      return output.columns;
    },
    get rows() {
      return output.rows;
    },
    write(text: string) {
      output.write(text);
    },
    readHidden(prompt: string): Promise<string> {
      if (!isTTY || typeof input.setRawMode !== "function") {
        return Promise.reject(new StepUpSetupError("tty"));
      }
      const setRawMode = input.setRawMode.bind(input);
      const wasRaw = Boolean(input.isRaw);
      output.write(prompt);
      return new Promise<string>((resolve, reject) => {
        let buffer = "";
        let escapeState: "none" | "esc" | "csi" = "none";
        let settled = false;

        const finish = (outcome: { ok: true; value: string } | { ok: false; error: StepUpSetupError }) => {
          if (settled) return;
          settled = true;
          input.off("data", onData);
          input.off("end", onEnd);
          input.off("close", onEnd);
          try {
            setRawMode(wasRaw);
          } catch {
            // Best-effort restore if stream already closed.
          }
          input.pause();
          output.write("\n");
          if (outcome.ok) resolve(outcome.value);
          else reject(outcome.error);
        };

        const onEnd = () => finish({ ok: false, error: new StepUpSetupError("cancelled") });

        const onData = (chunk: string) => {
          for (const ch of chunk) {
            if (settled) return;
            if (escapeState === "esc") {
              escapeState = ch === "[" || ch === "O" ? "csi" : "none";
              continue;
            }
            if (escapeState === "csi") {
              const code = ch.charCodeAt(0);
              if (code >= 0x40 && code <= 0x7e) escapeState = "none";
              continue;
            }
            if (ch === "\u001b") {
              escapeState = "esc";
              continue;
            }
            if (ch === "\u0003" || ch === "\u0004") {
              finish({ ok: false, error: new StepUpSetupError("cancelled") });
              return;
            }
            if (ch === "\r" || ch === "\n") {
              finish({ ok: true, value: buffer.trim() });
              return;
            }
            if (ch === "\u007f" || ch === "\b") {
              buffer = buffer.slice(0, -1);
              continue;
            }
            const code = ch.charCodeAt(0);
            if (code >= 0x20 && code <= 0x7e && buffer.length < MAX_INPUT_LENGTH) {
              buffer += ch;
            }
          }
        };

        try {
          setRawMode(true);
          input.setEncoding("utf8");
          input.on("data", onData);
          input.on("end", onEnd);
          input.on("close", onEnd);
          input.resume();
        } catch {
          finish({ ok: false, error: new StepUpSetupError("tty") });
        }
      });
    },
  };
}

export interface EnrollStepUpOptions {
  readonly store?: SecretStore;
  readonly root?: string;
  readonly terminal?: StepUpTerminal;
  readonly now?: () => number;
  readonly generateSeed?: () => Uint8Array;
  readonly generateRecoveryCodes?: () => readonly string[];
}

/** A few tries are safe here: the new key opens nothing until a right code has confirmed it. */
async function confirmNewCode(terminal: StepUpTerminal, seed: Uint8Array, now: () => number): Promise<void> {
  for (let left = NEW_CODE_TRIES - 1; ; left -= 1) {
    const code = await terminal.readHidden("6-digit code (hidden): ");
    const at = now();
    if (!isValidTime(at)) throw new StepUpSetupError("clock");
    if (await accepts({ seed, recoveryHashes: [] }, code, at)) return;
    if (left === 0) throw new StepUpSetupError("invalid_code");
    terminal.write(
      `That code is not right. Type the one that the app shows now. ${left} ${left === 1 ? "try" : "tries"} left.\n`,
    );
  }
}

export async function enrollStepUp(options: EnrollStepUpOptions = {}): Promise<void> {
  const terminal = options.terminal ?? createProcessTerminal();
  if (!terminal.isTTY) throw new StepUpSetupError("tty");

  const store = options.store ?? openSecretsStore(options.root);
  if ((await store.health()).status !== "ok") throw new StepUpSetupError("store");

  const now = options.now ?? Date.now;
  if (!isValidTime(now())) throw new StepUpSetupError("clock");

  const existing = await readStepUpCredentials(store);
  if (existing !== undefined) {
    terminal.write(REPLACES);
    const currentCode = await terminal.readHidden("Enter current approval or recovery code: ");
    const currentAt = now();
    if (!isValidTime(currentAt)) throw new StepUpSetupError("clock");
    if (!(await accepts(existing, currentCode, currentAt))) throw new StepUpSetupError("invalid_code");
  }

  const seed = options.generateSeed ? options.generateSeed() : new Uint8Array(randomBytes(SEED_BYTES));
  if (!(seed instanceof Uint8Array) || seed.length < MIN_SEED_BYTES) throw new StepUpSetupError("store");

  const recoveryCodes = options.generateRecoveryCodes ? options.generateRecoveryCodes() : defaultRecoveryCodes();
  if (
    recoveryCodes.length === 0 ||
    recoveryCodes.some((code) => typeof code !== "string" || code.trim().length === 0) ||
    new Set(recoveryCodes).size !== recoveryCodes.length
  ) {
    throw new StepUpSetupError("store");
  }

  const base32 = encodeBase32(seed);
  // Two entries of the same name can't be told apart after a replacement. Four letters keep the address short.
  const label = encodeBase32(randomBytes(5)).slice(0, 4);
  const name = `Factory ${label}`;
  // Six digits, 30 seconds and SHA-1 are what an app takes when the address names none. A short address keeps the QR
  // code small enough for a terminal of 24 lines.
  const address = `otpauth://totp/${label}?secret=${base32}&issuer=Factory`;
  terminal.write(setupScreen(name, base32, qrLines(address, terminal)));
  try {
    await confirmNewCode(terminal, seed, now);
  } catch (error) {
    terminal.write(deleteEntry(name));
    throw error;
  }

  const recoveryHashes = recoveryCodes.map(hashRecoveryCode);
  const record: StoredStepUpRecord = {
    version: 1,
    seedHex: Buffer.from(seed).toString("hex"),
    recoveryHashes,
  };
  terminal.write(recoveryScreen(recoveryCodes));
  const putResult = await store.put(STEP_UP_SECRET_NAME, JSON.stringify(record));
  if (!putResult.ok) {
    terminal.write(NOT_SURELY_SAVED);
    throw new StepUpSetupError("store");
  }

  terminal.write(savedScreen(name, existing !== undefined));
}
