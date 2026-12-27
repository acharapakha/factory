import FactoryBoard
import FactoryDiff
import FactoryModel
import FactoryTheme
import SwiftUI

/// One request: what it would do, what speaks against it and the change itself. The answer bar stays below it.
struct DecisionPage: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk
  let approval: ApprovalController
  @State private var showsChange = false

  /// Both views must be about the request that was opened.
  private var card: ApprovalCard? {
    guard let card = approval.card.state.value, card.digest == approval.digest else { return nil }
    return card
  }

  var body: some View {
    AnsweredPage(desk: desk, place: .approval(approval.id)) {
      VStack(spacing: 0) {
        if case .shown(let change) = card?.change {
          HStack {
            Button(showsChange ? "Show request" : "Show change") {
              showsChange.toggle()
              desk.hasReadChange(of: approval)
            }
            .buttonStyle(DeskButton()).keyboardShortcut("d")
            Words("Commit \(change.commit.prefix(12))", .codeSmall)
          }
          .padding(.vertical, FactorySpacing.sm)
          .asColumn()
        }
        if showsChange, case .shown(let change) = card?.change {
          DiffView(change: change)
        } else {
          Document {
            heading
            if case .stale(_, let readAt, _) = approval.card.state {
              StaleNotice(readAt: readAt, note: approval.card.state.staleNote) {
                Task { await approval.card.refresh() }
              }
            }
            if case .failed = approval.card.state {
              Button("Ask again") { Task { await desk.refresh() } }.buttonStyle(DeskButton())
            }
            if let card { parts(card) }
          }
        }
      }
    }
    .task { await approval.run() }
    .task { await desk.detail?.run() }
  }

  private var heading: some View {
    let critical = approval.listed?.critical ?? approval.card.state.value?.critical
    let item = approval.listed.flatMap { desk.board.state.value?.item($0.item) }
    return VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      if let critical { FactoryStateChip(critical.word, tone: critical == .notCritical ? .neutral : .danger) }
      OutsideTitleView(approval.outsideTitle, .h2, isHeading: true, otherwise: "Request \(approval.id)")
      if let summary = approval.listed { Words("Asked \(Clock.short(summary.askedAt))", .detail) }
      if let item {
        Button("Item \(item.ticket.rawValue)") { desk.open(.item(item.id)) }
          .buttonStyle(.link).factoryFont(.bodyStrong).foregroundStyle(theme.link)
      }
    }
  }

  @ViewBuilder private func parts(_ card: ApprovalCard) -> some View {
    // The same lines that stand beside the last yes.
    let warnings = card.finalLines.filter(\.isWarning)
    if !warnings.isEmpty {
      TitledCard(title: "Read this first", tone: .danger) {
        ForEach(Array(warnings.enumerated()), id: \.offset) { Words($1.text) }
      }
    }
    TitledCard(title: "What an approval would do") {
      if card.isUntrusted { Words("Text in quotation marks comes from the change itself.", .detail) }
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        ForEach(Array(card.otherLines.enumerated()), id: \.offset) { Words($1.text) }
      }
    }
    ChecksCard(card: card)
    if let detail = desk.detail {
      Answered(controller: detail) { ReviewCard(review: $0.review, decides: card.change) }
    }
    switch card.change {
    case .shown: EmptyView()
    case .none: notShown("The request has no single change of files.")
    case .unreadable: notShown("The stored change could not be read.")
    case .differs: notShown("What the factory sent is not what the request is about, so nothing of it is shown.")
    }
  }
  private func notShown(_ text: String) -> some View {
    TitledCard(title: "The change can't be shown", tone: .danger) { Words(text) }
  }
}

private struct ChecksCard: View {
  let card: ApprovalCard

  var body: some View {
    TitledCard(title: "Checks") {
      let checked = card.steps.filter { !$0.conditions.isEmpty }
      if checked.isEmpty { Words("The request names no check before its steps.", tone: .attention) }
      ForEach(checked) { step in
        FactoryKeyValueRow(
          "Right before \(step.action)", value: step.conditions.joined(separator: ", "), monospacedValue: true)
      }
      Words("This app can't show yet which checks have run and how they ended.", .detail)
      ForEach(card.evidence, id: \.self) { evidence in
        FactoryKeyValueRow(evidence.label, value: String(evidence.digest.rawValue.prefix(19)), monospacedValue: true)
      }
    }
  }
}
