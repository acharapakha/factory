import Foundation

/// The exact change of a request, or why there is none to show.
public enum ChangeAnswer: Hashable, Sendable {
  case shown(Change)
  /// The request has no single change of files.
  case none
  /// The stored change could not be read.
  case unreadable
  /// What the factory sent is not what the request is bound to. Nothing of it is shown.
  case differs
}

/// A change, ready for a list: one element per line, and nothing left out.
public struct Change: Hashable, Sendable {
  public struct Line: Hashable, Sendable {
    public enum Kind: Hashable, Sendable { case added, removed, context, hunk, header }
    public let kind: Kind
    /// With its sign in front. Control, direction and unseen characters are written out.
    public let text: String
  }
  public struct File: Identifiable, Hashable, Sendable {
    /// Its place in the change. Git names a file twice when its kind changes.
    public let id: Int
    public let path: String
    /// Where its lines are in `lines`, its header included.
    public let lines: Range<Int>
    public let added: Int
    public let removed: Int
    public let isBinary: Bool
  }

  public let commit: String
  public let digest: Digest
  /// Exactly what the factory stored and the digest is about.
  public let bytes: Data
  public let lines: [Line]
  public let files: [File]
  /// Lines in which something is written out.
  public let writtenOut: Int

  /// Git names a file twice when its kind changes. Here it counts once.
  public var fileCount: Int {
    Set(files.map { lines[$0.lines.lowerBound].text }.filter { $0.hasPrefix("diff --git ") || $0.hasPrefix("!diff --git ") })
      .count
  }

  public var byteCount: Int { bytes.count }
  public var added: Int { files.reduce(0) { $0 + $1.added } }
  public var removed: Int { files.reduce(0) { $0 + $1.removed } }

  /// The caller has checked that the bytes have this digest. It takes a while for a long change: not on the main actor.
  public init(commit: String, digest: Digest, bytes: Data) {
    self.commit = commit
    self.digest = digest
    self.bytes = bytes
    let text = ChangeText(bytes)
    writtenOut = text.writtenOut
    (lines, files) = Self.read(text.lines)
  }

  private static func read(_ texts: [String]) -> ([Line], [File]) {
    var lines: [Line] = []
    lines.reserveCapacity(texts.count)
    var files: [File] = []
    var start = 0
    var (path, added, removed, isBinary) = ("", 0, 0, false)
    /// How many old and new lines the present part still has. A content line can look like a header, so they are counted.
    var (old, new) = (0, 0)
    func close() {
      guard start < lines.count else { return }
      files.append(
        File(
          id: files.count, path: path, lines: start..<lines.count, added: added, removed: removed, isBinary: isBinary))
    }
    for text in texts {
      // A line with something written out has one sign more in front.
      let line = text.utf8.first == UInt8(ascii: "!") ? text.dropFirst() : text[...]
      let sign = line.utf8.first
      if old > 0 || new > 0 {
        switch sign {
        case UInt8(ascii: "+"):
          (new, added) = (new - 1, added + 1)
          lines.append(Line(kind: .added, text: text))
        case UInt8(ascii: "-"):
          (old, removed) = (old - 1, removed + 1)
          lines.append(Line(kind: .removed, text: text))
        case UInt8(ascii: "\\"):
          lines.append(Line(kind: .context, text: text))
        default:
          (old, new) = (old - 1, new - 1)
          lines.append(Line(kind: .context, text: text))
        }
        continue
      }
      if line.hasPrefix("diff --git ") {
        close()
        start = lines.count
        (path, added, removed, isBinary) = (named(String(line)), 0, 0, false)
      } else if line.hasPrefix("@@ "), let counts = counts(line) {
        (old, new) = counts
        lines.append(Line(kind: .hunk, text: text))
        continue
      } else if text == ChangeText.binary || line.hasPrefix("Binary files ") {
        isBinary = true
      }
      lines.append(Line(kind: sign == UInt8(ascii: "\\") ? .context : .header, text: text))
    }
    close()
    return (lines, files)
  }

  /// `@@ -1,2 +3 @@`: a count that is left out is one.
  private static func counts(_ line: Substring) -> (Int, Int)? {
    let parts = line.split(separator: " ", maxSplits: 3)
    guard parts.count >= 3, parts[1].hasPrefix("-"), parts[2].hasPrefix("+") else { return nil }
    func count(_ part: Substring) -> Int? {
      let numbers = part.dropFirst().split(separator: ",")
      return numbers.count == 1 ? 1 : numbers.last.flatMap { Int($0) }
    }
    guard let old = count(parts[1]), let new = count(parts[2]) else { return nil }
    return (old, new)
  }

  /// `diff --git a/x b/x` names the same path twice, unless the file got another name. Then all of it is shown.
  private static func named(_ line: String) -> String {
    let names = line.dropFirst("diff --git ".count)
    let half = names.utf8.count / 2
    let first = names.prefix(names.count / 2)
    let second = names.suffix(names.count / 2)
    if names.utf8.count == 2 * half + 1, first.hasPrefix("a/"), second.hasPrefix("b/"),
      first.dropFirst(2) == second.dropFirst(2)
    {
      return String(first.dropFirst(2))
    }
    return String(names)
  }
}
