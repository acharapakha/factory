#if canImport(AppKit)
import AppKit

/// Native macOS diff view backed by `NSTableView` with floating group rows and ordinary text cells.
@MainActor
public final class MacDiffView: NSView, NSTableViewDataSource, NSTableViewDelegate {
    public private(set) var controller: DiffController
    public private(set) var style: DiffStyle
    public let scrollView = NSScrollView()
    public let tableView = DiffTableView()
    public var pasteboardWriter: (String) -> Void = { NSPasteboard.general.clearContents(); NSPasteboard.general.setString($0, forType: .string) }

    private let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("diff"))
    private var visibleRows: [DiffRowID] = [], rowLookup: [DiffRowID: Int] = [:]
    private var appliedDocID: UUID?, appliedFolds: Set<Int> = [], appliedWraps = false
    private var appliedSearch: DiffSearchResult = .empty, appliedMatch: Int?, lastScrollToken: UInt64 = 0
    private var measuredCodeWidth: CGFloat = 0, lastLayoutWidth: CGFloat = 0
    private struct Anchor { let rowID: DiffRowID; let fraction: CGFloat; let insetTop: CGFloat }

    public init(controller: DiffController, style: DiffStyle = .default) {
        self.controller = controller; self.style = style
        super.init(frame: .zero)
        scrollView.hasVerticalScroller = true; scrollView.autohidesScrollers = true; scrollView.drawsBackground = true
        tableView.headerView = nil; tableView.floatsGroupRows = true; tableView.allowsMultipleSelection = true
        tableView.allowsEmptySelection = true; tableView.intercellSpacing = .zero; tableView.style = .plain
        tableView.addTableColumn(column); tableView.dataSource = self; tableView.delegate = self
        tableView.onCopyDisplayed = { [weak self] in self?.copySelectedDisplayedLines() }
        tableView.onCopyFull = { [weak self] in self?.copySelectedFullLines() }
        tableView.hasTruncatedSelection = { [weak self] in self?.hasTruncatedSelectedLines() ?? false }
        scrollView.documentView = tableView
        pin(scrollView, in: self)
        sync(controller: controller, style: style)
    }
    @available(*, unavailable) public required init?(coder: NSCoder) { nil }

    public func sync(controller newController: DiffController, style newStyle: DiffStyle) {
        if newController !== controller {
            controller = newController; appliedDocID = nil; appliedFolds = []
            appliedSearch = .empty; appliedMatch = nil; lastScrollToken = 0; tableView.deselectAll(nil)
        }
        let styleChanged = newStyle != style, docChanged = controller.document.id != appliedDocID
        let foldChanged = controller.foldedFileIDs != appliedFolds, wrapChanged = controller.wrapsLines != appliedWraps
        let searchChanged = controller.searchResult != appliedSearch || controller.currentMatchIndex != appliedMatch
        let anchor = (!docChanged && (styleChanged || foldChanged || wrapChanged)) ? captureAnchor() : nil

        if styleChanged { style = newStyle; scrollView.backgroundColor = style.background; tableView.backgroundColor = style.background }
        if docChanged || styleChanged { measuredCodeWidth = style.measuredCodeWidth(for: controller.document.widestTextSample) }
        if docChanged || foldChanged { rebuildVisibleRows(); appliedDocID = controller.document.id; appliedFolds = controller.foldedFileIDs }
        if wrapChanged || docChanged || styleChanged {
            appliedWraps = controller.wrapsLines; tableView.usesAutomaticRowHeights = controller.wrapsLines
            scrollView.hasHorizontalScroller = !controller.wrapsLines; updateColumnWidth()
        }
        if docChanged || foldChanged || wrapChanged || styleChanged {
            tableView.reloadData()
            if docChanged { scrollView.contentView.scroll(to: .zero); scrollView.reflectScrolledClipView(scrollView.contentView) }
            else { restoreAnchor(anchor) }
        } else if searchChanged {
            let v = tableView.rows(in: scrollView.contentView.bounds)
            if v.length > 0 { tableView.reloadData(forRowIndexes: IndexSet(integersIn: v.location..<(v.location + v.length)), columnIndexes: IndexSet(integer: 0)) }
        }
        appliedSearch = controller.searchResult; appliedMatch = controller.currentMatchIndex
        if let req = controller.scrollRequest, req.token != lastScrollToken { lastScrollToken = req.token; performScroll(req) }
    }

    public func syncFromController() { sync(controller: controller, style: style) }

    public override func setFrameSize(_ newSize: NSSize) {
        let widthChanged = abs(newSize.width - lastLayoutWidth) > 0.5 && lastLayoutWidth > 0
        let anchor = (widthChanged && controller.wrapsLines) ? captureAnchor() : nil
        super.setFrameSize(newSize); lastLayoutWidth = newSize.width
        layoutSubtreeIfNeeded(); updateColumnWidth()
        if let anchor {
            tableView.noteHeightOfRows(withIndexesChanged: IndexSet(integersIn: 0..<visibleRows.count))
            restoreAnchor(anchor)
        }
    }

    public var topVisibleRowID: DiffRowID? { captureAnchor()?.rowID }

    private func captureAnchor() -> Anchor? {
        guard !visibleRows.isEmpty else { return nil }
        let y = scrollView.contentView.bounds.origin.y
        if y <= 1 { return Anchor(rowID: visibleRows[0], fraction: 0, insetTop: 0) }
        let inset = style.fileHeaderHeight
        let range = tableView.rows(in: NSRect(x: 0, y: y + inset + 1, width: max(1, tableView.bounds.width), height: 4))
        let row = range.location
        guard range.length > 0, visibleRows.indices.contains(row) else { return nil }
        let rect = tableView.rect(ofRow: row)
        return Anchor(rowID: visibleRows[row], fraction: rect.height > 0 ? min(max((y + inset - rect.minY) / rect.height, 0), 1) : 0, insetTop: inset)
    }

    private func restoreAnchor(_ anchor: Anchor?) {
        guard let anchor, let row = rowLookup[anchor.rowID] else { return }
        for _ in 0..<2 {
            tableView.layoutSubtreeIfNeeded()
            let rect = tableView.rect(ofRow: row), maxY = max(0, tableView.bounds.height - scrollView.contentView.bounds.height)
            let targetY = min(max(0, rect.minY + anchor.fraction * rect.height - anchor.insetTop), maxY)
            scrollView.contentView.scroll(to: NSPoint(x: scrollView.contentView.bounds.origin.x, y: targetY))
            scrollView.reflectScrolledClipView(scrollView.contentView)
        }
    }

    private func performScroll(_ req: DiffScrollRequest) {
        guard let row = rowLookup[req.target] else { return }
        tableView.layoutSubtreeIfNeeded()
        let rect = tableView.rect(ofRow: row), clip = scrollView.contentView
        let targetY = min(max(0, req.centerVertically ? rect.midY - clip.bounds.height * 0.5 : rect.minY), max(0, tableView.bounds.height - clip.bounds.height))
        var targetX = clip.bounds.origin.x
        if !controller.wrapsLines, let range = req.highlightUTF16Range,
           case .body(let fi, let ri) = req.target, case .line(let line) = controller.document.files[fi].rows[ri] {
            let ns = line.renderedText as NSString
            let matchX = gutterWidth + ceil((ns.substring(to: min(range.lowerBound, ns.length)) as NSString).size(withAttributes: [.font: style.codeFont]).width)
            if matchX < targetX || matchX > targetX + clip.bounds.width - 80 { targetX = min(max(0, matchX - 80), max(0, tableView.bounds.width - clip.bounds.width)) }
        }
        clip.scroll(to: NSPoint(x: targetX, y: targetY)); scrollView.reflectScrolledClipView(clip)
    }

    private var gutterWidth: CGFloat { style.gutterWidth(forDigits: controller.document.maxLineNumberDigits) }
    private func updateColumnWidth() { let w = max(200, scrollView.contentView.bounds.width); column.width = controller.wrapsLines ? w : max(w, gutterWidth + measuredCodeWidth) }

    private func rebuildVisibleRows() {
        var rows: [DiffRowID] = []; rows.reserveCapacity(controller.document.files.count + controller.document.totalCodeLineCount)
        for file in controller.document.files {
            rows.append(.fileHeader(file.id))
            if !controller.foldedFileIDs.contains(file.id) { for r in file.rows.indices { rows.append(.body(fileIndex: file.id, rowIndex: r)) } }
        }
        visibleRows = rows; rowLookup = Dictionary(uniqueKeysWithValues: rows.enumerated().map { ($1, $0) })
    }

    private func selectedDiffLines() -> [DiffLine] {
        tableView.selectedRowIndexes.compactMap { idx in
            guard visibleRows.indices.contains(idx), case .body(let fi, let ri) = visibleRows[idx],
                  case .line(let line) = controller.document.files[fi].rows[ri] else { return nil }
            return line
        }
    }

    public func hasTruncatedSelectedLines() -> Bool { controller.hasTruncatedLine(in: selectedDiffLines()) }
    public func copySelectedDisplayedLines() { let t = controller.displayedCopyText(for: selectedDiffLines()); if !t.isEmpty { pasteboardWriter(t) } }
    public func copySelectedFullLines() { let t = controller.fullCopyText(for: selectedDiffLines()); if !t.isEmpty { pasteboardWriter(t) } }

    public func numberOfRows(in tableView: NSTableView) -> Int { visibleRows.count }
    public func tableView(_ tableView: NSTableView, isGroupRow row: Int) -> Bool {
        if visibleRows.indices.contains(row), case .fileHeader = visibleRows[row] { return true }; return false
    }
    public func tableView(_ tableView: NSTableView, shouldSelectRow row: Int) -> Bool {
        if visibleRows.indices.contains(row), case .body(let fi, let ri) = visibleRows[row], case .line = controller.document.files[fi].rows[ri] { return true }
        return false
    }
    public func tableView(_ tableView: NSTableView, heightOfRow row: Int) -> CGFloat {
        guard visibleRows.indices.contains(row) else { return style.fixedCodeRowHeight }
        switch visibleRows[row] {
        case .fileHeader: return style.fileHeaderHeight
        case .body(let fi, let ri): if case .line = controller.document.files[fi].rows[ri] { return style.fixedCodeRowHeight }; return style.hunkHeaderHeight
        }
    }

    public func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView? {
        guard visibleRows.indices.contains(row) else { return nil }
        switch visibleRows[row] {
        case .fileHeader(let fileID):
            let id = NSUserInterfaceItemIdentifier("Hdr")
            let cell = (tableView.makeView(withIdentifier: id, owner: self) as? MacHeaderCell) ?? MacHeaderCell(identifier: id)
            cell.configure(file: controller.document.files[fileID], folded: controller.isFolded(fileID: fileID), style: style) { [weak self] in
                self?.controller.toggleFold(fileID: fileID); self?.syncFromController()
            }
            return cell
        case .body(let fi, let ri):
            switch controller.document.files[fi].rows[ri] {
            case .hunkHeader(_, let text): return makeBanner(tableView, text: text, warning: false)
            case .notice(let text, let warn): return makeBanner(tableView, text: text, warning: warn)
            case .line(let line):
                let id = NSUserInterfaceItemIdentifier("Code")
                let cell = (tableView.makeView(withIdentifier: id, owner: self) as? MacCodeCell) ?? MacCodeCell(identifier: id)
                let attr = style.attributedCode(for: line, matches: controller.searchResult.matches, matchIndices: controller.searchResult.matchesByLine[line.id] ?? [], currentMatchIndex: controller.currentMatchIndex)
                if !controller.wrapsLines { let w = ceil(attr.size().width) + 24; if w > measuredCodeWidth { measuredCodeWidth = w; updateColumnWidth() } }
                cell.configure(line: line, gutter: style.gutterText(for: line, digits: controller.document.maxLineNumberDigits), gutterWidth: gutterWidth, attr: attr, wraps: controller.wrapsLines, style: style, onCopyDisplayed: { [weak self] in self?.pasteboardWriter(line.displayedCodeText) }, onCopyFull: { [weak self] in self?.pasteboardWriter(line.text) })
                return cell
            }
        }
    }

    private func makeBanner(_ tv: NSTableView, text: String, warning: Bool) -> NSView {
        let id = NSUserInterfaceItemIdentifier("Ban")
        let cell = (tv.makeView(withIdentifier: id, owner: self) as? MacBannerCell) ?? MacBannerCell(identifier: id)
        cell.configure(text: text, warning: warning, style: style); return cell
    }
}

@MainActor private func pin(_ child: NSView, in parent: NSView, h: CGFloat = 0, v: CGFloat = 0) {
    child.translatesAutoresizingMaskIntoConstraints = false; parent.addSubview(child)
    NSLayoutConstraint.activate([
        child.leadingAnchor.constraint(equalTo: parent.leadingAnchor, constant: h), child.trailingAnchor.constraint(equalTo: parent.trailingAnchor, constant: -h),
        child.topAnchor.constraint(equalTo: parent.topAnchor, constant: v), child.bottomAnchor.constraint(equalTo: parent.bottomAnchor, constant: -v),
    ])
}

@MainActor
public final class DiffTableView: NSTableView {
    var onCopyDisplayed: (() -> Void)?, onCopyFull: (() -> Void)?, hasTruncatedSelection: (() -> Bool)?
    @objc public func copy(_ sender: Any?) { onCopyDisplayed?() }
    @objc private func copyFullAction(_ sender: Any?) { onCopyFull?() }
    public override func validateUserInterfaceItem(_ item: any NSValidatedUserInterfaceItem) -> Bool {
        if item.action == #selector(copy(_:)) { return !selectedRowIndexes.isEmpty }
        if item.action == #selector(copyFullAction(_:)) { return hasTruncatedSelection?() ?? false }
        return super.validateUserInterfaceItem(item)
    }
    public override func menu(for event: NSEvent) -> NSMenu? {
        let r = row(at: convert(event.locationInWindow, from: nil))
        if r >= 0, !selectedRowIndexes.contains(r), delegate?.tableView?(self, shouldSelectRow: r) == true { selectRowIndexes(IndexSet(integer: r), byExtendingSelection: false) }
        guard !selectedRowIndexes.isEmpty else { return nil }
        let m = NSMenu(); m.addItem(withTitle: "Copy", action: #selector(copy(_:)), keyEquivalent: "")
        if hasTruncatedSelection?() == true { m.addItem(withTitle: "Copy Full Line", action: #selector(copyFullAction(_:)), keyEquivalent: "") }
        return m
    }
}

@MainActor
private final class MacHeaderCell: NSTableCellView {
    private let button = NSButton(), title = NSTextField(labelWithString: ""), meta = NSTextField(labelWithString: "")
    private var minHeight: NSLayoutConstraint!, onToggle: (() -> Void)?
    init(identifier: NSUserInterfaceItemIdentifier) {
        super.init(frame: .zero); self.identifier = identifier; wantsLayer = true
        button.bezelStyle = .inline; button.isBordered = false; button.target = self; button.action = #selector(toggle)
        title.lineBreakMode = .byTruncatingMiddle
        meta.setContentHuggingPriority(.required, for: .horizontal); meta.setContentCompressionResistancePriority(.required, for: .horizontal)
        let stack = NSStackView(views: [button, title, meta]); stack.spacing = 8; stack.edgeInsets = NSEdgeInsets(top: 0, left: 8, bottom: 0, right: 10)
        pin(stack, in: self)
        minHeight = heightAnchor.constraint(greaterThanOrEqualToConstant: 38); minHeight.isActive = true
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }
    func configure(file: DiffFile, folded: Bool, style: DiffStyle, onToggle: @escaping () -> Void) {
        self.onToggle = onToggle; minHeight.constant = style.fileHeaderHeight; layer?.backgroundColor = style.headerBackground.cgColor
        button.title = folded ? "▸" : "▾"; button.font = style.headerFont
        title.font = style.headerFont; title.textColor = style.text; title.stringValue = file.displayPath
        meta.font = style.gutterFont; meta.textColor = file.isBinary ? style.markText : style.secondaryText
        meta.stringValue = [file.modeSummary, file.isBinary ? "Binary" : "+\(file.additions) −\(file.deletions)"].compactMap { $0 }.joined(separator: "  ")
        setAccessibilityElement(true); setAccessibilityRole(.button); setAccessibilityLabel(file.headerAccessibilityLabel(isFolded: folded))
    }
    @objc private func toggle() { onToggle?() }
    override func accessibilityPerformPress() -> Bool { onToggle?(); return true }
}

@MainActor
private final class MacCodeCell: NSTableCellView {
    private let gutter = NSTextField(labelWithString: ""), code = NSTextField(labelWithString: "")
    private var gutterWidth: NSLayoutConstraint!, onCopyDisplayed: (() -> Void)?, onCopyFull: (() -> Void)?, truncated = false
    init(identifier: NSUserInterfaceItemIdentifier) {
        super.init(frame: .zero); self.identifier = identifier; wantsLayer = true
        gutter.isSelectable = false; gutter.alignment = .right; gutter.setAccessibilityElement(false)
        code.isSelectable = true; code.isEditable = false; code.isBordered = false; code.drawsBackground = false; code.setAccessibilityElement(false)
        code.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        gutter.translatesAutoresizingMaskIntoConstraints = false; code.translatesAutoresizingMaskIntoConstraints = false
        addSubview(gutter); addSubview(code); gutterWidth = gutter.widthAnchor.constraint(equalToConstant: 72)
        NSLayoutConstraint.activate([
            gutter.leadingAnchor.constraint(equalTo: leadingAnchor), gutter.topAnchor.constraint(equalTo: topAnchor, constant: 2), gutterWidth,
            code.leadingAnchor.constraint(equalTo: gutter.trailingAnchor, constant: 8), code.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
            code.topAnchor.constraint(equalTo: topAnchor, constant: 2), code.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -2),
        ])
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }
    func configure(line: DiffLine, gutter g: String, gutterWidth w: CGFloat, attr: NSAttributedString, wraps: Bool, style: DiffStyle, onCopyDisplayed: @escaping () -> Void, onCopyFull: @escaping () -> Void) {
        self.onCopyDisplayed = onCopyDisplayed; self.onCopyFull = onCopyFull; truncated = line.omittedScalarCount > 0
        layer?.backgroundColor = style.lineBackground(for: line).cgColor; gutterWidth.constant = w
        gutter.font = style.gutterFont; gutter.stringValue = g
        gutter.textColor = line.kind == .added ? style.addedMarker : (line.kind == .removed ? style.removedMarker : style.secondaryText)
        code.usesSingleLineMode = !wraps; code.maximumNumberOfLines = wraps ? 0 : 1
        code.lineBreakMode = wraps ? .byCharWrapping : .byClipping; code.attributedStringValue = attr
        setAccessibilityElement(true); setAccessibilityRole(.staticText); setAccessibilityLabel(line.accessibilitySummary)
    }
    override func accessibilityCustomActions() -> [NSAccessibilityCustomAction]? {
        var actions = [NSAccessibilityCustomAction(name: "Copy Displayed Line") { [weak self] in self?.onCopyDisplayed?(); return true }]
        if truncated { actions.append(NSAccessibilityCustomAction(name: "Copy Full Line") { [weak self] in self?.onCopyFull?(); return true }) }
        return actions
    }
}

@MainActor
private final class MacBannerCell: NSTableCellView {
    private let label = NSTextField(labelWithString: "")
    private var minHeight: NSLayoutConstraint!
    init(identifier: NSUserInterfaceItemIdentifier) {
        super.init(frame: .zero); self.identifier = identifier; wantsLayer = true
        label.lineBreakMode = .byTruncatingTail; pin(label, in: self, h: 12, v: 4)
        minHeight = heightAnchor.constraint(greaterThanOrEqualToConstant: 26); minHeight.isActive = true
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }
    func configure(text: String, warning: Bool, style: DiffStyle) {
        minHeight.constant = style.hunkHeaderHeight; layer?.backgroundColor = (warning ? style.markBackground : style.hunkBackground).cgColor
        label.font = style.gutterFont; label.textColor = warning ? style.markText : style.secondaryText; label.stringValue = text
        setAccessibilityElement(true); setAccessibilityRole(.staticText); setAccessibilityLabel(text)
    }
}
#endif
