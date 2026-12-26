import Foundation

/// The stored change as lines. No sign of it can turn the text around or hide a line. It answers like the terminal's
/// `change-text.ts`, and a test holds it to that.
struct ChangeText {
  static let binary = "BINARY FILE: Git takes this file as binary. ITS CONTENT IS NOT SHOWN."
  private(set) var lines: [String] = []
  /// Lines with signs or bytes that are written out.
  private(set) var writtenOut = 0
  /// Files whose content is not shown.
  private(set) var binaryFiles = 0

  init(_ bytes: Data) {
    var isEncoded = false
    bytes.withUnsafeBytes { (all: UnsafeRawBufferPointer) in
      var start = 0
      while start < all.count {
        let end = all[start...].firstIndex(of: 10) ?? all.count
        let (line, changed) = Self.line(all[start..<end])
        start = end + 1
        if line.hasPrefix("diff --git ") { isEncoded = false }
        if isEncoded { continue }
        if line == "GIT binary patch" {
          isEncoded = true
          binaryFiles += 1
          lines.append(Self.binary)
          continue
        }
        if changed { writtenOut += 1 }
        lines.append(line)
      }
    }
  }

  /// One line. Bytes that are no UTF-8 are written out too, because a replacement sign would hide them. A line with
  /// something written out starts with `!`, and its own backslashes are doubled. All others stay as they are.
  private static func line(_ bytes: Slice<UnsafeRawBufferPointer>) -> (String, changed: Bool) {
    if bytes.allSatisfy({ (0x20...0x7e).contains($0) }) { return (String(decoding: bytes, as: UTF8.self), false) }
    if let text = String(validating: bytes, as: UTF8.self) {
      return text.unicodeScalars.contains(where: isUnseen) ? ("!" + writeOut(text, doubling: true), true) : (text, false)
    }
    var text = "!"
    for byte in bytes {
      if byte >= 0x80 {
        text += "\\x{\(String(byte, radix: 16))}"
      } else {
        text += writeOut(String(UnicodeScalar(byte)), doubling: true)
      }
    }
    return (text, true)
  }


  fileprivate static func writeOut(_ text: String, doubling: Bool) -> String {
    var out = String.UnicodeScalarView()
    for sign in text.unicodeScalars {
      switch sign {
      case "\\" where doubling: out.append(contentsOf: "\\\\".unicodeScalars)
      case "\t": out.append(contentsOf: "\\t".unicodeScalars)
      case "\r": out.append(contentsOf: "\\r".unicodeScalars)
      case _ where isUnseen(sign): out.append(contentsOf: "\\u{\(String(sign.value, radix: 16))}".unicodeScalars)
      default: out.append(sign)
      }
    }
    return String(out)
  }

  /// Control and direction characters, and every other sign that Unicode lets a screen leave out.
  fileprivate static func isUnseen(_ sign: UnicodeScalar) -> Bool {
    if sign.value < 0x7f { return sign.value < 0x20 }
    let properties = sign.properties
    switch properties.generalCategory {
    case .control, .format, .lineSeparator, .paragraphSeparator: return true
    default: return properties.isDefaultIgnorableCodePoint
    }
  }
}

/// Somebody else's text for a line of its own: its line ends and its unseen and direction characters are written out.
public func written(_ text: String) -> String {
  text.unicodeScalars.contains(where: ChangeText.isUnseen) ? ChangeText.writeOut(text, doubling: false) : text
}
