---
kind: kernel
name: kernel
purpose: Shared value types every unit may use, with no logic and no dependencies.
owner: core
imports: []
external: []
---

# kernel (module)

The few value types that every unit needs and that carry no business rules: branded identifiers, `Result`, the generic `Transition` shape of a pure state machine, and the `Clock` and `Random` interfaces. It exists so pure code can be typed alike without depending on each other.

## Boundary

- **Owns:** branded ID types (`ProjectId`, `ItemId`, `AssignmentId`, `RunId`, `AttemptId`, `TurnSeq`, `CommandId`), `Result`, `Transition`, `Instant`, `Clock`, `Random`.
- **Does not own:** any validation of wire data (`contracts`), any business state (domains), any implementation of `Clock` or `Random` (apps bind them).
- **May import:** nothing.

## Interface

- Types only, plus `ok(value)` and `err(error)` constructors for `Result`.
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

<!-- TEMP: C10 summary proof, to revert -->
