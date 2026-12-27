import Foundation
import Observation

/// The state of one view of a change: what is folded, opened and looked for.
@MainActor
@Observable
final class DiffController {
  /// Nothing while a change is read. The one before is gone by then, so it can't pass for the new one.
  private(set) var change: DiffChange?
  private(set) var rows: DiffRows?

  private(set) var query = ""
  /// Each place of the text. Nothing while the search runs.
  private(set) var matches: DiffMatches? = DiffMatches()
  private(set) var match = 0
  var current: DiffMatch? { matches.flatMap { $0.all.isEmpty ? nil : $0.all[match] } }

  struct Target: Equatable {
    let row: DiffRows.Row
    /// The place in the whole line that has to be seen.
    let offset: Int
    /// The same row can be asked for again.
    let time: Int
  }
  private(set) var target: Target?

  @ObservationIgnored private var search: Task<Void, Never>?
  @ObservationIgnored private(set) var loads = 0

  func load(_ bytes: Data, parsed: DiffChange? = nil) async {
    guard !Task.isCancelled else { return }
    search?.cancel()
    loads += 1
    let load = loads
    (change, rows, target, query, matches) = (nil, nil, nil, "", DiffMatches())
    let next: DiffChange
    if let parsed { next = parsed } else { next = await DiffChange.read(bytes) }
    guard load == loads, !Task.isCancelled else { return }
    (change, rows) = (next, DiffRows(next))
  }

  /// A view with new bytes can be drawn before `load` is called for them, and must not show the change before.
  func change(of bytes: Data) -> DiffChange? { change?.bytes == bytes ? change : nil }

  /// A press on a row: a file folds or unfolds, and a cut line or binary content opens.
  func press(_ row: DiffRows.Row) {
    switch row {
    case .file(let file, _):
      let isFolded = rows?.isFolded(file) ?? false
      rows?.fold([file], !isFolded)
    case .line(let line, _): rows?.open(line, parts: change?.parts(line) ?? 1)
    }
  }

  var hasUnfolded: Bool { change?.files.indices.contains { rows?.isFolded($0) == false } ?? false }
  func foldAll(_ isFolded: Bool) { rows?.fold(change?.files.indices ?? 0..<0, isFolded) }

  func opens(_ row: DiffRows.Row) -> Bool {
    guard case .line(let line, _) = row, let change, let rows else { return false }
    return rows.closed(below: line) > 0 || change.parts(line) > 1 && !rows.isOpen(line)
  }

  /// Goes to a place and lets it be seen: its file is unfolded, and its line or the binary content opened.
  func show(_ match: DiffMatch) {
    var row = match.row
    if case .file(let file, _) = row { row = .file(file, part: match.range.lowerBound / DiffChange.part) }
    if case .line(let line, _) = row, let change, let file = rows?.file(of: line) {
      rows?.fold([file], false)
      let binary = change.files[file].binary
      if binary.contains(line) { press(.line(binary.lowerBound - 1)) }
      if change.parts(line) > 1 {
        if match.range.upperBound > change.offset(line, part: 1) { press(row) }
        row = .line(line, part: (1..<change.parts(line)).last { change.offset(line, part: $0) <= match.range.lowerBound } ?? 0)
      }
    }
    target = Target(row: row, offset: match.range.lowerBound, time: (target?.time ?? 0) + 1)
  }

  func look(for query: String) {
    search?.cancel()
    self.query = query
    (matches, match) = (query.isEmpty ? DiffMatches() : nil, 0)
    guard !query.isEmpty, let change else { return }
    search = Task {
      let found = await change.matches(with: query)
      guard !Task.isCancelled else { return }
      matches = found
      if let first = found.all.first { show(first) }
    }
  }

  func step(_ by: Int) {
    guard let matches = matches?.all, !matches.isEmpty else { return }
    match = (match + by + matches.count) % matches.count
    show(matches[match])
  }

  /// The lines of these rows as the terminal shows them, each one whole and once.
  func copy(_ rows: [DiffRows.Row]) -> String {
    let lines = Set(rows.compactMap { if case .line(let line, _) = $0 { line } else { nil } })
    return change.map { lines.sorted().map($0.whole).joined(separator: "\n") } ?? ""
  }
}

/// A place in a file's name or in a line as a whole, which is also what Copy gives. It counts in UTF-16 units.
struct DiffMatch: Sendable, Equatable {
  /// A line has no part here, because a place can go over the end of one.
  let row: DiffRows.Row
  var range = 0..<0
}

struct DiffMatches: Sendable {
  /// One letter in a very long change has millions of places.
  static let most = 100_000
  var all: [DiffMatch] = []
  private var rows: [DiffRows.Row: Range<Int>] = [:]

  /// Those that touch this part of a line or name. They stand in order and never overlap, so the first is found without
  /// going through the others: a very long line can have all of them.
  func on(_ row: DiffRows.Row, in part: Range<Int>) -> ArraySlice<DiffMatch> {
    let own = rows[row] ?? 0..<0
    var (low, high) = (own.lowerBound, own.upperBound)
    while low < high {
      let middle = (low + high) / 2
      if all[middle].range.upperBound <= part.lowerBound { low = middle + 1 } else { high = middle }
    }
    return all[low..<own.upperBound].prefix { $0.range.lowerBound < part.upperBound }
  }
  fileprivate mutating func add(_ ranges: [Range<Int>], on row: DiffRows.Row) {
    if ranges.isEmpty { return }
    rows[row] = all.count..<all.count + ranges.count
    all += ranges.map { DiffMatch(row: row, range: $0) }
  }
}

extension DiffChange {
  /// Looks through everything, so also through what is folded, cut or closed.
  @concurrent func matches(with query: String) async -> DiffMatches {
    var found = DiffMatches()
    for (id, file) in files.enumerated() {
      found.add(Self.ranges(of: query, in: [file.name], most: DiffMatches.most - found.all.count), on: .file(id))
      for line in file.lines {
        if found.all.count == DiffMatches.most || Task.isCancelled { return found }
        found.add(ranges(of: query, in: line, most: DiffMatches.most - found.all.count), on: .line(line))
      }
    }
    return found
  }
}
