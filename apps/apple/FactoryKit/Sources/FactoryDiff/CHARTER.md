# FactoryDiff

Purpose: Native unified diff viewer for macOS and iOS where nothing in a change is hidden, renamed, or altered without a visible mark.

## Boundary

- **Owns:** Immutable diff values (`DiffDocument`, `DiffFile`, `DiffHunk`, `DiffLine`, `DiffSectionRow`), byte-oriented unified diff parsing (`DiffParser`), unambiguous text escaping (`UntrustedText`), presentation state (`DiffController`, `DiffSearchResult`), style values (`DiffStyle`), the macOS `NSTableView` view (`MacDiffView`), the iOS `UICollectionView` view (`IOSDiffView`), and the SwiftUI entry point (`DiffView`).
- **Does not own:** App navigation, networking, approval state, theme palettes, or persistence.
- **Dependencies:** Standard Apple frameworks only (`Foundation`, `Observation`, `SwiftUI`, `AppKit` on macOS, `UIKit` on iOS). Depends on no other `FactoryKit` target and no third-party packages.

## Interface

- `DiffDocument`, `DiffFile`, `DiffHunk`, `DiffLine`, `DiffSectionRow`, `DiffFileKind`, `DiffLineKind`, `DiffParseWarning`: immutable `Sendable` values prepared off the main thread.
- `DiffParser.parse(data:)` and `DiffParser.parse(_:)`: single byte-oriented unified diff parser preserving metadata, modes, binary notices, malformed lines, invalid bytes, and parse warnings.
- `UntrustedText.escape(_:)`: single escaping for display, search, copy, and VoiceOver matching `apps/cli/src/change-text.ts`.
- `DiffStyle`: caller-provided fonts and colors with an adaptive `.default` preset and platform font scaling.
- `DiffController`: `@MainActor @Observable` state for off-main loading, folding, wrapping, async cancellable search, and copy.
- `DiffView`: SwiftUI wrapper over `MacDiffView` (`NSTableView`) and `IOSDiffView` (`UICollectionView`).

## Limit

- Lines longer than `UntrustedText.defaultMaxDisplayScalars` are capped for on-screen display with an explicit omission notice; ordinary copy copies only displayed text, while a separate full-line action copies the complete escaped line.
- Search scans complete escaped content and marks results as partial when capped.
