import { describe, expect, it } from "bun:test";
import { type AttachSessionState, attachSessionTransition } from "../src/index.ts";
import { accept } from "./fixtures.ts";

const detached: AttachSessionState = { tag: "detached" };
const readOnly: AttachSessionState = { tag: "read_only" };
const interactive: AttachSessionState = { tag: "interactive" };

describe("attach session", () => {
  // Why: a view starts read-only, and only an authorized upgrade lets the owner supply an instruction.
  it("attach opens read-only and refuses owner input without an authorized upgrade", () => {
    expect(accept(attachSessionTransition, detached, { type: "attach" }).state).toStrictEqual(readOnly);
    for (const event of [
      { type: "request_interactive", interactiveTierAuthorized: false },
      { type: "owner_instruction" },
    ] as const) {
      expect(attachSessionTransition(readOnly, event)).toStrictEqual({
        ok: false,
        error: { rejected: "invalid_transition", state: readOnly, event },
      });
    }
    const upgraded = accept(attachSessionTransition, readOnly, {
      type: "request_interactive",
      interactiveTierAuthorized: true,
    });
    expect(upgraded.state).toStrictEqual(interactive);
    expect(accept(attachSessionTransition, upgraded.state, { type: "owner_instruction" }).state).toStrictEqual(
      interactive,
    );
  });

  // Why: disconnect, preemption and run end close access, and a duplicate end must never close it again.
  it("both attach modes close on access loss, and run end is idempotent", () => {
    for (const [state, event] of [
      [readOnly, { type: "disconnect" }],
      [readOnly, { type: "interrupted", reason: "revoked" }],
      [interactive, { type: "disconnect" }],
      [interactive, { type: "detach" }],
      [interactive, { type: "interrupted", reason: "wait" }],
      [interactive, { type: "run_ended" }],
      [readOnly, { type: "run_ended" }],
    ] as const) {
      const closed = accept(attachSessionTransition, state, event);
      expect(closed.state).toStrictEqual(detached);
      expect(accept(attachSessionTransition, closed.state, { type: "run_ended" })).toStrictEqual({
        state: detached,
        effects: [],
      });
      expect(attachSessionTransition(closed.state, { type: "owner_instruction" }).ok).toBe(false);
    }
    expect(attachSessionTransition(readOnly, { type: "interrupted", reason: "wait" }).ok).toBe(false);
  });
});
