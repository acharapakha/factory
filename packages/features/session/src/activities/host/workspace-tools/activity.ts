import type { Sandbox } from "./container.ts";

// The first line is the keeper's baseline. Later totals include the command and its waited children.
// Docker exec has a parent outside this PID namespace, so the keeper never reaps the monitor.
const monitor = String.raw`
const fs = require("node:fs");
function sample(start) {
  try {
    let ticks = 0, writes = 0;
    const pids = start ? ["1"] : fs.readdirSync("/proc").filter(p => /^\d+$/.test(p) && +p !== process.pid);
    if (!start && pids.length < 2) throw Error("command absent");
    for (const pid of pids) {
      const stat = fs.readFileSync("/proc/" + pid + "/stat", "utf8");
      // The name can contain spaces, newlines and parentheses. Fields 16 and 17 include reaped children.
      const fields = stat.slice(stat.lastIndexOf(") ") + 2).split(" ");
      if (pid !== "1") ticks += +fields[11] + +fields[12];
      ticks += +fields[13] + +fields[14];
      const io = fs.readFileSync("/proc/" + pid + "/io", "utf8");
      writes += +/^wchar: (\d+)$/m.exec(io)[1] + +/^write_bytes: (\d+)$/m.exec(io)[1];
    }
    process.stdout.write(ticks + " " + writes + "\n");
  } catch {
    // A process can disappear while we read it.
    process.stdout.write("?\n");
  }
}
sample(true);
setInterval(() => sample(false), 30000);
`;

// Allow five seconds for scheduling and delivery. A timer can itself run late, so check the gap too.
const maxGapMs = 35_000;

export function watchActivity(
  { runtime, containerId, scope }: Sandbox,
  output: { readonly size: number; idleMs: number | undefined },
  stop: () => void,
) {
  let previous: { ticks: number; writes: number; at: number } | undefined;
  let quietSince = 0;
  let bytes = 0;
  let closed = false;
  function missed() {
    previous = undefined;
    output.idleMs = undefined;
  }
  let timer = setTimeout(missed, maxGapMs);

  function reading(sample: { ticks: number; writes: number } | undefined) {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(missed, maxGapMs);
    const at = performance.now();
    if (!sample) return missed();
    const { ticks, writes } = sample;
    if (!Number.isSafeInteger(ticks) || !Number.isSafeInteger(writes) || ticks < 0 || writes < 0) return missed();

    if (!previous || at - previous.at >= maxGapMs || ticks < previous.ticks || writes < previous.writes) {
      output.idleMs = undefined;
      quietSince = at;
    } else if (output.size !== bytes || writes !== previous.writes || ticks - previous.ticks >= 30) {
      // Allow for occasional wakeups.
      output.idleMs = 0;
      quietSince = at;
    } else {
      output.idleMs = Math.floor(at - quietSince);
      if (output.idleMs >= 300_000) stop();
    }
    // Output may have arrived before the monitor sent its baseline.
    if (previous) bytes = output.size;
    previous = { ticks, writes, at };
  }

  async function lines(stream: AsyncIterable<Uint8Array>) {
    let line = "";
    for await (const chunk of stream) {
      for (const byte of chunk) {
        if (byte === 10) {
          const match = /^(\d{1,16}) (\d{1,16})$/.exec(line);
          reading(match ? { ticks: Number(match[1]), writes: Number(match[2]) } : undefined);
          line = "";
        } else if (line.length < 34) line += String.fromCharCode(byte);
      }
    }
    if (!closed) missed();
  }

  async function follow() {
    const started = await runtime.exec(containerId, scope, { argv: ["node", "-e", monitor], workdir: "/" });
    if (!started.ok) return false;
    const { stdout, stderr, wait } = started.value;
    async function diagnostics() {
      for await (const _ of stderr) if (!closed) missed();
    }
    const [end] = await Promise.all([wait(), lines(stdout), diagnostics()]);
    // The sweep normally kills the monitor. Only confirmation matters, not its exit code.
    return end.ok;
  }

  function closeWatch() {
    closed = true;
    clearTimeout(timer);
  }

  const usage = runtime.usage?.bind(runtime);
  if (!usage) return { ended: follow().catch(() => false), close: closeWatch };

  const ended = Promise.withResolvers<boolean>();
  let pending = false;
  const sample = async () => {
    if (closed || pending) return;
    pending = true;
    try {
      reading(await usage());
    } catch {
      reading(undefined);
    } finally {
      pending = false;
    }
  };
  void sample();
  const interval = setInterval(sample, 30_000);
  return {
    ended: ended.promise,
    close() {
      closeWatch();
      clearInterval(interval);
      ended.resolve(true);
    },
  };
}
