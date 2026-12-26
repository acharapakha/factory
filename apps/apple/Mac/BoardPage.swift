import FactoryModel
import FactoryTheme
import SwiftUI

/// All work of the project and the tickets that wait for it.
struct BoardPage: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Answered(controller: desk.board) { board in
        VStack(alignment: .leading, spacing: FactorySpacing.xs) {
          Text(headline(desk.board.state)).factoryFont(.h2).foregroundStyle(theme.textStrong)
            .accessibilityAddTraits(.isHeader)
          if !board.knowsAllApprovals {
            Words("The inbox can't be read. Requests may wait that are not shown.", .detail, tone: .attention)
          }
          if board.hasOlder { Words("Only the newest \(board.items.count) items are shown.", .detail) }
          TicketNotice(state: desk.queue.state, isBoardFresh: desk.board.state.isFresh)
        }
        BoardPicture(board: board, queue: desk.queue.state.value, open: desk.open)
      }
      .padding([.horizontal, .top], FactorySpacing.xl)
    }
    .task { await desk.queue.run() }
  }
}

/// Says how far the tickets can be trusted. They have a clock of their own.
private struct TicketNotice: View {
  let state: ScreenState<TicketQueue>
  /// Otherwise the board has said already why nothing newer comes.
  let isBoardFresh: Bool

  var body: some View {
    switch state {
    case .loading: Words("Asking for the tickets", .detail)
    case .failed(let problem): Words("The tickets are not shown. \(problem.text)", .detail, tone: .attention)
    case .fresh(let queue, _), .stale(let queue, _, _):
      if let answer = queue.answer {
        Words(
          "Tickets as the tracker gave them \(Clock.age(of: answer.at, at: .now))."
            + (answer.isComplete ? "" : " There are more than are shown."), .detail)
      } else {
        Words("The tracker has never answered, so no tickets are shown.", .detail, tone: .attention)
      }
      if let failure = queue.failure {
        Words("The last try to read them failed: \(failure.reason)", .detail, tone: .attention)
      }
      if isBoardFresh, case .stale(_, _, let problem?) = state { Words(problem.text, .detail, tone: .attention) }
    }
  }
}

/// The board as a list. The drawn board takes the place of this one view.
struct BoardPicture: View {
  @Environment(\.factoryTheme) private var theme
  let board: Board
  let queue: TicketQueue?
  let open: (Desk.Place) -> Void
  @State private var groups: [BoardGroup] = []
  /// The row that the keys have reached.
  @State private var marked: BoardGroup.Row.ID?

  private struct Shown: Equatable {
    let board: Board
    let queue: TicketQueue?
  }

  var body: some View {
    ScrollViewReader { page in
      if !groups.isEmpty {
        Words("⌘↓ and ⌘↑ mark a row, ⌘↩ opens it.", .detail).frame(maxWidth: .infinity, alignment: .leading)
      }
      ScrollView {
        LazyVStack(alignment: .leading, spacing: FactorySpacing.sm) {
          ForEach(groups) { group in
            Text("\(group.id)  \(group.rows.count)").factoryFont(.h4).foregroundStyle(theme.textStrong)
              .padding(.top, FactorySpacing.md)
              .accessibilityAddTraits(.isHeader)
            ForEach(group.rows) { row in
              Button {
                open(row.place)
              } label: {
                BoardLine(row: row)
              }
              .buttonStyle(.plain)
              .overlay {
                if row.id == marked {
                  RoundedRectangle(cornerRadius: FactoryRadius.container).strokeBorder(theme.accent, lineWidth: 3)
                }
              }
              .accessibilityAddTraits(row.id == marked ? .isSelected : [])
              .id(row.id)
            }
          }
          if groups.isEmpty { Words("There is no work and no ticket yet.") }
        }
        .padding(.bottom, FactorySpacing.xl)
      }
      .background { keys(page) }
    }
    .onChange(of: Shown(board: board, queue: queue), initial: true) { groups = BoardGroup.all(board, queue) }
  }

  /// Buttons that nobody sees: their keys work wherever the focus is, also where Tab doesn't go to the rows.
  private func keys(_ page: ScrollViewProxy) -> some View {
    Group {
      Button("Next row") { mark(1, page) }.keyboardShortcut(.downArrow)
      Button("Previous row") { mark(-1, page) }.keyboardShortcut(.upArrow)
      Button("Open the row") {
        if let row = groups.flatMap(\.rows).first(where: { $0.id == marked }) { open(row.place) }
      }
      .keyboardShortcut(.return)
    }
    .opacity(0)
    .accessibilityHidden(true)
  }
  private func mark(_ step: Int, _ page: ScrollViewProxy) {
    let rows = groups.flatMap(\.rows)
    guard !rows.isEmpty else { return }
    let next = rows.firstIndex { $0.id == marked }.map { min(max($0 + step, 0), rows.count - 1) } ?? 0
    marked = rows[next].id
    page.scrollTo(marked)
  }
}

private struct BoardLine: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var textSize
  let row: BoardGroup.Row

  var body: some View {
    let layout =
      textSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: FactorySpacing.sm))
      : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: FactorySpacing.md))
    FactoryCard(padding: FactorySpacing.md) {
      layout {
        FactoryStateChip(row.state, tone: row.tone)
          .frame(minWidth: 116, alignment: .leading)
        VStack(alignment: .leading, spacing: 2) {
          Text(verbatim: row.title).factoryFont(.bodyStrong).foregroundStyle(theme.textStrong).lineLimit(2)
          Text(verbatim: row.detail).factoryFont(.detail).foregroundStyle(theme.text)
            .fixedSize(horizontal: false, vertical: true)
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        Text(verbatim: row.key).factoryFont(.detail).foregroundStyle(theme.textSecondary)
      }
    }
    .contentShape(.rect)
    .accessibilityElement(children: .combine)
  }
}

/// The rows of the board list, made once for each answer.
struct BoardGroup: Identifiable, Equatable {
  struct Row: Identifiable, Equatable {
    let id: String
    let key: String
    let title: String
    let state: String
    let tone: FactoryTone
    let detail: String
    let place: Desk.Place
  }
  let id: String
  let rows: [Row]

  static func all(_ board: Board, _ queue: TicketQueue?) -> [BoardGroup] {
    let known = Set(board.items.map(\.ticket))
    // A ticket that is an item already stands there.
    let tickets = (queue?.answer?.tickets ?? []).filter { !known.contains($0.key) }
    // A request can be older than all items that are here. It stands on the board all the same.
    let asking = board.approvals.map { row($0, of: board.item($0.item)) }
    return [
      BoardGroup(id: "Needs you", rows: asking + board.needsYou.map(row)),
      BoardGroup(id: "Under way", rows: board.underWay.map(row)),
      BoardGroup(id: "State unknown", rows: board.unknown.map(row)),
      BoardGroup(id: "Can start", rows: tickets.filter { $0.isReady && !$0.isStarted }.map(row)),
      BoardGroup(id: "Held up", rows: tickets.filter { !$0.isReady && !$0.isStarted }.map(row)),
      BoardGroup(id: "Started in the tracker, without an item here", rows: tickets.filter(\.isStarted).map(row)),
      BoardGroup(id: "Ended", rows: board.ended.map(row)),
    ].filter { !$0.rows.isEmpty }
  }

  private static func row(_ item: WorkItem) -> Row {
    let status = item.status
    return Row(
      id: item.id.rawValue, key: item.ticket.rawValue, title: item.title ?? "No title", state: status.attention.word,
      tone: status.attention.tone, detail: status.now, place: .item(item.id))
  }
  private static func row(_ request: ApprovalSummary, of item: WorkItem?) -> Row {
    Row(
      id: "request \(request.id)", key: item?.ticket.rawValue ?? "", title: request.title,
      state: Attention.needsYou.word, tone: .attention, detail: "Waits for your decision. \(request.critical.word).",
      place: .approval(request.id))
  }
  private static func row(_ ticket: TicketQueue.Ticket) -> Row {
    let holding = ticket.holding
    let priority = ticket.priority == .known(.none) ? "No priority" : "Priority \(ticket.priority.word)"
    return Row(
      id: "ticket \(ticket.key)", key: ticket.key.rawValue, title: ticket.title,
      state: ticket.word,
      tone: ticket.isReady ? .success : .neutral,
      detail: holding.isEmpty ? priority : "\(priority). Waits for \(holding.joined(separator: "; ")).",
      place: .ticket(ticket.key)
    )
  }
}
