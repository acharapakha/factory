import type { Instant } from "@acharapakha/factory-contracts/kernel";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

function instant(n: number): n is Instant {
  return Number.isSafeInteger(n) && n > 0;
}
export const clock = declare<[], Instant>(
  "callback",
  "select floor(extract(epoch from clock_timestamp()) * 1000)::bigint as ms",
  ({ ms }) => {
    const n = counter(ms);
    if (!instant(n)) throw new Error("Invalid database time");
    return n;
  },
);

export const lockOwner = declare<[string], unknown>(
  "callback",
  "select public.lock_step_up(decode($1,'hex')) as owner",
  (row) => row.owner,
);
export const saveOwner = declare<[string, number, string], boolean>(
  "callback",
  "select public.save_step_up(decode($1,'hex'),$2,$3) as saved",
  (row) => row.saved === true,
);
