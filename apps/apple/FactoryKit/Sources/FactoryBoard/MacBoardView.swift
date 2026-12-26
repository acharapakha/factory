#if os(macOS)
import SwiftUI

/// Native macOS board view:
/// - Five columns with cards and single-Canvas orthogonal dependency lines
/// - Zoom controls (toolbar + magnify gesture + keyboard shortcuts)
/// - Keyboard navigation as one Tab stop: up/down in reading order, left to waits-for,
///   right to holds-up (left then right returns via trail), walking centers the card
/// - Clicking a card moves nothing under the pointer
/// - Narrow width (< 186 pt per column) or large text automatically switches to `BoardListView`
/// - Virtualized vertical band rendering keeps 500 tickets + 1,500 dependencies under 16 ms/frame
public struct MacBoardView: View {
    public let snapshot: BoardSnapshot
    public let style: BoardStyle?
    public let foldLongColumns: Bool
    public let showAllLinesByDefault: Bool
    public let onOpenCard: (String) -> Void
    public let onStartTicket: ((String) -> Void)?
    public let onRetrySource: ((String) -> Void)?

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.openURL) private var openURL

    @State private var selectedID: String?
    @State private var walkTrail: [String] = []
    @State private var findQuery = ""
    @State private var zoom: CGFloat = 1.0
    @State private var gestureZoom: CGFloat = 1.0
    @State private var unfoldedColumns: Set<String> = []
    @State private var unfoldedFinished: Set<String> = []
    @State private var keptCells: [String: [String: BoardLayout.Cell]] = [:]
    @State private var availableWidth: CGFloat = 1200
    @State private var viewportRect: CGRect = CGRect(x: 0, y: 0, width: 1200, height: 800)
    @State private var scrollPosition = ScrollPosition(edge: .top)
    @FocusState private var cardsFocused: Bool

    private static let minZoom: CGFloat = 0.5
    private static let maxZoom: CGFloat = 2.0
    private static let zoomStep: CGFloat = 0.15

    public init(
        snapshot: BoardSnapshot,
        style: BoardStyle? = nil,
        foldLongColumns: Bool = true,
        showAllLinesByDefault: Bool = false,
        onOpenCard: @escaping (String) -> Void = { _ in },
        onStartTicket: ((String) -> Void)? = nil,
        onRetrySource: ((String) -> Void)? = nil
    ) {
        self.snapshot = snapshot
        self.style = style
        self.foldLongColumns = foldLongColumns
        self.showAllLinesByDefault = showAllLinesByDefault
        self.onOpenCard = onOpenCard
        self.onStartTicket = onStartTicket
        self.onRetrySource = onRetrySource
    }

    private var resolvedStyle: BoardStyle {
        style ?? BoardStyle(colors: BoardColors.defaultColors(for: colorScheme))
    }

    private var effectiveZoom: CGFloat {
        min(Self.maxZoom, max(Self.minZoom, zoom * gestureZoom))
    }

    private var textScale: CGFloat {
        resolvedStyle.textScale
    }

    private var gutters: [CGFloat] {
        [0, 26, 28, 44, 44, 26].map { $0 * min(textScale, 1.4) }
    }

    private var boardWidth: CGFloat {
        max(320, availableWidth - 48)
    }

    private var unscaledColumnWidth: CGFloat {
        (boardWidth - gutters.reduce(0, +)) / 5.0
    }

    /// Below 186 pt per column, or with accessibility text sizes, switch to the plain-language list.
    private var usesListMode: Bool {
        unscaledColumnWidth < 186 * textScale || dynamicTypeSize.isAccessibilitySize
    }

    private var isFiltering: Bool {
        !findQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public var body: some View {
        let activeStyle = resolvedStyle
        let look = BoardFocusLook(snapshot: snapshot, selected: selectedID)

        VStack(spacing: 0) {
            topBar(style: activeStyle)
            Divider()

            ScrollView([.vertical, .horizontal]) {
                VStack(alignment: .leading, spacing: 24) {
                    if snapshot.projects.count > 1 {
                        projectTiles(style: activeStyle)
                    }

                    // One Tab stop for all cards; arrow keys walk the reading order and dependency links.
                    VStack(alignment: .leading, spacing: 32) {
                        ForEach(snapshot.projects) { project in
                            projectSection(project: project, look: look, style: activeStyle)
                                .id("project.\(project.id)")
                        }
                    }
                    .focusable(true, interactions: .edit)
                    .focused($cardsFocused)
                    .focusEffectDisabled()
                    .onKeyPress(.upArrow) { walk(.up) }
                    .onKeyPress(.downArrow) { walk(.down) }
                    .onKeyPress(.leftArrow) { walk(.back) }
                    .onKeyPress(.rightArrow) { walk(.ahead) }
                    .onKeyPress(.return) {
                        if let selectedID {
                            onOpenCard(selectedID)
                            return .handled
                        }
                        return .ignored
                    }
                    .onKeyPress(.escape) { handleEscape() }
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel("Cards. Arrow keys walk through cards and along dependency lines.")
                    .accessibilityIdentifier("board.cards")
                }
                .padding(24)
                .frame(minWidth: availableWidth, alignment: .topLeading)
            }
            .scrollPosition($scrollPosition)
            .onScrollGeometryChange(for: CGRect.self) { geo in
                geo.visibleRect
            } action: { _, newRect in
                // Update only when moving meaningfully so stationary frames do zero work.
                if abs(newRect.minY - viewportRect.minY) > 24
                    || abs(newRect.height - viewportRect.height) > 24
                    || abs(newRect.width - viewportRect.width) > 24
                {
                    viewportRect = newRect
                }
            }
            .onGeometryChange(for: CGFloat.self) { proxy in
                proxy.size.width
            } action: { _, width in
                if width > 0 { availableWidth = width }
            }
            .gesture(
                MagnifyGesture()
                    .onChanged { value in
                        gestureZoom = value.magnification
                    }
                    .onEnded { value in
                        zoom = min(Self.maxZoom, max(Self.minZoom, zoom * value.magnification))
                        gestureZoom = 1.0
                    }
            )
            .background(activeStyle.colors.background)

            if let selectedID, let card = snapshot.cardsByID[selectedID] {
                Divider()
                selectedCardBar(card: card, style: activeStyle)
            }
        }
    }

    // MARK: - Top Bar (Title, Search, Zoom)

    private func topBar(style: BoardStyle) -> some View {
        HStack(spacing: 16) {
            Text(summaryHeadline())
                .font(style.fonts.title)
                .foregroundStyle(style.colors.heading)
                .lineLimit(1)

            Spacer(minLength: 12)

            HStack(spacing: 8) {
                TextField("Find title or ID", text: $findQuery)
                    .textFieldStyle(.roundedBorder)
                    .frame(width: 200)
                    .accessibilityIdentifier("board.find")

                if isFiltering {
                    let open = snapshot.projects.flatMap(\.cards)
                    let matches = open.count { matchesFilter($0) }
                    Text("\(matches) of \(open.count)")
                        .font(style.fonts.small)
                        .foregroundStyle(style.colors.textSecondary)
                    Button("Show all") { findQuery = "" }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                }
            }

            if !usesListMode {
                HStack(spacing: 4) {
                    Button {
                        zoom = max(Self.minZoom, zoom - Self.zoomStep)
                    } label: {
                        Image(systemName: "minus.magnifyingglass")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .keyboardShortcut("-", modifiers: .command)
                    .help("Zoom out")
                    .accessibilityLabel("Zoom out")
                    .accessibilityIdentifier("board.zoomOut")

                    Button("\(Int((effectiveZoom * 100).rounded()))%") {
                        zoom = 1.0
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .keyboardShortcut("0", modifiers: .command)
                    .help("Reset zoom to 100%")
                    .accessibilityLabel("Reset zoom")
                    .accessibilityIdentifier("board.zoomReset")

                    Button {
                        zoom = min(Self.maxZoom, zoom + Self.zoomStep)
                    } label: {
                        Image(systemName: "plus.magnifyingglass")
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .keyboardShortcut("+", modifiers: .command)
                    .help("Zoom in")
                    .accessibilityLabel("Zoom in")
                    .accessibilityIdentifier("board.zoomIn")
                }
            }
        }
        .padding(.horizontal, 24)
        .padding(.vertical, 12)
        .background(style.colors.surface)
    }

    private func summaryHeadline() -> String {
        if snapshot.projects.allSatisfy({ $0.cards.isEmpty }) {
            return "Everything is done"
        }
        let openCards = snapshot.projects.flatMap(\.cards)
        let trouble = openCards.count { $0.state.isTrouble }
        let ready = openCards.filter { $0.state == .ready || $0.state == .wasReady }
        let troubleText = trouble == 0 ? "Nothing needs a look" : "\(trouble) \(trouble == 1 ? "needs" : "need") a look"
        let oldNote = snapshot.isOffline ? " (offline)" : (ready.contains(where: \.isOld) ? ", some by an old reading" : "")
        return "\(troubleText), \(ready.count) ready\(oldNote)"
    }

    // MARK: - Overview Tiles

    private func projectTiles(style: BoardStyle) -> some View {
        LazyVGrid(
            columns: [GridItem(.adaptive(minimum: 240 * textScale), spacing: 12, alignment: .top)],
            alignment: .leading,
            spacing: 12
        ) {
            ForEach(snapshot.projects) { project in
                let trouble = project.cards(inColumn: 0).count
                Button {
                    scrollPosition.scrollTo(id: "project.\(project.id)", anchor: .top)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(project.name)
                            .font(style.fonts.bodyStrong)
                            .foregroundStyle(style.colors.heading)
                        if trouble > 0 {
                            Label("\(trouble) \(trouble == 1 ? "needs" : "need") a look", systemImage: BoardCardState.needsYou.symbolName)
                                .font(style.fonts.detailStrong)
                                .foregroundStyle(style.colors.warningText)
                        }
                        Text(tileSummary(project))
                            .font(style.fonts.detail)
                            .foregroundStyle(style.colors.text)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .frame(maxWidth: .infinity, minHeight: 80 * textScale, alignment: .topLeading)
                    .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(style.colors.surface))
                    .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(style.colors.borderControl))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("board.tile.\(project.id)")
            }
        }
    }

    private func tileSummary(_ project: BoardProject) -> String {
        guard !project.cards.isEmpty else {
            return project.finished.isEmpty ? "No work yet" : "Everything is done"
        }
        let underWay = project.cards(inColumn: 1).count
        let ready = project.cards(inColumn: 2).count
        let blocked = project.cards(inColumn: 3).count + project.cards(inColumn: 4).count
        return "\(underWay) under way, \(ready) ready, \(blocked) blocked"
    }

    // MARK: - Project Section

    private func projectSection(project: BoardProject, look: BoardFocusLook, style: BoardStyle) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            projectHeader(project: project, style: style)

            if usesListMode {
                BoardListView(
                    project: project,
                    snapshot: snapshot,
                    style: style,
                    selectedID: selectedID,
                    foldLimit: 8,
                    softNonTroubleTint: false,
                    onSelect: { id in
                        // A click moves nothing under the pointer.
                        selectedID = id
                        walkTrail = []
                        cardsFocused = true
                    },
                    onRetrySource: onRetrySource
                )
            } else {
                sourceNotice(project: project, style: style)

                ForEach(project.circles, id: \.self) { circle in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Image(systemName: "arrow.triangle.2.circlepath")
                            .foregroundStyle(style.colors.warningText)
                            .accessibilityHidden(true)
                        Text("\(circle.count) tickets wait for each other: \((circle + circle.prefix(1)).joined(separator: " → ")). None can start until one of these links is removed.")
                            .font(style.fonts.body)
                            .foregroundStyle(style.colors.heading)
                    }
                    .accessibilityElement(children: .combine)
                }

                if project.cards.isEmpty {
                    emptyProjectPanel(project: project, style: style)
                } else if isFiltering, !project.cards.contains(where: matchesFilter) {
                    Text("No open ticket here matches.")
                        .font(style.fonts.body)
                        .foregroundStyle(style.colors.textSecondary)
                } else {
                    projectGrid(project: project, look: look, style: style)
                }

                asideGroups(project: project, look: look, style: style)
                finishedGroup(project: project, look: look, style: style)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(project.name)
    }

    private func projectHeader(project: BoardProject, style: BoardStyle) -> some View {
        let fresh = project.cards.filter(\.isNew)
        return VStack(alignment: .leading, spacing: 6) {
            Divider()
            HStack(spacing: 14) {
                Text(project.name)
                    .font(style.fonts.section)
                    .foregroundStyle(style.colors.heading)
                    .accessibilityAddTraits(.isHeader)

                if let holdUp = project.biggestHoldUp {
                    Text("\(holdUp.id) holds up \(holdUp.holdsUpCount)")
                        .font(style.fonts.detail)
                        .foregroundStyle(style.colors.textSecondary)
                }

                if let sourceName = project.sourceName, let sourceURL = project.sourceURL {
                    Button("Open \(sourceName)") {
                        openURL(sourceURL)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }

                if let firstNew = fresh.first {
                    Button("\(fresh.count) new") {
                        selectedID = firstNew.id
                        walkTrail = []
                        centerCard(firstNew.id)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }

                Spacer(minLength: 0)
            }
            // Fixed minimum height so arriving tickets move nothing.
            .frame(minHeight: 36)
        }
    }

    @ViewBuilder
    private func sourceNotice(project: BoardProject, style: BoardStyle) -> some View {
        let sourceTitle = project.sourceName ?? "Ticket system"
        let clockText = project.readingAsOf.map { BoardFormatting.clock($0, now: Date()) }
        switch project.readingStatus {
        case .none, .live:
            EmptyView()
        case .cached:
            VStack(alignment: .leading, spacing: 2) {
                Text(clockText.map { "Tickets from \($0)." } ?? "Tickets from an earlier reading.")
                    .font(style.fonts.bodyStrong)
                    .foregroundStyle(style.colors.heading)
                Text("What is ready or blocked may have changed.")
                    .font(style.fonts.detail)
                    .foregroundStyle(style.colors.text)
            }
        case .unreachable, .checking:
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(clockText.map { "\(sourceTitle) can't be reached. Tickets from \($0)." } ?? "\(sourceTitle) can't be reached.")
                        .font(style.fonts.bodyStrong)
                        .foregroundStyle(style.colors.heading)
                    let retryNote = project.retryFailedAt.map { "Tried again at \(BoardFormatting.clock($0, now: Date())): still no answer. " } ?? ""
                    Text("\(retryNote)Running work is not affected. What is ready or blocked may have changed.")
                        .font(style.fonts.detail)
                        .foregroundStyle(style.colors.text)
                }
                Spacer(minLength: 8)
                if let onRetrySource {
                    Button(project.readingStatus == .checking ? "Asking…" : "Retry") {
                        onRetrySource(project.id)
                    }
                    .buttonStyle(.bordered)
                    .disabled(project.readingStatus == .checking || snapshot.isOffline)
                }
            }
            .padding(12)
            .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(style.colors.warningFill))
            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(style.colors.border))
        }
    }

    private func emptyProjectPanel(project: BoardProject, style: BoardStyle) -> some View {
        let message: String = if project.readingStatus == .none {
            "No ticket system is connected, so there is no queue to show."
        } else if project.finished.isEmpty {
            "There are no tickets yet."
        } else {
            "Everything is done. Nothing is queued."
        }
        return Text(message)
            .font(style.fonts.body)
            .foregroundStyle(style.colors.heading)
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(style.colors.surface))
            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(style.colors.border))
    }

    // MARK: - Five-Column Graph with Single-Canvas Lines and Virtualized Band

    private func visibleCards(in project: BoardProject, column: Int) -> [BoardCard] {
        let all = project.cards(inColumn: column)
        if isFiltering { return all.filter(matchesFilter) }
        guard foldLongColumns, column != 0, all.count > 10, !unfoldedColumns.contains(foldKey(project.id, column)) else {
            return all
        }
        let near: Set<String> = selectedID
            .flatMap { snapshot.cardsByID[$0]?.links }
            .map { Set($0.waitsFor + $0.blocks) } ?? []
        return all.enumerated().compactMap { idx, card in
            if idx < 8 || !card.links.circle.isEmpty || card.id == selectedID || near.contains(card.id) {
                return card
            }
            return nil
        }
    }

    private func foldKey(_ projectId: String, _ column: Int) -> String {
        "board.\(projectId).\(column)"
    }

    private func scene(for project: BoardProject) -> (scene: BoardLayout.Scene, columns: [[BoardCard]], edges: [BoardLayout.Edge]) {
        let columns = (0..<5).map { visibleCards(in: project, column: $0) }
        let shownCards = columns.flatMap { $0 }
        let edges = shownCards.flatMap { card in
            card.links.waitsFor.map { BoardLayout.Edge(from: $0, to: card.id) }
        }
        let geometry = BoardLayout.Geometry(
            columnWidth: unscaledColumnWidth,
            cardHeight: 114 * textScale,
            gapY: 18,
            gutters: gutters
        )
        let kept = isFiltering ? [:] : (keptCells[project.id] ?? [:])
        let placed = BoardLayout.place(columns.map { $0.map(\.id) }, edges: edges, kept: kept)
        let stubs = shownCards.filter { card in
            !card.links.unresolved.isEmpty
                || !card.links.cancelledDeps.isEmpty
                || !card.links.unknownDeps.isEmpty
                || card.links.waitsFor.contains { placed[$0] == nil }
        }.map(\.id)
        let builtScene = BoardLayout.Scene(
            columns: columns.map { $0.map(\.id) },
            edges: edges,
            unresolvedOrExternalIDs: stubs,
            kept: kept,
            geometry: geometry
        )
        return (builtScene, columns, edges)
    }

    private func projectGrid(project: BoardProject, look: BoardFocusLook, style: BoardStyle) -> some View {
        let built = scene(for: project)
        let scene = built.scene
        let columns = built.columns
        let geometry = scene.geometry
        let currentZoom = effectiveZoom

        let drawnRoutes = BoardLineRenderer.visibleRoutes(
            from: scene.routes,
            cardsByID: snapshot.cardsByID,
            look: look,
            showAllLines: showAllLinesByDefault
        )
        let omittedCalm = !showAllLinesByDefault && look.selected == nil && scene.routes.count > BoardLineRenderer.calmLineLimit
        let inGrid = project.cards.filter { $0.column.gridIndex != nil }
        let inGridIDs = Set(inGrid.map(\.id))
        let totalProjectEdges = inGrid.reduce(0) { $0 + $1.links.waitsFor.count { inGridIDs.contains($0) } }
        let foldedEdgeCount = max(0, totalProjectEdges - scene.routes.count)

        let notes: [String] = [
            omittedCalm ? "Only lines from work that needs a look are drawn." : nil,
            (!isFiltering && foldedEdgeCount > 0)
                ? "\(foldedEdgeCount) \(foldedEdgeCount == 1 ? "line leads" : "lines lead") to folded cards and \(foldedEdgeCount == 1 ? "is" : "are") not drawn."
                : nil,
        ].compactMap(\.self)

        // Quantized virtualized band keeps Metal canvas textures compact and scroll frames under 16 ms.
        let unscaledTotalHeight = scene.contentSize.height + geometry.gapY
        let bandStep: CGFloat = max(900, (viewportRect.height / max(0.25, currentZoom)))
        let estimatedTop = max(0, (viewportRect.minY / max(0.25, currentZoom)) - 220)
        let bandOriginY: CGFloat = unscaledTotalHeight <= 3200
            ? 0
            : max(0, (floor(estimatedTop / bandStep) * bandStep) - 300)
        let bandHeight: CGFloat = unscaledTotalHeight <= 3200
            ? unscaledTotalHeight
            : min(unscaledTotalHeight - bandOriginY, bandStep + 900)

        let firstRow = max(0, Int(floor((bandOriginY - geometry.gapY) / geometry.pitch)))
        let lastRow = min(scene.maxRow, Int(ceil((bandOriginY + bandHeight) / geometry.pitch)))

        let visibleRowCards: [(card: BoardCard, cell: BoardLayout.Cell)] = {
            guard firstRow <= lastRow, !scene.cardsByRow.isEmpty else { return [] }
            var out: [(BoardCard, BoardLayout.Cell)] = []
            for r in firstRow...lastRow where r < scene.cardsByRow.count {
                for id in scene.cardsByRow[r] {
                    if let card = snapshot.cardsByID[id], let cell = scene.cells[id] {
                        out.append((card, cell))
                    }
                }
            }
            return out
        }()

        let scaledWidth = scene.contentSize.width * currentZoom
        let scaledHeight = (scene.contentSize.height + geometry.gapY + 40) * currentZoom

        return VStack(alignment: .leading, spacing: 10) {
            if !notes.isEmpty {
                Text((notes + ["Open a card to see all of its lines."]).joined(separator: " "))
                    .font(style.fonts.detail)
                    .foregroundStyle(style.colors.textSecondary)
            }

            // Column headers
            HStack(alignment: .bottom, spacing: 0) {
                ForEach(0..<5, id: \.self) { index in
                    let count = isFiltering ? columns[index].count : project.cards(inColumn: index).count
                    Text("\(BoardColumn.titles[index])  \(count)")
                        .font(style.fonts.smallStrong)
                        .foregroundStyle(style.colors.textSecondary)
                        .lineLimit(2)
                        .frame(width: geometry.columnWidth * currentZoom, alignment: .leading)
                        .padding(.trailing, geometry.gutters[index + 1] * currentZoom)
                        .accessibilityAddTraits(.isHeader)
                }
            }

            // Virtualized graph container (cards + single Canvas for lines)
            ZStack(alignment: .topLeading) {
                BoardLinesCanvas(
                    routes: drawnRoutes,
                    stubs: scene.stubIDs,
                    cells: scene.cells,
                    geometry: geometry,
                    look: look,
                    colors: style.colors,
                    bandOriginY: bandOriginY,
                    bandHeight: bandHeight,
                    zoom: currentZoom
                )
                .frame(width: scaledWidth, height: max(1, (bandHeight + geometry.gapY) * currentZoom))
                .offset(x: 0, y: bandOriginY * currentZoom)

                ForEach(visibleRowCards, id: \.card.id) { item in
                    let origin = geometry.origin(item.cell)
                    MacBoardCardView(
                        card: item.card,
                        snapshot: snapshot,
                        style: style,
                        standing: look.standing(item.card.id),
                        ringed: cardsFocused && item.card.id == look.selected,
                        fixedHeight: true
                    ) {
                        // A click moves nothing under the pointer.
                        selectedID = item.card.id
                        walkTrail = []
                        cardsFocused = true
                    }
                    .frame(
                        width: geometry.columnWidth,
                        height: geometry.cardHeight
                    )
                    .scaleEffect(currentZoom, anchor: .topLeading)
                    .offset(
                        x: origin.x * currentZoom,
                        y: (origin.y + geometry.gapY) * currentZoom
                    )
                    .id(item.card.id)
                }

                // Column fold / empty footer controls
                ForEach(0..<5, id: \.self) { colIndex in
                    let total = project.cards(inColumn: colIndex).count
                    let hidden = total - columns[colIndex].count
                    let lastRowInCol = scene.cells.values.filter { $0.column == colIndex }.map(\.row).max() ?? -1
                    let key = foldKey(project.id, colIndex)
                    let footerY = (CGFloat(lastRowInCol + 1) * geometry.pitch + geometry.gapY) * currentZoom
                    let footerX = geometry.x(colIndex) * currentZoom

                    if !isFiltering, foldLongColumns, hidden > 0 || unfoldedColumns.contains(key) {
                        Button(hidden > 0 ? "Show \(hidden) more" : "Show fewer") {
                            if unfoldedColumns.remove(key) == nil {
                                unfoldedColumns.insert(key)
                            }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .offset(x: footerX, y: footerY)
                        .accessibilityIdentifier("\(key).fold")
                    } else if columns[colIndex].isEmpty {
                        Text("None")
                            .font(style.fonts.detail)
                            .foregroundStyle(style.colors.textSecondary)
                            .offset(x: footerX, y: geometry.gapY * currentZoom)
                    }
                }
            }
            .frame(width: scaledWidth, height: max(80, scaledHeight), alignment: .topLeading)
        }
        .onChange(of: scene.cells, initial: true) { _, newCells in
            if !isFiltering {
                keptCells[project.id] = newCells
            }
        }
    }

    // MARK: - Aside and Finished

    @ViewBuilder
    private func asideGroups(project: BoardProject, look: BoardFocusLook, style: BoardStyle) -> some View {
        ForEach([BoardCardState.unknown, .stopped], id: \.self) { state in
            let cards = project.aside.filter { $0.state == state && (!isFiltering || matchesFilter($0)) }
            if !cards.isEmpty {
                cardWrapGroup(title: state.word, cards: cards, look: look, style: style)
            }
        }
    }

    @ViewBuilder
    private func finishedGroup(project: BoardProject, look: BoardFocusLook, style: BoardStyle) -> some View {
        if !project.finished.isEmpty {
            let isOpen = unfoldedFinished.contains(project.id)
            let doneCount = project.finished.count { $0.state == .done }
            let cancelledCount = project.finished.count - doneCount
            let parts = [
                doneCount > 0 ? "\(doneCount) done" : nil,
                cancelledCount > 0 ? "\(cancelledCount) cancelled" : nil,
            ].compactMap(\.self).joined(separator: ", ")

            VStack(alignment: .leading, spacing: 8) {
                Button(isOpen ? "Hide \(parts)" : "Show \(parts)") {
                    if unfoldedFinished.remove(project.id) == nil {
                        unfoldedFinished.insert(project.id)
                    }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                if isOpen {
                    cardWrapGroup(title: "Finished", cards: project.finished, look: look, style: style)
                }
            }
        }
    }

    private func cardWrapGroup(title: String, cards: [BoardCard], look: BoardFocusLook, style: BoardStyle) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\(title)  \(cards.count)")
                .font(style.fonts.smallStrong)
                .foregroundStyle(style.colors.textSecondary)
                .accessibilityAddTraits(.isHeader)

            LazyVGrid(
                columns: [GridItem(.adaptive(minimum: min(230 * textScale, boardWidth)), spacing: 10, alignment: .top)],
                alignment: .leading,
                spacing: 10
            ) {
                ForEach(cards) { card in
                    MacBoardCardView(
                        card: card,
                        snapshot: snapshot,
                        style: style,
                        standing: look.standing(card.id),
                        ringed: cardsFocused && card.id == look.selected,
                        fixedHeight: false
                    ) {
                        selectedID = card.id
                        walkTrail = []
                        cardsFocused = true
                    }
                    .id(card.id)
                }
            }
        }
    }

    // MARK: - Selected Card Bottom Bar

    private func selectedCardBar(card: BoardCard, style: BoardStyle) -> some View {
        let project = snapshot.projects.first { $0.id == card.projectId }
        let waits = BoardEngine.waitsWords(for: card, in: snapshot)
        return VStack(alignment: .leading, spacing: 10) {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    Text("\(card.id): \(card.title)")
                        .font(style.fonts.bodyStrong)
                        .foregroundStyle(style.colors.heading)

                    Text(
                        [
                            "\(card.state.word) \(card.timeText)".trimmingCharacters(in: .whitespaces),
                            card.reason,
                            waits,
                        ]
                        .filter { !$0.isEmpty }
                        .joined(separator: ". ") + "."
                    )
                    .font(style.fonts.detail)
                    .foregroundStyle(card.state.isTrouble ? style.colors.warningText : style.colors.text)

                    if !card.links.circle.isEmpty {
                        let loop = (card.links.circle + card.links.circle.prefix(1)).joined(separator: " → ")
                        Text("In a circle: \(loop). None can start until one of these links is removed.")
                            .font(style.fonts.detail)
                            .foregroundStyle(style.colors.dangerText)
                    }

                    if !card.links.waitsFor.isEmpty {
                        relationChips(label: "Waits for", ids: card.links.waitsFor, style: style)
                    }
                    if !card.links.blocks.isEmpty {
                        relationChips(label: "Holds up", ids: card.links.blocks, style: style)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxHeight: 220)

            HStack(spacing: 10) {
                Button("Open \(card.id)") {
                    onOpenCard(card.id)
                }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("board.bar.open")

                if card.state == .ready,
                   let onStartTicket,
                   project?.startNowAllowed == true,
                   project?.readingStatus == .live,
                   !snapshot.isOffline
                {
                    Button("Start now") {
                        onStartTicket(card.id)
                    }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("board.bar.start")
                }

                if let url = card.url, let sourceName = project?.sourceName {
                    Button("Open in \(sourceName)") {
                        openURL(url)
                    }
                    .buttonStyle(.bordered)
                }

                Spacer(minLength: 0)

                Button("Close") {
                    selectedID = nil
                    walkTrail = []
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("board.bar.close")
            }
        }
        .padding(.horizontal, 24)
        .padding(.vertical, 12)
        .background(style.colors.surface)
    }

    private func relationChips(label: String, ids: [String], style: BoardStyle) -> some View {
        HStack(spacing: 6) {
            Text(label)
                .font(style.fonts.smallStrong)
                .foregroundStyle(style.colors.textSecondary)
            ForEach(ids.prefix(8), id: \.self) { targetID in
                let targetWord = snapshot.cardsByID[targetID]?.state.word ?? ""
                Button("\(targetID) \(targetWord)".trimmingCharacters(in: .whitespaces)) {
                    selectedID = targetID
                    walkTrail = []
                    centerCard(targetID)
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
            if ids.count > 8 {
                Text("+\(ids.count - 8) more")
                    .font(style.fonts.small)
                    .foregroundStyle(style.colors.textSecondary)
            }
        }
    }

    // MARK: - Keyboard Walking and Filtering

    private func walk(_ direction: BoardWalk.Direction) -> KeyPress.Result {
        guard let next = BoardWalk.step(
            direction,
            from: selectedID,
            order: snapshot.readingOrder,
            links: { snapshot.cardsByID[$0]?.links },
            trail: walkTrail
        ) else {
            return .handled
        }
        selectedID = next.to
        walkTrail = next.trail
        centerCard(next.to)
        return .handled
    }

    private func handleEscape() -> KeyPress.Result {
        if isFiltering {
            findQuery = ""
            return .handled
        }
        if selectedID != nil {
            selectedID = nil
            walkTrail = []
            return .handled
        }
        return .ignored
    }

    /// Walking centers the card in the viewport; clicking never calls this.
    private func centerCard(_ id: String) {
        if usesListMode {
            scrollPosition.scrollTo(id: id, anchor: .center)
            return
        }
        if let card = snapshot.cardsByID[id],
           let cell = keptCells[card.projectId]?[id]
        {
            let geometry = BoardLayout.Geometry(
                columnWidth: unscaledColumnWidth,
                cardHeight: 114 * textScale,
                gapY: 18,
                gutters: gutters
            )
            let origin = geometry.origin(cell)
            let z = effectiveZoom
            let targetX = max(0, (origin.x + geometry.columnWidth / 2) * z - viewportRect.width / 2)
            let targetY = max(0, (origin.y + geometry.cardHeight / 2) * z - viewportRect.height / 2)
            scrollPosition.scrollTo(point: CGPoint(x: targetX, y: targetY))
        } else {
            scrollPosition.scrollTo(id: id, anchor: .center)
        }
    }

    private func matchesFilter(_ card: BoardCard) -> Bool {
        let q = findQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return true }
        return card.id.localizedCaseInsensitiveContains(q) || card.title.localizedCaseInsensitiveContains(q)
    }
}

/// One card inside the five-column Mac board.
private struct MacBoardCardView: View {
    let card: BoardCard
    let snapshot: BoardSnapshot
    let style: BoardStyle
    let standing: BoardStanding
    let ringed: Bool
    let fixedHeight: Bool
    let action: () -> Void

    var body: some View {
        let cardColors = style.colors.card(card.state.tint)
        let isDimmed = standing == .rest
        let isStrong = standing == .own || standing == .chain
        let waits = BoardEngine.waitsWords(for: card, in: snapshot)
        let reason = waits.isEmpty ? card.reason : waits
        let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)

        Button(action: action) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    Image(systemName: card.state.symbolName)
                        .font(.system(size: (card.state == .working ? 7 : 11) * style.textScale, weight: .semibold))
                        .foregroundStyle(isDimmed ? style.colors.textMuted : cardColors.word.color)
                        .accessibilityHidden(true)
                    Text(card.state.word)
                        .font(style.fonts.smallStrong)
                        .foregroundStyle(isDimmed ? style.colors.textSecondary : cardColors.word.color)
                        .layoutPriority(1)
                    Text(card.timeText)
                        .font(style.fonts.small)
                        .foregroundStyle(isDimmed ? style.colors.textSecondary : style.colors.text)
                    Spacer(minLength: 0)
                    if card.isNew {
                        Text("New")
                            .font(style.fonts.smallStrong)
                            .foregroundStyle(isDimmed ? style.colors.textSecondary : style.colors.accent)
                            .fixedSize()
                    }
                }
                .lineLimit(1)

                Text(card.title)
                    .font(style.fonts.detailStrong)
                    .foregroundStyle(isDimmed ? style.colors.textSecondary : style.colors.heading)
                    .lineLimit(fixedHeight ? 2 : nil)
                    .multilineTextAlignment(.leading)

                if fixedHeight { Spacer(minLength: 0) }

                footer(reason: reason)
                    .font(style.fonts.small)
                    .foregroundStyle(isDimmed ? style.colors.textSecondary : style.colors.text)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .frame(maxWidth: .infinity, maxHeight: fixedHeight ? .infinity : nil, alignment: .topLeading)
            .background(shape.fill(isDimmed ? style.colors.background : cardColors.background.color))
            .overlay(
                shape.strokeBorder(
                    isStrong ? style.colors.accent : (isDimmed ? style.colors.border : cardColors.edge.color),
                    style: StrokeStyle(
                        lineWidth: standing == .own ? 2.5 : (isStrong ? 1.5 : 1),
                        dash: card.isOld && !isStrong ? [4, 3] : []
                    )
                )
            )
            .overlay(
                shape.inset(by: -2)
                    .stroke(style.colors.accent, lineWidth: ringed ? 2 : 0)
            )
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .help("\(card.id): \(card.title)\n\(card.state.word) \(card.timeText)" + (reason.isEmpty ? "" : "\n\(reason)"))
        .accessibilityLabel(
            [
                "\(card.id), \(card.title)",
                "\(card.state.word) \(card.timeText)".trimmingCharacters(in: .whitespaces),
                reason,
                card.holdsUpCount > 0 ? "Holds up \(card.holdsUpCount)" : "",
            ]
            .filter { !$0.isEmpty }
            .joined(separator: ". ")
        )
        .accessibilityAddTraits(standing == .own ? .isSelected : [])
        .accessibilityIdentifier("card.\(card.id)")
    }

    private func footer(reason: String) -> some View {
        let holds = card.holdsUpCount > 1 ? "Holds up \(card.holdsUpCount)" : ""
        return VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(card.id)
                    .font(style.fonts.monoSmall)
                Spacer(minLength: 0)
                if !holds.isEmpty {
                    Text(holds)
                        .fixedSize()
                }
            }
            .lineLimit(1)

            if !reason.isEmpty {
                Text(reason)
                    .lineLimit(fixedHeight ? 1 : nil)
                    .truncationMode(.tail)
            }
        }
    }
}
#endif
