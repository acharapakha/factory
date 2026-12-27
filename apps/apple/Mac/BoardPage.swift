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
          TicketNotice(desk: desk)
        }
        BoardPicture(board: board, queue: desk.queue.state, hold: desk.core.startHold, open: desk.open)
      }
      .padding([.horizontal, .top], FactorySpacing.xl)
    }
    .task { await desk.queue.run() }
  }
}

/// What holds up every ticket, said once, or why the tracker's answer is not the newest.
func trackerNote(_ queue: TicketQueue, hold: (TicketKey) -> StartHold?) -> String? {
  let tickets = queue.answer?.tickets ?? []
  if let next = tickets.first(where: { $0.isReady && !$0.isStarted }) ?? tickets.first, let hold = hold(next.key),
    hold.isGeneral
  {
    return hold.text
  }
  return queue.failure.map { "The last try to read them failed. \($0.text)" }
}

/// Says how far the tickets can be trusted. They have a clock of their own.
private struct TicketNotice: View {
  let desk: Desk

  var body: some View {
    switch desk.queue.state {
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
      if let note = trackerNote(queue, hold: desk.core.startHold) { Words(note, .detail, tone: .attention) }
      // Otherwise the board has said already why nothing newer comes.
      if desk.board.state.isFresh, case .stale(_, _, let problem?) = desk.queue.state {
        Words(problem.text, .detail, tone: .attention)
      }
    }
  }
}

/// The board as a list. The drawn board takes the place of this one view.
struct BoardPicture: View {
  @Environment(\.factoryTheme) private var theme
  let board: Board
  let queue: ScreenState<TicketQueue>
  let hold: (TicketKey) -> StartHold?
  let open: (Desk.Place) -> Void
  @State private var groups: [BoardGroup] = []
  /// The row that the keys have reached.
  @State private var marked: BoardGroup.Row.ID?

  private struct Shown: Equatable {
    let board: Board
    let queue: ScreenState<TicketQueue>
    /// The rest follows from the two answers. Only their age shows in nothing but this.
    let hold: StartHold?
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
    .onChange(
      of: Shown(board: board, queue: queue, hold: queue.value?.answer?.tickets.first.flatMap { hold($0.key) }),
      initial: true
    ) {
      groups = BoardGroup.all(board, queue.value, hold: hold)
    }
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

struct BoardLine: View {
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
          Text(verbatim: row.title).factoryFont(.bodyStrong).foregroundStyle(theme.textStrong)
            .lineLimit(textSize.isAccessibilitySize ? nil : 2)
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

  static func all(_ board: Board, _ queue: TicketQueue?, hold: (TicketKey) -> StartHold?) -> [BoardGroup] {
    // A ticket at work stands there as its item. One whose item failed or was cancelled can be tried again.
    let atWork = Set(board.openWork.map(\.ticket))
    let tickets = (queue?.answer?.tickets ?? []).filter { !atWork.contains($0.key) }.map { ($0, hold($0.key)) }
    func group(_ id: String, _ belongs: (StartHold?) -> Bool) -> BoardGroup {
      BoardGroup(id: id, rows: tickets.filter { belongs($0.1) }.map(row))
    }
    // A request can be older than all items that are here. It stands on the board all the same.
    let asking = board.approvals.map { row($0, of: board.item($0.item)) }
    return [
      BoardGroup(id: "Needs you", rows: asking + board.needsYou.map(row)),
      BoardGroup(id: "Under way", rows: board.underWay.map(row)),
      BoardGroup(id: "State unknown", rows: board.unknown.map(row)),
      group("Can start") { $0 == nil },
      group("Can't start now") { $0?.isGeneral == true },
      group("Held up") { if case .waitsFor = $0 { true } else { false } },
      group("Started in the tracker, without an item here") { $0 == .started },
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
  private static func row(_ ticket: TicketQueue.Ticket, _ hold: StartHold?) -> Row {
    let holding = ticket.holding
    let priority = ticket.priority == .known(.none) ? "No priority" : "Priority \(ticket.priority.word)"
    return Row(
      id: "ticket \(ticket.key)", key: ticket.key.rawValue, title: ticket.title,
      state: hold.word,
      tone: hold == nil ? .success : .neutral,
      detail: holding.isEmpty ? priority : "\(priority). Waits for \(holding.joined(separator: "; ")).",
      place: .ticket(ticket.key)
    )
  }
}
