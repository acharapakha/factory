import FactoryTheme
import SwiftUI

#if canImport(AppKit)
  typealias PlatformView = NSView
  typealias PlatformColor = NSColor
  typealias PlatformFont = NSFont
#else
  typealias PlatformView = UIView
  typealias PlatformColor = UIColor
  typealias PlatformFont = UIFont
#endif

/// The colors and the font of the rows.
struct DiffLook: Equatable {
  let theme: FactoryTheme
  let size: DynamicTypeSize

  var pointSize: CGFloat { FactoryTypeStyle.code.scaledPointSize(for: size) }
  var lineHeight: CGFloat { (pointSize * FactoryTypeStyle.code.lineHeightMultiple).rounded(.up) }

  static func font(_ size: CGFloat, bold: Bool = false) -> PlatformFont {
    .monospacedSystemFont(ofSize: size, weight: bold ? .semibold : .regular)
  }
  static func width(_ text: String, _ size: CGFloat) -> CGFloat {
    (text as NSString).size(withAttributes: [.font: font(size, bold: true)]).width
  }
  /// The width of a text in signs of normal width, rounded up. It is the same for each size of the font.
  static let columns: @Sendable (String) -> Int = { Int((width($0, 100) / width("0", 100)).rounded(.up)) + 1 }
}

/// What a row shows, ready to be drawn.
struct DiffPicture {
  var number = NSAttributedString()
  /// The mark for written-out signs and Git's own sign, beside the text and never part of it.
  var sign: NSAttributedString
  var text: NSAttributedString
  var note: NSAttributedString?
  var spoken: String
  var isButton = false
  var isHeading = false
  var fill: PlatformColor
}

/// Where everything of a row stands and how high the row is, for one width. All signs of normal width are equally
/// wide and no text breaks at words, so most heights are a division and only wide signs have to be measured.
@MainActor
final class DiffLayout {
  let change: DiffChange
  let look: DiffLook
  let columns: Int
  let width: CGFloat
  let textLeft: CGFloat
  /// Where numbers would leave too little space for the text, they stand above it.
  let numberIsAbove: Bool
  let advance: CGFloat
  private let font: PlatformFont
  private let boldFont: PlatformFont
  private var measured: [DiffRows.Row: Int] = [:]

  static let inset: CGFloat = 8
  private static let headPadding: CGFloat = 10

  init(_ change: DiffChange, _ look: DiffLook, width: CGFloat) {
    (self.change, self.look, self.width) = (change, look, width)
    (font, boldFont) = (DiffLook.font(look.pointSize), DiffLook.font(look.pointSize, bold: true))
    advance = DiffLook.width("0", look.pointSize)
    let sign = Self.inset + 2.5 * advance
    let numbers = CGFloat(String(change.highestNumber).count + 1) * advance
    numberIsAbove = width - sign - numbers - Self.inset < 28 * advance
    textLeft = numberIsAbove ? sign : sign + numbers
    columns = max(8, Int((width - textLeft - Self.inset) / advance))
  }

  var textWidth: CGFloat { CGFloat(columns) * advance + 0.5 }
  func top(_ row: DiffRows.Row) -> CGFloat {
    switch row {
    case .file: Self.headPadding
    case .line(let line, let part): hasNumber(line, part) && numberIsAbove ? look.lineHeight : 0
    }
  }

  func height(_ row: DiffRows.Row, _ rows: DiffRows) -> CGFloat {
    var count = textLines(row)
    if let note = note(row, rows) { count += lines(note.utf8.count) }
    let height = top(row) + CGFloat(count) * look.lineHeight
    guard case .file = row else { return height }
    return max(height + Self.headPadding, FactoryMetrics.controlMin)
  }

  func textLines(_ row: DiffRows.Row) -> Int {
    if let known = measured[row] { return known }
    let text: String
    switch row {
    case .file: text = title(row)
    case .line(let line, let part):
      if change.parts(line) == 1 {
        let count = lines(Int(change.lines[line].columns))
        if count == 1 || !isUneven(line) { return count }
      } else if change.lines[line].text == .ascii {
        let sign = part == 0 && change.lines[line].kind.hasSign ? 1 : 0
        return lines(min(DiffChange.part, change.byteCount(line) - part * DiffChange.part) - sign)
      }
      text = change.text(line, part: part)
    }
    let isEven = text.utf8.allSatisfy { $0 < 0x80 }
    let count = isEven ? lines(text.utf8.count) : measure(string(text, .clear, bold: row.isFile))
    measured[row] = count
    return count
  }

  private func isUneven(_ line: Int) -> Bool { change.lines[line].text == .plain || change.lines[line].text == .written }
  private func lines(_ columns: Int) -> Int { max(1, (columns + self.columns - 1) / self.columns) }
  private func hasNumber(_ line: Int, _ part: Int) -> Bool { part == 0 && change.lines[line].number > 0 }
  private func measure(_ text: NSAttributedString) -> Int {
    let space = CGSize(width: textWidth, height: .greatestFiniteMagnitude)
    let box = text.boundingRect(with: space, options: .usesLineFragmentOrigin, context: nil)
    return max(1, Int((box.height / look.lineHeight).rounded(.up)))
  }

  private func string(_ text: String, _ color: PlatformColor, bold: Bool = false) -> NSAttributedString {
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byCharWrapping
    style.baseWritingDirection = .leftToRight
    (style.minimumLineHeight, style.maximumLineHeight) = (look.lineHeight, look.lineHeight)
    return NSAttributedString(
      string: text, attributes: [.font: bold ? boldFont : font, .paragraphStyle: style, .foregroundColor: color])
  }

  private func title(_ row: DiffRows.Row) -> String {
    guard case .file(let file) = row else { return "" }
    return change.files[file].name ?? "A FILE WITHOUT A READABLE NAME"
  }

  /// Only signs of normal width.
  private func note(_ row: DiffRows.Row, _ rows: DiffRows) -> String? {
    switch row {
    case .file(let id): return change.files[id].facts(isFolded: rows.isFolded(id))
    case .line(let line, _):
      guard change.parts(line) > 1, !rows.isOpen(line) else { return nil }
      return "CUT HERE. \(change.byteCount(line) - DiffChange.part) more bytes. Open the whole line."
    }
  }

  func picture(_ row: DiffRows.Row, _ rows: DiffRows, query: String, isMatch: Bool) -> DiffPicture {
    let theme = look.theme, palette = theme.palette
    let note = note(row, rows)
    var picture: DiffPicture
    var plain: String
    switch row {
    case .file(let id):
      plain = title(row)
      let hasProblem = change.files[id].problem != nil
      let sign = (change.files[id].nameIsWrittenOut ? DiffText.mark : "") + (rows.isFolded(id) ? "\u{25B8}" : "\u{25BE}")
      picture = DiffPicture(
        sign: string(sign, PlatformColor(theme.textSecondary)),
        text: string(plain, PlatformColor(theme.textStrong), bold: true),
        note: string(note ?? "", PlatformColor(hasProblem ? theme.text(.danger) : theme.textSecondary)),
        spoken: "File \(plain). \(note ?? "")", isButton: true, isHeading: true, fill: PlatformColor(theme.surfaceAlt))
    case .line(let line, let part):
      let info = change.lines[line]
      let colors = theme.diffLineColors(for: info.kind.look)
      plain = change.text(line, part: part)
      let mark = info.text.isWrittenOut ? DiffText.mark : ""
      picture = DiffPicture(
        number: string(hasNumber(line, part) ? String(info.number) : "", PlatformColor(colors.gutter)),
        sign: string(part > 0 ? "\u{21AA}" : mark + info.kind.sign, PlatformColor(colors.sign)),
        text: string(plain, PlatformColor(info.kind == .head ? theme.textSecondary : colors.content)),
        note: note.map { string($0, PlatformColor(theme.text(.attention))) },
        spoken: [
          info.kind.spoken + (hasNumber(line, part) ? ", line \(info.number)" : ""), part > 0 ? "part \(part + 1)" : nil,
          info.text.isWrittenOut ? "with characters written out" : nil,
        ].compactMap(\.self).joined(separator: ", ") + ": \(plain.isEmpty ? "empty" : plain) \(note ?? "")",
        isButton: note != nil, fill: PlatformColor(colors.resolvedBackground(over: palette.surface).color))
    }
    if !query.isEmpty {
      let text = NSMutableAttributedString(attributedString: picture.text)
      let tone = theme.colors(for: .attention)
      for range in found(query, in: plain, row) {
        text.addAttributes(
          isMatch
            ? [.backgroundColor: PlatformColor(tone.solid), .foregroundColor: PlatformColor(tone.onSolid)]
            : [.backgroundColor: PlatformColor(tone.fill), .underlineStyle: NSUnderlineStyle.single.rawValue],
          range: range)
      }
      picture.text = text
    }
    return picture
  }

  /// A text that goes over the end of a part is marked in both.
  private func found(_ query: String, in text: String, _ row: DiffRows.Row) -> [NSRange] {
    guard case .line(let line, let part) = row, change.parts(line) > 1 else { return text.ranges(like: query) }
    let before = part > 0 ? String(change.text(line, part: part - 1).suffix(query.count)) : ""
    let after = part + 1 < change.parts(line) ? String(change.text(line, part: part + 1).prefix(query.count)) : ""
    let start = before.utf16.count, whole = NSRange(location: start, length: text.utf16.count)
    return (before + text + after).ranges(like: query).compactMap { range in
      let common = NSIntersectionRange(range, whole)
      return common.length > 0 ? NSRange(location: common.location - start, length: common.length) : nil
    }
  }
}

extension DiffRows.Row {
  var isFile: Bool { if case .file = self { true } else { false } }
}

extension DiffChange.Kind {
  fileprivate var look: FactoryDiffLine.Kind {
    switch self {
    case .added: .added
    case .removed: .removed
    case .hunk: .hunk
    case .unread, .binary, .binaryNote: .notice
    case .head, .context, .noLineEnd: .context
    }
  }
  fileprivate var sign: String {
    switch self {
    case .added: "+"
    case .removed: "-"
    case .unread: "?"
    default: ""
    }
  }
  fileprivate var spoken: String {
    switch self {
    case .unread: "Not understood"
    case .head: "Header"
    case .noLineEnd, .binary, .binaryNote: "Note"
    default: look.spokenPrefix
    }
  }
}

extension DiffChange.File {
  func facts(isFolded: Bool) -> String {
    var facts: [String] = []
    switch change {
    case .added: facts.append("New file")
    case .deleted: facts.append("Deleted file")
    case .modified: break
    }
    if newMode == "120000" || oldMode == "120000" { facts.append("Symbolic link") }
    if newMode == "100755", oldMode != newMode { facts.append(oldMode == nil ? "Executable" : "Now executable") }
    if oldMode == "100755", newMode == "100644" { facts.append("No longer executable") }
    if added + removed > 0 { facts.append("+\(added) -\(removed)") }
    if isBinary { facts.append("Binary, \(hidden.count) lines of its content not shown") }
    if nameIsWrittenOut { facts.append("Characters of the name are written out") }
    if isFolded { facts.append("Folded, \(lines.count - hidden.count) lines") }
    if let problem { facts.append("NOT READ COMPLETELY. \(problem.reason)") }
    return facts.isEmpty ? "No lines changed" : facts.joined(separator: " | ")
  }
}
