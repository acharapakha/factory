#if os(macOS)
  import Foundation
  import Testing

  @testable import FactoryDiff

  /// A repository made of names and contents only, so that a name can have any byte.
  private struct Repository {
    typealias Tree = [(name: String, mode: String, content: Data)]
    let folder = URL.temporaryDirectory.appending(path: "diff-\(UUID().uuidString)")

    init(format: String) throws {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      _ = try git(["init", "-q", "--bare", "--template=", "--object-format=\(format)"])
    }

    func git(_ arguments: [String], _ input: Data = Data(), index: String = "index") throws -> Data {
      let process = Process(), (input_, output) = (folder.appending(path: "input"), Pipe())
      try input.write(to: input_)
      process.executableURL = URL(filePath: "/usr/bin/env")
      process.arguments = ["git", "-c", "core.hooksPath=/dev/null"] + arguments
      process.currentDirectoryURL = folder
      process.environment = [
        "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin", "HOME": "/nonexistent", "LC_ALL": "C",
        "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_ATTR_NOSYSTEM": "1", "GIT_DIR": folder.path,
        "GIT_INDEX_FILE": folder.appending(path: index).path,
      ]
      process.standardInput = try FileHandle(forReadingFrom: input_)
      process.standardOutput = output
      try process.run()
      let answer = try output.fileHandleForReading.readToEnd() ?? Data()
      process.waitUntilExit()
      try #require(process.terminationStatus == 0)
      return answer
    }

    /// The same call as the factory's own in `packages/features/session/src/activities/host/git.ts`.
    func diff(_ old: Tree, _ new: Tree) throws -> Data {
      func write(_ tree: Tree, _ index: String) throws -> String {
        for file in tree {
          let id = String(decoding: try git(["hash-object", "-w", "--stdin"], file.content), as: UTF8.self).dropLast()
          _ = try git(["update-index", "--add", "-z", "--index-info"], Data("\(file.mode) \(id)\t\(file.name)\0".utf8), index: index)
        }
        return String(String(decoding: try git(["write-tree"], index: index), as: UTF8.self).dropLast())
      }
      let trees = [try write(old, "old"), try write(new, "new")]
      return try git(
        ["diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--ignore-submodules=none", "--binary", "--full-index"]
          + trees + ["--"])
    }
  }

  private let numbers = (1...60).map { "line \($0)\n" }.joined()
  private let picture = Data((0..<900).map { UInt8(truncatingIfNeeded: $0 &* $0 &* 31 &+ $0 >> 3) })
  private func text(_ text: String) -> Data { Data(text.utf8) }
  private let old: Repository.Tree = [
    ("both.sh", "100644", text("a\nb\n")), ("end", "100644", text("a\nb")), ("gone", "100644", text("x\n")),
    ("gone-empty", "100644", Data()), ("kind", "100644", text("text\n")), ("link", "120000", text("old/place")),
    ("mode.sh", "100755", text("same\n")), ("parts", "100644", text(numbers)), ("picture", "100644", picture),
    ("-- a/x", "100644", text("-- a\n")), ("was-empty", "100644", Data()), ("bytes", "100644", Data([0xff, 10])),
    ("plain/foo", "100644", text("1\n")), ("plain.txt", "100644", text("1\n")),
  ]
  private let new: Repository.Tree = [
    ("both.sh", "100755", text("a\nc\n")), ("end", "100644", text("a\nb\n")), ("kind", "120000", text("text")),
    ("link", "120000", text("new/place")), ("mode.sh", "100644", text("same\n")),
    ("parts", "100644", text(numbers.replacing("line 7\n", with: "").replacing("line 40\n", with: "one\n\ntwo\t\n"))),
    ("picture", "100644", picture + picture.reversed()), ("-- a/x", "100644", text("++ b\n")), ("was-empty", "100644", text("x\r\n")),
    ("bytes", "100644", Data([0xc3, 0x28, 0xfe, 10])), ("new.sh", "100755", text("#!/bin/sh")), ("new-empty", "100644", Data()),
    ("new-picture", "100644", picture.prefix(300)), ("with space", "100644", text("1\n")), ("tab\tand \\ and \"", "100644", text("1\n")),
    ("foo\u{8}ar", "100644", text("1\n")), ("foobar", "100644", text("1\n")), ("bell\u{7}\u{b}\u{c}\r\n\u{1b}", "100644", text("1\n")),
    ("ünï \u{202E}", "100644", text("1\n")), ("!x\\ty", "100644", text("1\n")), ("!x\ty", "100644", text("1\n")),
    ("a b/a b", "100644", text("1\n")), ("long", "100644", text(String(repeating: "é\t", count: 1_500) + "\n")),
    ("plain/foo", "100644", text("2\n")), ("plain.txt", "100644", text("2\n")), (" ", "100644", text("1\n")),
    ("run.sh ", "100644", text("1\n")), ("a\u{a0}b", "100644", text("1\n")), ("אב/x", "100644", text("1\n")),
    ("\"run.sh \"", "100644", text("1\n")),
  ]

  @Test(arguments: ["sha1", "sha256"])
  func readsAllThatGitWrites(format: String) throws {
    let change = DiffChange(try Repository(format: format).diff(old, new))
    let one = "New file | +1 -0", written = "\(one) | The name is written out"
    let raw = change.terminalLines
    let sizes = raw.indices.filter { raw[$0] == "GIT binary patch" }.map { raw[$0...].firstIndex { $0.hasPrefix("diff --git ") }! - $0 - 1 }
    #expect(sizes.count == 2 && sizes.allSatisfy { $0 > 5 })
    #expect(
      change.said == [
        "\" \" | \(written)",
        "!x\\ty | \(one) | The name is written out", "!x\\ty | \(one)", "\"\\\"run.sh \\\"\" | \(written)", "-- a/x | +1 -1", "a b/a b | \(one)", "\"a\\u{a0}b\" | \(written)",
        "bell\\u{7}\\u{b}\\u{c}\\r\\u{a}\\u{1b} | \(one) | The name is written out",
        "both.sh | Now executable | +1 -1", "bytes | +1 -1", "end | +1 -1",
        "foo\\u{8}ar | \(one) | The name is written out", "foobar | \(one)", "gone | Deleted file | +0 -1",
        "gone-empty | Deleted file", "kind | Deleted file | +0 -1", "kind | New file | Symbolic link | +1 -0",
        "link | Symbolic link | +1 -1", "long | \(one)", "mode.sh | No longer executable", "new-empty | New file",
        "new-picture | New file | Binary, \(sizes[0]) lines of content",
        "new.sh | New file | Executable | +1 -0", "parts | +3 -2",
        "picture | Binary, \(sizes[1]) lines of content", "plain.txt | +1 -1",
        "plain/foo | +1 -1", "\"run.sh \" | \(written)", "tab\\tand \\\\ and \" | \(one) | The name is written out", "was-empty | +1 -0",
        "with space | \(one)", "ünï \\u{202e} | \(written)", "\"\\u{5d0}\\u{5d1}/x\" | \(written)",
      ])
    #expect(change.lost == nil)
    // One file became a link, so it stands there twice. Two others only look the same.
    #expect(change.summary.hasPrefix("\(change.files.count - 1) files, "))
    let folded = Set(change.shown(DiffRows(change)).filter { $0.hasPrefix("literal ") || $0.hasPrefix("delta ") })
    #expect(folded.isEmpty)
    let parts = change.files.first { $0.name == "parts" }!.lines.filter { change.lines[$0].kind == .added || change.lines[$0].kind == .removed }
    #expect(parts.map { change.lines[$0].number } == [7, 40, 39, 40, 41])
  }

  /// Why: a change that is cut off must not look whole. The places in `whole` are those where the text alone can't tell,
  /// because Git could have written just that. There only the digest of the bytes helps, which the caller has checked.
  @Test func everyCutIsNoticed() throws {
    let bytes = try Repository(format: "sha1").diff(old, new)
    let change = DiffChange(bytes)
    var whole: Set<Int> = [0, bytes.count]
    for (index, line) in change.lines.enumerated() where index > 0 {
      let text = change.whole(index), before = change.lines[index - 1].kind
      let isNextPart = line.kind == .hunk && [.added, .removed, .context, .noLineEnd].contains(before)
      let isAfterMode = text.hasPrefix("index ") && change.whole(index - 1).hasPrefix("new mode ")
      let isLastNote = line.kind == .noLineEnd && change.whole(index + 1).hasPrefix("diff --git ")
      if text.hasPrefix("diff --git ") || isNextPart || isAfterMode || isLastNote { whole.insert(line.start) }
    }
    // Within a line it makes no difference where, so its first, middle and last sign stand for all.
    for (index, line) in change.lines.enumerated() {
      let length = (index + 1 < change.lines.count ? change.lines[index + 1].start : bytes.count) - 1 - line.start
      for end in Set([0, 1, length / 2, length]).map({ line.start + $0 }) {
        let cut = DiffChange(bytes.prefix(end))
        #expect((cut.problemText == nil) == whole.contains(end), "cut at \(end)")
        #expect(cut.lost == nil, "cut at \(end)")
      }
    }
  }

  /// Why: whatever happens to the bytes, the view must not stop, and must not leave out a line without a word.
  @Test func noDamageHidesALine() throws {
    let bytes = try Repository(format: "sha1").diff(old, new)
    let lines = bytes.split(separator: 10, omittingEmptySubsequences: false).dropLast().map { Data($0) + [10] }
    let whole = DiffChange(bytes)
    for index in lines.indices where ![.noLineEnd, .binary].contains(whole.lines[index].kind) {
      let without = DiffChange(Data((lines[..<index] + lines[(index + 1)...]).joined()))
      #expect(without.problemText != nil, "without line \(index)")
    }
    let pieces = [
      "\n", "\\ No newline at end of file\n", "+++ b/other\n", "--- a/other\n", "GIT binary patch\n", "literal 5\n", "@@ -1 +1 @@\n",
      "@@ -1,9999999999 +1,9999999999 @@\n", "old mode 100644\n", "new mode 100755\n", "Binary files a/x and b/x differ\n",
      "diff --git a/x b/x\n", "diff --git \"a/\\777\" \"b/\\777\"\n", "diff --git \"a/\\\" \"b/\\\"\n", "diff --git \n", "\0\r\u{202E}", "\"", "\\",
    ].map { Data($0.utf8) } + [Data([0xff, 0xc3]), Data(repeating: 10, count: 50), Data(repeating: 0xf0, count: 2_100)]
    var random = SystemRandomNumberGenerator()
    let seed = UInt64.random(in: 0...UInt64.max, using: &random)
    var numbers = Seeded(state: seed)
    for round in 0..<600 {
      var damaged = bytes
      for _ in 0...Int.random(in: 0..<4, using: &numbers) where !damaged.isEmpty {
        let from = Int.random(in: 0..<damaged.count, using: &numbers)
        let to = min(damaged.count, from + Int.random(in: 0..<200, using: &numbers))
        switch Int.random(in: 0..<6, using: &numbers) {
        case 0: damaged = Data(damaged.prefix(from))
        case 1: damaged = Data(damaged.dropFirst(from))
        case 2: damaged.removeSubrange(from..<to)
        case 3: damaged[from] = UInt8.random(in: 0...255, using: &numbers)
        case 4: damaged.insert(contentsOf: damaged[from..<to], at: Int.random(in: 0...damaged.count, using: &numbers))
        default: damaged.insert(contentsOf: pieces.randomElement(using: &numbers)!, at: from)
        }
        damaged = Data(damaged)
      }
      let lost = DiffChange(damaged).lost
      #expect(lost == nil, "seed \(seed), round \(round)")
      if lost != nil { return }
    }
  }

  private struct Seeded: RandomNumberGenerator {
    var state: UInt64
    mutating func next() -> UInt64 {
      state &+= 0x9E37_79B9_7F4A_7C15
      var mixed = state
      mixed = (mixed ^ (mixed >> 30)) &* 0xBF58_476D_1CE4_E5B9
      mixed = (mixed ^ (mixed >> 27)) &* 0x94D0_49BB_1331_11EB
      return mixed ^ (mixed >> 31)
    }
  }
#endif
