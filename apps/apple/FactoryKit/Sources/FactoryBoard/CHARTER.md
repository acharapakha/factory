# FactoryBoard (Swift target)

Purpose: One-project native ticket readiness projection, the layout of a dependency picture, orthogonal line routing, keyboard walking, and accessible sectioned list for Mac and iPhone.

## Boundary

Depends only on `FactoryModel`, `FactoryTheme`, and Apple system frameworks (`Foundation`, `CoreGraphics`, `Observation`, `SwiftUI`). Displays one project at a time and starts no work. Host apps own navigation, refresh, and data loading.

One evaluator (`BoardProjection.make`) decides readiness, contradictory answer fallback to unknown/look, active work and unmatched approval inclusion, dependencies for all visible tickets, circle membership, direct holds-up counts, backlog counts, and clock-derived stale/incomplete notices for both views and tests, matching `apps/web/src/page/queue-rules.ts` and `Queue.tsx` against `Tests/FactoryBoardTests/Fixtures/board-cases.json`.

An item and what it asks for are one card, under the ticket's key. With one request the card leads to it, with several or a stuck item to the item. A request whose item is not shown has a card of its own. The summary and the headers count these cards, and `Board.needsYouCount` is the same number for every other screen.

## Host app wiring

A host app runs `ScreenController.board(source)` and `ScreenController.queue(source)` together, keeps `@State private var boardModel = BoardModel()`, and supplies a periodic clock `now: Date`:

- **Mac**: Drive `boardModel.update` as on the iPhone, with a `pictureWidth` and the text scale, and draw the picture in the app from `boardModel.projection` with `BoardLayout.place` and `BoardLayout.route`. Where `BoardGeometry.shouldUseList` says so, for narrow widths, accessibility text sizes and VoiceOver, mount `BoardListView`.
- **iPhone**: Drive `boardModel.update(board: board.state, queue: queue.state, now: now)` in `.task(id: BoardModel.key(board: board.state, queue: queue.state, now: now))` (and `boardModel.clearOnAccessRefusal` on state changes) and mount `BoardListView(projection: boardModel.projection, selection: $boardModel.selection)`.
- **Navigation and sign-out**: Read `boardModel.selectedCard?.kind` (`.work`, `.approval`, `.trackerInProgress`, `.queue`) for detail navigation. Either `.signedOut` or `.gone` clears `projection`, `scene`, `walkTrail`, and `selection` at once.

In each app, check scrolling and VoiceOver focus by hand or with a UI test. At an accessibility text size, open the list with a selected card far enough down to be offscreen. Verify that the list scrolls to the card and VoiceOver focuses it without further input.

## Interface

- `BoardProjection.make(board:queue:source:now:)` — single project projection producing phase, clock-derived notices, five columns, column-derived counts, backlog summary, and visible edges.
- `BoardModel` — `@MainActor @Observable` coordinator running one asynchronous off-main-actor projection (and optional scene) for both views, invalidating on clock freshness deadlines, resetting trail on graph changes, and wiping data and selection on access refusal.
- `BoardLayout.buildScene(for:geometry:)` — immutable scene with current-index column placement, interval-colored lane routing, Dynamic Type card scaling through `.xxxLarge`, and `BoardWalker` keyboard navigation.
- `BoardProjection.ticket(_:)` — the card of one ticket as the board shows it, for a page of its own. The page keeps a `BoardModel` too: the projection reads the whole board, so no view makes one while it draws.
- `OutsideTitleView` — a title that somebody else wrote, quoted and with its source, for every screen of both apps.
- `TicketTextView` — all that a ticket says and what has changed in it, for the confirmation of a start in both apps.
- `BoardListView` — accessible sectioned `List` with adaptive vertical layouts and initial VoiceOver focus synchronization.
