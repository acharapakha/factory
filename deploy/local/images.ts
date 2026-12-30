import { spawn } from "node:child_process";
import type { EventEmitter } from "node:events";
import { join } from "node:path";
import { hasReleaseManifest } from "./build.ts";

// A release sets this to <name>@sha256:<digest>. Until then we build from this checkout.
const PUBLISHED_IMAGE = "";
const LOCAL = "sandbox-base:local";
const prepareLocal = hasReleaseManifest() ? "factory up" : "images/build.sh sandbox-base";
const NO_DIGEST = `Docker gives images built here no digest. Turn on its containerd image store and run: ${prepareLocal}`;

type Result = { ok: boolean; stdout: string; output: string; timedOut?: true };
type Run = (file: string, args: string[], timeout: number) => Promise<Result>;
type Image = { image: string; fetched?: true; problem?: never } | { image?: never; problem: string };

const tail = (text: string) => text.trimEnd().split(/\r?\n/).slice(-20).join("\n");
function failure(message: string, output: string): Image {
  const reason = tail(output);
  return { problem: reason ? `${message}\n${reason}` : message };
}

/** A look reports what is missing without changing the image store. */
export async function sandboxImage(
  override: string | undefined,
  run: Run,
  mode: "look" | "get",
  published: string = PUBLISHED_IMAGE,
  report: (line: string) => void = console.log,
): Promise<Image> {
  if (override !== undefined)
    return override ? { image: override } : { problem: "FACTORY_SANDBOX_IMAGE is empty. Set it or unset it." };
  const wanted = published || LOCAL;
  const inspect = () =>
    run("docker", ["image", "inspect", wanted, "--format", "{{range .RepoDigests}}{{println .}}{{end}}"], 30_000);
  const digest = (result: Result) =>
    result.ok &&
    result.stdout.split(/\r?\n/).find((line) => (published ? line === published : line.startsWith("sandbox-base@")));

  const before = await inspect();
  const present = digest(before);
  if (present) return { image: present };
  // Docker didn't say that the image is missing. A new build could replace one that is there.
  if (before.timedOut) return failure(`Could not inspect ${wanted}.`, before.output);
  if (!published && before.ok) return { problem: NO_DIGEST };
  if (mode === "look")
    return {
      problem: published
        ? `There is no image ${published}. Run: docker pull ${published}`
        : `There is no image sandbox-base:local. Run: ${prepareLocal}`,
    };

  report(`${published ? "Pulling" : "Building"} ${wanted}. This can take a few minutes.`);
  const timeout = 30 * 60_000;
  const result = published
    ? await run("docker", ["pull", published], timeout)
    : await run("images/build.sh", ["sandbox-base"], timeout);
  if (!result.ok) return failure(`Could not ${published ? "pull" : "build"} ${wanted}.`, result.output);

  const after = await inspect();
  if (!after.ok) return failure(`Could not inspect ${wanted}.`, after.output);
  const image = digest(after);
  if (image) return { image, fetched: true };
  return published
    ? failure(`Docker did not report the expected digest ${published}.`, after.output)
    : { problem: NO_DIGEST };
}

/**
 * Keep the build script and its Docker child in one group so an interrupted start stops both. Only an interrupt rejects:
 * a program that can't start or takes too long has failed like any other.
 */
type Handle = EventEmitter<{ error: [Error]; close: [number | null, NodeJS.Signals | null] }> & {
  readonly pid?: number | undefined;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
};

interface ImageSystem {
  start: (file: string, args: string[], env: NodeJS.ProcessEnv) => Handle;
  kill: (pid: number, signal: NodeJS.Signals) => void;
}

const host: ImageSystem = {
  start: (file, args, env) =>
    spawn(file, args, {
      cwd: join(import.meta.dirname, "../.."),
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    }),
  kill: (pid, signal) => {
    process.kill(pid, signal);
  },
};

export function imageProgram(env: NodeJS.ProcessEnv, system = host): Run {
  return (file, args, timeout) =>
    new Promise((resolve, reject) => {
      const child = system.start(file, args, env);
      let stdout = "";
      let output = "";
      let reason = "";
      const append = (text: string) => {
        output = (output + text).slice(-64 * 1024);
      };
      child.stdout.setEncoding("utf8").on("data", (text: string) => {
        if (args[0] === "image") stdout += text;
        append(text);
      });
      child.stderr.setEncoding("utf8").on("data", append);
      child.once("error", (error) => {
        reason = error.message;
      });
      const signalGroup = (signal: NodeJS.Signals) => {
        try {
          if (child.pid) system.kill(-child.pid, signal);
        } catch {
          // The group already ended.
        }
      };
      let force: NodeJS.Timeout | undefined;
      let interrupted = false;
      const interrupt = () => {
        if (interrupted) return;
        interrupted = true;
        signalGroup("SIGINT");
        force = setTimeout(() => signalGroup("SIGKILL"), 2_000);
      };
      const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
      for (const signal of signals) process.on(signal, interrupt);
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        reason = `Timed out after ${timeout / 1000} seconds.`;
        signalGroup("SIGKILL");
      }, timeout);
      child.once("close", (code, signal) => {
        clearTimeout(timer);
        clearTimeout(force);
        for (const signal of signals) process.off(signal, interrupt);
        if (interrupted) return reject(new Error(tail(`${output}\nInterrupted.`)));
        const ok = code === 0 && !reason;
        if (reason) append(output ? `\n${reason}` : reason);
        else if (!ok && !output.trim()) output = signal || `Exit code ${code}.`;
        resolve({ ok, stdout, output, ...(timedOut && { timedOut }) });
      });
    });
}
