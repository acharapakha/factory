import Foundation
import Observation

/// The state of one view of a change: what is folded, opened and looked for.
@MainActor
@Observable
final class DiffController {
  /// Nothing while a change is read. The one before is gone by then, so it can't pass for the new one.
  private(set) var change: DiffChange?
  private(set) var rows: DiffRows?
  /// The long lines that nobody has opened.
  private(set) var cutLines = 0

  private(set) var query = ""
  /// The rows that have the text. Nothing while the search runs.
  private(set) var matches: [DiffRows.Row]? = []
  private(set) var match = 0

  var matchedRow: DiffRows.Row? { matches.flatMap { $0.isEmpty ? nil : $0[match] } }

  struct Target: Equatable {
    let row: DiffRows.Row
    /// The same row can be asked for again.
    let time: Int
  }
  private(set) var target: Target?

  @ObservationIgnored private var search: Task<Void, Never>?
  @ObservationIgnored private(set) var loads = 0

  func load(_ bytes: Data) async {
    search?.cancel()
    loads += 1
    let load = loads
    (change, rows, cutLines, target, query, matches) = (nil, nil, 0, nil, "", [])
    let next = await DiffChange.read(bytes, width: DiffLook.columns)
    guard load == loads, !Task.isCancelled else { return }
    (change, rows, cutLines) = (next, DiffRows(next), next.files.reduce(0) { $0 + $1.longLines.count })
  }

  /// A press on a row: a file folds or unfolds, and a cut line opens.
  func press(_ row: DiffRows.Row) {
    switch row {
    case .file(let file):
      let isFolded = rows?.isFolded(file) ?? false
      rows?.fold([file], !isFolded)
    case .line(let line, _): open(line)
    }
  }

  var hasUnfolded: Bool { change?.files.indices.contains { rows?.isFolded($0) == false } ?? false }
  func foldAll(_ isFolded: Bool) { rows?.fold(change?.files.indices ?? 0..<0, isFolded) }

  func isCut(_ row: DiffRows.Row) -> Bool {
    guard case .line(let line, _) = row, let change, let rows else { return false }
    return change.parts(line) > 1 && !rows.isOpen(line)
  }

  private func open(_ line: Int) {
    guard isCut(.line(line)), let change else { return }
    rows?.open(line, parts: change.parts(line))
    cutLines -= 1
  }

  /// Goes to a row and lets it be seen: its file is unfolded and its line opened.
  func show(_ row: DiffRows.Row) {
    if case .line(let line, let part) = row, let file = rows?.file(of: line) {
      rows?.fold([file], false)
      if part > 0 { open(line) }
    }
    target = Target(row: row, time: (target?.time ?? 0) + 1)
  }

  func look(for query: String) {
    search?.cancel()
    self.query = query
    (matches, match) = (query.isEmpty ? [] : nil, 0)
    guard !query.isEmpty, let change else { return }
    search = Task {
      let found = await change.rows(with: query)
      guard !Task.isCancelled else { return }
      matches = found
      if let first = found.first { show(first) }
    }
  }

  func step(_ by: Int) {
    guard let matches, !matches.isEmpty else { return }
    match = (match + by + matches.count) % matches.count
    show(matches[match])
  }

  /// The lines of these rows as the terminal shows them, each one whole and once.
  func copy(_ rows: [DiffRows.Row]) -> String {
    var lines: [String] = []
    var last: DiffRows.Row?
    for row in rows {
      switch row {
      case .file: continue
      case .line(let line, _):
        if last != .line(line), let change { lines.append(change.whole(line)) }
        last = .line(line)
      }
    }
    return lines.joined(separator: "\n")
  }
}

extension DiffChange {
  /// Looks through all that can be shown, so also through what is folded or cut.
  @concurrent func rows(with query: String) async -> [DiffRows.Row] {
    var found: [DiffRows.Row] = []
    for (id, file) in files.enumerated() {
      if let name = file.name, !name.ranges(like: query).isEmpty { found.append(.file(id)) }
      for line in file.lines where !file.hidden.contains(line) {
        if line.isMultiple(of: 256), Task.isCancelled { return [] }
        // A text that goes over the end of a part is found too, in the part where it begins.
        var (before, part) = (0, 0)
        let text = parts(line) == 1 ? self.text(line) : (0..<parts(line)).map { self.text(line, part: $0) }.joined()
        guard let first = text.ranges(like: query, onlyFirst: true).first else { continue }
        while part + 1 < parts(line) {
          before += self.text(line, part: part).utf16.count
          if first.location < before { break }
          part += 1
        }
        found.append(.line(line, part: part))
      }
    }
    return found
  }
}

extension String {
  func ranges(like query: String, onlyFirst: Bool = false) -> [NSRange] {
    let text = self as NSString
    var found: [NSRange] = []
    var from = 0
    while from < text.length {
      let rest = NSRange(location: from, length: text.length - from)
      let range = text.range(of: query, options: [.caseInsensitive, .literal], range: rest)
      guard range.length > 0 else { break }
      found.append(range)
      if onlyFirst { break }
      from = range.upperBound
    }
    return found
  }
}
