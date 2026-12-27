/// Which rows there are: one for each file, and below it one for each line. An opened long line has one for each part.
/// The content of a binary file has rows once the line before it is opened.
struct DiffRows: Sendable, Equatable {
  enum Row: Hashable, Sendable {
    case file(Int)
    case line(Int, part: Int = 0)
  }

  private struct Opened: Sendable, Equatable {
    let line: Int
    /// The number of rows it has more than a closed one.
    let more: Int
  }

  private struct Section: Sendable, Equatable {
    var lines: Range<Int>
    /// Binary content that nobody has opened.
    var closed: Range<Int>
    var longLines: Int
    var isFolded = false
    /// In the order of the lines.
    var opened: [Opened] = []
    var more = 0
    var count: Int { isFolded ? 0 : lines.count - closed.count + more }
    /// The place in the file as if no line was opened.
    func place(of line: Int) -> Int {
      line - lines.lowerBound - (line >= closed.upperBound ? closed.count : 0)
    }
  }

  private var sections: [Section]
  /// The place of each file's own row, and the number of all rows as the last one.
  private(set) var starts: [Int] = []

  init(_ change: DiffChange) {
    sections = change.files.map { Section(lines: $0.lines, closed: $0.binary, longLines: $0.longLines) }
    place()
  }

  var count: Int { starts.last ?? 0 }
  func count(in file: Int) -> Int { sections[file].count }
  func isFolded(_ file: Int) -> Bool { sections[file].isFolded }
  func isOpen(_ line: Int) -> Bool { sections[file(of: line)].opened.contains { $0.line == line } }
  /// How many lines of binary content open with this line.
  func closed(below line: Int) -> Int {
    let closed = sections[file(of: line)].closed
    return closed.lowerBound == line + 1 ? closed.count : 0
  }

  /// The long lines that nobody has opened, and what is closed of binary content.
  var cutLines: Int { sections.reduce(0) { $0 + $1.longLines - $1.opened.count } }
  var closedLines: Int { sections.reduce(0) { $0 + $1.closed.count } }

  mutating func fold(_ files: some Sequence<Int>, _ isFolded: Bool) {
    for file in files { sections[file].isFolded = isFolded }
    place()
  }

  mutating func open(_ line: Int, parts: Int) {
    let file = file(of: line)
    if closed(below: line) > 0 { sections[file].closed = line..<line }
    guard parts > 1, !isOpen(line) else { return place() }
    let index = sections[file].opened.firstIndex { $0.line > line } ?? sections[file].opened.count
    sections[file].opened.insert(Opened(line: line, more: parts - 1), at: index)
    sections[file].more += parts - 1
    place()
  }

  private mutating func place() {
    starts = [0]
    starts.reserveCapacity(sections.count + 1)
    for section in sections { starts.append(starts[starts.count - 1] + 1 + section.count) }
  }

  func file(of line: Int) -> Int { Self.last(sections.count) { sections[$0].lines.lowerBound <= line } }
  func file(of row: Row) -> Int {
    switch row {
    case .file(let file): file
    case .line(let line, _): file(of: line)
    }
  }

  func row(at index: Int) -> Row {
    let file = Self.last(sections.count) { starts[$0] <= index }
    return index == starts[file] ? .file(file) : row(at: index - starts[file] - 1, in: file)
  }

  func row(at item: Int, in file: Int) -> Row {
    let section = sections[file]
    var item = item
    for each in section.opened {
      let place = section.place(of: each.line)
      if item < place { break }
      if item <= place + each.more { return .line(each.line, part: item - place) }
      item -= each.more
    }
    let line = section.lines.lowerBound + item
    return .line(line < section.closed.lowerBound ? line : line + section.closed.count)
  }

  /// The place among all rows. A folded or closed line has none, and an unopened part is with its line.
  func index(of row: Row) -> Int? {
    switch row {
    case .file(let file): return starts[file]
    case .line(let line, let part):
      let file = file(of: line), section = sections[file]
      guard !section.isFolded, !section.closed.contains(line) else { return nil }
      let before = section.opened.prefix { $0.line < line }.reduce(0) { $0 + $1.more }
      let more = section.opened.first { $0.line == line }?.more ?? 0
      return starts[file] + 1 + section.place(of: line) + before + min(part, more)
    }
  }

  /// The last of `count` places for which it is true. It is true for the first ones only.
  private static func last(_ count: Int, _ isTrue: (Int) -> Bool) -> Int {
    var (low, high) = (0, count)
    while high - low > 1 {
      let middle = (low + high) / 2
      if isTrue(middle) { low = middle } else { high = middle }
    }
    return low
  }
}
