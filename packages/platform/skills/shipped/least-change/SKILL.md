---
name: least-change
description: Keep a change to the least that does the job, and make every case it leaves out fail clearly. Use when you design, write or review a change, and when you decide whether to handle an edge case.
---

# Least change

Make the smallest change that does the job. Each part does its own job and nothing more. An edge case may stay unhandled if it fails clearly: an error that says what happened and what to do.

## Four questions

Ask them of every edge case, and of every abstraction, option or layer that exists for one.

1. **Real?** Has it happened, or can you show the input that causes it? "Someone might" is not real.
2. **Exposed?** Can that input reach this code? Types, an earlier check or the only caller may rule it out.
3. **What does a clear failure cost?** Compare it with the code, tests and states that handling the case adds.
4. **Is handling it better?** Does the user or caller get something better, not just something different?

Handle the case when it is real and exposed, and a clear failure would cost more. Otherwise let it fail clearly.

Input from users, the network, files or other services is always real and exposed. Never remove validation, authorisation or escaping there.

## When you write a change

1. Say in one sentence what the change must do. Every part of the change belongs to that sentence.
2. Change what exists before you add something. Each new file, dependency, abstraction, option or layer names the need it has today. Something with one user and no second in sight goes inline.
3. Decide each edge case with the four questions. Write the decision down only where it would surprise a reader.
4. Make the rest fail clearly. In a state machine, an event that a state doesn't accept is an explicit error.

## When you review a change

Object only when the change breaks the ticket's main flow, loses work, leaks information, approves or merges wrongly, or does work outside the ticket.
Unneeded code is itself a reason to say “remove this”. Name the case, the question it fails, and the smaller or clearer way.
Accept a clear error for a rare case. If a fix would expand the ticket, suggest a separate ticket and let this one pass.

On a return, check each earlier objection and only what changed since the last review and what those lines affect.
Raise a new objection to unchanged code only for lost work, a leak or a wrong merge.
Review the whole change again only for a rewrite, or when the earlier review cannot be relied on.

- **Too much:** an interface with one implementation, a setting that never changes, a retry or cache without a measured need, a check for a state that the types rule out.
- **Silent failure:** an empty `catch`, a default that hides missing data, an early return that says nothing, an error turned into a boolean.

## Done

- Every part of the change belongs to the one sentence, and every addition names its need.
- No case fails silently, and the checks of outside input are intact.
