import { mock } from "bun:test";
import { Buffer } from "node:buffer";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";

export interface Call {
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd: string | undefined;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly input: string;
}
export interface Answer {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly status?: number;
  readonly signal?: NodeJS.Signals;
}
export type Program = (call: Call) => Answer | Promise<Answer>;

interface Options {
  readonly cwd?: string | URL;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly input?: string | Uint8Array;
  readonly encoding?: string | null;
}
type Done = (error: Error | null, stdout: string | Buffer, stderr: string | Buffer) => void;

const programs = new Map<string, Program>();
let pid = 100_000;

const isDone = (value: unknown): value is Done => typeof value === "function";
const isOptions = (value: unknown): value is Options =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listed = (rest: readonly unknown[]) =>
  rest.find((value): value is readonly string[] => Array.isArray(value)) ?? [];
const chosen = (rest: readonly unknown[]): Options => rest.find(isOptions) ?? {};
const text = (value: string | Uint8Array | undefined) =>
  value === undefined ? "" : typeof value === "string" ? value : Buffer.from(value).toString();

function callOf(program: string, args: readonly string[], options: Options, input = text(options.input)): Call {
  const cwd = options.cwd === undefined ? undefined : String(options.cwd);
  return { program, args, cwd, env: options.env ?? process.env, input };
}
function answerTo(call: Call) {
  const found = programs.get(call.program) ?? programs.get(call.program.split("/").at(-1) ?? "");
  if (!found) throw new Error(`No stand-in for the program ${call.program} ${call.args.join(" ")}`);
  return found(call);
}
function shaped(value: string, options: Options) {
  const { encoding } = options;
  return encoding && encoding !== "buffer" ? value : Buffer.from(value);
}
function failed({ program, args }: Call, { status, signal, stdout = "", stderr = "" }: Answer) {
  const message = `Command failed: ${[program, ...args].join(" ")}\n${stderr}`;
  return Object.assign(new Error(message), { status, code: status ?? null, signal: signal ?? null, stdout, stderr });
}
const bad = (answer: Answer) => (answer.status ?? 0) !== 0 || answer.signal !== undefined;

function spawnSync(program: string, ...rest: unknown[]) {
  const options = chosen(rest);
  const answer = answerTo(callOf(program, listed(rest), options));
  if (answer instanceof Promise) throw new Error(`The stand-in for ${program} must answer at once here`);
  const stdout = shaped(answer.stdout ?? "", options);
  const stderr = shaped(answer.stderr ?? "", options);
  const status = answer.signal ? null : (answer.status ?? 0);
  return { pid: ++pid, status, signal: answer.signal ?? null, stdout, stderr, output: [null, stdout, stderr] };
}
function execFileSync(program: string, ...rest: unknown[]) {
  const options = chosen(rest);
  const call = callOf(program, listed(rest), options);
  const answer = answerTo(call);
  if (answer instanceof Promise) throw new Error(`The stand-in for ${program} must answer at once here`);
  if (bad(answer)) throw failed(call, answer);
  return shaped(answer.stdout ?? "", options);
}
function spawn(program: string, ...rest: unknown[]) {
  const options = chosen(rest);
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(new EventEmitter(), {
    pid: ++pid,
    stdin,
    stdout,
    stderr,
    exitCode: null as number | null,
    signalCode: null as NodeJS.Signals | null,
    killed: false,
    unref() {},
    ref() {},
    kill(signal: NodeJS.Signals = "SIGTERM") {
      if (child.exitCode !== null || child.signalCode !== null) return false;
      child.killed = true;
      end({ signal });
      return true;
    },
  });
  function end(answer: Answer) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.exitCode = answer.signal ? null : (answer.status ?? 0);
    child.signalCode = answer.signal ?? null;
    stdout.end(answer.stdout ?? "");
    stderr.end(answer.stderr ?? "");
    child.emit("exit", child.exitCode, child.signalCode);
    setImmediate(() => child.emit("close", child.exitCode, child.signalCode));
  }
  let input = "";
  stdin.on("data", (part: Buffer) => (input += part.toString()));
  queueMicrotask(async () => {
    child.emit("spawn");
    try {
      const call = callOf(program, listed(rest), options);
      end(
        await answerTo({
          ...call,
          get input() {
            return input || call.input;
          },
        }),
      );
    } catch (error) {
      child.emit("error", error);
    }
  });
  return child;
}
function execFile(program: string, ...rest: unknown[]) {
  const options = { encoding: "utf8", ...chosen(rest) };
  const done = rest.find(isDone);
  const call = callOf(program, listed(rest), options);
  const child = spawn(program, ...rest.filter((value) => !isDone(value)));
  const parts: Record<"stdout" | "stderr", string> = { stdout: "", stderr: "" };
  child.stdout.on("data", (part: Buffer) => (parts.stdout += part.toString()));
  child.stderr.on("data", (part: Buffer) => (parts.stderr += part.toString()));
  child.on("error", (error: Error) => done?.(error, "", ""));
  child.on("close", (status: number | null, signal: NodeJS.Signals | null) => {
    const answer = { ...parts, ...(status !== null && { status }), ...(signal && { signal }) };
    done?.(bad(answer) ? failed(call, answer) : null, shaped(parts.stdout, options), shaped(parts.stderr, options));
  });
  return child;
}
Object.defineProperty(execFile, promisify.custom, {
  value: (program: string, ...rest: unknown[]) =>
    new Promise((resolve, reject) => {
      execFile(program, ...rest, (error: Error | null, stdout: string | Buffer, stderr: string | Buffer) =>
        error ? reject(error) : resolve({ stdout, stderr }),
      );
    }),
});

/** From here on no test starts a program: each call goes to its stand-in, and a program without one is an error. */
export function standInFor(answers: Readonly<Record<string, Program>>) {
  for (const [name, program] of Object.entries(answers)) programs.set(name, program);
}
const fake = { spawn, spawnSync, execFile, execFileSync };
mock.module("node:child_process", () => ({ ...fake, default: fake }));
