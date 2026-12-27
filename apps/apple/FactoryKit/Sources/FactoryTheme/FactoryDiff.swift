import Foundation

/// Whole-change unified diff classifier that tracks file headers and hunk boundaries
/// before assigning a `FactoryDiffLine.Kind` to each line.
public struct FactoryDiff: Sendable, Equatable {
    public struct Row: Sendable, Equatable {
        public let kind: FactoryDiffLine.Kind
        public let content: String
        public let rawLine: String
        /// 1-based index into `files` when this row begins a file section (`diff --git ...`).
        public let fileIndex: Int?

        public init(
            kind: FactoryDiffLine.Kind,
            content: String,
            rawLine: String,
            fileIndex: Int? = nil
        ) {
            self.kind = kind
            self.content = content
            self.rawLine = rawLine
            self.fileIndex = fileIndex
        }
    }

    public let rows: [Row]
    public let files: [String]

    public init(rows: [Row], files: [String]) {
        self.rows = rows
        self.files = files
    }

    /// Classifies every line of a unified diff with file and hunk context.
    /// `---` and `+++` before the first `@@` of a file stay `.context` (file headers, not code changes).
    /// `BINARY FILE: ` notices and `!`-prefixed lines are always `.notice`.
    public static func read(_ lines: [String]) -> FactoryDiff {
        var files: [String] = []
        var rows: [Row] = []
        rows.reserveCapacity(lines.count)
        var inHunk = false

        for line in lines {
            if let header = diffGitHeader(in: line) {
                inHunk = false
                files.append(fileName(from: header.rest))
                let fileIndex = files.count
                if header.isNotice {
                    rows.append(Row(kind: .notice, content: String(line.dropFirst()), rawLine: line, fileIndex: fileIndex))
                } else {
                    rows.append(Row(kind: .context, content: line, rawLine: line, fileIndex: fileIndex))
                }
                continue
            }

            if line.hasPrefix("@@") || line.hasPrefix("!@@") {
                inHunk = true
            }

            if line.hasPrefix("BINARY FILE: ") {
                rows.append(Row(kind: .notice, content: line, rawLine: line))
            } else if line.hasPrefix("!") {
                rows.append(Row(kind: .notice, content: String(line.dropFirst()), rawLine: line))
            } else if line.hasPrefix("@") {
                rows.append(Row(kind: .hunk, content: line, rawLine: line))
            } else if inHunk {
                switch line.first {
                case "+":
                    rows.append(Row(kind: .added, content: String(line.dropFirst()), rawLine: line))
                case "-":
                    rows.append(Row(kind: .removed, content: String(line.dropFirst()), rawLine: line))
                case " ":
                    rows.append(Row(kind: .context, content: String(line.dropFirst()), rawLine: line))
                default:
                    rows.append(Row(kind: .context, content: line, rawLine: line))
                }
            } else {
                rows.append(Row(kind: .context, content: line, rawLine: line))
            }
        }

        return FactoryDiff(rows: rows, files: files)
    }

    private static func diffGitHeader(in line: String) -> (rest: String, isNotice: Bool)? {
        if line.hasPrefix("diff --git ") {
            return (String(line.dropFirst("diff --git ".count)), false)
        }
        if line.hasPrefix("!diff --git ") {
            return (String(line.dropFirst("!diff --git ".count)), true)
        }
        return nil
    }

    /// Git names a file twice (`a/path b/path`). Where both are the same, keep one path.
    private static func fileName(from both: String) -> String {
        let count = both.count
        guard count >= 5, count % 2 == 1 else { return both }
        let half = (count - 1) / 2
        let midIndex = both.index(both.startIndex, offsetBy: half)
        guard both[midIndex] == " " else { return both }
        let before = both[..<midIndex]
        let after = both[both.index(after: midIndex)...]
        if before.hasPrefix("a/"), after == "b/\(before.dropFirst(2))" {
            return String(before.dropFirst(2))
        }
        return both
    }
}
