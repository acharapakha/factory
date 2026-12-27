import FactoryBoard
import FactoryEntry
import FactoryModel
import FactoryTheme
import SwiftUI

/// What the top of the queue says. Only a fresh and complete answer says that nobody is needed.
func headline(_ state: ScreenState<Board>) -> String {
  guard let board = state.value else {
    if case .failed = state { return "No answer" }
    return "Asking the factory"
  }
  if !board.approvals.isEmpty || !board.needsYou.isEmpty {
    let count = board.needsYouCount
    return state.isFresh ? "\(count) \(count == 1 ? "needs" : "need") you" : "\(count) needed you"
  }
  if !board.knowsAllApprovals { return "Unknown whether you are needed" }
  if !board.unknown.isEmpty { return "The state of \(board.unknown.count) is unknown" }
  return state.isFresh ? "Nobody is needed" : "Nobody was needed"
}

/// The sidebar: what waits for the owner, the most urgent first.
struct QueueList: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk

  var body: some View {
    let state = desk.board.state
    VStack(alignment: .leading, spacing: 0) {
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        Text(headline(state)).factoryFont(.h3).foregroundStyle(theme.textStrong)
          .fixedSize(horizontal: false, vertical: true)
          .accessibilityAddTraits(.isHeader)
        if let board = state.value, !board.knowsAllApprovals {
          Words("The inbox can't be read. Requests may wait that are not shown.", .detail, tone: .attention)
        }
        notice(state)
      }
      .padding(FactorySpacing.lg)
      Divider().overlay(theme.border)
      List(
        selection: Binding {
          desk.place
        } set: {
          if let next = $0 { desk.open(next, from: desk.page) }
        }
      ) {
        let sent = desk.sent
        if !sent.isEmpty {
          section("What you have sent") { ForEach(sent) { row($0) } }
        }
        if let board = state.value { entries(board, without: Set(sent.map(\.place))) }
      }
      .listStyle(.sidebar)
      .scrollContentBackground(.hidden)
      Divider().overlay(theme.border)
      VStack(alignment: .leading, spacing: FactorySpacing.md) {
        if let board = state.value {
          Words("\(board.underWay.count) under way, \(board.ended.count) ended", .detail)
        }
        SignOutButton()
      }
      .padding(FactorySpacing.lg)
    }
    .frame(minHeight: 0, maxHeight: .infinity)
    .background(theme.surface)
  }

  @ViewBuilder private func notice(_ state: ScreenState<Board>) -> some View {
    switch state {
    case .loading: ProgressView().controlSize(.small)
    case .fresh(_, let readAt): Words("As of \(Clock.short(readAt))", .detail)
    case .failed(let problem): Words(problem.text, .detail, tone: .danger)
    case .stale(_, let readAt, let problem):
      TimelineView(.periodic(from: .now, by: 20)) { time in
        Words("From \(Clock.age(of: readAt, at: time.date)). \(problem?.text ?? "")", .detail, tone: .attention)
      }
    }
  }

  /// What was sent stands above already.
  @ViewBuilder private func entries(_ board: Board, without sent: Set<Desk.Place>) -> some View {
    let approvals = board.approvals.filter { !sent.contains(.approval($0.id)) }
    let needsYou = board.needsYou.filter { !sent.contains(.item($0.id)) }
    let unknown = board.unknown.filter { !sent.contains(.item($0.id)) }
    if !approvals.isEmpty { section("Your decision") { ForEach(approvals) { row($0, at: board.asOf) } } }
    if !needsYou.isEmpty { section("Needs a look") { ForEach(needsYou) { row($0, at: board.asOf) } } }
    if !unknown.isEmpty { section("State unknown") { ForEach(unknown) { row($0, at: board.asOf) } } }
  }
  private func section(_ title: String, @ViewBuilder rows: () -> some View) -> some View {
    Section {
      rows()
    } header: {
      Text(title).factoryFont(.captionStrong).foregroundStyle(theme.textSecondary)
    }
  }

  private func row(_ sent: Desk.Sent) -> some View {
    QueueRow(tone: sent.tone, title: sent.title, otherwise: sent.name, state: sent.state, detail: nil)
      .selectable(sent.place, in: desk)
  }
  private func row(_ request: ApprovalSummary, at now: Date) -> some View {
    let isHarmless = request.critical == .notCritical
    return QueueRow(
      tone: isHarmless ? .attention : .danger, title: request.outsideTitle,
      state: request.critical.word, detail: "Asked \(Clock.age(of: request.askedAt, at: now))"
    )
    .selectable(.approval(request.id), in: desk)
  }
  private func row(_ item: WorkItem, at now: Date) -> some View {
    let since = item.status.since.map { ", since \(Clock.age(of: $0, at: now))" } ?? ""
    return QueueRow(
      tone: item.status.attention.tone, title: item.outsideTitle, state: item.status.now,
      detail: "\(item.ticket)\(since)"
    )
    .selectable(.item(item.id), in: desk)
  }
}

struct QueueRow: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var textSize
  /// In large words two lines hold too little of a title.
  private var lines: Int? { textSize.isAccessibilitySize ? nil : 2 }
  let tone: FactoryTone
  let title: OutsideTitle?
  var otherwise = "No title"
  let state: String
  let detail: String?

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
      FactoryToneMark(tone: tone, size: 11)
      VStack(alignment: .leading, spacing: 2) {
        OutsideTitleView(title, .detailStrong, lines: lines, otherwise: otherwise)
        Text(verbatim: state).factoryFont(.caption).foregroundStyle(theme.text(tone)).lineLimit(lines)
        if let detail { Text(verbatim: detail).factoryFont(.caption).foregroundStyle(theme.textSecondary) }
      }
    }
    .padding(FactorySpacing.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }
}

extension QueueRow {
  /// The system marks a chosen row in a color on which the theme's text can't be read, so the row covers it.
  fileprivate func selectable(_ place: Desk.Place, in desk: Desk) -> some View {
    background { if desk.place == place { SelectionMark() } }
      .listRowInsets(EdgeInsets())
      .tag(place)
  }
}
private struct SelectionMark: View {
  @Environment(\.factoryTheme) private var theme
  var body: some View {
    RoundedRectangle(cornerRadius: FactoryRadius.element).fill(theme.background)
      .strokeBorder(theme.accent, lineWidth: 2)
      .padding(.horizontal, -6)
  }
}

extension Critical {
  var word: String {
    switch self {
    case .critical: "Critical"
    case .notCritical: "No fixed rule calls it critical"
    case .unknown: "Unknown whether it is critical"
    }
  }
}
