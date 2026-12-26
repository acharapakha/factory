import Foundation
import Testing

@testable import FactoryDiff

extension DiffChange {
  /// Each file as the view names it, and the first thing that is wrong with it.
  var said: [String] { files.map { ($0.name ?? "?") + " | " + $0.facts(isFolded: false) } }
  var rawLines: [String] {
    let raw = bytes.split(separator: 10, omittingEmptySubsequences: false).map { [UInt8]($0) }
    return (bytes.last == 10 || bytes.isEmpty ? raw.dropLast() : raw[...]).map { line in
      line.withUnsafeBytes { DiffText(of: $0[...]).isWrittenOut ? "!" + DiffText(of: $0[...]).shown($0[...]) : String(decoding: $0, as: UTF8.self) }
    }
  }

  /// Every line of the input is shown whole in its place, or counted as left out or cut in a notice.
  var lost: [Int] {
    var rows = DiffRows(self)
    let long = files.reduce(0) { $0 + $1.longLines.count }
    let hidden = files.reduce(0) { $0 + $1.hidden.count }
    for line in files.flatMap(\.longLines) { rows.open(line, parts: parts(line)) }
    var shown: [Int: String] = [:]
    for index in 0..<rows.count {
      guard case .line(let line, let part) = rows.row(at: index) else { continue }
      #expect(rows.index(of: .line(line, part: part)) == index)
      if part == 0, lines[line].kind != .binaryNote {
        shown[line] = (lines[line].text.isWrittenOut ? "!" : "") + (lines[line].kind.hasSign ? String(whole(line).drop { $0 == "!" }.unicodeScalars.prefix(1)) : "")
      }
      shown[line, default: ""] += text(line, part: part)
    }
    let notice = leftOutText(cutLines: long) ?? ""
    #expect(long == 0 || notice.contains("\(long) long line"))
    #expect(hidden == 0 || notice.contains("\(hidden) line"))
    return rawLines.enumerated().compactMap { index, raw in
      let isShown = lines[index].kind == .binaryNote ? shown[index] == Self.binaryNote : shown[index] == raw
      return isShown || lines[index].kind == .binary ? nil : index
    } + (lines.count { $0.kind == .binary } == hidden && lines.count == rawLines.count ? [] : [-1])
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
    if each.binaryFiles > 0 {
      #expect(each.lines.contains(DiffChange.binaryNote))
    } else {
      #expect(change.lines.indices.map(change.whole) == each.lines)
      #expect(change.writtenOut == each.writtenOut)
    }
  }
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
  ("diff --git a/f b/f\nindex \(id)..\(other) 100644\nGIT binary patch\nliteral 3\nrun(evil)\n\nliteral 0\nHcmV?d00001\n\n", "f | Binary, 1 lines of its content not shown | NOT READ COMPLETELY. The binary content can't be read."),
  // Lines of content that look like names.
  (patch("@@ -1,2 +1,2 @@\n--- a/x\n+++ b/x\n-a\n+b\n@@ -9 +9 @@\n-a\n+b\n"), "f | +3 -3"),
  (patch("@@ -1 +1 @@\n-a\n\\ No newline at end of file\n\\ No newline at end of file\n+b\n"), "f | +0 -1 | NOT READ COMPLETELY. The part has other lines than its header says."),
  (patch("@@ -1 +1 @@\n-a\n+b\n", name: "x\ty"), "? | NOT READ COMPLETELY. The file names can't be read, or the file comes twice."),
  ("Nothing of Git\n", "? | NOT READ COMPLETELY. This stands before the first file."),
])
func readsNothingThatGitDoesNotWrite(text: String, said: String) {
  let change = DiffChange(Data(text.utf8))
  #expect(change.said == [said.replacing("+0 -0 | ", with: "")])
  #expect(change.lost == [])
  #expect((change.problemText == nil) == !said.contains("NOT READ"))
}

@Test(arguments: ["f", "a"]) func aFileThatComesTwiceOrOutOfOrderIsNotRead(name: String) {
  let change = DiffChange(Data((patch("@@ -1 +1 @@\n-a\n+b\n") + patch("@@ -1 +1 @@\n-a\n+c\n", name: name)).utf8))
  #expect(change.files.map { $0.problem == nil } == [true, false])
  #expect(change.lost == [])
  let new = "diff --git a/f b/f\nnew file mode 100644\nindex \(none)..e69de29bb2d1d6434b8b29ae775ad8c2e48c5391\n"
  #expect(DiffChange(Data((new + new).utf8)).files.map { $0.problem == nil } == [true, false])
}

/// Why: a line that is parted in the middle of a sign, or with a part left out, is not the line of the change.
@Test(arguments: ["x", "é", "日本", "\u{202E}a\\", "👩‍💻"])
func theCutPartsOfALineAreTheWholeLine(sign: String) {
  for shift in 0..<4 {
    let line = String(repeating: "a", count: shift) + String(repeating: sign, count: 1_500)
    for ending in [[], [0xff]] as [[UInt8]] {
      let change = DiffChange(Data(patch("@@ -0,0 +1 @@\n+\(line)").utf8) + ending + [10])
      #expect(change.files[0].longLines == (change.byteCount(5) > DiffChange.part ? [5] : []))
      #expect(change.lost == [])
    }
  }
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
