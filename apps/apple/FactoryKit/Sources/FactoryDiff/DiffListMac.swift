#if canImport(AppKit)
  import SwiftUI

  struct DiffList: NSViewRepresentable {
    let controller: DiffController
    let look: DiffLook

    func makeNSView(context: Context) -> DiffListView { DiffListView(controller, look) }
    func updateNSView(_ view: DiffListView, context: Context) { view.update(look) }
  }

  /// The rows in a table of the system. A file's own row stays at the top while the file is read.
  final class DiffListView: NSScrollView, NSTableViewDataSource, NSTableViewDelegate {
    let table = DiffTable()
    private let controller: DiffController
    private var look: DiffLook
    private(set) var layout: DiffLayout?
    private var rows: DiffRows?
    private var target: DiffController.Target?
    private var width: CGFloat = 0

    init(_ controller: DiffController, _ look: DiffLook) {
      (self.controller, self.look) = (controller, look)
      super.init(frame: .zero)
      hasVerticalScroller = true
      table.headerView = nil
      table.style = .plain
      table.floatsGroupRows = true
      table.selectionHighlightStyle = .none
      table.allowsMultipleSelection = true
      table.intercellSpacing = .zero
      table.columnAutoresizingStyle = .noColumnAutoresizing
      table.addTableColumn(NSTableColumn(identifier: .init("line")))
      (table.dataSource, table.delegate) = (self, self)
      table.copied = { [weak self] in self?.copied() }
      table.opened = { [weak self] in self?.openSelected() }
      table.setAccessibilityLabel("Change")
      documentView = table
      update(look)
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }

    func update(_ look: DiffLook) {
      guard width > 0, let change = controller.change, let next = controller.rows else { return self.look = look }
      if layout?.change.id != change.id || self.look != look {
        let anchor = layout?.change.id == change.id ? anchor() : nil
        (self.look, rows) = (look, next)
        layout = DiffLayout(change, look, width: width)
        backgroundColor = NSColor(look.theme.surface)
        table.backgroundColor = backgroundColor
        table.reloadData()
        scroll(to: anchor ?? (.file(0), 0))
      } else if let old = rows, old != next {
        replace(from: old, to: next)
      }
      refresh()
      if let target = controller.target, target != self.target { reveal(target.row) }
      target = controller.target
    }

    /// Only the rows of the files that have changed are taken out and put in.
    private func replace(from old: DiffRows, to next: DiffRows) {
      let anchor = anchor()
      let files = next.files(changedSince: old)
      NSAnimationContext.runAnimationGroup { context in
        context.duration = 0
        table.beginUpdates()
        for file in files { table.removeRows(at: IndexSet(old.starts[file] + 1..<old.starts[file + 1])) }
        rows = next
        for file in files { table.insertRows(at: IndexSet(next.starts[file] + 1..<next.starts[file + 1])) }
        table.noteHeightOfRows(withIndexesChanged: IndexSet(files.map { next.starts[$0] }))
        table.endUpdates()
      }
      if let anchor { scroll(to: anchor) }
    }

    override func tile() {
      super.tile()
      let next = contentSize.width
      guard next != width, next > 0 else { return }
      let anchor = anchor()
      width = next
      table.tableColumns[0].width = next
      guard let old = layout, let rows else { return update(look) }
      let new = DiffLayout(old.change, look, width: next)
      layout = new
      if new.columns != old.columns || new.numberIsAbove != old.numberIsAbove {
        // The table asks for the heights only as far as it needs them.
        NSAnimationContext.runAnimationGroup { context in
          context.duration = 0
          table.noteHeightOfRows(withIndexesChanged: IndexSet(0..<rows.count))
        }
        if let anchor { scroll(to: anchor) }
      }
      refresh()
    }

    // MARK: Reading position

    private var headHeight: CGFloat {
      guard let layout, let rows, rows.count > 0 else { return 0 }
      let top = max(0, table.row(at: CGPoint(x: 1, y: max(0, contentView.bounds.minY))))
      switch rows.row(at: top) {
      case .file(let file): return layout.height(.file(file), rows)
      case .line(let line, _): return layout.height(.file(rows.file(of: line)), rows)
      }
    }

    /// The first row that can be read below the file's own row, and how much of it is hidden above.
    func anchor() -> (DiffRows.Row, CGFloat)? {
      guard let rows, rows.count > 0 else { return nil }
      let top = contentView.bounds.minY
      if top <= 0 { return (.file(0), 0) }
      let index = table.row(at: CGPoint(x: 1, y: top + headHeight))
      return index < 0 ? nil : (rows.row(at: index), top + headHeight - table.rect(ofRow: index).minY)
    }

    private func scroll(to anchor: (DiffRows.Row, CGFloat)) {
      guard let layout, let rows, rows.count > 0 else { return }
      switch anchor.0 {
      case .file(let file): scroll(to: rows.starts[file], 0)
      case .line(let line, _):
        let file = rows.file(of: line)
        // Of a row that is folded away only the file remains.
        guard let index = rows.index(of: anchor.0) else { return scroll(to: rows.starts[file], 0) }
        scroll(to: index, min(anchor.1, layout.height(anchor.0, rows) - 2) - layout.height(.file(file), rows))
      }
    }

    /// The table guesses the heights far away and corrects them when it gets there, so the place is looked up again.
    private func scroll(to index: Int, _ offset: CGFloat) {
      for _ in 0..<8 {
        let y = min(table.rect(ofRow: index).minY + offset, table.bounds.height - contentView.bounds.height)
        contentView.scroll(to: CGPoint(x: 0, y: max(0, y)))
        reflectScrolledClipView(contentView)
        table.layoutSubtreeIfNeeded()
        let now = min(table.rect(ofRow: index).minY + offset, table.bounds.height - contentView.bounds.height)
        if abs(now - y) < 0.5 { break }
      }
    }

    /// The found row comes to the upper third, so that also a high one can be read from its start.
    private func reveal(_ row: DiffRows.Row) {
      guard let rows, let layout else { return }
      guard let index = rows.index(of: row), case .line(let line, _) = row else { return scroll(to: (row, 0)) }
      let head = layout.height(.file(rows.file(of: line)), rows)
      scroll(to: index, -max(head, contentView.bounds.height / 3))
    }

    // MARK: Rows

    func numberOfRows(in table: NSTableView) -> Int { rows?.count ?? 0 }
    func tableView(_ table: NSTableView, heightOfRow index: Int) -> CGFloat {
      guard let rows, let layout else { return 1 }
      return layout.height(rows.row(at: index), rows)
    }
    func tableView(_ table: NSTableView, isGroupRow index: Int) -> Bool { rows?.row(at: index).isFile ?? false }
    func tableView(_ table: NSTableView, shouldSelectRow index: Int) -> Bool { rows?.row(at: index).isFile == false }
    func tableView(_ table: NSTableView, viewFor column: NSTableColumn?, row index: Int) -> NSView? {
      let id = NSUserInterfaceItemIdentifier("row")
      let view = table.makeView(withIdentifier: id, owner: nil) as? DiffRowView ?? DiffRowView()
      view.identifier = id
      fill(view, index)
      return view
    }
    func tableViewSelectionDidChange(_ notification: Notification) { refresh() }

    private func refresh() {
      table.enumerateAvailableRowViews { _, index in
        if let view = self.table.view(atColumn: 0, row: index, makeIfNecessary: false) as? DiffRowView { self.fill(view, index) }
      }
    }

    private func fill(_ view: DiffRowView, _ index: Int) {
      guard let rows, let layout, index < rows.count else { return }
      let row = rows.row(at: index)
      let picture = layout.picture(row, rows, query: controller.query, isMatch: controller.matchedRow == row)
      view.show(row, picture, layout) { [controller] in controller.press(row) }
      view.isChosen = table.isRowSelected(index)
    }

    private func openSelected() {
      guard let rows, table.selectedRow >= 0 else { return }
      controller.press(rows.row(at: table.selectedRow))
    }

    private func copied() -> String? {
      guard let rows else { return nil }
      return controller.copy(table.selectedRowIndexes.map { rows.row(at: $0) })
    }
  }

  final class DiffTable: NSTableView {
    var copied: () -> String? = { nil }
    var opened: () -> Void = {}
    var pasteboard = NSPasteboard.general

    @objc func copy(_ sender: Any?) {
      guard let text = copied(), !text.isEmpty else { return }
      pasteboard.clearContents()
      pasteboard.setString(text, forType: .string)
    }
    override func menu(for event: NSEvent) -> NSMenu? {
      let index = row(at: convert(event.locationInWindow, from: nil))
      if index >= 0, !isRowSelected(index) { selectRowIndexes([index], byExtendingSelection: false) }
      guard numberOfSelectedRows > 0 else { return nil }
      let menu = NSMenu()
      menu.addItem(withTitle: "Copy", action: #selector(copy(_:)), keyEquivalent: "").target = self
      return menu
    }
    override func keyDown(with event: NSEvent) {
      if event.charactersIgnoringModifiers == "\r" { opened() } else { super.keyDown(with: event) }
    }
  }
#endif
