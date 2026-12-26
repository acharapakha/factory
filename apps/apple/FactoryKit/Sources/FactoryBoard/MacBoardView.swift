import FactoryModel
import FactoryTheme
import SwiftUI

/// Five-column ticket dependency picture with off-main-actor scene construction, lazy rows,
/// keyboard walking, and automatic fallback to `BoardListView` for narrow widths, large text, or VoiceOver.
public struct MacBoardView: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.accessibilityVoiceOverEnabled) private var voiceOverEnabled

  public let board: ScreenState<Board>
  public let queue: ScreenState<TicketQueue>
  public let source: String?
  public let now: Date
  @Binding public var selection: TicketKey?

  @State private var availableWidth: CGFloat = 0
  @State private var scene: BoardScene?
  @State private var walkTrail: [TicketKey] = []
  @FocusState private var pictureFocused: Bool

  public init(
    board: ScreenState<Board>, queue: ScreenState<TicketQueue>, source: String? = nil,
    now: Date = Date(), selection: Binding<TicketKey?>
  ) {
    self.board = board
    self.queue = queue
    self.source = source
    self.now = now
    self._selection = selection
  }

  private struct SceneKey: Equatable {
    let board: ScreenState<Board>
    let queue: ScreenState<TicketQueue>
    let source: String?
    let widthBucket: Int
    let isAnswerOld: Bool
  }

  private var widthBucket: Int { Int((availableWidth / 8).rounded()) * 8 }
  private var isAnswerOld: Bool {
    queue.value?.answer.map { now.timeIntervalSince($0.at) > BoardProjection.answerMaxAge } ?? false
  }
  private var useListFallback: Bool {
    voiceOverEnabled || dynamicTypeSize.isAccessibilitySize
      || (availableWidth > 0 && availableWidth < BoardGeometry.minimumPictureWidth)
  }

  public var body: some View {
    Group {
      if let scene {
        if useListFallback || scene.projection.phase != .content || scene.projection.isEmpty {
          BoardListView(projection: scene.projection, selection: $selection)
        } else {
          pictureView(for: scene)
        }
      } else {
        ProgressView("Asking the factory…")
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(theme.background)
      }
    }
    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { availableWidth = $0 }
    .task(
      id: SceneKey(board: board, queue: queue, source: source, widthBucket: widthBucket, isAnswerOld: isAnswerOld)
    ) {
      let (b, q, src, t, kept) = (board, queue, source, now, scene?.cells ?? [:])
      let width = availableWidth >= BoardGeometry.minimumPictureWidth ? availableWidth - 32 : BoardGeometry.minimumPictureWidth
      let built = await Task.detached(priority: .userInitiated) {
        let proj = BoardProjection.make(board: b, queue: q, source: src, now: t)
        return BoardLayout.buildScene(for: proj, geometry: BoardGeometry.forWidth(width), kept: kept)
      }.value
      guard !Task.isCancelled else { return }
      scene = built
      if let current = selection, built.cells[current] == nil {
        selection = nil
        walkTrail = []
      }
    }
  }

  private func pictureView(for scene: BoardScene) -> some View {
    let (projection, geometry) = (scene.projection, scene.geometry)
    return VStack(alignment: .leading, spacing: FactorySpacing.md) {
      BoardSummaryStrip(projection: projection)
        .padding(.horizontal, FactorySpacing.lg).padding(.top, FactorySpacing.md)

      if !projection.notices.isEmpty {
        VStack(alignment: .leading, spacing: FactorySpacing.sm) {
          ForEach(projection.notices) { FactoryBanner(tone: $0.tone, title: $0.title, message: $0.message) }
        }
        .padding(.horizontal, FactorySpacing.lg)
      }

      HStack(spacing: geometry.gutterWidth) {
        ForEach(BoardColumn.allCases, id: \.self) { column in
          let count = projection.columns[column.rawValue].count
          let suffix = !projection.isComplete && column.rawValue >= BoardColumn.ready.rawValue ? "+" : ""
          HStack {
            Text(column.title(isCurrent: projection.isCurrent)).factoryFont(.captionStrong).foregroundStyle(theme.textStrong)
            Spacer(minLength: 4)
            Text("\(count)\(suffix)").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          }
          .frame(width: geometry.columnWidth, alignment: .leading)
        }
      }
      .padding(.horizontal, FactorySpacing.lg)

      ScrollViewReader { proxy in
        ScrollView([.vertical, .horizontal]) {
          ZStack(alignment: .topLeading) {
            BoardCanvas(scene: scene, selected: selection)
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
        .onKeyPress(.downArrow) { walk(.down, in: scene, proxy: proxy) }
        .onKeyPress(.upArrow) { walk(.up, in: scene, proxy: proxy) }
        .onKeyPress(.leftArrow) { walk(.back, in: scene, proxy: proxy) }
        .onKeyPress(.rightArrow) { walk(.ahead, in: scene, proxy: proxy) }
        .onKeyPress(.escape) { selection = nil; walkTrail = []; return .handled }
      }
    }
    .background(theme.background)
  }

  private func pictureCard(_ card: BoardCard, geometry: BoardGeometry) -> some View {
    let isSelected = selection == card.id
    return Button {
      selection = card.id
      walkTrail = []
      pictureFocused = true
    } label: {
      FactoryCard(tone: card.tone, toneLabel: card.stateWord, padding: FactorySpacing.sm, focused: isSelected) {
        HStack(spacing: FactorySpacing.xs) {
          Text(verbatim: card.id.rawValue).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          Spacer(minLength: 4)
          Text(card.stateWord).factoryFont(.captionStrong).foregroundStyle(theme.text(card.tone)).lineLimit(1)
        }
        Text(verbatim: card.title).factoryFont(.detailStrong).foregroundStyle(theme.textStrong).lineLimit(2)
        Spacer(minLength: 0)
        if let footer = cardFooter(card) {
          Text(verbatim: footer).factoryFont(.caption)
            .foregroundStyle(card.circle.isEmpty ? theme.textSecondary : theme.text(.attention)).lineLimit(1)
        }
      }
      .frame(width: geometry.columnWidth, height: geometry.cardHeight)
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(card.accessibilityDescription)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }

  private func cardFooter(_ card: BoardCard) -> String? {
    if !card.circle.isEmpty { return "Circle: \(card.circle.map(\.rawValue).joined(separator: ", "))" }
    if !card.blockers.isEmpty { return "Waits for \(card.blockers.map(\.key.rawValue).joined(separator: ", "))" }
    if !card.holdsUp.isEmpty { return "Holds up \(card.holdsUp.count)" }
    return card.summary.isEmpty ? nil : card.summary
  }

  private func walk(_ direction: BoardWalkDirection, in scene: BoardScene, proxy: ScrollViewProxy) -> KeyPress.Result {
    guard let next = BoardWalker.step(direction, from: selection, in: scene, trail: walkTrail) else { return .ignored }
    selection = next.target
    walkTrail = next.trail
    proxy.scrollTo(next.target, anchor: .center)
    return .handled
  }
}
