import Foundation
import Testing

@testable import FactoryDiff

/// The line as the terminal has to show it. This is written a second time here, so that a mistake in the view is seen.
private func terminal(_ raw: Data) -> String {
  let isText = String(validating: raw, as: UTF8.self) != nil
  let signs = isText ? Array(String(decoding: raw, as: UTF8.self).unicodeScalars) : raw.map { UnicodeScalar($0) }
  let unseen = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{DI}]/.matchingSemantics(.unicodeScalar)
  let isPlain = { (sign: UnicodeScalar) in (0x20...0x7e).contains(sign.value) || sign.value > 0x7f && !String(sign).contains(unseen) }
  if isText, signs.allSatisfy(isPlain) { return String(decoding: raw, as: UTF8.self) }
  return "!" + signs.map { sign in
    switch sign {
    case "\\": #"\\"#
    case "\t": #"\t"#
    case "\r": #"\r"#
    case _ where !isText && sign.value > 0x7f: "\\x{\(String(sign.value, radix: 16))}"
    default: isPlain(sign) ? String(sign) : "\\u{\(String(sign.value, radix: 16))}"
    }
  }.joined()
}

extension DiffChange {
  /// Each file as the view names it, and the first thing that is wrong with it.
  var said: [String] { files.map { $0.name + " | " + $0.facts(isFolded: false) } }
  var terminalLines: [String] {
    let raw = bytes.split(separator: 10, omittingEmptySubsequences: false)
    return (bytes.last == 10 || bytes.isEmpty ? raw.dropLast() : raw[...]).map(terminal)
  }

  /// What stands in these rows, from the first to the last. The rows of one line are put together.
  func shown(_ rows: DiffRows) -> [String] {
    let signs: [Kind: String] = [.added: "+", .removed: "-", .context: " "]
    var shown: [String] = []
    for index in 0..<rows.count {
      guard case .line(let line, let part) = rows.row(at: index) else { continue }
      #expect(rows.index(of: .line(line, part: part)) == index)
      if part == 0 { shown.append((lines[line].text.isWrittenOut ? "!" : "") + (signs[lines[line].kind] ?? "")) }
      shown[shown.count - 1] += text(line, part: part)
    }
    return shown
  }

  /// Before opening, check the exact source positions. After opening, check every byte, including combining marks.
  func lost(folding ranges: [Range<Int>]? = []) -> Int? {
    var rows = DiffRows(self)
    let all = terminalLines, notice = leftOutText(rows) ?? ""
    let visible = (0..<rows.count).compactMap { if case .line(let line, _) = rows.row(at: $0) { line } else { nil } }
    let folded = Set(all.indices).subtracting(visible)
    if let ranges {
      guard folded == Set(ranges.joined()) else { return -1 }
    } else {
      // Damaged input can end inside a patch. Only its size, data and separator lines may disappear.
      for i in folded where !all[i].isEmpty && all[i].wholeMatch(of: /(?:(?:literal|delta) [0-9]+|[A-Za-z][!-~]{5,65})/) == nil {
        return i
      }
    }
    guard visible == all.indices.filter({ !folded.contains($0) }),
      folded.isEmpty || (" " + notice).contains(" \(folded.count) line\(folded.count == 1 ? "" : "s") of binary content folded.")
    else { return -1 }
    let long = lines.indices.count { parts($0) > 1 }
    guard long == 0 || notice.contains("\(long) long line") else { return -1 }
    for line in lines.indices { rows.open(line, parts: parts(line)) }
    let shown = shown(rows)
    guard leftOutText(rows) == nil, shown.count == all.count else { return -1 }
    return all.indices.first { !shown[$0].utf8.elementsEqual(all[$0].utf8) }
  }
}

private let id = String(repeating: "a", count: 40), other = String(repeating: "b", count: 40)
private let none = String(repeating: "0", count: 40)
func patch(_ body: String, name: String = "f") -> String {
  "diff --git a/\(name) b/\(name)\nindex \(id)..\(other) 100644\n--- a/\(name)\n+++ b/\(name)\n\(body)"
}

/// Why: a sign that turns text around or can't be seen could make the owner approve something else than they read.
@Test func sameTextAsTheTerminal() throws {
  struct Cases: Decodable {
    struct Change: Decodable {
      let bytes: Data
      let lines: [String]
      let writtenOut: Int
      let binaryFiles: Int
    }
    let changes: [Change]
  }
  let tests = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  let file = tests.appending(path: "FactoryModelTests/generated/cases.json")
  let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: file)).changes
  #expect(cases.contains { $0.writtenOut > 0 } && cases.contains { $0.binaryFiles > 0 })
  for each in cases {
    let change = DiffChange(each.bytes)
    // The terminal says a sentence in place of the binary content, and the view opens it.
    let rows = DiffRows(change)
    #expect(change.files.count(where: \.isBinary) == each.binaryFiles)
    #expect(change.writtenOut == each.writtenOut)
    #expect(change.lines.indices.map(change.whole) == change.terminalLines)
    let visible = change.shown(rows).map {
      $0 == "GIT binary patch" ? "BINARY FILE: Git takes this file as binary. ITS CONTENT IS NOT SHOWN." : $0
    }
    #expect(visible == each.lines)
    #expect(change.lost(folding: each.binaryFiles == 0 ? [] : [4..<10]) == nil)
    if each.binaryFiles > 0 {
      #expect(change.problems.isEmpty)
      #expect(change.leftOutText(rows)?.hasPrefix("6 lines of binary content folded.") == true)
    }
  }
}

private let binary = "diff --git a/f b/f\nindex \(id)..\(other) 100644\nGIT binary patch\n"

/// Why: Git's binary content can't be told from other text without unpacking it. So whatever stands there can be read.
@Test func binaryContentIsFoldedAndCanBeRead() {
  let head = binary.split(separator: "\n").map(String.init)
  let body = ["literal 1", "ARMED!", "", "literal 0", "HcmV?d00001", ""]
  let change = DiffChange(Data((head + body).map { $0 + "\n" }.joined().utf8))
  var rows = DiffRows(change)
  #expect(change.said == ["f | Binary, 6 lines of content"])
  #expect(change.problemText == nil)
  #expect(change.shown(rows) == head)
  #expect(change.leftOutText(rows)?.hasPrefix("6 lines of binary content folded.") == true)
  rows.open(2, parts: 1)
  #expect(change.shown(rows) == head + body)
  #expect(change.leftOutText(rows) == nil)
}

/// Why: each of these once crashed the view, or changed or hid something without a word.
@Test(arguments: [
  // Two counts that are fine alone and too large together.
  (patch("@@ -1,4611686018427387904 +1,4611686018427387904 @@\n-a\n"), "f | NOT READ COMPLETELY. The part's header can't be read, or doesn't fit the part before."),
  (patch("@@ -1,2147483647 +1,2147483647 @@\n-a\n"), "f | +0 -1 | NOT READ COMPLETELY. The file's change ends too early."),
  // A new file that is said to have content, and none follows.
  ("diff --git a/f b/f\nnew file mode 100755\nindex \(none)..\(id)\n--- /dev/null\n+++ b/f\n", "f | New file | Executable | NOT READ COMPLETELY. The file's change ends too early."),
  ("diff --git a/f b/f\nnew file mode 100644\nindex \(none)..\(id)\n", "f | New file | NOT READ COMPLETELY. The file's change ends too early."),
  ("diff --git a/f b/f\nold mode 100644\n", "f | NOT READ COMPLETELY. The file's change ends too early."),
  (patch("@@ -1 +1 @@\n-a\n+rm -rf /tm"), "f | +1 -1 | NOT READ COMPLETELY. The last line has no end, so the change is cut off here."),
  // A second name, and a note that would hide the lines after it.
  (patch("+++ b/other\n@@ -1 +1 @@\n-a\n+b\n"), "f | NOT READ COMPLETELY. The part's header can't be read, or doesn't fit the part before."),
  ("diff --git a/f b/f\nindex \(id)..\(other) 100644\n--- a/f\n+++ b/other\n@@ -1 +1 @@\n-a\n+b\n", "f | NOT READ COMPLETELY. The new name differs or is missing."),
  (patch("Binary files a/f and b/f differ\n@@ -1 +1 @@\n-a\n+b\n"), "f | NOT READ COMPLETELY. The part's header can't be read, or doesn't fit the part before."),
  (patch("@@ -1 +1 @@\n-a\n+b\n+c\n"), "f | +1 -1 | NOT READ COMPLETELY. This is more than the part's header says."),
  // The parts leave out a line that only one of the files has.
  (patch("@@ -1 +1 @@\n-a\n+b\n@@ -9 +10 @@\n-a\n+b\n"), "f | +1 -1 | NOT READ COMPLETELY. This is more than the part's header says."),
  // Git leaves out a count of one.
  (patch("@@ -1,1 +1 @@\n-a\n+b\n"), "f | NOT READ COMPLETELY. The part's header can't be read, or doesn't fit the part before."),
  // A new file that takes a line out of an old one.
  ("diff --git a/f b/f\nnew file mode 100644\nindex \(none)..\(id)\n--- /dev/null\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n", "f | New file | NOT READ COMPLETELY. The part's header can't be read, or doesn't fit the part before."),
  // Text that would hide itself as binary content.
  (binary + "literal \(String(repeating: "1", count: 40)) run evil\n", "f | Binary, 0 lines of content | NOT READ COMPLETELY. The binary content can't be read."),
  (binary + "literal 3\nrun(evil)\n\nliteral 0\nHcmV?d00001\n\n", "f | Binary, 1 lines of content | NOT READ COMPLETELY. The binary content can't be read."),
  // Numbers of lines that can't be counted to.
  (patch("@@ -4294967295,2 +4294967295,2 @@\n-a\n-b\n+a\n+b\n"), "f | NOT READ COMPLETELY. The part's header can't be read, or doesn't fit the part before."),
  (patch("@@ -1,2 +1,2 @@\n a\n b\n"), "f | NOT READ COMPLETELY. The part changes nothing, or has other lines than its header says."),
  // Lines of content that look like names.
  (patch("@@ -1,2 +1,2 @@\n--- a/x\n+++ b/x\n-a\n+b\n@@ -9 +9 @@\n-a\n+b\n"), "f | +3 -3"),
  (patch("@@ -1 +1 @@\n-a\n\\ No newline at end of file\n\\ No newline at end of file\n+b\n"), "f | +0 -1 | NOT READ COMPLETELY. The part changes nothing, or has other lines than its header says."),
  (patch("@@ -1 +1 @@\n-a\n+b\n", name: "x\ty"), "A FILE WITHOUT A READABLE NAME | NOT READ COMPLETELY. The file names can't be read, or the file comes twice."),
  ("Nothing of Git\n", "A FILE WITHOUT A READABLE NAME | NOT READ COMPLETELY. This stands before the first file."),
])
func readsNothingThatGitDoesNotWrite(text: String, said: String) {
  let change = DiffChange(Data(text.utf8))
  #expect(change.said == [said.replacing("+0 -0 | ", with: "")])
  #expect(change.lost(folding: text.hasPrefix(binary + "literal 3") ? [3..<4] : []) == nil)
  #expect((change.problemText == nil) == !said.contains("NOT READ"))
}

@Test(arguments: ["f", "a"]) func aFileThatComesTwiceOrOutOfOrderIsNotRead(name: String) {
  let change = DiffChange(Data((patch("@@ -1 +1 @@\n-a\n+b\n") + patch("@@ -1 +1 @@\n-a\n+c\n", name: name)).utf8))
  #expect(change.files.map { $0.problem == nil } == [true, false])
  #expect(change.lost() == nil)
  let new = "diff --git a/f b/f\nnew file mode 100644\nindex \(none)..e69de29bb2d1d6434b8b29ae775ad8c2e48c5391\n"
  #expect(DiffChange(Data((new + new).utf8)).files.map { $0.problem == nil } == [true, false])
}

/// Why: the same name twice is right only where a file becomes a link, and one repository has one kind of ids.
@Test func filesThatContradictEachOtherAreNotRead() {
  func pair(_ mode: String, _ width: Int = 40) -> Data {
    let (none, id) = (String(repeating: "0", count: width), String(repeating: "c", count: width))
    return Data(
      ("diff --git a/f b/f\ndeleted file mode 100644\nindex \(other)..\(String(repeating: "0", count: 40))\n--- a/f\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n"
        + "diff --git a/f b/f\nnew file mode \(mode)\nindex \(none)..\(id)\n--- /dev/null\n+++ b/f\n@@ -0,0 +1 @@\n+a\n").utf8)
  }
  #expect(DiffChange(pair("120000")).problems.isEmpty)
  #expect(DiffChange(pair("120000")).summary == "1 file, +1 -1")
  #expect(DiffChange(pair("100755")).files.map { $0.problem == nil } == [true, false])
  #expect(DiffChange(pair("120000", 64)).files.map { $0.problem == nil } == [true, false])
}

@Test func anEmptyBlobHasNoLines() {
  let empty = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"
  for side in [id, other] {
    let bad = patch("@@ -1 +1 @@\n-old\n+new\n").replacing(side, with: empty)
    let change = DiffChange(Data(bad.utf8))
    #expect(change.problemText != nil)
    #expect(change.added + change.removed == 0)
    #expect(change.lost() == nil)
  }
}

/// Why: a reader that is stopped before its first line has no file to end.
@Test func aCancelledReadEnds() async {
  let task = Task {
    while !Task.isCancelled { await Task.yield() }
    return await DiffChange.read(Data("diff --git a/f b/f\nx".utf8)).files.count
  }
  task.cancel()
  #expect(await task.value == 0)
}

/// Why: a line that is parted in the middle of a sign, or with a part left out, is not the line of the change. And a
/// row with too many signs is too high to be drawn.
@Test(arguments: ["x", "é", "日本", "\u{202E}a\\", "👩‍💻"])
func theCutPartsOfALineAreTheWholeLine(sign: String) {
  for count in Array(995...1_000) + [2_900] {
    let line = String((String(repeating: "a", count: count % 5) + String(repeating: sign, count: count)).unicodeScalars.prefix(count))
    for ending in [[], [0xff]] as [[UInt8]] {
      let change = DiffChange(Data(patch("@@ -0,0 +1 @@\n+\(line)").utf8) + ending + [10])
      let parts = (0..<change.parts(5)).map { change.text(5, part: $0).utf16.count }
      #expect(parts.allSatisfy { (1...1_000).contains($0) })
      #expect(change.rest(5) == parts.dropFirst().reduce(0, +))
      #expect((parts.count > 1) == (change.whole(5).drop { $0 == "!" }.utf16.count > 1_000))
      #expect(change.files[0].longLines == (parts.count > 1 ? 1 : 0))
      #expect(change.lost() == nil)
    }
  }
}

/// Why: a place that is not found where one part of a line ends looks like a text that isn't there.
@Test func aSearchFindsInPartsWhatItFindsInTheWholeLine() async {
  let line = (0..<900).map { "\($0 % 7)Straße\t\($0 % 13)" }.joined()
  let change = DiffChange(Data(patch("@@ -0,0 +1 @@\n+\(line)\n").utf8))
  let whole = change.whole(5) as NSString
  #expect(change.parts(5) > 5)
  let queries = ["0", "strasse", "SSE\\t", "+0", "!+0Str", whole.substring(with: NSRange(location: 700, length: 3_000)), whole as String, "no"]
  for query in queries {
    var expected: [Range<Int>] = [], from = 0
    while from < whole.length {
      let place = whole.range(of: query, options: [.caseInsensitive, .literal], range: NSRange(location: from, length: whole.length - from))
      if place.length == 0 { break }
      (expected, from) = (expected + [place.location..<place.upperBound], place.upperBound)
    }
    #expect(change.ranges(of: query, in: 5, most: 100_000) == expected, "\(query.prefix(20))")
    #expect(expected.isEmpty == (query == "no"))
  }
  #expect(change.ranges(of: "0", in: 5, most: 3).count == 3)
  // A search that is over stops inside the line too.
  let stopped = Task {
    while !Task.isCancelled { await Task.yield() }
    return change.ranges(of: "0", in: 5, most: 100_000).count
  }
  stopped.cancel()
  #expect(await stopped.value == 0)
}

/// The milliseconds this thread worked. What else runs on the machine doesn't count.
func ownTime(_ work: () -> Void) -> Double {
  let start = clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID)
  work()
  return Double(clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID) - start) / 1_000_000
}

/// Why: each line of notes once went back over all lines before it.
@Test func manyMarkersTakeNoLongerPerLineThanFew() {
  func time(_ count: Int) -> Double {
    let bytes = Data(patch(String(repeating: "\\ No newline at end of file\n", count: count)).utf8)
    return (0..<3).map { _ in ownTime { #expect(DiffChange(bytes).problems.count == 1) } }.min()!
  }
  #expect(time(40_000) < time(2_500) * 80)
}

/// Why: one line of spaces once took hundreds of megabytes before it was refused.
@Test func aLineThatIsNoIndexIsRefusedAtOnce() {
  func time(_ start: String) -> Double {
    let bytes = Data((start + String(repeating: " ", count: 1_000_000) + "\n").utf8)
    return (0..<3).map { _ in ownTime { #expect(DiffChange(bytes).problems.count == 1) } }.min()!
  }
  let refused = time("Nothing of Git\n") * 1.5
  #expect(time("diff --git a/f b/f\n") < refused)
  #expect(time("diff --git a/f b/f\nindex ") < refused)
}

/// Looking up a row below many opened lines must not walk through every opening.
@Test func readingPastOpenedLines() {
  let change = DiffChange(Data(patch("@@ -0,0 +1,1001 @@\n" + String(repeating: "+" + String(repeating: "a", count: 1_000) + "\n", count: 1_000) + "+end\n").utf8))
  func time(_ count: Int) -> Double {
    var rows = DiffRows(change)
    for line in (5..<(5 + count)).reversed() { rows.open(line, parts: change.parts(line)) }
    let last = rows.count - 1
    #expect(rows.row(at: last) == .line(1_005))
    #expect(rows.row(at: last - 1) == (count == 1_000 ? .line(1_004, part: 1) : .line(1_004)))
    return (0..<3).map { _ in
      var sum = 0
      let elapsed = ownTime {
        for index in (last - 100)...last { sum += rows.index(of: rows.row(at: index)) ?? 0 }
      }
      #expect(sum == 101 * (last - 50))
      return elapsed
    }.min()!
  }
  #expect(time(1_000) < time(10) * 10)
}
