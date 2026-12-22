// Python's standard library supplies openpty. Node opens the slave and the test drives the master.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { open } from "node:fs/promises";
import type { ConformanceTerminal } from "@acharapakha/factory-ports/attach-view/conformance";
import xterm from "@xterm/headless";

const bridge = `
import os, pty, select, termios, fcntl, struct
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 30, 260, 0, 0))
print(os.ttyname(slave), flush=True)
while True:
    for fd in select.select([master, 0], [], [])[0]:
        data = os.read(fd, 4096)
        if not data:
            exit()
        os.write(master if fd == 0 else 1, data)
`;

export async function terminal(): Promise<ConformanceTerminal> {
  const child = spawn("python3", ["-I", "-c", bridge], { stdio: ["pipe", "pipe", "inherit"] });
  const exited = once(child, "exit");
  try {
    const [path] = await Promise.race([once(child.stdout, "data"), exited]);
    assertPath(path);
    const slave = await open(path.toString().trim(), "r+");
    const display = new xterm.Terminal({ cols: 260, rows: 30, allowProposedApi: true });
    child.stdout.on("data", (bytes: Buffer) => display.write(bytes));
    return {
      terminal: { fd: slave.fd, term: "xterm-256color" },
      screen: async () => {
        await new Promise<void>((resolve) => display.write("", resolve));
        const active = display.buffer.active;
        return Array.from({ length: display.rows }, (_, i) =>
          active.getLine(active.viewportY + i)?.translateToString(true),
        ).join("\n");
      },
      type: async (bytes) => {
        child.stdin.write(bytes);
      },
      dispose: async () => {
        child.stdin.end();
        await exited;
        await slave.close();
        display.dispose();
      },
    };
  } catch (error) {
    child.kill();
    throw error;
  }
}

function assertPath(path: unknown): asserts path is Buffer {
  if (!Buffer.isBuffer(path) || !/^\/dev\/(tty\w+|pts\/\d+)\n$/.test(path.toString()))
    throw new Error("expected a PTY");
}
