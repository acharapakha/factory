#if canImport(UIKit)
  import SwiftUI

  extension DiffList: UIViewRepresentable {
    func makeUIView(context: Context) -> DiffListView { DiffListView(controller, look) }
    func updateUIView(_ view: DiffListView, context: Context) { view.update(look) }
  }

  /// The rows in a table of the system. A file's own row stays at the top while the file is read.
  final class DiffListView: UITableView, UITableViewDataSource, UITableViewDelegate {
    let controller: DiffController
    private var look: DiffLook
    private(set) var layout: DiffLayout?
    private var rows: DiffRows?
    private var target: DiffController.Target?
    /// Where the reader was when the rows were laid out last. With a new width it is too late to ask.
    private var reading: (DiffRows.Row, CGFloat)?
    var pasteboard = UIPasteboard.general
    var configuration = { (provider: @escaping UIContextMenuActionProvider) in UIContextMenuConfiguration(actionProvider: provider) }

    init(_ controller: DiffController, _ look: DiffLook) {
      (self.controller, self.look) = (controller, look)
      super.init(frame: .zero, style: .plain)
      (dataSource, delegate) = (self, self)
      (estimatedRowHeight, estimatedSectionHeaderHeight, sectionHeaderTopPadding) = (look.lineHeight, look.lineHeight * 3, 0)
      separatorStyle = .none
      allowsMultipleSelection = true
      register(DiffCell.self, forCellReuseIdentifier: "line")
      register(DiffHead.self, forHeaderFooterViewReuseIdentifier: "file")
      accessibilityLabel = "Change"
      update(look)
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }

    private var viewport: CGFloat { bounds.height - adjustedContentInset.top - adjustedContentInset.bottom }

    func update(_ look: DiffLook) {
      guard bounds.width > 0, let change = controller.change, let next = controller.rows else { return self.look = look }
      let isNew = layout?.change.id != change.id
      if isNew || self.look != look || rows != next {
        let anchor = isNew ? nil : anchor()
        if isNew || self.look != look { layout = DiffLayout(change, look, width: bounds.width, viewport: viewport) }
        (self.look, rows) = (look, next)
        backgroundColor = UIColor(look.theme.surface)
        // Taking out and putting in thousands of rows is far slower than this.
        reloadData()
        // Before that the table doesn't know its new height.
        layoutIfNeeded()
        scroll(to: anchor ?? (.file(0), 0))
      }
      refresh()
      if let target = controller.target, target != self.target { reveal(target) }
      target = controller.target
    }

    override func layoutSubviews() {
      let anchor = reading
      let old = layout.flatMap { ($0.width != bounds.width || $0.viewport != viewport) && bounds.width > 0 ? $0 : nil }
      if let old {
        layout = DiffLayout(old.change, look, width: bounds.width, viewport: viewport)
        reloadData()
      }
      super.layoutSubviews()
      if layout == nil { update(look) }
      if old != nil {
        // The table has moved by then, to a place of its own choice.
        if let anchor { scroll(to: anchor) }
        super.layoutSubviews()
        refresh()
      }
      if layout?.pins == false, let paths = indexPathsForVisibleRows {
        // The table pins every file's row, so a high one goes back to where it belongs.
        for file in Set(paths.map(\.section)) {
          headerView(forSection: file)?.frame.origin.y = rect(forSection: file).minY
        }
      }
      reading = self.anchor()
    }

    // MARK: Reading position

    func path(_ row: DiffRows.Row) -> IndexPath? {
      guard let rows, let index = rows.index(of: row) else { return nil }
      let file = rows.file(of: row)
      guard index > rows.starts[file] else { return nil }
      return [file, index - rows.starts[file] - 1]
    }

    /// The first row that can be read below the file's own row, and how much of it is hidden above.
    func anchor() -> (DiffRows.Row, CGFloat)? {
      guard let rows, let layout, rows.count > 0 else { return nil }
      let top = contentOffset.y + adjustedContentInset.top
      if top <= 0 { return (.file(0), 0) }
      for path in indexPathsForVisibleRows ?? [] where path.section < numberOfSections {
        let row = rows.row(at: path.row, in: path.section)
        let frame = rectForRow(at: path), head = layout.pinnedHeight(over: row, rows)
        if frame.maxY > top + head + 1 { return (row, top + head - frame.minY) }
      }
      return nil
    }

    private func scroll(to anchor: (DiffRows.Row, CGFloat)) {
      guard let rows, let layout, rows.count > 0 else { return }
      let hidden = min(anchor.1, layout.height(anchor.0, rows) - 2) - layout.pinnedHeight(over: anchor.0, rows)
      scroll(to: anchor.0, rows, offset: path(anchor.0) == nil ? 0 : hidden)
    }
    /// Bring the destination into view so the table replaces its estimate before we position the match.
    private func scroll(to row: DiffRows.Row, _ rows: DiffRows, offset: CGFloat) {
      let path = path(row)
      if let path {
        scrollToRow(at: path, at: .top, animated: false)
        layoutIfNeeded()
      }
      let top = path.map { rectForRow(at: $0).minY } ?? rect(forSection: rows.file(of: row)).minY
      let y = top + offset
      let inset = adjustedContentInset
      let last = contentSize.height + inset.bottom - bounds.height
      contentOffset.y = max(-inset.top, min(y - inset.top, last))
    }

    /// The place comes to the upper third, so that also what stands before it can be read.
    private func reveal(_ target: DiffController.Target) {
      guard let rows, let layout else { return }
      scroll(to: target.row, rows, offset: layout.revealOffset(target, rows))
    }

    // MARK: Rows

    func numberOfSections(in table: UITableView) -> Int { rows == nil ? 0 : layout?.change.files.count ?? 0 }
    func tableView(_ table: UITableView, numberOfRowsInSection file: Int) -> Int { rows?.count(in: file) ?? 0 }
    func tableView(_ table: UITableView, heightForRowAt path: IndexPath) -> CGFloat {
      guard let rows, let layout else { return 0 }
      return layout.height(rows.row(at: path.row, in: path.section), rows)
    }
    func tableView(_ table: UITableView, heightForHeaderInSection file: Int) -> CGFloat {
      guard let rows, let layout else { return 0 }
      return layout.height(.file(file), rows)
    }
    func tableView(_ table: UITableView, cellForRowAt path: IndexPath) -> UITableViewCell {
      let cell = dequeueReusableCell(withIdentifier: "line", for: path) as! DiffCell
      if let row = rows?.row(at: path.row, in: path.section) { fill(cell.line, row) }
      return cell
    }
    func tableView(_ table: UITableView, viewForHeaderInSection file: Int) -> UIView? {
      let head = dequeueReusableHeaderFooterView(withIdentifier: "file") as! DiffHead
      fill(head.line, .file(file))
      head.pressed = { [controller] in controller.press(.file(file)) }
      return head
    }

    private func fill(_ view: DiffRowView, _ row: DiffRows.Row) {
      guard let rows, let layout else { return }
      let picture = layout.picture(row, rows, controller.matches, current: controller.current)
      view.show(row, picture, layout) { [controller] in controller.press(row) }
    }
    private func refresh() {
      guard let rows else { return }
      for path in indexPathsForVisibleRows ?? [] {
        if let cell = cellForRow(at: path) as? DiffCell { fill(cell.line, rows.row(at: path.row, in: path.section)) }
      }
      for file in 0..<numberOfSections {
        if let head = headerView(forSection: file) as? DiffHead { fill(head.line, .file(file)) }
      }
    }

    // MARK: Selection

    func tableView(_ table: UITableView, willSelectRowAt path: IndexPath) -> IndexPath? {
      guard let row = rows?.row(at: path.row, in: path.section), row.isFile || controller.opens(row) else { return path }
      controller.press(row)
      return nil
    }
    func tableView(
      _ table: UITableView, contextMenuConfigurationForRowAt path: IndexPath, point: CGPoint
    ) -> UIContextMenuConfiguration? {
      guard rows?.row(at: path.row, in: path.section).isFile == false else { return nil }
      let action = copyAction(path)
      return configuration { _ in UIMenu(children: [action]) }
    }
    /// All chosen lines when the pressed one is among them, else only that one.
    func copyAction(_ path: IndexPath) -> UIAction {
      // The menu can stay open while the rows change, so it keeps the lines and not their places.
      let chosen = indexPathsForSelectedRows ?? []
      let paths = chosen.contains(path) ? chosen : [path]
      let lines = lines(paths), id = controller.change?.id
      return UIAction(title: paths.count == 1 ? "Copy the line" : "Copy \(paths.count) lines") { [weak self] _ in
        if let self, controller.change?.id == id { pasteboard.string = controller.copy(lines) }
      }
    }
    private func lines(_ paths: [IndexPath]) -> [DiffRows.Row] {
      paths.sorted().compactMap { rows?.row(at: $0.row, in: $0.section) }
    }

    override var canBecomeFirstResponder: Bool { true }
    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
      action == #selector(copy(_:)) ? indexPathsForSelectedRows?.isEmpty == false : super.canPerformAction(action, withSender: sender)
    }
    override func copy(_ sender: Any?) { pasteboard.string = controller.copy(lines(indexPathsForSelectedRows ?? [])) }
  }

  private final class DiffCell: UITableViewCell {
    let line = DiffRowView()
    override init(style: CellStyle, reuseIdentifier: String?) {
      super.init(style: style, reuseIdentifier: reuseIdentifier)
      selectionStyle = .none
      line.fill(contentView)
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }
    override func setSelected(_ isSelected: Bool, animated: Bool) {
      super.setSelected(isSelected, animated: animated)
      line.isChosen = isSelected
    }
  }

  private final class DiffHead: UITableViewHeaderFooterView {
    let line = DiffRowView()
    var pressed: () -> Void = {}
    override init(reuseIdentifier: String?) {
      super.init(reuseIdentifier: reuseIdentifier)
      line.fill(contentView)
      addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(press)))
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }
    @objc private func press() { pressed() }
  }

  extension UIView {
    fileprivate func fill(_ view: UIView) {
      frame = view.bounds
      autoresizingMask = [.flexibleWidth, .flexibleHeight]
      view.addSubview(self)
    }
  }
#endif
