import { spawn } from "node:child_process";
import { join } from "node:path";

// A release sets this to <name>@sha256:<digest>. Until then we build from this checkout.
const PUBLISHED_IMAGE = "";
const LOCAL = "sandbox-base:local";
const NO_DIGEST =
  "Docker gives images built here no digest. Turn on its containerd image store and run: images/build.sh sandbox-base";

type Result = { ok: boolean; stdout: string; output: string };
type Run = (file: string, args: string[], timeout: number) => Promise<Result>;
type Image = { image: string; problem?: never } | { image?: never; problem: string };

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
  if (!published && before.ok) return { problem: NO_DIGEST };
  if (mode === "look")
    return {
      problem: published
        ? `There is no image ${published}. The next start will pull it.`
        : "There is no image sandbox-base:local. Run: images/build.sh sandbox-base",
    };

  console.log(`${published ? "Pulling" : "Building"} ${wanted}. This can take a few minutes.`);
  const timeout = 30 * 60_000;
  const result = published
    ? await run("docker", ["pull", published], timeout)
    : await run("images/build.sh", ["sandbox-base"], timeout);
  if (!result.ok) return failure(`Could not ${published ? "pull" : "build"} ${wanted}.`, result.output);

  const after = await inspect();
  if (!after.ok) return failure(`Could not inspect ${wanted}.`, after.output);
  const image = digest(after);
  if (image) return { image };
  return published
    ? failure(`Docker did not report the expected digest ${published}.`, after.output)
    : { problem: NO_DIGEST };
}

/** Keep the build script and its Docker child in one group so an interrupted start stops both. */
export function imageProgram(env: NodeJS.ProcessEnv): Run {
  return (file, args, timeout) =>
    new Promise((resolve, reject) => {
      const child = spawn(file, args, {
        cwd: join(import.meta.dirname, "../.."),
        env,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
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
          if (child.pid) process.kill(-child.pid, signal);
        } catch {
          // The group already ended.
        }
      };
      let force: NodeJS.Timeout | undefined;
      const interrupt = () => {
        if (force) return;
        reason = "Interrupted.";
        signalGroup("SIGINT");
        force = setTimeout(() => signalGroup("SIGKILL"), 2_000);
      };
      const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
      for (const signal of signals) process.on(signal, interrupt);
      const timer = setTimeout(() => {
        reason = `Timed out after ${timeout / 1000} seconds.`;
        signalGroup("SIGKILL");
      }, timeout);
      child.once("close", (code, signal) => {
        clearTimeout(timer);
        clearTimeout(force);
        for (const signal of signals) process.off(signal, interrupt);
        if (reason) return reject(new Error(tail(`${output}\n${reason}`)));
        const ok = code === 0;
        if (!ok && !output.trim()) output = signal || `Exit code ${code}.`;
        resolve({ ok, stdout, output });
      });
    });
}
