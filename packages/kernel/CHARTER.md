---
kind: kernel
name: kernel
purpose: Shared value types and pure transition helpers with no dependencies.
owner: core
imports: []
external: []
---

# kernel (module)

Kernel provides branded identifiers, `Result`, the pure `Transition` type and its table-driven helper, and the `Clock` and `Random` interfaces. Domains supply their own tables, guards and builders.

## Boundary

- **Owns:** branded ID types (`ProjectId`, `ItemId`, `AssignmentId`, `RunId`, `AttemptId`, `TurnSeq`, `CommandId`), `Result`, `Transition`, the table-driven `machine` helper, `Instant`, `Clock`, `Random`.
- **Does not own:** any validation of wire data (`contracts`), any business state (domains), any implementation of `Clock` or `Random` (apps bind them).
- **May import:** nothing.

## Interface

- Entry `.` exposes the types below and the `ok(value)` and `err(error)` constructors for `Result`.
- `machine(step, guards, build, after?)` binds a generated transition table to its guards and builders. When no transition fires, it returns `InvalidTransition` with the original state and event. An optional `after` callback appends effects after the builder's effects.
- `Builders` requires a builder per transition ID and narrows its state, event and target from that ID. `Step` represents the builder's state and effects. `Each` and `EachType` construct tagged state and event unions.
- IDs are created only by `contracts` validators or by persistence; a branded ID is never built from an unchecked string.

```ts
type ProjectId = Branded<string, "ProjectId">; // likewise ItemId, AssignmentId, RunId, AttemptId, CommandId
type TurnSeq = Branded<number, "TurnSeq">;
type Instant = Branded<number, "Instant">; // whole milliseconds since the Unix epoch, UTC
type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
function ok<T>(value: T): Result<T, never>;
function err<E>(error: E): Result<never, E>;
type Transition<S, E, F, R = string> = (
  state: S,
  event: E,
) => Result<{ state: S; effects: readonly F[] }, { rejected: R; state: S; event: E }>;
interface Clock {
  now(): Instant;
}
// next() returns a number in [0, 1)
interface Random {
  next(): number;
}
```

`Branded` itself is private: a caller cannot name a new brand through kernel.

## State

none
