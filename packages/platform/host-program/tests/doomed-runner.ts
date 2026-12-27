// A runner that reports its own children even if it dies before launch returns.
import { type ChildProcess, spawn } from "node:child_process";
import { subscribe } from "node:diagnostics_channel";
import { writeSync } from "node:fs";
import { launch, openTurn } from "@acharapakha/factory-platform/host-program";

const mode = process.argv[2];
const tell = (line: string) => writeSync(1, `${line}\n`);
subscribe("tracing:child_process.spawn:start", (message) => {
  const { process: child } = message as { process: ChildProcess };
  child.once("spawn", () => tell(`child ${child.pid}`));
});

const wait = `
trap '' INT TERM
sleep 60 &
echo "$$ $!"
${mode === "interrupt" ? "while :; do /usr/bin/true; done" : "wait"}
`;
const script = { signal: "kill -TERM $$", zero: "exit 0", seven: "exit 7" }[mode ?? ""] ?? wait;
const command = { path: "/bin/sh", args: ["-c", script], env: { PATH: "/usr/bin:/bin" }, cwd: "/", input: "" };

tell("starting");
if (mode === "turn") {
  const handle = openTurn({
    prepare: async () => ({ command, program: null }),
    format: () => "",
    async *read({ running }) {
      for await (const chunk of running.output) yield Buffer.from(chunk).toString().trim();
      return { type: "turn.completed", stopReason: "end" };
    },
  });
  const input = { sequence: 1, batch: "", objective: { text: "work" }, messages: [], possiblySeen: false };
  for await (const event of handle.turn(input))
    tell(typeof event === "string" ? `running ${event}` : JSON.stringify(event));
  await handle.close();
} else {
  const running = await launch(command);
  for await (const chunk of running.output) {
    tell(`running ${Buffer.from(chunk).toString().trim()}`);
    if (mode === "exit") process.exit(0);
    if (mode === "interrupt") {
      void running.stop();
      process.kill(process.pid, "SIGKILL");
    }
    if (mode === "other") {
      const other = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
      other.once("spawn", () => tell("another"));
    }
  }
  tell(`ended ${await running.ended}`);
}
