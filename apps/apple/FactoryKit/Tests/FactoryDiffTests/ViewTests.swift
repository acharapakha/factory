import FactoryTheme
import SwiftUI
import Testing

@testable import FactoryDiff

/// The list in a window, as the app has it.
@MainActor
private final class Screen {
  let controller = DiffController()
  let list: DiffListView
  private let look: DiffLook
  #if canImport(AppKit)
    private let window: NSWindow
  #else
    private let window: UIWindow
  #endif

  init(_ text: String, width: CGFloat = 700, size: DynamicTypeSize = .large) async {
    await controller.load(Data(text.utf8))
    let frame = CGRect(x: 0, y: 0, width: width, height: 500)
    look = DiffLook(theme: .paper, size: size)
    list = DiffListView(controller, look)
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
    list.update(look)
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
  /// Where the list begins below the bars of the system.
  var edge: CGFloat {
    #if canImport(AppKit)
      0
    #else
      list.adjustedContentInset.top
    #endif
  }
  /// The row that is seen at this height.
  func seen(at y: CGFloat) -> DiffRowView? {
    #if canImport(AppKit)
      var view = list.hitTest(CGPoint(x: 30, y: list.frame.height - y))
    #else
      var view = list.hitTest(CGPoint(x: 30, y: visible.minY + y), with: nil)
    #endif
    while let next = view, !(next is DiffRowView) { view = next.superview }
    return view as? DiffRowView
  }
  /// The marked texts of a row: beside it and in it.
  func marked(_ row: DiffRows.Row) -> [String] {
    let picture = list.layout!.picture(row, controller.rows!, controller.matches, current: controller.current)
    return [picture.sign, picture.text].flatMap { text in
      var marked: [String] = []
      text.enumerateAttribute(.backgroundColor, in: NSRange(location: 0, length: text.length)) { color, range, _ in
        if color != nil { marked.append((text.string as NSString).substring(with: range)) }
      }
      return marked
    }
  }
  func find(_ query: String) async {
    controller.look(for: query)
    let end = ContinuousClock.now + .seconds(30)
    while controller.matches == nil, ContinuousClock.now < end { await Task.yield() }
    update()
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
  patch("@@ -0,0 +1\(count == 1 ? "" : ",\(count)") @@\n" + (0..<count).map { "+\(text($0))\n" }.joined())
}

/// Why: a row that is lower than its text hides the end of a line.
@MainActor @Test func everyRowIsAsHighAsItsText() async {
  let texts = [
    "", "short", String(repeating: "x", count: 998) + "é", String(repeating: "word and  more ", count: 40), String(repeating: " ", count: 300) + "after", String(repeating: "日本語 ", count: 50),
    String(repeating: "\u{2009}", count: 80), "end" + String(repeating: " ", count: 200),
    String(repeating: "é", count: 90), "\t" + String(repeating: "👩‍💻", count: 60), String(repeating: "x", count: 5_000), "\u{FDFD}\u{FDFD}\u{FDFD}",
  ]
  let change = DiffChange(Data(lines(texts.count) { texts[$0] }.utf8))
  for size in [DynamicTypeSize.xSmall, .large, .accessibility5] {
    for width in stride(from: CGFloat(240), through: 1_200, by: 61) {
      let layout = DiffLayout(change, DiffLook(theme: .paper, size: size), width: width)
      let rows = DiffRows(change)
      #expect(layout.textLeft + layout.textWidth <= width)
      #expect(CGFloat(layout.columns) * layout.advance > width * 0.6 || width < 300)
      for index in 0..<rows.count {
        let row = rows.row(at: index)
        let picture = layout.picture(row, rows)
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
@MainActor @Test(.timeLimit(.minutes(1))) func onlyTheLastChangeIsShown() async {
  let controller = DiffController()
  let long = Data(lines(20_000) { "old \($0)" }.utf8), short = Data(lines(1) { _ in "new" }.utf8)
  let first = Task { await controller.load(long) }
  while controller.loads < 1, !Task.isCancelled { await Task.yield() }
  await controller.load(short)
  await first.value
  #expect(controller.change?.bytes == short)
  // It runs up to its reading at once, so on a busy Mac it can't finish before it is cancelled.
  let cancelled = Task.immediate { await controller.load(long) }
  #expect(controller.loads == 3)
  cancelled.cancel()
  await cancelled.value
  #expect(controller.change == nil)
  await controller.load(short)
  #expect(controller.change?.bytes == short)
  #expect(controller.change(of: short) != nil && controller.change(of: long) == nil)
  // One that starts late, after it was cancelled.
  let late = Task {
    while !Task.isCancelled { await Task.yield() }
    await controller.load(long)
  }
  late.cancel()
  await late.value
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
  screen.controller.show(DiffMatch(row: below))
  screen.update()
  let place = try #require(screen.top(below))
  screen.controller.press(.file(0))
  screen.update()
  #expect(abs(try #require(screen.top(below)) - place) < 2)
}

/// Why: each part of a long line that came into view went through all the hits of the line, up to a hundred thousand.
@MainActor @Test func aPartOfALongLineTakesOnlyItsOwnHits() async throws {
  let screen = await Screen(lines(3) { $0 == 1 ? String(repeating: "abc", count: 3_000) : "none" }, width: 330)
  screen.controller.press(.file(0))
  await screen.find("bca")
  let matches = try #require(screen.controller.matches), row = try #require(matches.all.first?.row)
  #expect(matches.all.count == 2_999)
  // Parts that begin and end in the middle of a hit, between two of them, before the first and after the last.
  for start in [0, 1, 2, 3, 998, 999, 1_000, 4_501, 8_990, 9_001, 20_000] {
    for part in [start..<start + 1, start..<start + 1_000] {
      #expect(Array(matches.on(row, in: part)) == matches.all.filter { $0.range.overlaps(part) }, "\(part)")
    }
  }
}

/// Why: a hit that can't be seen looks like a text that isn't there.
@MainActor @Test func aHitIsOpenedMarkedAndInSight() async throws {
  let far = String(repeating: "x", count: 997) + "needle" + String(repeating: "y", count: 4_500) + "last\t"
  let screen = await Screen(lines(400) { $0 == 300 ? far : "line \($0)" }, width: 330)
  let controller = screen.controller
  controller.press(.file(0))
  #expect(controller.rows?.cutLines == 1)
  for (query, marked) in [("Needle", [0: ["ne"], 1: ["edle"]]), ("last\\t", [5: ["last\\t"]])] {
    await screen.find(query)
    #expect(controller.matches?.all.count == 1)
    #expect(controller.rows?.cutLines == 0)
    for part in 0..<6 { #expect(screen.marked(.line(305, part: part)) == marked[part] ?? []) }
    // The marked text itself, and not only the start of its high row.
    let row = DiffRows.Row.line(305, part: marked.keys.min()!), layout = screen.list.layout!
    let place = try #require(screen.top(row)) + layout.top(of: controller.current!.range.lowerBound, in: row)
    #expect(place >= screen.head() - 1 && place < screen.visible.height - 40)
  }
  await screen.find("not there")
  #expect(controller.searchText == "Not found")
}

@MainActor @Test func aHitInBinaryContentOpensIt() async {
  let screen = await Screen(
    "diff --git a/f b/f\nindex \(String(repeating: "a", count: 40))..\(String(repeating: "b", count: 40)) 100644\nGIT binary patch\nliteral 1\nARMED!\n\nliteral 0\nHcmV?d00001\n\n")
  #expect(screen.top(.line(4)) == nil)
  await screen.find("armed")
  #expect(screen.marked(.line(4)) == ["ARMED"])
  #expect(screen.top(.line(4)) != nil)
}

/// Why: a name of 240 signs in the largest text is higher than a phone, and lines under it could never be read.
@MainActor @Test func aHighNameLeavesTheLinesInSight() async throws {
  let body = "@@ -0,0 +1,300 @@\n" + (0..<300).map { "+line \($0)\n" }.joined()
  for (name, size) in [(String(repeating: "n", count: 240), DynamicTypeSize.accessibility5), ("f", .large)] {
    let screen = await Screen(patch(body, name: name), width: 330, size: size)
    let isHigh = name != "f"
    #expect((screen.head() > 300) == isHigh)
    #expect(screen.seen(at: screen.edge + 5)?.spoken.hasPrefix("File \(name)") == true)
    // A fixed height is another row when the system's scroll bar takes width from the text, which can start at any time.
    screen.scroll(to: screen.visible.minY + (try #require(screen.top(.line(105)))))
    let first = isHigh ? "Added," : "File f"
    // The Mac can pin a row a moment after the table has moved.
    for _ in 0..<50 where screen.seen(at: screen.edge + 5)?.spoken.prefix(6) != first[...] {
      try await Task.sleep(for: .milliseconds(20))
      screen.settle()
    }
    #expect(screen.seen(at: screen.edge + 5)?.spoken.prefix(6) == first[...])
    await screen.find("line 250")
    let top = try #require(screen.top(.line(255)))
    #expect(top >= 0 && top < 300)
    #expect(screen.seen(at: top + 5)?.spoken == "Added, line 251: line 250")
    let (row, _) = try #require(screen.list.anchor())
    screen.resize(700)
    screen.resize(330)
    #expect(screen.list.anchor()?.0 == row)
  }
}

@MainActor @Test func copiesEachChosenLineWholeAndAsTheTerminalShowsIt() async {
  let long = String(repeating: "z", count: 6_000)
  let screen = await Screen(lines(4) { ["one", "a\tb", "!a\\tb", long][$0] })
  let copied = "+one\n!+a\\tb\n+!a\\tb\n+\(long)"
  #expect(screen.copied([5, 6, 7, 8]) == copied)
  // What is copied can be looked for, with Git's sign and the mark.
  for (index, line) in copied.split(separator: "\n").enumerated() {
    await screen.find(String(line))
    #expect(screen.controller.matches?.all.map(\.row) == [.line(5 + index)])
    #expect(screen.marked(.line(5 + index)).first == (index == 1 ? "!+" : "+"))
  }
}

#if canImport(UIKit)
  @MainActor @Test func offscreenRowsKeepTheirEstimatedHeight() async {
    final class Measurements: NSObject, UITableViewDelegate {
      var count = 0
      func tableView(_ table: UITableView, heightForRowAt path: IndexPath) -> CGFloat {
        count += 1
        return 40
      }
    }
    let screen = await Screen(lines(10_000) { "line \($0)" })
    let measurements = Measurements()
    screen.list.delegate = measurements
    screen.controller.foldAll(true)
    screen.update()
    screen.controller.foldAll(false)
    screen.update()
    screen.resize(330)
    #expect((1..<500).contains(measurements.count))
  }

  /// Why: the menu is open for a while, and what is pasted then stands somewhere without the change beside it.
  @MainActor @Test func anOpenMenuKeepsItsLine() async throws {
    let screen = await Screen(lines(3) { [String(repeating: "z", count: 3_000), "one", "two"][$0] })
    screen.list.pasteboard = .withUniqueName()
    var provider: UIContextMenuActionProvider?
    screen.list.configuration = { provider = $0; return UIContextMenuConfiguration(actionProvider: $0) }
    let path = try #require(screen.list.path(.line(6)))
    let menu = screen.list.tableView(screen.list, contextMenuConfigurationForRowAt: path, point: .zero)
    #expect(menu != nil)
    screen.controller.press(.line(5))
    screen.update()
    let copy = try #require(provider?([])?.children.first as? UIAction)
    copy.performWithSender(nil, target: nil)
    #expect(screen.list.pasteboard.string == "+one")
    screen.list.pasteboard.string = "before"
    await screen.controller.load(Data(lines(3) { "other \($0)" }.utf8))
    copy.performWithSender(nil, target: nil)
    #expect(screen.list.pasteboard.string == "before")
  }
#else
  /// Why: rows that move under a selection would be copied in place of the chosen line.
  @MainActor @Test func theChosenLineStaysChosen() async {
    let screen = await Screen(lines(3) { [String(repeating: "z", count: 3_000), "one", "two"][$0] })
    screen.list.table.pasteboard = NSPasteboard(name: .init("test-\(UUID().uuidString)"))
    defer { screen.list.table.pasteboard.releaseGlobally() }
    screen.list.table.selectRowIndexes([screen.controller.rows!.index(of: .line(6))!], byExtendingSelection: false)
    screen.controller.press(.line(5))
    screen.update()
    screen.list.table.copy(nil)
    #expect(screen.list.table.pasteboard.string(forType: .string) == "+one")
  }
#endif

/// Why: a color alone doesn't tell somebody who listens that a line is added, not understood or cut.
@MainActor @Test func everyRowSaysWhatItIs() async throws {
  let screen = await Screen(patch("@@ -1 +1,2 @@\n-old\n+\u{202E}new\n+\(String(repeating: "z", count: 2_500))\nmore\n"))
  let (rows, layout) = (try #require(screen.controller.rows), try #require(screen.list.layout))
  let said = [0, 6, 7, 8, 9].map { layout.picture(rows.row(at: $0), rows).spoken }
  #expect(said[0] == "File f. +2 -1 | NOT READ COMPLETELY. This is more than the part's header says.")
  #expect(said[1] == "Removed, line 1: old")
  #expect(said[2] == "Added, line 1, with characters written out: \\u{202e}new")
  #expect(said[3].hasSuffix("CUT HERE. 1501 more characters. Open the whole line."))
  #expect(said[4] == "Not understood: more")
}

@MainActor private func list(in view: PlatformView) -> DiffListView? {
  view as? DiffListView ?? view.subviews.lazy.compactMap { list(in: $0) }.first
}

/// Why: a line with the word "empty" and one with nothing must not sound the same, and a press must do what it says.
@MainActor @Test func theRowsThatAreHeardAndPressed() async throws {
  let screen = await Screen(lines(5) { ["", "empty", "   ", "only 3 spaces", String(repeating: "z", count: 1_500)][$0] })
  func row(_ line: Int) throws -> DiffRowView { 
    let top = try #require(screen.top(.line(line)))
    return try #require(screen.seen(at: top + 5))
  }
  #expect(
    try (5..<9).map { try row($0).spoken } == [
      "Added, empty, line 1", "Added, line 2: empty", "Added, only 3 spaces, line 3", "Added, line 4: only 3 spaces",
    ])
  #expect(try !row(5).press())
  #expect(try row(9).press())
  screen.update()
  #expect(screen.controller.rows?.cutLines == 0)
  #expect(try row(9).spoken == "Added, line 5: " + String(repeating: "z", count: 999))
}

extension DiffRowView {
  /// What the system reads aloud, and what it does for a press.
  fileprivate var spoken: String {
    #if canImport(AppKit)
      isAccessibilityElement() ? accessibilityLabel() ?? "" : ""
    #else
      isAccessibilityElement ? accessibilityLabel ?? "" : ""
    #endif
  }
  fileprivate func press() -> Bool {
    #if canImport(AppKit)
      accessibilityPerformPress()
    #else
      accessibilityActivate()
    #endif
  }
}

#if canImport(AppKit)
  /// Why: in the largest text on a narrow screen the count once pushed the buttons for the next place out of sight.
  @MainActor @Test func theSearchFitsInTheLargestText() async throws {
    let bytes = Data(lines(20_000) { _ in "word" }.utf8)
    let host = NSHostingView(rootView: DiffView(bytes: bytes).environment(\.dynamicTypeSize, .accessibility5))
    let frame = CGRect(x: 0, y: 0, width: 330, height: 900)
    let window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
    window.contentView = host
    func wait(_ isDone: () -> Bool) async throws {
      for _ in 0..<500 where !isDone() {
        try await Task.sleep(for: .milliseconds(10))
        host.layoutSubtreeIfNeeded()
      }
      #expect(isDone())
    }
    try await wait { list(in: host)?.layout != nil }
    let find = NSEvent.keyEvent(
      with: .keyDown, location: .zero, modifierFlags: .command, timestamp: 0, windowNumber: window.windowNumber, context: nil,
      characters: "f", charactersIgnoringModifiers: "f", isARepeat: false, keyCode: 3)
    #expect(host.performKeyEquivalent(with: try #require(find)))
    try await wait { window.firstResponder is NSTextView }
    (window.firstResponder as? NSTextView)?.insertText("word", replacementRange: NSRange(location: 0, length: 0))
    try await wait { list(in: host)?.controller.searchText == "1 of 20000 places" }
    try await Task.sleep(for: .milliseconds(100))
    host.layoutSubtreeIfNeeded()
    // What is too wide makes the whole view wider.
    let table = try #require(list(in: host))
    #expect(table.frame.width == 330)
    window.setContentSize(CGSize(width: 330, height: host.frame.height - table.frame.height + 85))
    try await wait { table.frame.height <= 90 }
    table.controller.step(95)
    try await wait { table.contentView.bounds.minY > 2_000 }
    let top = table.table.rect(ofRow: 101).minY - table.contentView.bounds.minY
    let layout = try #require(table.layout)
    let match = top + layout.top(.line(100))
    #expect(match >= 0)
    #expect(match + layout.look.lineHeight <= table.frame.height)
  }
#endif

/// Why: an older change under a newer request would be approved for it. This is the view that the apps use.
@MainActor @Test func theViewShowsOnlyTheChangeItWasGiven() async throws {
  func view(_ word: String) -> DiffView { DiffView(bytes: Data(lines(1) { _ in word }.utf8)) }
  let frame = CGRect(x: 0, y: 0, width: 400, height: 500)
  #if canImport(AppKit)
    let host = NSHostingView(rootView: view("first")), window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
    window.contentView = host
    func settle() { host.layoutSubtreeIfNeeded() }
    func show(_ next: DiffView) { host.rootView = next }
    let root = host as NSView
  #else
    let host = UIHostingController(rootView: view("first")), window = UIWindow(frame: frame)
    window.rootViewController = host
    window.isHidden = false
    func settle() { host.view.setNeedsLayout(); host.view.layoutIfNeeded() }
    func show(_ next: DiffView) { host.rootView = next }
    let root = host.view!
  #endif
  func wait(_ word: String) async throws {
    for _ in 0..<500 where list(in: root)?.layout?.change.whole(5) != "+\(word)" {
      try await Task.sleep(for: .milliseconds(10))
      settle()
    }
    #expect(list(in: root)?.layout?.change.whole(5) == "+\(word)")
  }
  settle()
  try await wait("first")
  show(view("second"))
  settle()
  #expect(list(in: root) == nil)
  try await wait("second")
}

/// Why: work for each row on the main thread stops the app for a long change. The numbers are printed.
@MainActor @Test func aLongChangeOpensFoldsAndResizesAtOnce() async throws {
  let one = lines(20_000) { "let entry\($0) = compute(index: \($0), with: \"some longer text that needs two rows on a phone\")" }
  let many = (100..<300).map { file in
    patch("@@ -1,50 +1,50 @@\n" + (0..<50).map { "-\told \($0)\n+\tnew \($0)\n" }.joined(), name: "file\(file)")
  }.joined()
  for (name, text) in [("one file", one), ("200 files", many)] {
    let bytes = Data(text.utf8)
    let read = ownTime { _ = DiffChange(bytes) }
    let screen = await Screen("")
    await screen.controller.load(bytes)
    let open = ownTime { screen.update() }
    #expect(screen.controller.rows!.count > 20_000)
    #expect(screen.visible.minY <= 0)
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
    screen.controller.show(DiffMatch(row: far))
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

@MainActor @Test func aHeadingFloatsOnlyWhenEveryFileFits() async throws {
  let short = lines(100) { "line \($0)" }
  let long = patch("@@ -0,0 +1 @@\n+x\n", name: String(repeating: "z", count: 240))
  for (text, size) in [(short + long, DynamicTypeSize.large), (short, .accessibility5), (short, .large)] {
    let screen = await Screen(text, width: 330, size: size)
    if text == short && size == .large {
      screen.list.frame.size.height = 85 + screen.edge
      screen.settle()
    }
    await screen.find("line 50")
    let top = try #require(screen.top(.line(55)))
    #expect(top < screen.visible.height / 2)
    #expect(screen.seen(at: screen.edge + 5)?.spoken.hasPrefix("Added") == true)
    #expect(screen.seen(at: top + 5)?.spoken == "Added, line 51: line 50")
  }
}

@MainActor @Test func spacesCanBeSeenAndCopied() async {
  let texts = ["end\\", "end\\ ", "a b", "a\u{a0}b", "\u{2002}"]
  let screen = await Screen(lines(texts.count) { texts[$0] })
  let pictures = (5...9).map { screen.list.layout!.picture(.line($0), screen.controller.rows!) }
  #expect(pictures.map { $0.text.string } == ["end\\", "end\\·", "a b", "a␣b", "␣"])
  #expect(pictures[1].spoken.contains("1 trailing space"))
  #expect(pictures[3].spoken.contains("U+00A0"))
  #expect(pictures[4].spoken.contains("U+2002"))
  #expect(screen.controller.copy((5...9).map { .line($0) }) == texts.map { "+" + $0 }.joined(separator: "\n"))
}

@MainActor @Test func foldedNamesHaveDistinctSpellings() async {
  func header(_ name: String) -> String { "diff --git \"a/\(name)\" \"b/\(name)\"\nold mode 100644\nnew mode 100755\n" }
  let screen = await Screen(header(#"e\314\201"#) + header(#"\303\251"#))
  screen.controller.foldAll(true)
  screen.update()
  for (file, spelling) in [#""e\u{301}""#, #""\u{e9}""#].enumerated() {
    let picture = screen.list.layout!.picture(.file(file), screen.controller.rows!)
    #expect(picture.text.string == spelling && picture.spoken.contains(spelling))
  }
}

@MainActor @Test func eachPartOfALongNameCanBeReadAndFound() async throws {
  let name = String(repeating: "a/", count: 1_100) + "last"
  let screen = await Screen(patch("@@ -0,0 +1 @@\n+x\n", name: name), width: 330, size: .accessibility5)
  screen.controller.foldAll(true)
  screen.update()
  let rows = try #require(screen.controller.rows)
  let pictures = (0..<rows.count).map { screen.list.layout!.picture(rows.row(at: $0), rows) }
  #expect(pictures.map { $0.text.length } == [1_000, 1_000, 204])
  #expect(pictures.map { $0.text.string }.joined() == name)
  #expect(pictures.last?.spoken.contains("part 3") == true)
  await screen.find("last")
  let target = try #require(screen.controller.target)
  #expect(rows.index(of: target.row) == 2)
  #expect(screen.marked(target.row) == ["last"])
}
