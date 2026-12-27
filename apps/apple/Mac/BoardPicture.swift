import FactoryBoard
import FactoryModel
import FactoryTheme
import SwiftUI

/// The board as columns of cards with a line from each ticket to what waits for it. A column without a card takes no room.
nonisolated struct BoardPicture: Equatable, Sendable {
  let projection: BoardProjection
  let columns: [BoardColumn]
  let geometry: BoardGeometry
  let cells: [TicketKey: BoardCell]
  let rows: [[BoardCard?]]
  let routes: [BoardRoute]
  let size: CGSize

  init(_ projection: BoardProjection, width: CGFloat, scale: CGFloat) {
    self.projection = projection
    columns = BoardColumn.allCases.filter { !projection.columns[$0.rawValue].isEmpty }
    let cards = columns.map { projection.columns[$0.rawValue] }
    let (count, height, gutter) = (CGFloat(max(1, columns.count)), max(1, scale), CGFloat(28))
    geometry = BoardGeometry(
      // One card as wide as the window would be no longer read at a glance.
      columnWidth: min(440, (width / count).rounded(.down) - gutter), cardHeight: (136 * height).rounded(.up),
      rowGap: (16 * height).rounded(.up), gutterWidth: gutter, rightGutter: gutter)
    cells = BoardLayout.place(columns: cards.map { $0.map(\.id) })
    rows = (0..<(cards.map(\.count).max() ?? 0)).map { row in cards.map { row < $0.count ? $0[row] : nil } }
    routes = BoardLayout.route(edges: projection.edges, cells: cells, in: geometry)
    size = CGSize(
      width: count * (geometry.columnWidth + gutter),
      height: CGFloat(rows.count) * (geometry.cardHeight + geometry.rowGap))
  }

  /// The card in the next column with cards, as near to the same height as there is one.
  func beside(_ key: TicketKey?, _ direction: BoardWalkDirection) -> TicketKey? {
    guard let cell = key.flatMap({ cells[$0] }) else { return nil }
    let column = direction == .ahead ? cell.column + 1 : direction == .back ? cell.column - 1 : -1
    guard columns.indices.contains(column) else { return nil }
    return rows.prefix(cell.row + 1).last { $0[column] != nil }?[column]?.id
  }

  /// What has no column, so that nobody has to wonder whether it was forgotten.
  var elsewhere: String {
    var parts = BoardColumn.allCases.filter { !columns.contains($0) }.map {
      "\($0.title(isCurrent: projection.isCurrent)): \(projection.countText(for: $0))"
    }
    if projection.backlogCount > 0 || !projection.isBacklogComplete {
      parts.append("Backlog: \(projection.backlogCount)\(projection.isBacklogComplete ? "" : "+")")
    }
    return parts.joined(separator: "   ")
  }
}

struct PictureView: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk
  let picture: BoardPicture
  @State private var position: ScrollPosition
  @State private var visible = CGRect.zero

  init(desk: Desk, picture: BoardPicture) {
    (self.desk, self.picture) = (desk, picture)
    _position = State(initialValue: ScrollPosition(y: desk.boardPlace.top))
  }

  var body: some View {
    let (projection, geometry, selection) = (picture.projection, picture.geometry, desk.boardPlace.model.selection)
    VStack(alignment: .leading, spacing: FactorySpacing.md) {
      HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.lg) {
        if let project = projection.projectName {
          Text(verbatim: project).factoryFont(.h3).foregroundStyle(theme.textStrong)
        }
        if !picture.elsewhere.isEmpty { Words(picture.elsewhere, .detail) }
      }
      ForEach(projection.notices) { FactoryBanner(tone: $0.tone, title: $0.title, message: $0.message) }
      HStack(spacing: geometry.gutterWidth) {
        ForEach(picture.columns, id: \.self) { column in
          HStack {
            Text(column.title(isCurrent: projection.isCurrent)).factoryFont(.captionStrong)
              .foregroundStyle(theme.textStrong)
            Spacer(minLength: FactorySpacing.xs)
            Text(projection.countText(for: column)).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          }
          .frame(width: geometry.columnWidth)
          .accessibilityElement(children: .combine)
          .accessibilityAddTraits(.isHeader)
        }
      }
      ScrollView {
        ZStack(alignment: .topLeading) {
          Lines(picture: picture, selected: selection)
          LazyVStack(alignment: .leading, spacing: geometry.rowGap) {
            ForEach(picture.rows.indices, id: \.self) { row in
              HStack(spacing: geometry.gutterWidth) {
                ForEach(picture.columns.indices, id: \.self) { column in
                  if let card = picture.rows[row][column] {
                    CardButton(
                      desk: desk, card: card, tracker: projection.trackerName, isSelected: selection == card.id
                    )
                    .frame(width: geometry.columnWidth, height: geometry.cardHeight)
                  } else {
                    Color.clear.frame(width: geometry.columnWidth, height: geometry.cardHeight)
                  }
                }
              }
            }
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.bottom, FactorySpacing.xl)
      }
      .scrollPosition($position)
      .onScrollGeometryChange(for: CGRect.self) {
        $0.visibleRect
      } action: {
        let isFirst = visible.isEmpty
        visible = $1
        desk.boardPlace.top = max(0, $1.minY)
        // The card may have been chosen in the list, or before the window had this size.
        if isFirst { reveal() }
      }
      .onChange(of: selection, reveal)
    }
    .padding(.horizontal, FactorySpacing.lg)
    .padding(.top, FactorySpacing.md)
  }

  /// Scrolls only when the card is not whole in sight, and then no further than needed.
  private func reveal() {
    guard !visible.isEmpty, let cell = desk.boardPlace.model.selection.flatMap({ picture.cells[$0] }) else { return }
    let (card, gap) = (picture.geometry.rect(for: cell), picture.geometry.rowGap)
    if card.minY < visible.minY {
      position.scrollTo(y: max(0, card.minY - gap))
    } else if card.maxY > visible.maxY {
      position.scrollTo(y: card.maxY + gap - visible.height)
    }
  }
}

private struct CardButton: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk
  let card: BoardCard
  let tracker: String
  let isSelected: Bool

  /// That a ticket is in progress says its column already.
  private var note: String? { card.ticketNote.flatMap { $0.hasSuffix(" is in progress.") ? nil : $0 } }
  /// The board's word for it is too long for a card.
  private var state: String { card.stateWord == BoardQueueState.look.word ? "Needs a look" : card.stateWord }

  var body: some View {
    let waits = card.blockers.isEmpty ? nil : "Waits for \(card.blockers.map(\.key.rawValue).joined(separator: ", "))"
    let circle = card.circle.isEmpty ? nil : "Circle: \(card.circle.map(\.rawValue).joined(separator: ", "))"
    let isQueued = if case .queue = card.kind { true } else { false }
    let reason = isQueued ? circle ?? waits ?? card.summary : card.summary
    let more =
      note ?? (isQueued ? nil : circle ?? waits) ?? (card.holdsUp.isEmpty ? nil : "Holds up \(card.holdsUp.count)")
    Button {
      desk.openCard(card.id)
    } label: {
      FactoryCard(tone: card.tone, toneLabel: card.stateWord, padding: FactorySpacing.sm, focused: isSelected) {
        VStack(alignment: .leading, spacing: FactorySpacing.xs) {
          ViewThatFits(in: .horizontal) {
            HStack(spacing: FactorySpacing.sm) {
              meta
              Spacer(minLength: 0)
              stateWord
            }
            VStack(alignment: .leading, spacing: 0) {
              stateWord
              meta
            }
          }
          Text(verbatim: card.title).factoryFont(.detailStrong).foregroundStyle(theme.textStrong)
            .lineLimit(note == nil ? 2 : 1)
          Text(verbatim: reason).factoryFont(.caption).foregroundStyle(theme.text).lineLimit(2)
          Spacer(minLength: 0)
          if let more {
            Text(verbatim: more).factoryFont(.caption)
              .foregroundStyle(circle == nil ? theme.textSecondary : theme.text(.attention)).lineLimit(
                note == nil ? 1 : 2)
          }
        }
        .multilineTextAlignment(.leading)
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    // The board is one stop of the Tab key, and its arrow keys go from card to card.
    .focusable(false)
    .help(card.accessibilityDescription)
    .contextMenu { if let url = card.url { Link("Open \(card.id.rawValue) in \(tracker)", destination: url) } }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(card.accessibilityDescription)
    .accessibilityAddTraits(isSelected ? .isSelected : [])
  }
  private var meta: some View {
    Text(verbatim: card.id.rawValue).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary).lineLimit(1)
  }
  private var stateWord: some View {
    Text(state).factoryFont(.captionStrong).foregroundStyle(theme.text(card.tone)).fixedSize()
  }
}

/// All lines in one drawing. Those of the chosen card stand out.
private struct Lines: View {
  @Environment(\.factoryTheme) private var theme
  let picture: BoardPicture
  let selected: TicketKey?

  var body: some View {
    Canvas { context, _ in
      let isCalm = selected == nil
      for route in picture.routes {
        let isChosen = !isCalm && (route.edge.from == selected || route.edge.to == selected)
        let color = route.edge.isTrouble ? theme.mark(.attention) : isChosen ? theme.accent : theme.borderEmphasized
        var line = Path()
        line.addLines(route.points)
        context.stroke(
          line, with: .color(color.opacity(isCalm || isChosen ? 1 : 0.45)),
          style: StrokeStyle(lineWidth: isChosen ? 2.25 : 1.25, lineCap: .round, lineJoin: .round))
        guard isChosen, let end = route.points.last else { continue }
        let back: CGFloat = route.pointsLeftAtEnd ? 6 : -6
        var arrow = Path()
        arrow.addLines([end, CGPoint(x: end.x + back, y: end.y - 3.5), CGPoint(x: end.x + back, y: end.y + 3.5)])
        context.fill(arrow, with: .color(color))
      }
    }
    .frame(width: picture.size.width, height: picture.size.height)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}
