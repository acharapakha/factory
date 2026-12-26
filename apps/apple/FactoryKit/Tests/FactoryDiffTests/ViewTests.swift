import FactoryTheme
import SwiftUI
import Testing

@testable import FactoryDiff

/// The list in a window, as the app has it.
@MainActor
private final class Screen {
  let controller = DiffController()
  let list: DiffListView
  #if canImport(AppKit)
    private let window: NSWindow
  #else
    private let window: UIWindow
  #endif

  init(_ text: String, width: CGFloat = 700, size: DynamicTypeSize = .large) async {
    await controller.load(Data(text.utf8))
    let frame = CGRect(x: 0, y: 0, width: width, height: 500)
    list = DiffListView(controller, DiffLook(theme: .paper, size: size))
    list.frame = frame
    #if canImport(AppKit)
      window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
      window.contentView = NSView(frame: frame)
      window.contentView?.addSubview(list)
    #else
      window = UIWindow(frame: frame)
      window.isHidden = false
      window.addSubview(list)
    #endif
    update()
  }

  func update() {
    list.update(DiffLook(theme: .paper, size: list.layout?.look.size ?? .large))
    settle()
  }
  func settle() {
    #if canImport(AppKit)
      list.layoutSubtreeIfNeeded()
      window.displayIfNeeded()
    #else
      list.layoutIfNeeded()
    #endif
    // Draws what has come into sight.
    CATransaction.flush()
  }
  func resize(_ width: CGFloat) {
    list.frame.size.width = width
    settle()
  }

  var visible: CGRect {
    #if canImport(AppKit)
      list.contentView.bounds
    #else
      list.bounds
    #endif
  }
  /// Where a row is in the window, whatever the list thinks of its reading position.
  func top(_ row: DiffRows.Row) -> CGFloat? {
    #if canImport(AppKit)
      return controller.rows?.index(of: row).map { list.table.rect(ofRow: $0).minY - visible.minY }
    #else
      return list.path(row).map { list.rectForRow(at: $0).minY - visible.minY }
    #endif
  }
  func head(_ file: Int = 0) -> CGFloat { list.layout!.height(.file(file), controller.rows!) }
  func scroll(to y: CGFloat) {
    #if canImport(AppKit)
      list.contentView.scroll(to: CGPoint(x: 0, y: y))
      list.reflectScrolledClipView(list.contentView)
    #else
      list.contentOffset.y = y
    #endif
    settle()
  }
  /// Copies these lines the way a person does: selected, then from the menu.
  func copied(_ lines: [Int]) -> String? {
    #if canImport(AppKit)
      let board = NSPasteboard(name: .init("test-\(UUID().uuidString)"))
      defer { board.releaseGlobally() }
      list.table.pasteboard = board
      list.table.selectRowIndexes(IndexSet(lines.map { controller.rows!.index(of: .line($0))! }), byExtendingSelection: false)
      list.table.copy(nil)
      return board.string(forType: .string)
    #else
      list.pasteboard = .withUniqueName()
      let paths = lines.map { list.path(.line($0))! }
      for path in paths { list.selectRow(at: path, animated: false, scrollPosition: .none) }
      list.copyAction(paths[0]).performWithSender(nil, target: nil)
      return list.pasteboard.string
    #endif
  }
}

private func lines(_ count: Int, _ text: (Int) -> String) -> String {
  patch("@@ -0,0 +1,\(count) @@\n" + (0..<count).map { "+\(text($0))\n" }.joined())
}

/// Why: a row that is lower than its text hides the end of a line.
@MainActor @Test func everyRowIsAsHighAsItsText() async {
  let texts = [
    "", "short", String(repeating: "word and  more ", count: 40), String(repeating: " ", count: 300) + "after", String(repeating: "日本語 ", count: 50),
    String(repeating: "é", count: 90), "\t" + String(repeating: "👩‍💻", count: 60), String(repeating: "x", count: 5_000), "\u{FDFD}\u{FDFD}\u{FDFD}",
  ]
  let change = DiffChange(Data(lines(texts.count) { texts[$0] }.utf8), width: DiffLook.columns)
  for size in [DynamicTypeSize.xSmall, .large, .accessibility5] {
    for width in stride(from: CGFloat(240), through: 1_200, by: 61) {
      let layout = DiffLayout(change, DiffLook(theme: .paper, size: size), width: width)
      let rows = DiffRows(change)
      #expect(layout.textLeft + layout.textWidth <= width)
      #expect(CGFloat(layout.columns) * layout.advance > width * 0.6 || width < 300)
      for index in 0..<rows.count {
        let row = rows.row(at: index)
        let picture = layout.picture(row, rows, query: "", isMatch: false)
        let space = CGSize(width: layout.textWidth, height: .greatestFiniteMagnitude)
        let needed = [picture.text, picture.note].compactMap(\.self).reduce(layout.top(row)) {
          $0 + $1.boundingRect(with: space, options: .usesLineFragmentOrigin, context: nil).height
        }
        #expect(layout.height(row, rows) >= needed.rounded(.down), "row \(index), width \(width), \(size)")
        #expect(layout.height(row, rows) <= max(needed + 24 + layout.look.lineHeight, 44), "row \(index), width \(width), \(size)")
      }
    }
  }
}

/// Why: an older change under a newer request would be approved for it.
@MainActor @Test func onlyTheLastChangeIsShown() async {
  let controller = DiffController()
  let long = Data(lines(20_000) { "old \($0)" }.utf8), short = Data(lines(1) { _ in "new" }.utf8)
  let first = Task { await controller.load(long) }
  while controller.loads < 1 { await Task.yield() }
  await controller.load(short)
  await first.value
  #expect(controller.change?.bytes == short)
  let cancelled = Task { await controller.load(long) }
  while controller.loads < 3 { await Task.yield() }
  cancelled.cancel()
  await cancelled.value
  #expect(controller.change == nil)
  await controller.load(short)
  #expect(controller.change?.bytes == short)
}

@MainActor @Test func foldingAndANewWidthKeepTheReadingPosition() async throws {
  let text = lines(200) { "\($0) " + String(repeating: "some words ", count: $0 % 17) }
  let screen = await Screen(text + text.replacing("/f", with: "/g"))
  screen.scroll(to: 2_000)
  let (row, _) = try #require(screen.list.anchor())
  #expect(try #require(screen.top(row)) + 200 > screen.head())
  // The row below it can be read as a whole, and has to stay where it is.
  guard case .line(let line, _) = row else { return #expect(Bool(false)) }
  let start = try #require(screen.top(.line(line + 1)))
  #expect(start >= screen.head() - 1)
  for width in [330, 900, 420, 700] as [CGFloat] {
    screen.resize(width)
    #expect(screen.list.anchor()?.0 == row)
    #expect(try #require(screen.top(.line(line + 1))) > screen.head() - 1)
  }
  screen.controller.press(.file(1))
  screen.update()
  #expect(abs(try #require(screen.top(.line(line + 1))) - start) < 30)
  screen.controller.press(.file(0))
  screen.update()
  #expect(screen.controller.rows?.count == 2)
  #expect(screen.visible.minY <= 0)
  screen.controller.press(.file(0))
  screen.update()
  #expect(screen.top(.line(line)) != nil)

  // A file above the reader folds.
  screen.controller.press(.file(1))
  screen.update()
  let below = DiffRows.Row.line(screen.controller.change!.lines.count - 100)
  screen.controller.show(below)
  screen.update()
  let place = try #require(screen.top(below))
  screen.controller.press(.file(0))
  screen.update()
  #expect(abs(try #require(screen.top(below)) - place) < 2)
}

/// Why: a hit that can't be seen looks like a text that isn't there.
@MainActor @Test func aHitIsOpenedAndInSight() async throws {
  let far = String(repeating: "x", count: 1_997) + "needle" + String(repeating: "y", count: 9_000) + "last\t"
  let screen = await Screen(lines(400) { $0 == 300 ? far : "line \($0)" })
  let controller = screen.controller
  controller.press(.file(0))
  #expect(controller.cutLines == 1)
  for (query, part) in [("Needle", 0), ("last\\t", 5)] {
    controller.look(for: query)
    while controller.matches == nil { await Task.yield() }
    let row = DiffRows.Row.line(305, part: part)
    #expect(controller.matches == [row])
    screen.update()
    let top = try #require(screen.top(row))
    #expect(top >= screen.head() - 1 && top < screen.visible.height - 40)
    let picture = screen.list.layout!.picture(row, controller.rows!, query: query, isMatch: true)
    var marked = ""
    picture.text.enumerateAttribute(.backgroundColor, in: NSRange(location: 0, length: picture.text.length)) { color, range, _ in
      if color != nil { marked += (picture.text.string as NSString).substring(with: range) }
    }
    #expect(marked == (part == 0 ? "ne" : "last\\t"))
  }
  #expect(controller.cutLines == 0)
  controller.look(for: "not there")
  while controller.matches == nil { await Task.yield() }
  #expect(controller.searchText == "Not found")
}

@MainActor @Test func copiesEachChosenLineWholeAndAsTheTerminalShowsIt() async {
  let long = String(repeating: "z", count: 6_000)
  let screen = await Screen(lines(4) { ["one", "a\tb", "!a\\tb", long][$0] })
  #expect(screen.copied([5, 6, 7, 8]) == "+one\n!+a\\tb\n+!a\\tb\n+\(long)")
}

/// Why: a color alone doesn't tell somebody who listens that a line is added, not understood or cut.
@MainActor @Test func everyRowSaysWhatItIs() async throws {
  let screen = await Screen(patch("@@ -1 +1,2 @@\n-old\n+\u{202E}new\n+\(String(repeating: "z", count: 2_500))\nmore\n"))
  let (rows, layout) = (try #require(screen.controller.rows), try #require(screen.list.layout))
  let said = [0, 6, 7, 8, 9].map { layout.picture(rows.row(at: $0), rows, query: "", isMatch: false).spoken }
  #expect(said[0] == "File f. +2 -1 | NOT READ COMPLETELY. This is more than the part's header says.")
  #expect(said[1] == "Removed, line 1: old ")
  #expect(said[2] == "Added, line 1, with characters written out: \\u{202e}new ")
  #expect(said[3].hasSuffix("CUT HERE. 501 more bytes. Open the whole line."))
  #expect(said[4] == "Not understood: more ")
}

/// Why: work for each row on the main thread stops the app for a long change. The numbers are printed.
@MainActor @Test func aLongChangeOpensFoldsAndResizesAtOnce() async throws {
  let one = lines(20_000) { "let entry\($0) = compute(index: \($0), with: \"some longer text that needs two rows on a phone\")" }
  let many = (100..<300).map { file in
    patch("@@ -1,50 +1,50 @@\n" + (0..<50).map { "-\told \($0)\n+\tnew \($0)\n" }.joined(), name: "file\(file)")
  }.joined()
  for (name, text) in [("one file", one), ("200 files", many)] {
    let bytes = Data(text.utf8)
    let read = ownTime { _ = DiffChange(bytes, width: DiffLook.columns) }
    let screen = await Screen("")
    await screen.controller.load(bytes)
    let open = ownTime { screen.update() }
    #expect(screen.controller.rows!.count > 20_000)
    #expect(screen.list.anchor()?.0 == .file(0))
    screen.scroll(to: 100_000)
    let folds = (0..<4).map { _ in
      ownTime {
        screen.controller.press(.file(0))
        screen.update()
      }
    }
    screen.scroll(to: 100_000)
    let resizes = (0..<20).map { step in ownTime { screen.resize(690 - CGFloat(step) * 15) } }.sorted()
    let scrolls = (0..<100).map { step in ownTime { screen.scroll(to: 100_000 + CGFloat(step) * 60) } }.sorted()
    let far = DiffRows.Row.line(screen.controller.change!.lines.count - 5_000)
    screen.controller.show(far)
    screen.update()
    #expect((screen.head()..<400).contains(try #require(screen.top(far))))
    func ms(_ time: Double) -> String { String(format: "%.1f ms", time) }
    print(
      "20,000 lines, \(name): read \(ms(read)) in the background. Main thread: open \(ms(open)), fold \(ms(folds[0])), "
        + "unfold \(ms(folds[1])), resize \(ms(resizes[10])) (worst \(ms(resizes[19]))), "
        + "scroll \(ms(scrolls[50])) (worst \(ms(scrolls[99])))")
    #expect(read < 5_000)
    for time in [open] + folds + [resizes[19], scrolls[99]] { #expect(time < 500) }
  }
}
