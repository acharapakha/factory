import type { Sandbox } from "./container.ts";

// Runs in the sandbox. The command owns every process except the keeper and this probe.
// The name in stat can contain spaces, newlines and parentheses. Fields 14–17 include waited children.
const probe = String.raw`
const fs = require("node:fs");
let ticks = 0, writes = 0;
const pids = fs.readdirSync("/proc").filter(p => /^\d+$/.test(p) && p !== "1" && +p !== process.pid);
if (!pids.length) process.exit(1);
for (const pid of pids) {
  const stat = fs.readFileSync("/proc/" + pid + "/stat", "utf8");
  const fields = stat.slice(stat.lastIndexOf(") ") + 2).split(" ");
  ticks += +fields[11] + +fields[12] + +fields[13] + +fields[14];
  const io = fs.readFileSync("/proc/" + pid + "/io", "utf8");
  writes += +/^wchar: (\d+)$/m.exec(io)[1] + +/^write_bytes: (\d+)$/m.exec(io)[1];
}
process.stdout.write(ticks + " " + writes);
`;

async function measure({ runtime, containerId, scope }: Sandbox) {
  const started = await runtime.exec(containerId, scope, { argv: ["node", "-e", probe], workdir: "/" });
  if (!started.ok) return;
  const { stdout, stderr, wait } = started.value;
  async function read(stream: AsyncIterable<Uint8Array>) {
    let text = "";
    for await (const chunk of stream) {
      if (text.length + chunk.length > 64) return;
      text += Buffer.from(chunk).toString();
    }
    return text;
  }
  const [text, error, end] = await Promise.all([read(stdout), read(stderr), wait()]);
  if (!end.ok || end.value.exitCode !== 0 || error !== "" || !text || !/^\d+ \d+$/.test(text)) return;
  const [ticks, writes] = text.split(" ").map(Number);
  if (ticks === undefined || writes === undefined || !Number.isSafeInteger(ticks) || !Number.isSafeInteger(writes))
    return;
  return { ticks, writes };
}

const intervalMs = 30_000;

export function watchActivity(
  box: Sandbox,
  output: { readonly size: number; idleMs: number | undefined },
  stop: () => void,
) {
  // The preceding sweep left no command processes. A failed reading loses that baseline.
  let previous: Awaited<ReturnType<typeof measure>> = { ticks: 0, writes: 0 };
  let bytes = 0;
  let reading = false;
  let ended = false;
  const timer = setInterval(async () => {
    if (reading) {
      previous = undefined;
      output.idleMs = undefined;
      return;
    }
    reading = true;
    const current = await measure(box).catch(() => undefined);
    reading = false;
    if (ended) return;
    if (output.size !== bytes) output.idleMs = 0;
    else if (!current || !previous || current.ticks < previous.ticks || current.writes < previous.writes) {
      output.idleMs = undefined;
    } else if (current.writes !== previous.writes || current.ticks - previous.ticks >= 30) {
      // Linux reports hundredths of a CPU second. Below 1% of one core allows for occasional wakeups.
      output.idleMs = 0;
    } else {
      output.idleMs = (output.idleMs ?? 0) + intervalMs;
      if (output.idleMs >= 300_000) stop();
    }
    bytes = output.size;
    previous = current;
  }, intervalMs);
  return () => {
    ended = true;
    clearInterval(timer);
  };
}
