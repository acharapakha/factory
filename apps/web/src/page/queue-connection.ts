import { useEffect, useRef, useState } from "react";
import type { TicketQueue } from "../queue-read.ts";
import { get } from "./connection.ts";

export interface QueueConnection {
  /** The last one that arrived. */
  readonly queue?: TicketQueue;
  /** From when on the tracker can be asked again, after a question that came too early. */
  readonly refreshFrom?: string | undefined;
  /** The board's own server, or the factory behind it, gave no answer to the last question. */
  readonly failed: boolean;
  /** Somebody pressed the button, and its answer is on its way. */
  readonly refreshing: boolean;
}

/** None of these questions reaches the tracker by itself: the factory keeps its answer for ten minutes. */
const EVERY_MS = 10_000;
const SOON_MS = 2_000;
const WITHIN_MS = 30_000;

/** Asks again a while after each answer, and not at all while nobody can see the page. */
export function useQueue(): readonly [QueueConnection, refresh: () => void] {
  const [connection, set] = useState<QueueConnection>({ failed: false, refreshing: false });
  const refresh = useRef(() => {});
  useEffect(() => {
    let running: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = async (now: boolean) => {
      clearTimeout(timer);
      running?.abort();
      const mine = new AbortController();
      running = mine;
      if (now) set((before) => ({ ...before, refreshing: true }));
      const signal = AbortSignal.any([mine.signal, AbortSignal.timeout(WITHIN_MS)]);
      const queue: TicketQueue | undefined = await get(now ? "/data/queue/now" : "/data/queue", signal)
        .then((response) => (response.ok ? response.json() : undefined))
        .catch(() => undefined);
      if (mine.signal.aborted) return;
      running = undefined;
      set((before) =>
        queue
          ? { queue, refreshFrom: now ? queue.refreshFrom : before.refreshFrom, failed: false, refreshing: false }
          : { ...before, failed: true, refreshing: false },
      );
      timer = setTimeout(look, queue?.asking ? SOON_MS : EVERY_MS);
    };
    const look = () => {
      if (!running && !document.hidden) void go(false);
    };
    refresh.current = () => void go(true);
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      running?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  return [connection, () => refresh.current()];
}
