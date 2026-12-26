import Foundation
import Observation

public struct DiffScrollRequest: Sendable, Equatable {
    public let token: UInt64, target: DiffRowID, centerVertically: Bool, highlightUTF16Range: Range<Int>?
}

/// Shared `@Observable` presentation controller for macOS and iOS diff views.
@MainActor
@Observable
public final class DiffController {
    public private(set) var document: DiffDocument
    public private(set) var isLoading = false
    public private(set) var foldedFileIDs: Set<Int> = []
    public var wrapsLines: Bool
    public var isFindPresented = false
    public private(set) var searchQuery = ""
    public var caseSensitiveSearch = false
    public private(set) var isSearching = false
    public private(set) var searchResult: DiffSearchResult = .empty
    public private(set) var currentMatchIndex: Int?
    public private(set) var scrollRequest: DiffScrollRequest?

    @ObservationIgnored private var loadTask: Task<Void, Never>?
    @ObservationIgnored private var loadGen: UInt64 = 0
    @ObservationIgnored private var searchTask: Task<Void, Never>?
    @ObservationIgnored private var searchGen: UInt64 = 0
    @ObservationIgnored private var scrollToken: UInt64 = 0

    public init(document: DiffDocument = .empty, wrapsLines: Bool = false) {
        self.document = document; self.wrapsLines = wrapsLines
    }

    public func load(_ document: DiffDocument) {
        loadTask?.cancel(); loadGen &+= 1; isLoading = false; applyDocument(document)
    }

    public func load(data: Data) { loadTask = Task { await loadAndWait(data: data) } }

    public func loadAndWait(data: Data) async {
        loadTask?.cancel(); loadGen &+= 1; let gen = loadGen; isLoading = true
        let prepared = await DiffDocument.prepare(data: data)
        guard !Task.isCancelled, loadGen == gen else { return }
        isLoading = false; applyDocument(prepared)
    }

    private func applyDocument(_ next: DiffDocument) {
        searchTask?.cancel(); searchGen &+= 1
        document = next; foldedFileIDs = []; scrollRequest = nil
        if searchQuery.isEmpty { isSearching = false; searchResult = .empty; currentMatchIndex = nil }
        else { updateSearch(searchQuery) }
    }

    public func isFolded(fileID: Int) -> Bool { foldedFileIDs.contains(fileID) }
    public func toggleFold(fileID: Int) { setFolded(!foldedFileIDs.contains(fileID), fileID: fileID) }
    public func setFolded(_ folded: Bool, fileID: Int) {
        guard document.files.indices.contains(fileID) else { return }
        if folded { foldedFileIDs.insert(fileID) } else { foldedFileIDs.remove(fileID) }
    }
    public func foldAll() { foldedFileIDs = Set(document.files.map(\.id)) }
    public func unfoldAll() { foldedFileIDs.removeAll() }

    public func jumpToFile(id fileID: Int, unfoldIfFolded: Bool = false) {
        guard document.files.indices.contains(fileID) else { return }
        if unfoldIfFolded { foldedFileIDs.remove(fileID) }
        requestScroll(to: .fileHeader(fileID), centerVertically: false)
    }

    public func presentFind() { isFindPresented = true }
    public func dismissFind() { isFindPresented = false; if !searchQuery.isEmpty { updateSearch("") } }

    public func updateSearch(_ query: String, caseSensitive: Bool? = nil, maxMatches: Int = 10_000) {
        searchTask?.cancel(); searchGen &+= 1; let gen = searchGen
        searchQuery = query
        if let caseSensitive { caseSensitiveSearch = caseSensitive }
        searchResult = .empty; currentMatchIndex = nil
        guard !query.isEmpty else { isSearching = false; return }

        isSearching = true
        let doc = document, sensitive = caseSensitiveSearch
        searchTask = Task.detached(priority: .userInitiated) { [weak self] in
            let result = DiffDocument.search(in: doc, query: query, caseSensitive: sensitive, maxMatches: maxMatches)
            guard !Task.isCancelled else { return }
            await MainActor.run {
                guard let self, self.searchGen == gen else { return }
                self.isSearching = false; self.searchResult = result
                if !result.matches.isEmpty { self.selectMatch(at: 0) }
            }
        }
    }

    public func performSearch(_ query: String, caseSensitive: Bool? = nil, maxMatches: Int = 10_000) async {
        updateSearch(query, caseSensitive: caseSensitive, maxMatches: maxMatches)
        await searchTask?.value
    }

    public func nextMatch() { stepMatch(by: 1) }
    public func previousMatch() { stepMatch(by: -1) }

    private func stepMatch(by delta: Int) {
        let count = searchResult.matches.count; guard count > 0 else { return }
        let base = currentMatchIndex ?? (delta > 0 ? -1 : 0)
        selectMatch(at: (base + delta + count) % count)
    }

    private func selectMatch(at index: Int) {
        guard searchResult.matches.indices.contains(index) else { return }
        currentMatchIndex = index
        let m = searchResult.matches[index]
        foldedFileIDs.remove(m.fileIndex)
        requestScroll(to: .body(fileIndex: m.fileIndex, rowIndex: m.rowIndexInFile), centerVertically: true, highlightUTF16Range: m.utf16Range)
    }

    private func requestScroll(to target: DiffRowID, centerVertically: Bool, highlightUTF16Range: Range<Int>? = nil) {
        scrollToken &+= 1
        scrollRequest = DiffScrollRequest(token: scrollToken, target: target, centerVertically: centerVertically, highlightUTF16Range: highlightUTF16Range)
    }

    public func displayedCopyText(for lines: [DiffLine]) -> String {
        lines.filter { $0.kind != .meta }.map(\.displayedCodeText).joined(separator: "\n")
    }
    public func fullCopyText(for lines: [DiffLine]) -> String {
        lines.filter { $0.kind != .meta }.map(\.text).joined(separator: "\n")
    }
    public func hasTruncatedLine(in lines: [DiffLine]) -> Bool {
        lines.contains { $0.kind != .meta && $0.omittedScalarCount > 0 }
    }
}
