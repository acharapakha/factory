// Whose login the installed program uses. Only the program is asked: no login file is read.

import { tmpdir } from "node:os";
import { faultsOf, isFields, isLeftBehind, runBounded } from "@acharapakha/factory-platform/host-program";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { sessionEnvironment } from "./settings.ts";

const ANSWER_BYTES = 64 * 1024;
const TIMEOUT_MS = 10_000;
/** Words joined by single dots, an `@`, and a host name of at least two parts, with the lengths that mail and DNS allow. */
const ADDRESS =
  /^(?=.{1,254}$)(?=[^@]{1,64}@)[\w!#$%&'*+/=?^`{|}~-]+(\.[\w!#$%&'*+/=?^`{|}~-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
/** A kind is a short name. Other text could hold account details. */
const KIND = /^[A-Za-z0-9._-]{1,64}$/;

const faults = faultsOf(RuntimeFault);

export type ClaudeAccount =
  | {
      readonly state: "signed_in";
      readonly address: string;
      readonly loginKind?: string;
      readonly subscriptionKind?: string;
    }
  | { readonly state: "signed_out" }
  | {
      readonly state: "unreadable";
      readonly reason: "launch_failed" | "timeout" | "output_limit" | "answer_invalid";
    };

const unreadable = (reason: Extract<ClaudeAccount, { state: "unreadable" }>["reason"]) =>
  ({ state: "unreadable", reason }) as const;

const kindOf = (value: unknown) => (typeof value === "string" && KIND.test(value) ? value : undefined);

function accountOf(text: string): ClaudeAccount {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    // The parser's error quotes the text, so it goes no further.
    return unreadable("answer_invalid");
  }
  if (!isFields(answer)) return unreadable("answer_invalid");
  if (answer.loggedIn === false) return { state: "signed_out" };
  const { email } = answer;
  if (answer.loggedIn !== true || typeof email !== "string" || !ADDRESS.test(email))
    return unreadable("answer_invalid");
  const loginKind = kindOf(answer.authMethod);
  const subscriptionKind = kindOf(answer.subscriptionType);
  return {
    state: "signed_in",
    address: email,
    ...(loginKind !== undefined && { loginKind }),
    ...(subscriptionKind !== undefined && { subscriptionKind }),
  };
}

/** Asks the program at `path` once. It throws only when a process stayed behind, which the owner has to know. */
export const readClaudeAccount = (path: string, timeoutMs = TIMEOUT_MS): Promise<ClaudeAccount> =>
  faults.outward(async () => {
    const env = sessionEnvironment(process.env, tmpdir());
    const command = { path, args: ["auth", "status"], env, cwd: "/", input: "" };
    try {
      const said = await runBounded(command, timeoutMs, ANSWER_BYTES);
      if (said.stopped !== undefined) return unreadable(said.stopped === "output_limit" ? "output_limit" : "timeout");
      // A missing interpreter ends like this. On macOS its code is the 1 of any other failure.
      if (said.stdout === "" && said.code !== 0) return unreadable("launch_failed");
      // A signed-out program may end with a code other than 0, so the answer decides.
      return accountOf(said.stdout);
    } catch (error) {
      if (isLeftBehind(error)) throw error;
      return unreadable("launch_failed");
    }
  });
