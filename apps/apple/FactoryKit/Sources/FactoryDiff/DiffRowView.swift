import SwiftUI

/// Draws one row. The same system call measures and draws the text, so nothing of it falls outside the row.
@MainActor
final class DiffRowView: PlatformView {
  private var layout: DiffLayout?
  private var row = DiffRows.Row.file(0)
  private var picture: DiffPicture?
  private var press: () -> Void = {}
  var isChosen = false { didSet { if isChosen != oldValue { refresh() } } }

  func show(_ row: DiffRows.Row, _ picture: DiffPicture, _ layout: DiffLayout, press: @escaping () -> Void) {
    (self.row, self.picture, self.layout, self.press) = (row, picture, layout, press)
    refresh()
  }

  private func refresh() {
    #if canImport(AppKit)
      clipsToBounds = true
      needsDisplay = true
      setAccessibilityElement(true)
      setAccessibilityRole(picture?.isButton == true ? .button : .staticText)
      setAccessibilityLabel(picture?.spoken)
      setAccessibilitySelected(isChosen)
    #else
      clipsToBounds = true
      isOpaque = true
      contentMode = .redraw
      setNeedsDisplay()
      isAccessibilityElement = true
      accessibilityLabel = picture?.spoken
      accessibilityTraits = (picture?.isButton == true ? .button : .staticText)
      if picture?.isHeading == true { accessibilityTraits.insert(.header) }
      if isChosen { accessibilityTraits.insert(.selected) }
    #endif
  }

  #if canImport(AppKit)
    override var isFlipped: Bool { true }
    override func mouseDown(with event: NSEvent) {
      if picture?.isButton == true { press() } else { super.mouseDown(with: event) }
    }
    override func accessibilityPerformPress() -> Bool {
      if picture?.isButton == true { press() }
      return picture?.isButton == true
    }
  #else
    override func accessibilityActivate() -> Bool {
      if picture?.isButton == true { press() }
      return picture?.isButton == true
    }
  #endif

  override func draw(_ dirtyRect: CGRect) {
    guard let picture, let layout else { return }
    let theme = layout.look.theme, line = layout.look.lineHeight
    func fill(_ color: PlatformColor, _ rect: CGRect) {
      color.setFill()
      #if canImport(AppKit)
        rect.fill(using: .sourceOver)
      #else
        UIRectFillUsingBlendMode(rect, .normal)
      #endif
    }
    fill(picture.fill, bounds)
    if isChosen {
      fill(PlatformColor(theme.accentMuted), bounds)
      fill(PlatformColor(theme.accent), CGRect(x: 0, y: 0, width: 4, height: bounds.height))
    }
    if row.isFile {
      fill(PlatformColor(theme.border), CGRect(x: 0, y: 0, width: bounds.width, height: 1))
      fill(PlatformColor(theme.border), CGRect(x: 0, y: bounds.height - 1, width: bounds.width, height: 1))
    }
    func draw(_ text: NSAttributedString, x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat) {
      let place = CGRect(x: x, y: y, width: width, height: height)
      text.draw(with: place, options: .usesLineFragmentOrigin, context: nil)
    }
    func beside(_ text: NSAttributedString, right: CGFloat, y: CGFloat) {
      let width = CGFloat(text.length) * layout.advance + 0.5
      draw(text, x: right - width, y: y, width: width, height: line)
    }
    let (left, top) = (layout.textLeft, layout.top(row)), signRight = left - layout.advance / 2
    if layout.numberIsAbove {
      draw(picture.number, x: left, y: 0, width: layout.textWidth, height: line)
    } else {
      beside(picture.number, right: signRight - 2.5 * layout.advance, y: top)
    }
    beside(picture.sign, right: signRight, y: top)
    let height = CGFloat(layout.textLines(row)) * line
    draw(picture.text, x: left, y: top, width: layout.textWidth, height: height)
    if let note = picture.note {
      draw(note, x: left, y: top + height, width: layout.textWidth, height: max(0, bounds.height - top - height))
    }
  }
}
