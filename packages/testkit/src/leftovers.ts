// Importing this ends whatever this test process starts together with it, however the process ends.
import { type ChildProcess, spawn } from "node:child_process";
import { subscribe } from "node:diagnostics_channel";

/**
 * Outlives the test process and reads "+ <pid>" and "- <pid>" from it. Its input closes when that process is gone, even
 * after SIGKILL. What is left then gets a chance to stop in order, with its process group if it leads one.
 */
const GUARD = `
trap '' TERM INT HUP
left=' '
while read -r what pid; do
  case $what in
    +) left="$left$pid " ;;
    -) case $left in *" $pid "*) left="\${left%% $pid *} \${left#* $pid }" ;; esac ;;
  esac
done
send() { kill "-$1" -- "-$2" || kill "-$1" "$2"; }
for pid in $left; do send TERM "$pid"; done
for turn in 1 2 3 4 5 6 7 8 9 10; do
  alive=' '
  for pid in $left; do kill -0 "$pid" && alive="$alive$pid "; done
  [ "$alive" = ' ' ] && exit
  sleep 0.5
done
for pid in $alive; do send KILL "$pid"; done
`;

let guard: ChildProcess | undefined;
function tell(line: string) {
  if (!guard) {
    guard = spawn("/bin/sh", ["-c", GUARD], { detached: true, stdio: ["pipe", "ignore", "ignore"] });
    guard.unref();
    if (guard.stdin && "unref" in guard.stdin && typeof guard.stdin.unref === "function") guard.stdin.unref();
    // Without a guard the tests still run. They only lose this protection.
    guard.on("error", () => {});
    guard.stdin?.on("error", () => {});
  }
  guard.stdin?.write(`${line}\n`);
}

let starting = false;
subscribe("child_process", (message) => {
  if (starting || typeof message !== "object" || message === null || !("process" in message)) return;
  const child = message.process as ChildProcess;
  child.once("spawn", () => {
    starting = true;
    tell(`+ ${child.pid}`);
    starting = false;
    child.once("exit", () => tell(`- ${child.pid}`));
  });
});

// `node --test` runs each file in a process of its own, which would wait on if only the runner is killed.
if (process.env.NODE_TEST_CONTEXT) {
  const runner = process.ppid;
  setInterval(() => {
    if (process.ppid !== runner) process.kill(process.pid, "SIGKILL");
  }, 500).unref();
}

/**
 * A statement for a stand-in program that something else starts for the test, such as the launcher. The guard can't see
 * it, and whoever started it may be killed first.
 */
export const endsWithTest = `setInterval(() => { try { process.kill(${process.pid}, 0); } catch { process.kill(process.pid, "SIGKILL"); } }, 500).unref();`;
