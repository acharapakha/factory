// Importing this ends whatever this test process starts together with it, however the process ends.
import { type ChildProcess, spawn } from "node:child_process";
import { subscribe } from "node:diagnostics_channel";

/**
 * Outlives the test process and reads "+ <pid>" and "- <pid>" from it. Its input closes when that process is gone, even
 * after SIGKILL. What is left then stops in order, with its process group if it leads one. A process ID counts only with
 * its start time, because the system uses IDs again. The launcher gives its programs 20 seconds, so this waits for 30.
 */
const GUARD = `
trap '' TERM INT HUP
left=' '
while read -r what pid; do
  case $what in
    +) left="$left$pid "; eval "since_$pid=\\$(ps -o lstart= -p $pid)" ;;
    -) case $left in *" $pid "*) left="\${left%% $pid *} \${left#* $pid }" ;; esac ;;
  esac
done
targets=''
for pid in $left; do
  eval "since=\\$since_$pid"
  [ -n "$since" ] && [ "$(ps -o lstart= -p "$pid")" = "$since" ] || continue
  [ "$(ps -o pgid= -p "$pid" | tr -d ' ')" = "$pid" ] && pid="-$pid"
  kill -s TERM -- "$pid" && targets="$targets $pid"
done
turn=0
while [ "$turn" -lt 60 ]; do
  alive=''
  for target in $targets; do kill -s 0 -- "$target" && alive="$alive $target"; done
  targets=$alive
  [ -z "$targets" ] && exit
  sleep 0.5
  turn=$((turn + 1))
done
for target in $targets; do kill -s KILL -- "$target"; done
`;

let guard: ChildProcess | undefined;
function tell(line: string) {
  if (!guard) {
    // Only what the guard needs: the environment of a test can hold passwords.
    const env = { PATH: "/usr/bin:/bin" };
    guard = spawn("/bin/sh", ["-c", GUARD], { cwd: "/", env, detached: true, stdio: ["pipe", "ignore", "ignore"] });
    guard.unref();
    if (guard.stdin && "unref" in guard.stdin && typeof guard.stdin.unref === "function") guard.stdin.unref();
    // An error of the guard or of its input has no listener either, so the tests fail instead of losing it unnoticed.
    guard.once("exit", () => {
      throw new Error("The guard of what these tests start has ended");
    });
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
