// Minimal Docker Engine API client over a local Unix socket: node:http only.
import { type IncomingMessage, request } from "node:http";
import type { Socket } from "node:net";

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json | undefined };
export interface Reply {
  readonly status: number;
  readonly headers: IncomingMessage["headers"];
  readonly body: Json;
}

export interface Frame {
  readonly type: number;
  readonly length: number;
}
export interface ExecOutcome {
  readonly startStatus: number;
  readonly contentType: string | undefined;
  readonly frames: readonly Frame[];
  readonly chunks: number;
  readonly headerSplit: boolean;
  readonly leftover: number;
  /** Bytes that are not a complete frame, as text: an error body, for instance. */
  readonly unframed: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly ms: number;
}

export class Engine {
  readonly socketPath: string;
  constructor(socketPath: string) {
    this.socketPath = socketPath;
  }

  call(method: string, path: string, body?: Json, abortAfterMs?: number): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = request(
        {
          socketPath: this.socketPath,
          method,
          path,
          agent: false,
          headers: payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
        },
        (res) => {
          const parts: Buffer[] = [];
          res.on("data", (part: Buffer) => parts.push(part));
          res.on("error", reject);
          res.on("end", () => {
            const text = Buffer.concat(parts).toString("utf8");
            let parsed: Json = text;
            try {
              parsed = text === "" ? null : (JSON.parse(text) as Json);
            } catch {}
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body: parsed });
          });
        },
      );
      req.on("error", reject);
      if (abortAfterMs !== undefined) setTimeout(() => req.destroy(new Error("client abort")), abortAfterMs);
      req.end(payload);
    });
  }

  /** POST /exec/{id}/start. `upgrade` asks for the hijacked duplex stream (101), otherwise a plain 200 body. */
  execStart(
    id: string,
    opts: { readonly upgrade: boolean; readonly stdin?: Buffer; readonly timeoutMs?: number; readonly closeAfterMs?: number },
  ): Promise<ExecOutcome> {
    return new Promise((resolve, reject) => {
      const began = performance.now();
      const payload = JSON.stringify({ Detach: false, Tty: false });
      const frames: Frame[] = [];
      const out: Record<number, Buffer[]> = {};
      let pending = Buffer.alloc(0);
      let chunks = 0;
      let headerSplit = false;
      let status = 0;
      let contentType: string | undefined;
      let settled = false;
      const feed = (chunk: Buffer): void => {
        chunks += 1;
        pending = Buffer.concat([pending, chunk]);
        for (;;) {
          if (pending.length < 8) {
            if (pending.length > 0) headerSplit = true;
            return;
          }
          const length = pending.readUInt32BE(4);
          if (pending.length < 8 + length) return;
          const type = pending.readUInt8(0);
          frames.push({ type, length });
          (out[type] ??= []).push(pending.subarray(8, 8 + length));
          pending = pending.subarray(8 + length);
        }
      };
      const text = (type: number): string => Buffer.concat(out[type] ?? []).toString("utf8");
      const finish = (timedOut: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          startStatus: status,
          contentType,
          frames,
          chunks,
          headerSplit,
          leftover: pending.length,
          unframed: pending.toString("utf8"),
          stdout: text(1),
          stderr: text(2),
          timedOut,
          ms: Math.round(performance.now() - began),
        });
      };
      const consume = (stream: IncomingMessage | Socket): void => {
        stream.on("data", feed);
        stream.on("end", () => finish(false));
        stream.on("close", () => finish(false));
        stream.on("error", () => finish(false));
        if (opts.closeAfterMs !== undefined) setTimeout(() => req.destroy(), opts.closeAfterMs);
        if (opts.closeAfterMs !== undefined) setTimeout(() => stream.destroy(), opts.closeAfterMs);
      };
      const req = request({
        socketPath: this.socketPath,
        method: "POST",
        path: `/exec/${id}/start`,
        agent: false,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          ...(opts.upgrade ? { Connection: "Upgrade", Upgrade: "tcp" } : {}),
        },
      });
      const timer = setTimeout(() => {
        finish(true);
        req.destroy();
      }, opts.timeoutMs ?? 15_000);
      req.on("response", (res) => {
        status = res.statusCode ?? 0;
        contentType = res.headers["content-type"];
        consume(res);
      });
      req.on("upgrade", (res, socket, head) => {
        status = res.statusCode ?? 0;
        contentType = res.headers["content-type"];
        consume(socket as Socket);
        if (head.length > 0) feed(head);
        if (opts.stdin !== undefined) (socket as Socket).end(opts.stdin);
      });
      req.on("error", (error) => (status === 0 ? reject(error) : finish(false)));
      req.end(payload);
    });
  }
}
