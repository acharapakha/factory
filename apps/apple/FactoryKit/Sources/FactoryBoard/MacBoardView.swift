import FactoryModel
import FactoryTheme
import SwiftUI

/// Five-column ticket dependency picture driven by a shared `BoardModel`, with lazy rows,
/// keyboard walking, and automatic fallback to `BoardListView` for narrow widths, accessibility text, or VoiceOver.
public struct MacBoardView: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.accessibilityVoiceOverEnabled) private var voiceOverEnabled

  @Bindable public var model: BoardModel
  public let board: ScreenState<Board>, queue: ScreenState<TicketQueue>, source: String?, now: Date
  @State private var availableWidth: CGFloat = 0
  @FocusState private var pictureFocused: Bool

  public init(
    model: BoardModel, board: ScreenState<Board>, queue: ScreenState<TicketQueue>,
    source: String? = nil, now: Date = Date()
  ) {
    self.model = model; self.board = board; self.queue = queue; self.source = source; self.now = now
  }

  public nonisolated static func shouldUseList(
    voiceOverEnabled: Bool, dynamicTypeSize: DynamicTypeSize, availableWidth: CGFloat
  ) -> Bool {
    voiceOverEnabled || dynamicTypeSize.isAccessibilitySize
      || (availableWidth > 0 && availableWidth < BoardGeometry.minimumPictureWidth)
  }

  private var useListFallback: Bool {
    Self.shouldUseList(voiceOverEnabled: voiceOverEnabled, dynamicTypeSize: dynamicTypeSize, availableWidth: availableWidth)
  }
  private var pictureWidth: CGFloat? { useListFallback ? nil : max(BoardGeometry.minimumPictureWidth, availableWidth - 32) }

  public var body: some View {
    let scale = dynamicTypeSize.factoryScaleFactor
    Group {
      if useListFallback || model.projection.phase != .content || model.projection.isEmpty {
        BoardListView(projection: model.projection, selection: $model.selection)
      } else if let scene = model.scene {
        pictureView(for: scene)
      } else {
        ProgressView("Asking the factory…").frame(maxWidth: .infinity, maxHeight: .infinity).background(theme.background)
      }
    }
    // Measure the space offered by the window even when the five column headings need more.
    .frame(minWidth: 0, maxWidth: .infinity)
    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { availableWidth = $0 }
    .onChange(of: BoardProjection.accessRefusal(board: board, queue: queue), initial: true) { _, refusal in
      if refusal != nil { model.clearOnAccessRefusal(board: board, queue: queue) }
    }
    .task(id: BoardModel.key(board: board, queue: queue, source: source, now: now, pictureWidth: pictureWidth, scale: scale)) {
      await model.update(board: board, queue: queue, source: source, now: now, pictureWidth: pictureWidth, scale: scale)
    }
  }

  private func pictureView(for scene: BoardScene) -> some View {
    let (projection, geometry) = (scene.projection, scene.geometry)
    return VStack(alignment: .leading, spacing: FactorySpacing.md) {
      BoardSummaryStrip(projection: projection).padding(.horizontal, FactorySpacing.lg).padding(.top, FactorySpacing.md)
      if !projection.notices.isEmpty {
        VStack(alignment: .leading, spacing: FactorySpacing.sm) {
          ForEach(projection.notices) { FactoryBanner(tone: $0.tone, title: $0.title, message: $0.message) }
        }
        .padding(.horizontal, FactorySpacing.lg)
      }
      HStack(spacing: geometry.gutterWidth) {
        ForEach(BoardColumn.allCases, id: \.self) { column in
          HStack {
            Text(column.title(isCurrent: projection.isCurrent)).factoryFont(.captionStrong).foregroundStyle(theme.textStrong)
            Spacer(minLength: 4)
            Text(projection.countText(for: column)).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          }
          .frame(width: geometry.columnWidth, alignment: .leading)
        }
      }
      .padding(.horizontal, FactorySpacing.lg)

      ScrollViewReader { proxy in
        ScrollView([.vertical, .horizontal]) {
          ZStack(alignment: .topLeading) {
            BoardCanvas(scene: scene, selected: model.selection)
            LazyVStack(alignment: .leading, spacing: geometry.rowGap) {
              ForEach(0..<scene.rowCount, id: \.self) { row in
                HStack(alignment: .top, spacing: geometry.gutterWidth) {
                  ForEach(0..<BoardGeometry.columnCount, id: \.self) { col in
                    if let key = scene.rows[row][col], let card = projection.cardsByID[key] {
                      pictureCard(card, geometry: geometry).id(key)
                    } else {
                      Color.clear.frame(width: geometry.columnWidth, height: geometry.cardHeight)
                    }
                  }
                }
              }
            }
          }
          .padding(.horizontal, FactorySpacing.lg).padding(.bottom, FactorySpacing.xl)
        }
        .focusable()
        .focused($pictureFocused)
        .onKeyPress(.downArrow) { walk(.down, proxy: proxy) }
        .onKeyPress(.upArrow) { walk(.up, proxy: proxy) }
        .onKeyPress(.leftArrow) { walk(.back, proxy: proxy) }
        .onKeyPress(.rightArrow) { walk(.ahead, proxy: proxy) }
        .onKeyPress(.escape) { model.choose(nil); return .handled }
      }
    }
    .background(theme.background)
  }

  private func pictureCard(_ card: BoardCard, geometry: BoardGeometry) -> some View {
    let isSelected = model.selection == card.id
    return Button { model.choose(card.id); pictureFocused = true } label: {
      FactoryCard(tone: card.tone, toneLabel: card.stateWord, padding: FactorySpacing.sm, focused: isSelected) {
        HStack(spacing: FactorySpacing.xs) {
          Text(verbatim: card.id.rawValue).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          Spacer(minLength: 4)
          Text(card.stateWord).factoryFont(.captionStrong).foregroundStyle(theme.text(card.tone)).lineLimit(1)
        }
        VStack(alignment: .leading, spacing: card.ticketNote == nil ? FactorySpacing.xs : 0) {
          Text(verbatim: card.title).factoryFont(.detailStrong).foregroundStyle(theme.textStrong).lineLimit(card.ticketNote == nil ? 2 : 1)
          if let note = card.ticketNote {
            Text(note).factoryFont(.caption).foregroundStyle(theme.textSecondary).lineLimit(2)
          }
          Spacer(minLength: 0)
          if let footer = cardFooter(card) {
            Text(verbatim: footer).factoryFont(.caption)
              .foregroundStyle(card.circle.isEmpty ? theme.textSecondary : theme.text(.attention)).lineLimit(1)
          }
        }
      }
      .frame(width: geometry.columnWidth, height: geometry.cardHeight)
    }
    .buttonStyle(.plain)
    .contextMenu {
      if let url = card.url { Link(card.linkLabel(in: model.projection.trackerName), destination: url) }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(card.accessibilityDescription)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }

  private func cardFooter(_ card: BoardCard) -> String? {
    if !card.circle.isEmpty { return "Circle: \(card.circle.map(\.rawValue).joined(separator: ", "))" }
    if !card.blockers.isEmpty { return "Waits for \(card.blockers.map(\.key.rawValue).joined(separator: ", "))" }
    if !card.holdsUp.isEmpty { return "Holds up \(card.holdsUp.count)" }
    return card.ticketNote != nil || card.summary.isEmpty ? nil : card.summary
  }

  private func walk(_ direction: BoardWalkDirection, proxy: ScrollViewProxy) -> KeyPress.Result {
    guard let target = model.walk(direction) else { return .ignored }
    proxy.scrollTo(target, anchor: .center)
    return .handled
  }
}
