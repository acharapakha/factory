import Foundation

/// A change as the factory stored it: the bytes once, where each line starts, and which lines belong to which file.
package struct DiffChange: Sendable, Hashable {
  package static func == (lhs: Self, rhs: Self) -> Bool { lhs.bytes == rhs.bytes }
  package func hash(into hasher: inout Hasher) { hasher.combine(bytes) }
  package var fileCount: Int { files.count { !$0.repeats } }
  package private(set) var isComplete = false

  enum Kind: UInt8, Sendable {
    case head, hunk, context, added, removed, noLineEnd
    /// Part of a file that Git takes as binary. All but the first of these lines are folded until somebody opens them.
    case binary
    /// Not what Git writes in this place, or after such a line. It is shown and never interpreted.
    case unread
  }

  struct Line: Sendable {
    let start: Int
    /// In the old file for a removed line, in the new file for all others. 0 is no number.
    var number: UInt32 = 0
    var trailing: UInt32 = 0
    var kind: Kind
    let text: DiffText
  }

  struct File: Sendable {
    enum Change: Sendable { case modified, added, deleted }
    var name = "A FILE WITHOUT A READABLE NAME"
    var nameIsWrittenOut = false
    /// It has the very name of the file before it, which became a symbolic link or was one.
    var repeats = false
    var change = Change.modified
    var oldMode: String?
    var newMode: String?
    var lines: Range<Int>
    /// The lines of binary content after the first.
    var binary: Range<Int>
    var added = 0
    var removed = 0
    var isBinary = false
    var problem: Problem?
    var longLines = 0
  }

  struct Problem: Hashable, Sendable {
    let line: Int
    let reason: String
  }

  /// A line that shows more signs is cut until somebody opens it. An opened one has a row for each part of this length,
  /// so that no row gets too high to be drawn.
  static let part = 1_000

  let id = UUID()
  package let bytes: Data
  fileprivate(set) var lines: [Line] = []
  fileprivate(set) var files: [File] = []
  fileprivate(set) var highestNumber = 0
  fileprivate(set) var writtenOut = 0
  private(set) var longestName = 0, longestFacts = 0
  /// The parts of the long lines only.
  private var cuts: [Int: [DiffText.Cut]] = [:]
  private let endsWithLineEnd: Bool

  @concurrent static func read(_ bytes: Data) async -> DiffChange { DiffChange(bytes) }

  package init(_ bytes: Data) {
    self.bytes = bytes
    endsWithLineEnd = bytes.last == 10
    var reader = DiffReader()
    let isComplete = bytes.withUnsafeBytes { all in
      var start = 0
      while start < all.count {
        if lines.count.isMultiple(of: 256), Task.isCancelled { return false }
        let end = all[start...].firstIndex(of: 10) ?? all.count
        let raw = all[start..<end]
        var line = Line(start: start, kind: .unread, text: DiffText(of: raw))
        (line.kind, line.number) = reader.read(raw, at: lines.count)
        let parts = line.text.cuts(raw, most: Self.part)
        if parts.count > 2 {
          // Its parts are measured when they are shown.
          cuts[lines.count] = parts
          reader.files[reader.files.count - 1].longLines += 1
        }
        if raw.last == 32 {
          let body = line.kind.hasSign ? raw.dropFirst() : raw
          line.trailing = UInt32(body.reversed().prefix { $0 == 32 }.count)
        }
        if line.text.isWrittenOut { writtenOut += 1 }
        highestNumber = max(highestNumber, Int(line.number))
        lines.append(line)
        start = end + 1
      }
      return true
    }
    guard isComplete else { return }
    reader.end(at: lines.count, isCutOff: !bytes.isEmpty && !endsWithLineEnd)
    files = reader.files
    self.isComplete = problems.isEmpty
    for file in files {
      longestName = max(longestName, file.name.utf8.count)
      longestFacts = max(longestFacts, file.facts(isFolded: true).utf8.count)
    }
  }

  var added: Int { files.reduce(0) { $0 + $1.added } }
  var removed: Int { files.reduce(0) { $0 + $1.removed } }
  var problems: [Problem] { files.compactMap(\.problem) }

  private func end(_ line: Int) -> Int {
    line + 1 < lines.count ? lines[line + 1].start - 1 : bytes.count - (endsWithLineEnd ? 1 : 0)
  }

  func columns(_ line: Int) -> Int { end(line) - lines[line].start - (lines[line].kind.hasSign ? 1 : 0) }

  func trailing(_ line: Int, part: Int) -> Int {
    let count = Int(lines[line].trailing)
    guard count > 0, let cuts = cuts[line] else { return count }
    let start = cuts[cuts.count - 1].byte - count
    return max(0, cuts[part + 1].byte - max(start, cuts[part].byte))
  }

  func parts(_ line: Int) -> Int { cuts[line].map { $0.count - 1 } ?? 1 }
  /// How many signs of a long line stand after its first part.
  func rest(_ line: Int) -> Int { cuts[line].map { $0[$0.count - 1].shown - $0[1].shown } ?? 0 }

  /// The whole line, as the terminal shows it.
  func whole(_ line: Int) -> String { (0..<parts(line)).reduce(into: mark(line)) { $0 += raw(line, part: $1) } }
  private func mark(_ line: Int) -> String { lines[line].text.isWrittenOut ? DiffText.mark : "" }

  /// What a row shows of a line, without the sign and the mark, which are shown beside it.
  func text(_ line: Int, part: Int = 0) -> String {
    let text = raw(line, part: part)
    return part == 0 && lines[line].kind.hasSign ? String(text.unicodeScalars.dropFirst()) : text
  }
  /// Where that begins in the whole line, in UTF-16 units.
  func offset(_ line: Int, part: Int) -> Int {
    mark(line).count + (part > 0 ? cuts[line]?[part].shown ?? 0 : lines[line].kind.hasSign ? 1 : 0)
  }

  private func raw(_ line: Int, part: Int) -> String {
    slice(line) { raw, text in
      guard let cuts = cuts[line] else { return text.shown(raw) }
      return text.shown(raw[raw.startIndex + cuts[part].byte..<raw.startIndex + cuts[part + 1].byte])
    }
  }

  /// All places of a text in the whole line.
  func ranges(of query: String, in line: Int, most: Int) -> [Range<Int>] {
    Self.ranges(of: query, in: (0..<parts(line)).lazy.map { ($0 == 0 ? mark(line) : "") + raw(line, part: $0) }, most: most)
  }

  /// It goes from part to part and keeps only as much of the text as a place can reach over.
  static func ranges(of query: String, in parts: some Collection<String>, most: Int) -> [Range<Int>] {
    // Large and small letters can differ in length, as in ß and SS.
    let reach = query.utf16.count * 3
    let text = NSMutableString()
    var found: [Range<Int>] = []
    var (start, left) = (0, parts.count)
    for part in parts {
      if Task.isCancelled || found.count == most { return found }
      text.append(part)
      left -= 1
      guard left == 0 || text.length >= 2 * reach else { continue }
      var from = 0
      while from < text.length, found.count < most {
        let rest = NSRange(location: from, length: text.length - from)
        let place = text.range(of: query, options: [.caseInsensitive, .literal], range: rest)
        guard place.length > 0, left == 0 || place.location + reach <= text.length else { break }
        found.append(start + place.location..<start + place.upperBound)
        from = place.upperBound
      }
      let done = max(from, text.length - reach)
      if left > 0 { text.deleteCharacters(in: NSRange(location: 0, length: done)) }
      start += done
    }
    return found
  }

  private func slice<T>(_ line: Int, _ body: (Slice<UnsafeRawBufferPointer>, DiffText) -> T) -> T {
    bytes.withUnsafeBytes { body($0[lines[line].start..<end(line)], lines[line].text) }
  }
}

extension DiffChange.Kind {
  /// Git puts a sign before each line of a file's content.
  var hasSign: Bool { self == .context || self == .added || self == .removed }
}

/// Reads the lines one after the other. It knows only what `git diff --binary --full-index --no-renames` writes for
/// files and symbolic links. Everything else ends the reading of that file, and its other lines stay unread.
private struct DiffReader {
  private enum State {
    case start, names, newMode, index, body, newName, hunk, binarySize, binaryData
    /// The file may have ended, or something may follow: the index after a change of mode, a hunk after a hunk.
    case indexOrEnd, hunkOrEnd
    case end, unread
  }
  private typealias Raw = Slice<UnsafeRawBufferPointer>
  private struct Side {
    var token: [UInt8] = []
    var left = 0
    var next = 1
    var hasNoLineEnd = false
    var isEmpty = false
  }

  var files: [DiffChange.File] = []
  private var state = State.start
  private var old = Side(), new = Side()
  private var lastSign: UInt8 = 0
  private var binaryParts = 0
  private var binaryLine = 0
  /// The mode is there only when that file was deleted.
  private var lastName: (bytes: [UInt8], mode: String?)?
  private var idLength: Int?
  private var hasChange = false

  mutating func read(_ raw: Slice<UnsafeRawBufferPointer>, at line: Int) -> (DiffChange.Kind, UInt32) {
    if raw.starts(with: "diff --git ".utf8) {
      close(at: line)
      files.append(DiffChange.File(lines: line..<line, binary: line..<line))
      return names(raw.dropFirst(11)) ? (.head, 0) : fail("The file names can't be read, or the file comes twice.", line)
    }
    if state == .start {
      files.append(DiffChange.File(lines: line..<line, binary: line..<line))
      return fail("This stands before the first file.", line)
    }
    switch state {
    case .names:
      if let mode = mode(raw, "old mode ") {
        file.oldMode = mode
        state = .newMode
        return mode == "120000" ? fail("A symbolic link can't change its mode.", line) : (.head, 0)
      }
      if let mode = mode(raw, "new file mode ") {
        (file.change, file.newMode, state) = (.added, mode, .index)
        return (.head, 0)
      }
      if let mode = mode(raw, "deleted file mode ") {
        (file.change, file.oldMode, state) = (.deleted, mode, .index)
        return (.head, 0)
      }
      return index(raw) ? (.head, 0) : fail("The kind of the change can't be read.", line)
    case .newMode:
      file.newMode = mode(raw, "new mode ")
      state = .indexOrEnd
      let fits = Set([file.oldMode, file.newMode]) == ["100644", "100755"]
      return fits && !file.repeats ? (.head, 0) : fail("The new mode can't be read.", line)
    case .index, .indexOrEnd:
      return index(raw) ? (.head, 0) : fail("The index line can't be read.", line)
    case .body:
      if raw.elementsEqual("GIT binary patch".utf8) {
        (file.isBinary, binaryParts, state) = (true, 2, .binarySize)
        file.binary = line + 1..<line + 1
        return (.binary, 0)
      }
      state = .newName
      return isName(raw, "--- ", file.change == .added ? nil : old.token)
        ? (.head, 0) : fail("The old name differs or is missing.", line)
    case .newName:
      state = .hunk
      return isName(raw, "+++ ", file.change == .deleted ? nil : new.token)
        ? (.head, 0) : fail("The new name differs or is missing.", line)
    case .hunk:
      if old.left == 0, new.left == 0 {
        return hunk(raw) ? (.hunk, 0) : fail("The part's header can't be read, or doesn't fit the part before.", line)
      }
      return content(raw) ?? fail("The part changes nothing, or has other lines than its header says.", line)
    case .hunkOrEnd:
      if raw.first == UInt8(ascii: "\\") {
        return content(raw) ?? fail("The note about the line end doesn't fit.", line)
      }
      return hunk(raw) ? (.hunk, 0) : fail("This is more than the part's header says.", line)
    case .binarySize, .binaryData:
      guard binary(raw) else { return fail("The binary content can't be read.", line) }
      file.binary = file.binary.lowerBound..<line + 1
      return (.binary, 0)
    case .end: return fail("Nothing can follow here.", line)
    case .start, .unread: return (.unread, 0)
    }
  }

  mutating func end(at line: Int, isCutOff: Bool) {
    if isCutOff, state != .unread {
      _ = fail("The last line has no end, so the change is cut off here.", line - 1)
    }
    close(at: line)
  }

  private var file: DiffChange.File {
    get { files[files.count - 1] }
    set { files[files.count - 1] = newValue }
  }

  private mutating func fail(_ reason: String, _ line: Int) -> (DiffChange.Kind, UInt32) {
    file.problem = DiffChange.Problem(line: line, reason: reason)
    state = .unread
    return (.unread, 0)
  }

  private mutating func close(at line: Int) {
    guard !files.isEmpty else { return }
    if ![.indexOrEnd, .hunkOrEnd, .end, .unread].contains(state) {
      _ = fail("The file's change ends too early.", line - 1)
    }
    file.lines = file.lines.lowerBound..<line
  }

  /// Without renames both names are the same and written the same, so the space between them is in the middle.
  private mutating func names(_ raw: Raw) -> Bool {
    (old, new, lastSign, state) = (Side(), Side(), 0, .names)
    guard !raw.count.isMultiple(of: 2) else { return false }
    let middle = raw.startIndex + raw.count / 2
    (old.token, new.token) = ([UInt8](raw[..<middle]), [UInt8](raw[(middle + 1)...]))
    guard raw[middle] == UInt8(ascii: " "), let left = GitName.read(old.token), let right = GitName.read(new.token),
      left.starts(with: "a/".utf8), right.starts(with: "b/".utf8), left.count > 2, left.dropFirst(2) == right.dropFirst(2)
    else { return false }
    let name = [UInt8](left.dropFirst(2))
    (file.name, file.nameIsWrittenOut) = name.withUnsafeBytes { DiffText.name($0[...]) }
    // Git sorts by name. A name comes twice only where a file becomes a symbolic link or the other way round.
    let last = lastName
    file.repeats = last?.bytes == name
    if file.repeats { return last?.mode != nil }
    lastName = (name, nil)
    return last.map { $0.bytes.lexicographicallyPrecedes(name) } ?? true
  }

  private func mode(_ raw: Raw, _ start: String) -> String? {
    ["100644", "100755", "120000"].first { raw.elementsEqual((start + $0).utf8) }
  }

  private mutating func index(_ raw: Raw) -> Bool {
    guard raw.count <= 143, raw.starts(with: "index ".utf8) else { return false }
    let parts = raw.split(separator: UInt8(ascii: " "), omittingEmptySubsequences: false)
    let ids = parts.count > 1 ? parts[1] : raw[..<raw.startIndex]
    let length = (ids.count - 2) / 2
    guard length == 40 || length == 64, length == idLength ?? length, ids.count == 2 * length + 2 else { return false }
    idLength = length
    let (from, dots, to) = (ids.prefix(length), ids.dropFirst(length).prefix(2), ids.suffix(length))
    let isHex = [from, to].joined().allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    // A file that comes twice was deleted, and is now a link and was none, or the other way round.
    let isOtherKind = file.change == .added && (file.newMode == "120000") != (lastName?.mode == "120000")
    guard isHex, !file.repeats || isOtherKind, dots.elementsEqual("..".utf8), !from.elementsEqual(to) else { return false }
    // The mode stands here only when it stays the same.
    if state == .names {
      guard parts.count == 3, let mode = mode(parts[2], "") else { return false }
      (file.oldMode, file.newMode) = (mode, mode)
    } else if parts.count != 2 {
      return false
    }
    func isNothing(_ id: Raw) -> Bool { id.allSatisfy { $0 == 48 } }
    guard isNothing(from) == (file.change == .added), isNothing(to) == (file.change == .deleted) else { return false }
    let mode = file.change == .deleted ? file.oldMode : nil
    lastName?.mode = mode
    old.isEmpty = file.change == .added || Self.empty.contains { from.elementsEqual($0.utf8) }
    new.isEmpty = file.change == .deleted || Self.empty.contains { to.elementsEqual($0.utf8) }
    state = old.isEmpty && new.isEmpty ? .end : .body
    return true
  }

  /// The ids of a file without content. Such a file has no body, and any other has to have one.
  private static let empty = [
    "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391", "473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813",
  ]

  /// Git puts a tab after a name with a space.
  private func isName(_ raw: Raw, _ start: String, _ token: [UInt8]?) -> Bool {
    let token = token ?? [UInt8]("/dev/null".utf8)
    return raw.elementsEqual([UInt8](start.utf8) + token + (token.contains(UInt8(ascii: " ")) ? [9] : []))
  }

  /// `@@ -1,2 +1,3 @@ text`. What lies between two parts is the same in both files, so the new numbers follow from the old.
  private mutating func hunk(_ raw: Raw) -> Bool {
    // Ten digits are enough for each number. So sums can't overflow, and the rest of a long line is not looked at.
    let head = String(decoding: raw.prefix(60), as: UTF8.self)
    guard let match = head.prefixMatch(of: /@@ -([0-9]{1,10})(?:,([0-9]{1,10}))? \+([0-9]{1,10})(?:,([0-9]{1,10}))? @@(?: |$)/),
      let (oldStart, oldCount) = Self.range(match.1, match.2), let (newStart, newCount) = Self.range(match.3, match.4),
      !old.hasNoLineEnd, !new.hasNoLineEnd, oldCount + newCount > 0,
      oldStart - old.next == newStart - new.next, state == .hunk || oldStart > old.next,
      !old.isEmpty || oldCount == 0, !new.isEmpty || newCount == 0
    else { return false }
    (old.next, old.left, new.next, new.left, lastSign, state) = (oldStart, oldCount, newStart, newCount, 0, .hunk)
    hasChange = false
    return true
  }

  /// Git leaves out a count of 1. A range without lines starts at 0 here, because Git shows the lines around.
  private static func range(_ start: Substring, _ count: Substring?) -> (Int, Int)? {
    guard let first = Int(start), let count = count.map({ $0 == "1" ? nil : Int($0) }) ?? 1,
      (first == 0) == (count == 0), start.first != "0" || start == "0", first + count <= UInt32.max
    else { return nil }
    return (max(first, 1), count)
  }

  private mutating func content(_ raw: Raw) -> (DiffChange.Kind, UInt32)? {
    let sign = raw.first ?? 0
    let (isOld, isNew) = (sign == UInt8(ascii: "-") || sign == 32, sign == UInt8(ascii: "+") || sign == 32)
    if sign == UInt8(ascii: "\\") {
      let (wasOld, wasNew) = (lastSign == UInt8(ascii: "-") || lastSign == 32, lastSign == UInt8(ascii: "+") || lastSign == 32)
      guard raw.elementsEqual("\\ No newline at end of file".utf8), wasOld || wasNew, !wasOld || old.left == 0,
        !wasNew || new.left == 0
      else { return nil }
      if wasOld { old.hasNoLineEnd = true }
      if wasNew { new.hasNoLineEnd = true }
      lastSign = 0
      return (.noLineEnd, 0)
    }
    guard isOld || isNew, !isOld || old.left > 0, !isNew || new.left > 0 else { return nil }
    hasChange = hasChange || isOld != isNew
    guard hasChange || old.left + new.left > 2 else { return nil }
    let number = UInt32(isNew ? new.next : old.next)
    if isOld { (old.left, old.next) = (old.left - 1, old.next + 1) }
    if isNew { (new.left, new.next) = (new.left - 1, new.next + 1) }
    if !isNew { file.removed += 1 }
    if !isOld { file.added += 1 }
    if old.left == 0, new.left == 0 { state = .hunkOrEnd }
    lastSign = sign
    return (isOld && isNew ? .context : isNew ? .added : .removed, number)
  }

  /// Two parts, one for each direction. Each has its size, lines of up to 52 bytes in base 85, and an empty line.
  private mutating func binary(_ raw: Raw) -> Bool {
    if state == .binarySize {
      (state, binaryLine) = (.binaryData, 0)
      return raw.count <= 30 && String(decoding: raw, as: UTF8.self).wholeMatch(of: /(?:literal|delta) (?:0|[1-9][0-9]*)/) != nil
    }
    guard let first = raw.first else {
      binaryParts -= 1
      state = binaryParts == 0 ? .end : .binarySize
      return binaryLine > 0
    }
    let size =
      switch first {
      case UInt8(ascii: "A")...UInt8(ascii: "Z"): Int(first) - 64
      case UInt8(ascii: "a")...UInt8(ascii: "z"): Int(first) - 70
      default: 0
      }
    guard size > 0, binaryLine == 0 || binaryLine == 52, raw.count == 1 + (size + 3) / 4 * 5 else { return false }
    binaryLine = size
    return raw.allSatisfy { (0x21...0x7e).contains($0) && !"\"',./:[\\]".utf8.contains($0) }
  }
}
