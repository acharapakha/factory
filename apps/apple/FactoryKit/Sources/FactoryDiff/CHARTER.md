# FactoryDiff

Purpose: shows a stored change on the Mac and the iPhone, so that a person can decide about it. No line of it is hidden, renamed or cut without a word.

## Boundary

- **Owns:** reading the text of `git diff --binary --full-index --no-renames`, writing out dangerous signs, the rows with their heights and drawing, folding, opening long lines and binary content, search and copy.
- **Does not own:** where the change comes from, whether its bytes are those of the request, the decision, colors and fonts.
- **Depends on:** `FactoryTheme` and the system's frameworks.

## Interface

- `DiffView(bytes:)`: the one public type. It takes the exact stored bytes, scrolls by itself and needs a height. Theme and text size come from the environment.
- `DiffChange` and `DiffView(parsed:)`, only within this package: `FactoryModel` reads a change once with them, counts its files, and lets nobody approve one that is not `isComplete`. The apps use `DiffView(change:)` from there.

## Promises

- The reader is a state machine that knows only what our own call of Git writes (`packages/features/session/src/activities/host/git.ts`). Anything else ends the reading of that file. Its other lines are shown raw with the mark `?`, and a warning stands at the top. A change of that call changes the reader too.
- Every line of the text has a row, or is counted at the top until it is opened: binary content as folded, a line that shows more than 1,000 characters as cut. Binary content opens as the raw text it is, so text that poses as binary can be seen. It is not decoded.
- A file's name that could be read as another one stands in quotes: with a space at an end, a sign that looks like a space, or letters from right to left, which are written out.
- Dangerous signs are written out as in the terminal (`packages/contracts/src/words/change-text.ts`). The mark `!` stands beside the line, and a copied line is the terminal's line. Search looks through the same text, also through what is folded or cut.
- Lines always wrap, so nothing is out of sight at the side.
- The bytes are kept once. The rest has a fixed size for each line.

## Limits

- A text that ends exactly where Git could have ended it looks whole: between two files or two parts of a file, after a change of mode, or before the note about a missing line end. Only the digest shows that, and the caller checks it.
- Search stops at 100,000 places, and says so.
- Letters that are written from right to left stand in their usual order within a line of content.
