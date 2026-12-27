import Foundation

enum ChangeText {
  static func writeOut(_ text: String, doubling: Bool) -> String {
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
  static func isUnseen(_ sign: UnicodeScalar) -> Bool {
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
/// The same for a text of several lines, which keeps them.
public func writtenLines(_ text: String) -> String {
  text.replacing("\r\n", with: "\n").split(separator: "\n", omittingEmptySubsequences: false).map { written(String($0)) }
    .joined(separator: "\n")
}
