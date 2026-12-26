import FactoryModel
import FactoryTheme
import SwiftUI

struct NeedsYouSummary: Equatable {
  enum Kind: Equatable {
    case allClear
    case staleAllClear(asOf: Date)
    case inboxUnknown
    case hasAttention(count: Int)
  }

  let kind: Kind
  let badgeCount: Int

  static func from(_ state: ScreenState<Board>) -> NeedsYouSummary? {
    guard let board = state.value else { return nil }
    let count = board.approvals.count + board.needsYou.count + board.unknown.count
    if !board.knowsAllApprovals {
      return NeedsYouSummary(kind: .inboxUnknown, badgeCount: state.isFresh ? count : 0)
    }
    if board.nobodyIsNeeded {
      if case .stale(_, let readAt, _) = state {
        return NeedsYouSummary(kind: .staleAllClear(asOf: readAt), badgeCount: 0)
      }
      return NeedsYouSummary(kind: .allClear, badgeCount: 0)
    }
    return NeedsYouSummary(kind: .hasAttention(count: count), badgeCount: state.isFresh ? count : 0)
  }
}

struct NeedsYouScreen: View {
  @Environment(\.factoryTheme) private var theme
  let board: ScreenController<Board>
  let appearance: FactoryAppearance

  @State private var showAllUnderWay = false
  @State private var showAllEnded = false
  private static let rowCap = 6

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: FactorySpacing.lg) {
        switch board.state {
        case .loading:
          FactoryCard {
            HStack(spacing: FactorySpacing.md) {
              ProgressView()
              Text("Asking the factory…")
                .factoryFont(.bodyStrong)
                .foregroundStyle(theme.heading)
            }
          }
        case .failed(let problem):
          FactoryEmptyState(
            title: "No answer from the factory",
            message: "\(problem.text) We do not know whether anything needs you.",
            tone: .danger
          ) {
            Button("Try again") { Task { await board.refresh() } }
              .buttonStyle(PhoneButtonStyle(.primary))
          }
        case .fresh(let shown, _), .stale(let shown, _, _):
          StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() }
          loadedContent(shown)
        }
      }
      .padding(FactorySpacing.lg)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .background(theme.background.ignoresSafeArea())
    .refreshable { await board.refresh() }
    .navigationTitle("Needs you")
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) { ThemeToggleButton(appearance: appearance) }
    }
  }

  @ViewBuilder
  private func loadedContent(_ shown: Board) -> some View {
    let summary = NeedsYouSummary.from(board.state)
    let underWayCount = shown.underWay.count

    if !shown.knowsAllApprovals {
      FactoryBanner(
        tone: .attention,
        title: "Approvals could not be read",
        message: "The factory returned work items, but not the full inbox. There may be requests waiting for you."
      )
    }

    switch summary?.kind {
    case .allClear:
      FactoryEmptyState(
        title: "Nothing needs you",
        message: underWayCount == 0
          ? "No open requests or active work in \(shown.project)."
          : "\(underWayCount) item\(underWayCount == 1 ? "" : "s") under way in \(shown.project).",
        tone: .success
      )
    case .staleAllClear(let asOf):
      FactoryEmptyState(
        title: "Nothing needed you at \(Clock.short(asOf))",
        message: "This answer is no longer fresh. Refresh before assuming nothing waits for you.",
        tone: .attention
      )
    case .hasAttention(let count):
      SectionHeading(
        title: "\(count) need\(count == 1 ? "s" : "") you",
        detail: "\(shown.project) · \(underWayCount) under way"
      )
    case .inboxUnknown, nil:
      SectionHeading(title: shown.project, detail: "\(underWayCount) under way")
    }

    if let lead = shown.approvals.first {
      leadApprovalCard(lead, board: shown)
    }

    let moreApprovals = Array(shown.approvals.dropFirst())
    if !moreApprovals.isEmpty {
      SectionHeading(title: "More approvals")
      ForEach(moreApprovals) { approval in
        approvalRow(approval, board: shown)
      }
    }

    let attentionItems = shown.needsYou + shown.unknown
    if !attentionItems.isEmpty {
      SectionHeading(title: "Needs attention")
      ForEach(attentionItems) { item in
        itemRow(item)
      }
    }

    if !shown.underWay.isEmpty {
      let visible = showAllUnderWay ? shown.underWay : Array(shown.underWay.prefix(Self.rowCap))
      SectionHeading(title: "Under way · \(shown.underWay.count)")
      ForEach(visible) { item in
        itemRow(item)
      }
      if shown.underWay.count > Self.rowCap {
        Button(showAllUnderWay ? "Show fewer" : "Show all \(shown.underWay.count)") {
          showAllUnderWay.toggle()
        }
        .buttonStyle(PhoneButtonStyle(.secondary))
      }
    }

    if !shown.ended.isEmpty {
      let visible = showAllEnded ? shown.ended : Array(shown.ended.prefix(4))
      SectionHeading(title: "Ended · \(shown.ended.count)")
      ForEach(visible) { item in
        itemRow(item)
      }
      if shown.ended.count > 4 {
        Button(showAllEnded ? "Show fewer" : "Show all \(shown.ended.count)") {
          showAllEnded.toggle()
        }
        .buttonStyle(PhoneButtonStyle(.secondary))
      }
    }

    if shown.hasOlder {
      Text("Older items exist on the factory and are not shown here.")
        .factoryFont(.caption)
        .foregroundStyle(theme.textSecondary)
    }
  }

  private func leadApprovalCard(_ approval: ApprovalSummary, board: Board) -> some View {
    let tone: FactoryTone = approval.critical.isCriticalOrUnknown ? .danger : .attention
    let ticket = board.item(approval.item)?.ticket.rawValue
    return NavigationLink(value: PhoneRoute.approval(approval)) {
      FactoryCard(tone: tone) {
        HStack(spacing: FactorySpacing.sm) {
          FactoryStateChip(approval.critical.chipTitle ?? "Approval waiting", tone: tone)
          Spacer(minLength: FactorySpacing.xs)
          if let ticket {
            Text(verbatim: ticket)
              .factoryFont(.codeSmall)
              .foregroundStyle(theme.textSecondary)
          }
        }
        Text(verbatim: approval.title)
          .factoryFont(.h3)
          .foregroundStyle(theme.heading)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
        Text("Waiting since \(Clock.short(approval.askedAt))")
          .factoryFont(.detail)
          .foregroundStyle(theme.textSecondary)
        HStack {
          Text("Read before deciding")
            .factoryFont(.bodyStrong)
          Spacer()
          Image(systemName: "arrow.right")
            .accessibilityHidden(true)
        }
        .foregroundStyle(theme.onAccent)
        .padding(.horizontal, FactorySpacing.lg)
        .padding(.vertical, FactorySpacing.md)
        .background(RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous).fill(theme.accent))
      }
    }
    .buttonStyle(.plain)
  }

  private func approvalRow(_ approval: ApprovalSummary, board: Board) -> some View {
    let tone: FactoryTone = approval.critical.isCriticalOrUnknown ? .danger : .attention
    let ticket = board.item(approval.item)?.ticket.rawValue
    return NavigationLink(value: PhoneRoute.approval(approval)) {
      FactoryCard(tone: tone, padding: FactorySpacing.lg) {
        HStack(spacing: FactorySpacing.sm) {
          FactoryStateChip(approval.critical.chipTitle ?? "Approval", tone: tone)
          Spacer(minLength: FactorySpacing.xs)
          if let ticket {
            Text(verbatim: ticket)
              .factoryFont(.codeSmall)
              .foregroundStyle(theme.textSecondary)
          }
        }
        Text(verbatim: approval.title)
          .factoryFont(.bodyStrong)
          .foregroundStyle(theme.heading)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
        Text("Waiting since \(Clock.short(approval.askedAt))")
          .factoryFont(.detail)
          .foregroundStyle(theme.textSecondary)
      }
    }
    .buttonStyle(.plain)
  }

  private func itemRow(_ item: WorkItem) -> some View {
    let tone = item.status.attention.tone
    let stripe: FactoryTone? = (tone == .danger || tone == .attention) ? tone : nil
    return NavigationLink(value: PhoneRoute.item(item.id)) {
      FactoryCard(tone: stripe, padding: FactorySpacing.lg) {
        HStack(spacing: FactorySpacing.sm) {
          FactoryStateChip(item.status.attention.word, tone: tone)
          Spacer(minLength: FactorySpacing.xs)
          Text(verbatim: item.ticket.rawValue)
            .factoryFont(.codeSmall)
            .foregroundStyle(theme.textSecondary)
        }
        Text(verbatim: item.title ?? "No title")
          .factoryFont(.bodyStrong)
          .foregroundStyle(theme.heading)
          .multilineTextAlignment(.leading)
          .lineLimit(3)
          .fixedSize(horizontal: false, vertical: true)
        Text(item.status.now)
          .factoryFont(.detail)
          .foregroundStyle(theme.text)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
        if let since = item.status.since {
          Text("Since \(Clock.short(since))")
            .factoryFont(.caption)
            .foregroundStyle(theme.textSecondary)
        }
      }
    }
    .buttonStyle(.plain)
  }
}
