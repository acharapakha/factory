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
  let viewport: CGFloat
  private(set) var pins = false
  let textLeft: CGFloat
  /// Where numbers would leave too little space for the text, they stand above it.
  let numberIsAbove: Bool
  let advance: CGFloat
  private let font: PlatformFont
  private let boldFont: PlatformFont
  private var measured: [DiffRows.Row: Int] = [:]

  static let inset: CGFloat = 8
  private static let headPadding: CGFloat = 10

  init(_ change: DiffChange, _ look: DiffLook, width: CGFloat, viewport: CGFloat = 0) {
    self.viewport = viewport
    (self.change, self.look, self.width) = (change, look, width)
    (font, boldFont) = (DiffLook.font(look.pointSize), DiffLook.font(look.pointSize, bold: true))
    advance = DiffLook.width("0", look.pointSize)
    let sign = Self.inset + 2.5 * advance
    let numbers = CGFloat(String(change.highestNumber).count + 1) * advance
    numberIsAbove = width - sign - numbers - Self.inset < 28 * advance
    textLeft = numberIsAbove ? sign : sign + numbers
    columns = max(8, Int((width - textLeft - Self.inset) / advance))
    // A group must end at the next file. Bound every heading, even folded, without measuring offscreen rows.
    let count = lines(change.longestName) + lines(change.longestFacts)
    let tallest = max(FactoryMetrics.controlMin, 2 * Self.headPadding + CGFloat(count) * look.lineHeight)
    pins = !look.size.isAccessibilitySize && change.longestName <= DiffChange.part && tallest <= min(120, viewport / 2)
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
    if case .line(let line, _) = row, change.lines[line].text == .ascii, change.parts(line) == 1 {
      return lines(change.columns(line))
    }
    let count = textLines(text(row))
    measured[row] = count
    return count
  }
  private func textLines(_ text: String) -> Int {
    text.utf8.allSatisfy { $0 < 0x80 } ? lines(text.utf8.count) : measure(content(text, .clear, trailing: 0).0)
  }

  /// How far below the top of its row a place in the whole line stands.
  func top(of offset: Int, in row: DiffRows.Row) -> CGFloat {
    let text = text(row) as NSString, place = offset - start(row)
    guard place > 0, place < text.length else { return top(row) }
    let before = text.substring(to: text.rangeOfComposedCharacterSequence(at: place).upperBound)
    return top(row) + CGFloat(textLines(before) - 1) * look.lineHeight
  }

  func pinnedHeight(over row: DiffRows.Row, _ rows: DiffRows) -> CGFloat {
    pins && !row.isFile ? height(.file(rows.file(of: row)), rows) : 0
  }

  func revealOffset(_ target: DiffController.Target, _ rows: DiffRows) -> CGFloat {
    let above = min(viewport / 3, viewport - look.lineHeight)
    return top(of: target.offset, in: target.row) - max(pinnedHeight(over: target.row, rows), above)
  }

  private func text(_ row: DiffRows.Row) -> String {
    switch row {
    case .file(let file, let part):
      let name = change.files[file].name
      return name.utf8.count <= DiffChange.part ? name
        : String(decoding: name.utf8.dropFirst(part * DiffChange.part).prefix(DiffChange.part), as: UTF8.self)
    case .line(let line, let part): return change.text(line, part: part)
    }
  }
  /// Where the text of the row begins in the whole name or line.
  private func start(_ row: DiffRows.Row) -> Int {
    switch row {
    case .line(let line, let part): change.offset(line, part: part)
    case .file(_, let part): part * DiffChange.part
    }
  }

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

  private func content(_ plain: String, _ color: PlatformColor, trailing: Int) -> (NSAttributedString, String) {
    let content = NSMutableAttributedString(attributedString: string(plain, color))
    // One unit per space keeps search offsets exact. Underlining distinguishes the marks from literal signs.
    func markSpace(_ range: NSRange, _ sign: String) {
      content.replaceCharacters(in: range, with: String(repeating: sign, count: range.length))
      content.addAttribute(.underlineStyle, value: NSUnderlineStyle.double.rawValue, range: range)
    }
    if trailing > 0 { markSpace(NSRange(location: content.length - trailing, length: trailing), "·") }
    var spoken = plain
    if !plain.utf8.allSatisfy({ $0 < 0x80 }) {
      spoken = ""
      var offset = 0
      for sign in plain.unicodeScalars {
        if sign != " " && sign.properties.isWhitespace {
          markSpace(NSRange(location: offset, length: 1), "␣")
          spoken += String(format: " U+%04X ", sign.value)
        } else { spoken.unicodeScalars.append(sign) }
        offset += sign.utf16.count
      }
    }
    return (content, spoken)
  }

  /// Only signs of normal width.
  private func note(_ row: DiffRows.Row, _ rows: DiffRows) -> String? {
    switch row {
    case .file(let id, let part): return part == 0 ? change.files[id].facts(isFolded: rows.isFolded(id)) : nil
    case .line(let line, _):
      let closed = rows.closed(below: line)
      if closed > 0 { return "BINARY FILE. \(closed) lines of its content are folded here. Open them." }
      guard change.parts(line) > 1, !rows.isOpen(line) else { return nil }
      return "CUT HERE. \(change.rest(line)) more characters. Open the whole line."
    }
  }

  func picture(_ row: DiffRows.Row, _ rows: DiffRows, _ matches: DiffMatches? = nil, current: DiffMatch? = nil) -> DiffPicture {
    let theme = look.theme, palette = theme.palette
    let note = note(row, rows)
    var picture: DiffPicture
    let plain = text(row)
    switch row {
    case .file(let id, let part):
      let label = part == 0 ? "File" : "File name, part \(part + 1)"
      let hasProblem = change.files[id].problem != nil
      let sign = (change.files[id].nameIsWrittenOut ? DiffText.mark : "") + (rows.isFolded(id) ? "\u{25B8}" : "\u{25BE}")
      picture = DiffPicture(
        sign: string(sign, PlatformColor(theme.textSecondary)),
        text: string(plain, PlatformColor(theme.textStrong), bold: true),
        note: string(note ?? "", PlatformColor(hasProblem ? theme.text(.danger) : theme.textSecondary)),
        spoken: "\(label) \(plain). \(note ?? "")", isButton: true, fill: PlatformColor(theme.surfaceAlt))
    case .line(let line, let part):
      let info = change.lines[line]
      let colors = theme.diffLineColors(for: info.kind.look)
      // This stands before the number, and a text of the line after it. So the word "empty" sounds different.
      let trailing = change.trailing(line, part: part)
      let blank = plain.isEmpty ? "empty" : trailing == plain.utf8.count ? "only \(trailing) space\(trailing == 1 ? "" : "s")" : nil
      let spaces = trailing > 0 && blank == nil ? "\(trailing) trailing space\(trailing == 1 ? "" : "s")" : nil
      let color = PlatformColor(info.kind == .head ? theme.textSecondary : colors.content)
      let (content, spoken) = content(plain, color, trailing: trailing)
      let mark = info.text.isWrittenOut ? DiffText.mark : ""
      picture = DiffPicture(
        number: string(hasNumber(line, part) ? String(info.number) : "", PlatformColor(colors.gutter)),
        sign: string(part > 0 ? "\u{21AA}" : mark + info.kind.sign, PlatformColor(colors.sign)),
        text: content,
        note: note.map { string($0, PlatformColor(theme.text(.attention))) },
        spoken: [
          info.kind.spoken, blank, spaces, hasNumber(line, part) ? "line \(info.number)" : nil, part > 0 ? "part \(part + 1)" : nil,
          info.text.isWrittenOut ? "with characters written out" : nil,
        ].compactMap(\.self).joined(separator: ", ") + (blank == nil ? ": \(spoken)" : "") + (note.map { ". \($0)" } ?? ""),
        isButton: note != nil, fill: PlatformColor(colors.resolvedBackground(over: palette.surface).color))
    }
    guard let matches else { return picture }
    let start = start(row), tone = theme.colors(for: .attention)
    func mark(_ text: NSAttributedString, from start: Int) -> NSAttributedString {
      let text = NSMutableAttributedString(attributedString: text)
      for match in matches.on(row.whole, in: start..<start + text.length) {
        let place = match.range.clamped(to: start..<start + text.length)
        if place.isEmpty { continue }
        text.addAttributes(
          match == current
            ? [.backgroundColor: PlatformColor(tone.solid), .foregroundColor: PlatformColor(tone.onSolid)]
            : [.backgroundColor: PlatformColor(tone.fill), .underlineStyle: NSUnderlineStyle.single.rawValue],
          range: NSRange(location: place.lowerBound - start, length: place.count))
      }
      return text
    }
    picture.text = mark(picture.text, from: start)
    // The mark and Git's sign are the first signs of the whole line. The mark for what is not understood is ours.
    if case .line(let line, 0) = row, start > 0, change.lines[line].kind != .unread { picture.sign = mark(picture.sign, from: 0) }
    return picture
  }
}

extension DiffRows.Row {
  var isFile: Bool { if case .file = self { true } else { false } }
  var whole: DiffRows.Row {
    switch self {
    case .line(let line, _): .line(line)
    case .file(let file, _): .file(file)
    }
  }
}

extension DiffChange.Kind {
  fileprivate var look: FactoryDiffLine.Kind {
    switch self {
    case .added: .added
    case .removed: .removed
    case .hunk: .hunk
    case .unread, .binary: .notice
    case .head, .context, .noLineEnd: .context
    }
  }
  fileprivate var sign: String {
    switch self {
    case .added: "+"
    case .removed: "-"
    case .unread: "?"
    case .context: " "
    default: ""
    }
  }
  fileprivate var spoken: String {
    switch self {
    case .unread: "Not understood"
    case .head: "Header"
    case .noLineEnd: "Note"
    case .binary: "Binary"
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
    if isBinary { facts.append("Binary, \(binary.count) lines of content") }
    if nameIsWrittenOut { facts.append("The name is written out") }
    if isFolded { facts.append("Folded, \(lines.count) lines") }
    if let problem { facts.append("NOT READ COMPLETELY. \(problem.reason)") }
    return facts.isEmpty ? "No lines changed" : facts.joined(separator: " | ")
  }
}
