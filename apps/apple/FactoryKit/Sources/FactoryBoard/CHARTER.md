# FactoryBoard (Swift target)

Purpose: One-project native ticket readiness projection, five-column dependency picture, orthogonal line routing, keyboard walking, and accessible sectioned list for Mac and iPhone.

## Boundary

Depends only on `FactoryModel`, `FactoryTheme`, and Apple system frameworks (`Foundation`, `CoreGraphics`, `SwiftUI`). Displays one project at a time and starts no work. Host apps own navigation, refresh, and data loading.

One evaluator (`BoardProjection.make`) decides readiness, active work exclusion, blocker wording, circle membership, direct holds-up counts, tracker link validation, and stale/incomplete notices for both views and tests, matching `apps/web/src/page/queue-rules.ts` and `Queue.tsx` against `Tests/FactoryBoardTests/Fixtures/board-cases.json`.

## Interface

- `BoardProjection.make(board:queue:source:now:)` — single project projection producing screen phase, notices, five columns, queue buckets, visible edges, and separate current/historical ready counts.
- `BoardLayout.buildScene(for:width:kept:)` — immutable scene with monotonic row placement, non-crossing fixed-gutter routes, and `BoardWalker` keyboard navigation in displayed order.
- `BoardCanvas` — single SwiftUI `Canvas` drawing all visible dependency routes at rest and emphasizing direct edges of the selected ticket using `FactoryTheme`.
- `MacBoardView` — five-column picture with off-main-actor scene construction, lazy rows, ID-based scrolling, keyboard walking, and automatic fallback to `BoardListView` for narrow widths, large text, and VoiceOver.
- `BoardListView` — sectioned native `List` for narrow windows, iPhone, large text, and VoiceOver with shared card descriptions and synchronized accessibility focus.
