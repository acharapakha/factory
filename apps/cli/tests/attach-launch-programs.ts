import { expect, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { chmodSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { standInFor } from "@acharapakha/factory-testkit-processes";

export function tmuxPrograms(onOutput: (output: string) => void) {
  const exitServer = Promise.withResolvers<void>();
  const exitClient = Promise.withResolvers<{ status?: number }>();
  const server = createServer((socket) => socket.end());
  let feed: Socket | undefined;
  let serverPid: number | undefined;
  let clientPid: number | undefined;
  let socketPath: string | undefined;
  let started: (EventEmitter & { pid: number }) | undefined;
  let attached = false;
  let keys: string[] | undefined;
  const rendererPid = 2_000_000_000;
  const signalProcess = spyOn(process, "kill").mockImplementation((pid, signal) => {
    expect(pid).toBe(rendererPid);
    expect(signal).toBe(0);
    throw Object.assign(new Error("Renderer exited"), { code: "ESRCH" });
  });
  const emit = EventEmitter.prototype.emit;
  const observe = spyOn(EventEmitter.prototype, "emit").mockImplementation(function (
    this: EventEmitter,
    event: string | symbol,
    ...args: unknown[]
  ) {
    if (event === "spawn" && "pid" in this && typeof this.pid === "number") {
      started = Object.assign(this, { pid: this.pid });
    }
    return emit.call(this, event, ...args);
  });

  function stop() {
    feed?.destroy();
    server.close();
    exitServer.resolve();
    exitClient.resolve({ status: 1 });
  }
  standInFor({
    tmux({ args }) {
      if (args[0] === "-D") {
        socketPath = args[4];
        if (!socketPath || !started) expect.unreachable();
        serverPid = started.pid;
        server.listen(socketPath);
        chmodSync(socketPath, 0o600);
        return exitServer.promise.then(() => ({}));
      }
      if (!socketPath) expect.unreachable();
      expect(args.slice(0, 3)).toEqual(["-N", "-S", socketPath]);
      switch (args[3]) {
        case "new-session": {
          const prefix = args.indexOf("prefix");
          expect(args.slice(prefix - 2, prefix + 2)).toEqual(["set-option", "-g", "prefix", "C-b"]);
          const bind = args.indexOf("bind-key");
          keys = args.slice(bind + 1, bind + 5);
          expect(args).toContain(process.execPath);
          expect(args.some((arg) => arg.endsWith("/renderer.ts"))).toBe(true);
          feed = connect(join(dirname(socketPath), "feed"));
          feed.on("error", stop);
          feed.once("close", stop);
          feed.on("data", (chunk: Buffer) => onOutput(chunk.toString()));
          feed.write("ready");
          return { stdout: `${serverPid} ${rendererPid}\n` };
        }
        case "attach-session":
          expect(args.slice(4)).toEqual(["-r", "-t", "view"]);
          if (!started) expect.unreachable();
          clientPid = started.pid;
          attached = true;
          started.once("close", () => {
            attached = false;
          });
          return exitClient.promise;
        case "list-clients":
          return { stdout: attached ? `${clientPid}\n` : "" };
        case "list-panes":
          return server.listening ? { stdout: `${serverPid}\n` } : { status: 1 };
        default:
          throw new Error(`Unexpected tmux command: ${args.join(" ")}`);
      }
    },
  });
  return {
    stop,
    server,
    hasClient: () => attached,
    detach(bytes: string) {
      expect(bytes).toBe("\x02d");
      expect(keys).toEqual(["-T", "prefix", "d", "detach-client"]);
      expect(attached).toBe(true);
      exitClient.resolve({});
    },
    dispose() {
      stop();
      observe.mockRestore();
      signalProcess.mockRestore();
    },
  };
}
