# FactoryBoard (Swift target)

Purpose: Native ticket dependency engine, five-column board layout and orthogonal line router, card tint mixing, and Mac/iPhone SwiftUI board views.

## Boundary

Depends only on Apple system frameworks (`Foundation`, `CoreGraphics`, `SwiftUI`, and `AppKit` on macOS). Imports no other `FactoryKit` target and no third-party package; callers pass ticket data (`BoardProjectInput` / `BoardTicketInput`) and visual styling (`BoardStyle`: `BoardColors`, `BoardFonts`, `textScale`) as plain parameters.

Readiness, priority-then-age ordering, blocker states, dependency circles, unknown/cancelled dependency blocking, and stale readings follow the same rules as `apps/web/src/page/queue-rules.ts`, verified by the shared fixture `Tests/FactoryBoardTests/Fixtures/board-cases.json`.

## Interface

- `BoardEngine.sortTickets(_:)` — stable priority (`urgent`, `high`, `medium`, `low`, `none`) then oldest-first ordering.
- `BoardEngine.queueView(tickets:sourceKind:activeKeys:current:sort:)` — pure queue view matching `apps/web`'s `queueOf`.
- `BoardEngine.build(projects:isOffline:now:)` — builds `BoardSnapshot` with cards, columns, circles, holds-up counts, and reading order in O(V + E + V·E/64).
- `BoardLayout.place(_:edges:kept:alignFrom:)` & `BoardLayout.route(_:cells:in:)` & `BoardLayout.Scene` — stable cell placement and orthogonal gutter/gap line routing that never crosses cards.
- `BoardWalk.step(_:from:order:links:trail:)` — keyboard walking (up/down in reading order, left to blockers, right to dependents, returning via trail).
- `BoardColorMix.over(_:base:part:)` & `BoardColorMix.cardColors(from:)` — pure sRGB tint mixing including warm dark-surface `needsYou` handling.
- `BoardLineRenderer` & `BoardLinesCanvas` — single-Canvas, segment-clipped, lane-merged line drawing with the 16-line calm limit.
- `MacBoardView` (macOS) — five-column graph with zoom, single-Tab-stop keyboard walking, click-without-scroll, virtualized vertical bands, and automatic fallback to `BoardListView` when columns are narrower than 186 pt or text is large.
- `PhoneBoardView` & `BoardListView` (iOS & macOS) — one-project-at-a-time state-grouped list with sentence dependencies, soft non-trouble tints, and a bottom dock for newly arrived tickets.
