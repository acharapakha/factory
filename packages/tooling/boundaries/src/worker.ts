import type { EventEmitter } from "node:events";

/** One outstanding assignment per worker. Even a successful exit owes us a reply. */
export function request<T>(
  worker: EventEmitter & { postMessage(message: unknown): void },
  message: unknown,
  label: string,
  ms: number,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => fail(new Error(`${label} timed out after ${ms}ms`)), ms);
    function cleanup(): void {
      clearTimeout(timer);
      worker.off("error", fail);
      worker.off("exit", exit);
      worker.off("message", receive);
    }
    function fail(error: unknown): void {
      cleanup();
      reject(error);
    }
    function exit(code: number): void {
      fail(new Error(`${label} exited with code ${code} before replying`));
    }
    function receive(reply: T): void {
      cleanup();
      resolve(reply);
    }
    worker.once("error", fail);
    worker.once("exit", exit);
    worker.once("message", receive);
    try {
      worker.postMessage(message);
    } catch (error) {
      fail(error);
    }
  });
}
