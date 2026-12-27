import Foundation

/// How the bytes of a line are shown. The rules and the marks are those of the terminal's `change-text.ts`, and a test
/// holds them together: a line with something written out has the mark `!`, and its own backslashes are doubled.
enum DiffText: UInt8, Sendable {
  case ascii
  /// Shown as it is, but some signs may be wider than others.
  case plain
  /// Has unseen or direction characters. They are written out.
  case written
  /// Is no UTF-8. All bytes from 0x80 on are written out.
  case bytes

  static let mark = "!"
  var isWrittenOut: Bool { self == .written || self == .bytes }

  init(of line: Slice<UnsafeRawBufferPointer>) {
    if line.allSatisfy({ (0x20...0x7e).contains($0) }) {
      self = .ascii
    } else if let text = String(validating: line, as: UTF8.self) {
      self = text.unicodeScalars.contains(where: Self.isUnseen) ? .written : .plain
    } else {
      self = .bytes
    }
  }

  /// The text without its mark. Any part of a line between two of its `cuts` gives that part of the whole text.
  func shown(_ part: Slice<UnsafeRawBufferPointer>) -> String {
    switch self {
    case .ascii, .plain: return String(decoding: part, as: UTF8.self)
    case .written:
      var out = ""
      for sign in String(decoding: part, as: UTF8.self).unicodeScalars { Self.write(sign, to: &out) }
      return out
    case .bytes:
      var out = ""
      for byte in part {
        if byte < 0x80 {
          Self.write(UnicodeScalar(byte), to: &out)
        } else {
          out += "\\x{\(String(byte, radix: 16))}"
        }
      }
      return out
    }
  }

  /// Where a part of a line begins: in the bytes of the line, and in its shown text in UTF-16 units.
  struct Cut: Sendable {
    var byte = 0
    var shown = 0
  }

  /// Parts a line so that each part shows at most `most` units and no sign is broken. The last place is the end.
  func cuts(_ line: Slice<UnsafeRawBufferPointer>, most: Int) -> [Cut] {
    var cuts = [Cut()], next = Cut()
    // One byte is at most 6 units, as in `\x{ff}`.
    if line.count * (self == .ascii ? 1 : 6) <= most { return [Cut(), Cut(byte: line.count)] }
    while next.byte < line.count {
      let start = line.startIndex + next.byte
      var end = self == .ascii ? min(start + most, line.endIndex) : start + 1
      while self != .bytes, end < line.endIndex, line[end] & 0xC0 == 0x80 { end += 1 }
      let size = self == .ascii ? end - start : shown(line[start..<end]).utf16.count
      if next.shown + size > cuts[cuts.count - 1].shown + most { cuts.append(next) }
      next = Cut(byte: next.byte + end - start, shown: next.shown + size)
    }
    return cuts + [next]
  }

  /// A file's name for its heading, and whether it is written out. A name with a space at an end, with a sign that
  /// looks like a space, or with letters from right to left stands in quotes and has such signs written out.
  static func name(_ raw: Slice<UnsafeRawBufferPointer>) -> (String, Bool) {
    let text = DiffText(of: raw), shown = text.shown(raw)
    let signs = shown.unicodeScalars
    guard [signs.first, signs.last].contains(" ") || signs.first == "\"" || signs.contains(where: isUnclear) else {
      return (shown, text.isWrittenOut)
    }
    var out = "\""
    for sign in signs {
      if sign == "\"" || sign == "\\" && !text.isWrittenOut { out += "\\" }
      if isUnclear(sign) { out += code(sign) } else { out.unicodeScalars.append(sign) }
    }
    return (out + "\"", true)
  }

  private static func isUnclear(_ sign: UnicodeScalar) -> Bool {
    switch sign.value {
    case ..<0x80: false
    case 0x590...0x8ff, 0xfb1d...0xfdff, 0xfe70...0xfeff, 0x10800...0x10fff, 0x1e800...0x1efff: true
    default: sign.properties.isWhitespace
    }
  }

  private static func code(_ sign: UnicodeScalar) -> String { "\\u{\(String(sign.value, radix: 16))}" }

  private static func write(_ sign: UnicodeScalar, to out: inout String) {
    switch sign {
    case "\\": out += "\\\\"
    case "\t": out += "\\t"
    case "\r": out += "\\r"
    case _ where isUnseen(sign): out += code(sign)
    default: out.unicodeScalars.append(sign)
    }
  }

  /// Control and direction characters, and every other sign that Unicode lets a screen leave out.
  private static func isUnseen(_ sign: UnicodeScalar) -> Bool {
    if sign.value < 0x7f { return sign.value < 0x20 }
    let properties = sign.properties
    switch properties.generalCategory {
    case .control, .format, .lineSeparator, .paragraphSeparator: return true
    default: return properties.isDefaultIgnorableCodePoint
    }
  }
}

/// A file name in the form Git writes it: in quotes and with C escapes when it has a sign that needs them.
enum GitName {
  private static let short: [UInt8: UInt8] = [
    7: UInt8(ascii: "a"), 8: UInt8(ascii: "b"), 9: UInt8(ascii: "t"), 10: UInt8(ascii: "n"), 11: UInt8(ascii: "v"),
    12: UInt8(ascii: "f"), 13: UInt8(ascii: "r"), 34: 34, 92: 92,
  ]
  private static let long = Dictionary(uniqueKeysWithValues: short.map { ($1, $0) })
  private static let quote = UInt8(ascii: "\""), backslash = UInt8(ascii: "\\")

  /// The bytes of the name, or nothing when Git would not have written it like this.
  static func read(_ token: some Collection<UInt8>) -> [UInt8]? {
    var name: [UInt8] = []
    var rest = token.first == quote ? token.dropFirst().dropLast() : token[...]
    while let byte = rest.popFirst() {
      guard byte == backslash else {
        name.append(byte)
        continue
      }
      guard let next = rest.first else { return nil }
      if let sign = long[next] {
        name.append(sign)
        rest.removeFirst()
      } else {
        name.append(rest.prefix(3).reduce(0) { $0 &* 8 &+ ($1 &- 48) })
        rest = rest.dropFirst(3)
      }
    }
    return write(name).elementsEqual(token) ? name : nil
  }

  static func write(_ name: [UInt8]) -> [UInt8] {
    var out: [UInt8] = []
    for byte in name {
      if let sign = short[byte] {
        out += [backslash, sign]
      } else if (0x20..<0x7f).contains(byte) {
        out.append(byte)
      } else {
        out += [backslash, 48 + byte >> 6, 48 + (byte >> 3) & 7, 48 + byte & 7]
      }
    }
    return out.count == name.count ? out : [quote] + out + [quote]
  }
}
