import Foundation

public struct DiffLineID: Sendable, Equatable, Hashable {
    public let fileIndex: Int, hunkIndex: Int, lineIndex: Int
    public init(fileIndex: Int, hunkIndex: Int, lineIndex: Int) { self.fileIndex = fileIndex; self.hunkIndex = hunkIndex; self.lineIndex = lineIndex }
}

public enum DiffRowID: Sendable, Equatable, Hashable {
    case fileHeader(Int)
    case body(fileIndex: Int, rowIndex: Int)
}

public enum DiffFileKind: Sendable, Equatable, Hashable {
    case modified, added, deleted, modeChanged, unparsed
    case renamed(similarity: Int?)
    case copied(similarity: Int?)
}

public enum DiffLineKind: Sendable, Equatable, Hashable { case context, added, removed, meta }

public struct DiffLine: Sendable, Equatable, Hashable, Identifiable {
    public let id: DiffLineID
    public let kind: DiffLineKind
    public let oldLineNumber: Int?, newLineNumber: Int?
    /// Complete escaped text (matching `apps/cli/src/change-text.ts`). Used for search and explicit full-line copy.
    public let text: String
    public let wasWrittenOut: Bool, hadInvalidUTF8: Bool, hasTrailingNewline: Bool, isUnexpected: Bool
    public let omittedScalarCount: Int

    public var marker: String {
        switch kind { case .added: "+"; case .removed: "-"; case .context: " "; case .meta: "!" }
    }

    /// Displayed code without generated omission annotation (used by ordinary copy).
    public var displayedCodeText: String {
        omittedScalarCount > 0 ? UntrustedText.displaySlice(text).prefix : text
    }

    /// Rendered text including explicit omission notice when truncated.
    public var renderedText: String {
        omittedScalarCount > 0 ? "\(displayedCodeText) … (\(omittedScalarCount) more chars)" : text
    }

    public var accessibilitySummary: String {
        var parts: [String] = []
        if wasWrittenOut { parts.append("written out") }
        if isUnexpected { parts.append("unexpected") }
        switch kind {
        case .added: parts.append("added"); if let n = newLineNumber { parts.append("line \(n)") }
        case .removed: parts.append("removed"); if let o = oldLineNumber { parts.append("old line \(o)") }
        case .context: parts.append("context"); if let n = newLineNumber { parts.append("line \(n)") }
        case .meta: parts.append("notice")
        }
        parts.append(renderedText)
        return parts.joined(separator: ", ")
    }
}

public struct DiffHunk: Sendable, Equatable, Hashable {
    public let header: String
    public let oldStart: Int, oldCount: Int, newStart: Int, newCount: Int
    public let lines: [DiffLine]
}

public enum DiffSectionRow: Sendable, Equatable, Hashable {
    case hunkHeader(hunkIndex: Int, text: String)
    case line(DiffLine)
    case notice(text: String, isWarning: Bool)
}

public struct DiffFile: Sendable, Equatable, Hashable, Identifiable {
    public let id: Int
    public let oldPath: String?, newPath: String?, displayPath: String
    public let kind: DiffFileKind
    public let oldMode: String?, newMode: String?
    public let isBinary: Bool, binaryNotice: String?
    public let hunks: [DiffHunk]
    public let rows: [DiffSectionRow]
    public let additions: Int, deletions: Int

    public var modeSummary: String? {
        if let o = oldMode, let n = newMode, o != n { return "mode \(o) → \(n)" }
        if kind == .added, let n = newMode { return "new \(n)" }
        if kind == .deleted, let o = oldMode { return "deleted \(o)" }
        return nil
    }

    public func headerAccessibilityLabel(isFolded: Bool) -> String {
        var parts = [displayPath, isFolded ? "folded" : "expanded"]
        if let m = modeSummary { parts.append(m) }
        parts.append(isBinary ? (binaryNotice ?? "Binary file, content is not shown") : "\(additions) additions, \(deletions) deletions")
        return parts.joined(separator: ", ")
    }
}

public struct DiffParseWarning: Sendable, Equatable, Hashable {
    public let lineNumber: Int, reason: String
}

public struct DiffSearchMatch: Sendable, Equatable, Hashable {
    public let fileIndex: Int, rowIndexInFile: Int, lineID: DiffLineID, utf16Range: Range<Int>
}

public struct DiffSearchResult: Sendable, Equatable {
    public static let empty = DiffSearchResult(matches: [], isPartial: false)
    public let matches: [DiffSearchMatch]
    public let isPartial: Bool
    public let matchesByLine: [DiffLineID: [Int]]

    public init(matches: [DiffSearchMatch], isPartial: Bool) {
        self.matches = matches; self.isPartial = isPartial
        var map: [DiffLineID: [Int]] = [:]
        map.reserveCapacity(min(matches.count, 1_024))
        for (i, m) in matches.enumerated() { map[m.lineID, default: []].append(i) }
        self.matchesByLine = map
    }
}

/// Finished, immutable diff document prepared once off the main thread.
public struct DiffDocument: Sendable, Equatable {
    public static let empty = DiffDocument(
        id: UUID(), files: [], parseWarnings: [], writtenOutLineCount: 0, binaryFileCount: 0,
        totalAdditions: 0, totalDeletions: 0, totalCodeLineCount: 0, maxLineNumberDigits: 1, widestTextSample: ""
    )

    public let id: UUID
    public let files: [DiffFile]
    public let parseWarnings: [DiffParseWarning]
    public let writtenOutLineCount: Int, binaryFileCount: Int
    public let totalAdditions: Int, totalDeletions: Int, totalCodeLineCount: Int
    public let maxLineNumberDigits: Int
    public let widestTextSample: String

    public var isEmpty: Bool { files.isEmpty && parseWarnings.isEmpty }
    public var isIncomplete: Bool { !parseWarnings.isEmpty }

    public static func prepare(data: Data) async -> DiffDocument {
        await Task.detached(priority: .userInitiated) { DiffParser.parse(data: data) }.value
    }

    public static func prepare(_ text: String) async -> DiffDocument {
        await Task.detached(priority: .userInitiated) { DiffParser.parse(text) }.value
    }

    /// Searches complete escaped text across all files, checking cancellation and marking partial caps.
    public static func search(in document: DiffDocument, query: String, caseSensitive: Bool = false, maxMatches: Int = 10_000) -> DiffSearchResult {
        guard !query.isEmpty, maxMatches > 0 else { return .empty }
        let opts: NSString.CompareOptions = caseSensitive ? [] : [.caseInsensitive]
        var matches: [DiffSearchMatch] = []
        matches.reserveCapacity(min(maxMatches, 256))
        var scanned = 0
        for file in document.files {
            if Task.isCancelled { return .empty }
            for (ri, row) in file.rows.enumerated() {
                scanned += 1
                if (scanned & 0xFF) == 0, Task.isCancelled { return .empty }
                guard case .line(let line) = row, line.kind != .meta else { continue }
                let ns = line.text as NSString
                var pos = 0
                while pos < ns.length {
                    let r = ns.range(of: query, options: opts, range: NSRange(location: pos, length: ns.length - pos))
                    if r.location == NSNotFound || r.length == 0 { break }
                    if matches.count >= maxMatches { return DiffSearchResult(matches: matches, isPartial: true) }
                    matches.append(DiffSearchMatch(fileIndex: file.id, rowIndexInFile: ri, lineID: line.id, utf16Range: r.location..<(r.location + r.length)))
                    pos = r.location + r.length
                }
            }
        }
        return DiffSearchResult(matches: matches, isPartial: false)
    }
}
