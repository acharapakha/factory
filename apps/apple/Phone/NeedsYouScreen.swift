import FactoryModel
import FactoryTheme
import SwiftUI

struct NeedsYouSummary: Equatable {
  enum Kind: Equatable { case allClear, staleAllClear(asOf: Date), inboxUnknown, hasAttention(count: Int, staleAsOf: Date?) }
  let kind: Kind
  let badgeCount: Int

  static func titleLineLimit(for size: DynamicTypeSize) -> Int? { size.isAccessibilitySize ? nil : 3 }

  static func from(_ state: ScreenState<Board>) -> NeedsYouSummary? {
    guard let board = state.value else { return nil }
    let count = board.approvals.count + board.needsYou.count + board.unknown.count
    if !board.knowsAllApprovals { return NeedsYouSummary(kind: .inboxUnknown, badgeCount: state.isFresh ? count : 0) }
    if board.nobodyIsNeeded {
      if case .stale(_, let readAt, _) = state { return NeedsYouSummary(kind: .staleAllClear(asOf: readAt), badgeCount: 0) }
      return NeedsYouSummary(kind: .allClear, badgeCount: 0)
    }
    let staleAt: Date? = if case .stale(_, let readAt, _) = state { readAt } else { nil }
    return NeedsYouSummary(kind: .hasAttention(count: count, staleAsOf: staleAt), badgeCount: state.isFresh ? count : 0)
  }
}

struct NeedsYouScreen: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let board: ScreenController<Board>
  let appearance: FactoryAppearance
  @State private var showAllUnderWay = false
  @State private var showAllEnded = false

  var body: some View {
    PhoneScroll {
      switch board.state {
      case .loading: LoadingCard("Asking the factory…")
      case .failed(let problem):
        FactoryEmptyState(title: "No answer from the factory", message: "\(problem.text) We do not know whether anything needs you.", tone: .danger) {
          Button("Try again") { Task { await board.refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
        }
      case .fresh(let shown, _), .stale(let shown, _, _):
        StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() }
        loadedContent(shown)
      }
    }
    .refreshable { await board.refresh() }
    .navigationTitle("Needs you")
    .toolbar { PhoneToolbarControls(appearance: appearance) }
  }

  @ViewBuilder
  private func loadedContent(_ shown: Board) -> some View {
    let summary = NeedsYouSummary.from(board.state)
    let underWay = shown.underWay.count
    if !shown.knowsAllApprovals {
      FactoryBanner(tone: .attention, title: "Approvals could not be read", message: "The factory returned work items, but not the full inbox. Requests may be waiting.")
    }
    switch summary?.kind {
    case .allClear:
      FactoryEmptyState(title: "Nothing needs you", message: underWay == 0 ? "No open requests or active work in \(shown.project)." : "\(underWay) item\(underWay == 1 ? "" : "s") under way in \(shown.project).", tone: .success)
    case .staleAllClear(let asOf):
      FactoryEmptyState(title: "Nothing needed you at \(Clock.short(asOf))", message: "This answer is no longer fresh. Refresh before assuming nothing waits for you.", tone: .attention)
    case .hasAttention(let count, let staleAt):
      let heading = staleAt.map { "\(count) needed you at \(Clock.short($0))" } ?? "\(count) need\(count == 1 ? "s" : "") you"
      SectionHeading(title: heading, detail: "\(shown.project) · \(underWay) under way")
    case .inboxUnknown, nil:
      SectionHeading(title: shown.project, detail: "\(underWay) under way")
    }
    if let lead = shown.approvals.first { approvalCard(lead, board: shown, isLead: true) }
    let more = Array(shown.approvals.dropFirst())
    if !more.isEmpty { SectionHeading(title: "More approvals"); ForEach(more) { approvalCard($0, board: shown, isLead: false) } }
    let attention = shown.needsYou + shown.unknown
    if !attention.isEmpty { SectionHeading(title: "Needs attention"); ForEach(attention) { itemRow($0) } }
    cappedSection("Under way", items: shown.underWay, cap: 6, expanded: $showAllUnderWay)
    cappedSection("Ended", items: shown.ended, cap: 4, expanded: $showAllEnded)
    if shown.hasOlder { Text("Older items exist on the factory and are not shown here.").factoryFont(.caption).foregroundStyle(theme.textSecondary) }
  }

  @ViewBuilder
  private func cappedSection(_ title: String, items: [WorkItem], cap: Int, expanded: Binding<Bool>) -> some View {
    if !items.isEmpty {
      SectionHeading(title: "\(title) · \(items.count)")
      ForEach(expanded.wrappedValue ? items : Array(items.prefix(cap))) { itemRow($0) }
      if items.count > cap {
        Button(expanded.wrappedValue ? "Show fewer" : "Show all \(items.count)") { expanded.wrappedValue.toggle() }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    }
  }

  private func approvalCard(_ approval: ApprovalSummary, board: Board, isLead: Bool) -> some View {
    let tone: FactoryTone = approval.critical.isCriticalOrUnknown ? .danger : .attention
    return NavigationLink(value: PhoneRoute.approval(approval.id)) {
      FactoryCard(tone: tone, padding: isLead ? FactorySpacing.card : FactorySpacing.lg) {
        CardHeader(chip: approval.critical.chipTitle ?? (isLead ? "Approval waiting" : "Approval"), tone: tone, showsIndicator: false, key: board.item(approval.item)?.ticket.rawValue)
        Text(verbatim: approval.title).factoryFont(isLead ? .h3 : .bodyStrong).foregroundStyle(theme.heading).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        Text("Waiting since \(Clock.short(approval.askedAt))").factoryFont(.detail).foregroundStyle(theme.textSecondary)
        if isLead {
          HStack { Text("Read before deciding").factoryFont(.bodyStrong); Spacer(); Image(systemName: "arrow.right").accessibilityHidden(true) }
            .foregroundStyle(theme.onAccent).padding(.horizontal, FactorySpacing.lg).padding(.vertical, FactorySpacing.md)
            .background(RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous).fill(theme.accent))
        }
      }
    }.buttonStyle(.plain)
  }

  private func itemRow(_ item: WorkItem) -> some View {
    let status = item.status(in: board.state)
    let tone = status.attention.tone
    let cardTone: FactoryTone? = (tone == .danger || tone == .attention) ? tone : nil
    return NavigationLink(value: PhoneRoute.item(item.id)) {
      FactoryCard(tone: cardTone, padding: FactorySpacing.lg) {
        CardHeader(chip: status.attention.word, tone: tone, showsIndicator: cardTone == nil, key: item.ticket.rawValue)
        Text(verbatim: item.title ?? "No title").factoryFont(.bodyStrong).foregroundStyle(theme.heading).multilineTextAlignment(.leading)
          .lineLimit(NeedsYouSummary.titleLineLimit(for: dynamicTypeSize)).fixedSize(horizontal: false, vertical: true)
        Text(status.now).factoryFont(.detail).foregroundStyle(theme.text).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        if let since = status.since { Text("Since \(Clock.short(since))").factoryFont(.caption).foregroundStyle(theme.textSecondary) }
      }
    }.buttonStyle(.plain)
  }
}
