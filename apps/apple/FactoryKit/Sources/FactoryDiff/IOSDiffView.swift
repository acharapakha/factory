#if canImport(UIKit)
import UIKit

/// Native iOS diff view backed by `UICollectionView` in compositional list layout with pinned section headers.
@MainActor
public final class IOSDiffView: UIView, UICollectionViewDataSource, UICollectionViewDelegate {
    public private(set) var controller: DiffController
    public private(set) var baseStyle: DiffStyle
    public private(set) var resolvedStyle: DiffStyle
    public let collectionView: UICollectionView
    public var pasteboardWriter: (String) -> Void = { UIPasteboard.general.string = $0 }

    private var appliedDocID: UUID?, appliedFolds: Set<Int> = [], appliedWraps = false
    private var appliedSearch: DiffSearchResult = .empty, appliedMatch: Int?, lastScrollToken: UInt64 = 0
    private var measuredCodeWidth: CGFloat = 0, horizontalOffset: CGFloat = 0, lastLayoutWidth: CGFloat = 0
    private struct Anchor { let indexPath: IndexPath; let fraction: CGFloat }

    public init(controller: DiffController, style: DiffStyle = .default) {
        self.controller = controller; self.baseStyle = style; self.resolvedStyle = style
        self.collectionView = UICollectionView(frame: .zero, collectionViewLayout: Self.makeLayout(style: style))
        super.init(frame: .zero)
        self.resolvedStyle = style.scaled(for: traitCollection)
        collectionView.backgroundColor = resolvedStyle.background; collectionView.allowsMultipleSelection = true
        collectionView.dataSource = self; collectionView.delegate = self
        collectionView.register(IOSHeaderView.self, forSupplementaryViewOfKind: UICollectionView.elementKindSectionHeader, withReuseIdentifier: "Hdr")
        collectionView.register(IOSCodeCell.self, forCellWithReuseIdentifier: "Code")
        collectionView.register(IOSBannerCell.self, forCellWithReuseIdentifier: "Ban")
        pin(collectionView, in: self)
        registerForTraitChanges([UITraitPreferredContentSizeCategory.self]) { (self: IOSDiffView, _) in
            let anchor = self.captureAnchor()
            self.resolvedStyle = self.baseStyle.scaled(for: self.traitCollection)
            self.measuredCodeWidth = self.resolvedStyle.measuredCodeWidth(for: self.controller.document.widestTextSample)
            self.collectionView.setCollectionViewLayout(Self.makeLayout(style: self.resolvedStyle), animated: false)
            self.collectionView.reloadData(); self.restoreAnchor(anchor)
        }
        sync(controller: controller, style: style)
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }

    private static func makeLayout(style: DiffStyle) -> UICollectionViewCompositionalLayout {
        let size = NSCollectionLayoutSize(widthDimension: .fractionalWidth(1), heightDimension: .estimated(style.fixedCodeRowHeight))
        let section = NSCollectionLayoutSection(group: .vertical(layoutSize: size, subitems: [NSCollectionLayoutItem(layoutSize: size)]))
        let header = NSCollectionLayoutBoundarySupplementaryItem(layoutSize: NSCollectionLayoutSize(widthDimension: .fractionalWidth(1), heightDimension: .estimated(style.fileHeaderHeight)), elementKind: UICollectionView.elementKindSectionHeader, alignment: .top)
        header.pinToVisibleBounds = true; section.boundarySupplementaryItems = [header]
        return UICollectionViewCompositionalLayout(section: section)
    }

    public func sync(controller newController: DiffController, style newBaseStyle: DiffStyle) {
        if newController !== controller {
            controller = newController; appliedDocID = nil; appliedFolds = []
            appliedSearch = .empty; appliedMatch = nil; lastScrollToken = 0; horizontalOffset = 0
        }
        let styleChanged = newBaseStyle != baseStyle
        if styleChanged { baseStyle = newBaseStyle; resolvedStyle = newBaseStyle.scaled(for: traitCollection); collectionView.backgroundColor = resolvedStyle.background }
        let docChanged = controller.document.id != appliedDocID, foldChanged = controller.foldedFileIDs != appliedFolds
        let wrapChanged = controller.wrapsLines != appliedWraps
        let searchChanged = controller.searchResult != appliedSearch || controller.currentMatchIndex != appliedMatch
        let anchor = (!docChanged && (styleChanged || wrapChanged)) ? captureAnchor() : nil

        if docChanged || styleChanged { measuredCodeWidth = resolvedStyle.measuredCodeWidth(for: controller.document.widestTextSample) }
        if docChanged {
            appliedDocID = controller.document.id; appliedFolds = controller.foldedFileIDs; appliedWraps = controller.wrapsLines
            horizontalOffset = 0; collectionView.reloadData(); collectionView.setContentOffset(.zero, animated: false)
        } else if styleChanged || wrapChanged {
            appliedWraps = controller.wrapsLines; appliedFolds = controller.foldedFileIDs; horizontalOffset = 0
            collectionView.setCollectionViewLayout(Self.makeLayout(style: resolvedStyle), animated: false)
            collectionView.reloadData(); restoreAnchor(anchor)
        } else if foldChanged {
            let changed = appliedFolds.symmetricDifference(controller.foldedFileIDs).filter { controller.document.files.indices.contains($0) }
            appliedFolds = controller.foldedFileIDs; if !changed.isEmpty { collectionView.reloadSections(IndexSet(changed)) }
        } else if searchChanged {
            let visible = collectionView.indexPathsForVisibleItems; if !visible.isEmpty { collectionView.reloadItems(at: visible) }
        }
        appliedSearch = controller.searchResult; appliedMatch = controller.currentMatchIndex
        if let req = controller.scrollRequest, req.token != lastScrollToken { lastScrollToken = req.token; performScroll(req) }
    }

    public func syncFromController() { sync(controller: controller, style: baseStyle) }

    public override func layoutSubviews() {
        let widthChanged = abs(bounds.width - lastLayoutWidth) > 0.5 && lastLayoutWidth > 0
        let anchor = (widthChanged && controller.wrapsLines) ? captureAnchor() : nil
        super.layoutSubviews(); lastLayoutWidth = bounds.width
        if let anchor { collectionView.collectionViewLayout.invalidateLayout(); collectionView.layoutIfNeeded(); restoreAnchor(anchor) }
    }

    public var topVisibleRowID: DiffRowID? { captureAnchor().map { .body(fileIndex: $0.indexPath.section, rowIndex: $0.indexPath.item) } }

    private func captureAnchor() -> Anchor? {
        let y = collectionView.contentOffset.y + collectionView.adjustedContentInset.top
        for ip in collectionView.indexPathsForVisibleItems.sorted() {
            if let a = collectionView.layoutAttributesForItem(at: ip), a.frame.maxY > y {
                return Anchor(indexPath: ip, fraction: a.frame.height > 0 ? min(max((y - a.frame.minY) / a.frame.height, 0), 1) : 0)
            }
        }
        return nil
    }

    private func restoreAnchor(_ anchor: Anchor?) {
        guard let anchor, anchor.indexPath.section < collectionView.numberOfSections,
              anchor.indexPath.item < collectionView.numberOfItems(inSection: anchor.indexPath.section) else { return }
        collectionView.layoutIfNeeded()
        guard let a = collectionView.layoutAttributesForItem(at: anchor.indexPath) else { return }
        let maxY = max(0, collectionView.contentSize.height - collectionView.bounds.height)
        collectionView.setContentOffset(CGPoint(x: 0, y: min(max(0, a.frame.minY + anchor.fraction * a.frame.height), maxY)), animated: false)
    }

    private func performScroll(_ req: DiffScrollRequest) {
        switch req.target {
        case .fileHeader(let fileID):
            if fileID < controller.document.files.count,
               let a = collectionView.layoutAttributesForSupplementaryElement(ofKind: UICollectionView.elementKindSectionHeader, at: IndexPath(item: 0, section: fileID)) {
                collectionView.setContentOffset(CGPoint(x: 0, y: a.frame.minY), animated: false)
            }
        case .body(let fi, let ri):
            guard fi < collectionView.numberOfSections, ri < collectionView.numberOfItems(inSection: fi) else { return }
            collectionView.scrollToItem(at: IndexPath(item: ri, section: fi), at: req.centerVertically ? .centeredVertically : .top, animated: false)
            if !controller.wrapsLines, let range = req.highlightUTF16Range, case .line(let line) = controller.document.files[fi].rows[ri] {
                let ns = line.renderedText as NSString
                syncHorizontal(max(0, ceil((ns.substring(to: min(range.lowerBound, ns.length)) as NSString).size(withAttributes: [.font: resolvedStyle.codeFont]).width) - 60), excluding: nil)
            }
        }
    }

    private func syncHorizontal(_ x: CGFloat, excluding source: UIScrollView?) {
        horizontalOffset = max(0, x)
        for case let cell as IOSCodeCell in collectionView.visibleCells where cell.codeScroll !== source { cell.setOffset(horizontalOffset) }
    }

    private func selectedDiffLines() -> [DiffLine] {
        (collectionView.indexPathsForSelectedItems ?? []).sorted().compactMap { ip in
            guard controller.document.files.indices.contains(ip.section), controller.document.files[ip.section].rows.indices.contains(ip.item),
                  case .line(let line) = controller.document.files[ip.section].rows[ip.item] else { return nil }
            return line
        }
    }

    public func copySelectedDisplayedLines() { let t = controller.displayedCopyText(for: selectedDiffLines()); if !t.isEmpty { pasteboardWriter(t) } }
    public func copySelectedFullLines() { let t = controller.fullCopyText(for: selectedDiffLines()); if !t.isEmpty { pasteboardWriter(t) } }
    public override func copy(_ sender: Any?) { copySelectedDisplayedLines() }

    public func numberOfSections(in collectionView: UICollectionView) -> Int { controller.document.files.count }
    public func collectionView(_ collectionView: UICollectionView, numberOfItemsInSection section: Int) -> Int {
        let f = controller.document.files[section]; return controller.isFolded(fileID: f.id) ? 0 : f.rows.count
    }

    public func collectionView(_ collectionView: UICollectionView, viewForSupplementaryElementOfKind kind: String, at indexPath: IndexPath) -> UICollectionReusableView {
        let h = collectionView.dequeueReusableSupplementaryView(ofKind: kind, withReuseIdentifier: "Hdr", for: indexPath) as! IOSHeaderView
        let f = controller.document.files[indexPath.section]
        h.configure(file: f, folded: controller.isFolded(fileID: f.id), style: resolvedStyle) { [weak self] in self?.controller.toggleFold(fileID: f.id); self?.syncFromController() }
        return h
    }

    public func collectionView(_ collectionView: UICollectionView, cellForItemAt indexPath: IndexPath) -> UICollectionViewCell {
        switch controller.document.files[indexPath.section].rows[indexPath.item] {
        case .hunkHeader(_, let text): let c = collectionView.dequeueReusableCell(withReuseIdentifier: "Ban", for: indexPath) as! IOSBannerCell; c.configure(text: text, warning: false, style: resolvedStyle); return c
        case .notice(let text, let warn): let c = collectionView.dequeueReusableCell(withReuseIdentifier: "Ban", for: indexPath) as! IOSBannerCell; c.configure(text: text, warning: warn, style: resolvedStyle); return c
        case .line(let line):
            let c = collectionView.dequeueReusableCell(withReuseIdentifier: "Code", for: indexPath) as! IOSCodeCell
            let attr = resolvedStyle.attributedCode(for: line, matches: controller.searchResult.matches, matchIndices: controller.searchResult.matchesByLine[line.id] ?? [], currentMatchIndex: controller.currentMatchIndex)
            if !controller.wrapsLines { measuredCodeWidth = max(measuredCodeWidth, ceil(attr.size().width) + 24) }
            c.configure(line: line, gutter: resolvedStyle.gutterText(for: line, digits: controller.document.maxLineNumberDigits), gutterWidth: resolvedStyle.gutterWidth(forDigits: controller.document.maxLineNumberDigits), attr: attr, wraps: controller.wrapsLines, codeWidth: measuredCodeWidth, offset: horizontalOffset, style: resolvedStyle, onScroll: { [weak self] x, sv in self?.syncHorizontal(x, excluding: sv) }, onCopyDisplayed: { [weak self] in self?.pasteboardWriter(line.displayedCodeText) }, onCopyFull: { [weak self] in self?.pasteboardWriter(line.text) })
            return c
        }
    }

    public func collectionView(_ collectionView: UICollectionView, shouldSelectItemAt indexPath: IndexPath) -> Bool {
        if case .line = controller.document.files[indexPath.section].rows[indexPath.item] { return true }; return false
    }

    public func collectionView(_ collectionView: UICollectionView, contextMenuConfigurationForItemsAt indexPaths: [IndexPath], point: CGPoint) -> UIContextMenuConfiguration? {
        guard let ip = indexPaths.first, case .line(let line) = controller.document.files[ip.section].rows[ip.item] else { return nil }
        return UIContextMenuConfiguration(actionProvider: { [weak self] _ in
            var actions = [UIAction(title: "Copy", image: UIImage(systemName: "doc.on.doc")) { _ in self?.pasteboardWriter(line.displayedCodeText) }]
            if line.omittedScalarCount > 0 { actions.append(UIAction(title: "Copy Full Line", image: UIImage(systemName: "doc.on.doc.fill")) { _ in self?.pasteboardWriter(line.text) }) }
            return UIMenu(children: actions)
        })
    }
}

@MainActor private func pin(_ child: UIView, in parent: UIView, h: CGFloat = 0, v: CGFloat = 0) {
    child.translatesAutoresizingMaskIntoConstraints = false; parent.addSubview(child)
    NSLayoutConstraint.activate([
        child.leadingAnchor.constraint(equalTo: parent.leadingAnchor, constant: h), child.trailingAnchor.constraint(equalTo: parent.trailingAnchor, constant: -h),
        child.topAnchor.constraint(equalTo: parent.topAnchor, constant: v), child.bottomAnchor.constraint(equalTo: parent.bottomAnchor, constant: -v),
    ])
}

@MainActor
private final class IOSHeaderView: UICollectionReusableView {
    private let button = UIButton(type: .system), meta = UILabel()
    private var onToggle: (() -> Void)?
    override init(frame: CGRect) {
        super.init(frame: frame)
        button.contentHorizontalAlignment = .leading; button.titleLabel?.lineBreakMode = .byTruncatingMiddle
        button.addTarget(self, action: #selector(tapped), for: .touchUpInside)
        meta.setContentCompressionResistancePriority(.required, for: .horizontal)
        let stack = UIStackView(arrangedSubviews: [button, meta]); stack.spacing = 8; pin(stack, in: self, h: 12, v: 6)
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }
    func configure(file: DiffFile, folded: Bool, style: DiffStyle, onToggle: @escaping () -> Void) {
        self.onToggle = onToggle; backgroundColor = style.headerBackground
        button.setTitle("\(folded ? "▸" : "▾") \(file.displayPath)", for: .normal); button.titleLabel?.font = style.headerFont; button.setTitleColor(style.text, for: .normal)
        meta.font = style.gutterFont; meta.textColor = file.isBinary ? style.markText : style.secondaryText
        meta.text = [file.modeSummary, file.isBinary ? "Binary" : "+\(file.additions) −\(file.deletions)"].compactMap { $0 }.joined(separator: "  ")
        isAccessibilityElement = true; accessibilityTraits = [.button, .header]; accessibilityLabel = file.headerAccessibilityLabel(isFolded: folded)
    }
    @objc private func tapped() { onToggle?() }
    override func accessibilityActivate() -> Bool { onToggle?(); return true }
}

@MainActor
private final class IOSCodeCell: UICollectionViewCell, UIScrollViewDelegate {
    let codeScroll = UIScrollView()
    private let gutter = UILabel(), code = UILabel()
    private var gutterWidth: NSLayoutConstraint!, codeWidth: NSLayoutConstraint!
    private var onScroll: ((CGFloat, UIScrollView) -> Void)?, onCopyDisplayed: (() -> Void)?, onCopyFull: (() -> Void)?, syncing = false
    override init(frame: CGRect) {
        super.init(frame: frame)
        gutter.textAlignment = .right; gutter.translatesAutoresizingMaskIntoConstraints = false
        codeScroll.showsVerticalScrollIndicator = false; codeScroll.showsHorizontalScrollIndicator = false; codeScroll.delegate = self; codeScroll.translatesAutoresizingMaskIntoConstraints = false
        code.translatesAutoresizingMaskIntoConstraints = false
        contentView.addSubview(gutter); contentView.addSubview(codeScroll); codeScroll.addSubview(code)
        gutterWidth = gutter.widthAnchor.constraint(equalToConstant: 72)
        codeWidth = code.widthAnchor.constraint(equalTo: codeScroll.frameLayoutGuide.widthAnchor)
        NSLayoutConstraint.activate([
            gutter.leadingAnchor.constraint(equalTo: contentView.leadingAnchor), gutter.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 3), gutterWidth,
            codeScroll.leadingAnchor.constraint(equalTo: gutter.trailingAnchor, constant: 8), codeScroll.trailingAnchor.constraint(equalTo: contentView.trailingAnchor, constant: -8),
            codeScroll.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 3), codeScroll.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -3),
            code.leadingAnchor.constraint(equalTo: codeScroll.contentLayoutGuide.leadingAnchor), code.trailingAnchor.constraint(equalTo: codeScroll.contentLayoutGuide.trailingAnchor),
            code.topAnchor.constraint(equalTo: codeScroll.contentLayoutGuide.topAnchor), code.bottomAnchor.constraint(equalTo: codeScroll.contentLayoutGuide.bottomAnchor),
            code.heightAnchor.constraint(equalTo: codeScroll.frameLayoutGuide.heightAnchor), codeWidth,
        ])
    }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }
    override var isSelected: Bool {
        didSet {
            contentView.layer.borderWidth = isSelected ? 1 : 0; contentView.layer.borderColor = isSelected ? tintColor.cgColor : nil
            accessibilityTraits = isSelected ? [.staticText, .selected] : [.staticText]
        }
    }
    func setOffset(_ x: CGFloat) {
        guard !syncing, codeScroll.isScrollEnabled else { return }
        syncing = true; codeScroll.contentOffset.x = min(max(0, x), max(0, codeScroll.contentSize.width - codeScroll.bounds.width)); syncing = false
    }
    func scrollViewDidScroll(_ sv: UIScrollView) { if !syncing, sv.isScrollEnabled { onScroll?(sv.contentOffset.x, sv) } }
    func configure(line: DiffLine, gutter g: String, gutterWidth w: CGFloat, attr: NSAttributedString, wraps: Bool, codeWidth cw: CGFloat, offset: CGFloat, style: DiffStyle, onScroll: @escaping (CGFloat, UIScrollView) -> Void, onCopyDisplayed: @escaping () -> Void, onCopyFull: @escaping () -> Void) {
        self.onScroll = onScroll; self.onCopyDisplayed = onCopyDisplayed; self.onCopyFull = onCopyFull
        contentView.backgroundColor = style.lineBackground(for: line); gutterWidth.constant = w; gutter.font = style.gutterFont; gutter.text = g
        gutter.textColor = line.kind == .added ? style.addedMarker : (line.kind == .removed ? style.removedMarker : style.secondaryText)
        code.numberOfLines = wraps ? 0 : 1; code.lineBreakMode = wraps ? .byCharWrapping : .byClipping; code.attributedText = attr
        codeScroll.isScrollEnabled = !wraps; codeWidth.isActive = false
        codeWidth = wraps ? code.widthAnchor.constraint(equalTo: codeScroll.frameLayoutGuide.widthAnchor) : code.widthAnchor.constraint(greaterThanOrEqualToConstant: cw)
        codeWidth.isActive = true; if !wraps { setOffset(offset) }
        isAccessibilityElement = true; accessibilityTraits = isSelected ? [.staticText, .selected] : [.staticText]; accessibilityLabel = line.accessibilitySummary
        var actions = [UIAccessibilityCustomAction(name: "Copy Displayed Line") { [weak self] _ in self?.onCopyDisplayed?(); return true }]
        if line.omittedScalarCount > 0 { actions.append(UIAccessibilityCustomAction(name: "Copy Full Line") { [weak self] _ in self?.onCopyFull?(); return true }) }
        accessibilityCustomActions = actions
    }
}

@MainActor
private final class IOSBannerCell: UICollectionViewCell {
    private let label = UILabel()
    override init(frame: CGRect) { super.init(frame: frame); label.numberOfLines = 0; pin(label, in: contentView, h: 12, v: 4) }
    @available(*, unavailable) required init?(coder: NSCoder) { nil }
    func configure(text: String, warning: Bool, style: DiffStyle) {
        contentView.backgroundColor = warning ? style.markBackground : style.hunkBackground
        label.font = style.gutterFont; label.textColor = warning ? style.markText : style.secondaryText; label.text = text
        isAccessibilityElement = true; accessibilityTraits = .staticText; accessibilityLabel = text
    }
}
#endif
