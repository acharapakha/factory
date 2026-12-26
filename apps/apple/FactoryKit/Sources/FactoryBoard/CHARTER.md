# FactoryBoard (Swift target)

Purpose: One-project native ticket readiness projection, five-column dependency picture, orthogonal line routing, keyboard walking, and accessible sectioned list for Mac and iPhone.

## Boundary

Depends only on `FactoryModel`, `FactoryTheme`, and Apple system frameworks (`Foundation`, `CoreGraphics`, `Observation`, `SwiftUI`). Displays one project at a time and starts no work. Host apps own navigation, refresh, and data loading.

One evaluator (`BoardProjection.make`) decides readiness, contradictory answer fallback to unknown/look, active work and unmatched approval inclusion, dependencies for all visible tickets, circle membership, direct holds-up counts, tracker link validation, backlog counts, and clock-derived stale/incomplete notices for both views and tests, matching `apps/web/src/page/queue-rules.ts` and `Queue.tsx` against `Tests/FactoryBoardTests/Fixtures/board-cases.json`.

## Host app wiring

A host app runs `ScreenController.board(source)` and `ScreenController.queue(source)` together, holds `@State private var boardModel = BoardModel()`, and supplies a periodic clock `now: Date` (for example every 5 seconds via `TimelineView`):

- **Mac**: Mount `MacBoardView(model: boardModel, board: board.state, queue: queue.state, now: now)`. It updates `boardModel` off the main actor (building `BoardScene` only when showing the picture) and automatically falls back to `BoardListView(projection: boardModel.projection, selection: $boardModel.selection)` for narrow widths, accessibility Dynamic Type sizes, and VoiceOver.
- **iPhone**: Update `boardModel` in `.task(id: BoardModel.key(board: board.state, queue: queue.state, now: now)) { await boardModel.update(board: board.state, queue: queue.state, now: now) }` (plus `boardModel.clearOnAccessRefusal(board: board.state, queue: queue.state)` on state changes) and mount `BoardListView(projection: boardModel.projection, selection: $boardModel.selection)`.
- **Navigation and sign-out**: Read `boardModel.selectedCard?.kind` (`.work(itemID:attention:next:)`, `.approval(ApprovalSummary)`, `.trackerInProgress`, `.queue(BoardQueueState)`) to present item or approval detail. When either controller fails with `.signedOut` or `.gone`, `BoardModel` immediately clears `projection`, `scene`, `walkTrail`, and `selection`.

## Interface

- `BoardProjection.make(board:queue:source:now:)` — single project projection producing screen phase, clock-derived notices, five columns, column-derived counts, backlog summary, and visible edges.
- `BoardModel` — `@MainActor @Observable` coordinator running one asynchronous off-main-actor projection (and optional picture scene) for both views, invalidating on clock freshness deadlines, resetting keyboard trail on graph changes, and wiping all data and selection on access refusal.
- `BoardLayout.buildScene(for:geometry:)` — immutable scene with current-index column placement, interval-colored lane routing so unrelated edges share no segment, Dynamic Type card scaling through `.xxxLarge`, and `BoardWalker` keyboard navigation.
- `BoardCanvas` — single SwiftUI `Canvas` drawing all visible dependency routes at rest and emphasizing direct edges of the selected ticket using `FactoryTheme`.
- `MacBoardView` — five-column picture with lazy rows, ID-based scrolling, keyboard walking, and automatic fallback to `BoardListView`.
- `BoardListView` — sectioned native `List` taking an asynchronously computed `BoardProjection`, with adaptive vertical chip/header layouts, initial selection reveal, and synchronized VoiceOver focus.
