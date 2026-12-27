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
          DiffView(bytes: change.bytes)
        } else {
          Document {
            heading
            if case .stale(_, let readAt, _) = approval.card.state {
              StaleNotice(readAt: readAt, note: approval.card.state.staleNote) {
                Task { await approval.card.refresh() }
              }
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
      Text(verbatim: approval.title).factoryFont(.h2).foregroundStyle(theme.textStrong)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
      if let summary = approval.listed { Words("Asked \(Clock.short(summary.askedAt))", .detail) }
      if let item {
        Button("Item \(item.ticket.rawValue)") { desk.open(.item(item.id)) }
          .buttonStyle(.link).factoryFont(.bodyStrong).foregroundStyle(theme.link)
      }
    }
  }

  @ViewBuilder private func parts(_ card: ApprovalCard) -> some View {
    if !card.warnings.isEmpty || card.critical != .notCritical {
      TitledCard(title: "Read this first", tone: .danger) {
        switch card.critical {
        case .critical(let hits):
          ForEach(hits, id: \.self) { hit in
            VStack(alignment: .leading, spacing: FactorySpacing.xs) {
              Words("Critical: \(hit.reason)", .bodyStrong)
              let more = hit.subjectCount - hit.subjects.count
              Words((hit.subjects + (more > 0 ? ["and \(more) more"] : [])).joined(separator: "\n"), .codeSmall)
            }
          }
        case .unknown: Words("Nobody can say whether this is critical. Read it as if it were.", .bodyStrong)
        case .notCritical: EmptyView()
        }
        ForEach(Array(card.warnings.enumerated()), id: \.offset) { Words($1.text) }
      }
    }
    TitledCard(title: "What an approval would do") {
      if card.isUntrusted { Words("Text in quotation marks comes from the change itself.", .detail) }
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        ForEach(Array(card.lines.enumerated()), id: \.offset) { if !$1.isWarning { Words($1.text) } }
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
        FactoryKeyValueRow(evidence.words, value: String(evidence.digest.rawValue.prefix(19)), monospacedValue: true)
      }
    }
  }
}

extension ApprovalCard.Evidence {
  /// The factory names it by a kind and an ID. A kind that has no words here stays as it is.
  fileprivate var words: String {
    let parts = name.split(separator: ": ", maxSplits: 1)
    guard parts.count == 2 else { return name }
    return switch (parts[0], parts[1]) {
    case ("diff", _): "Record of the change"
    case ("check_result", "critical"): "Record of the check for critical changes"
    case ("check_result", let id): "Record of the check \(id)"
    default: name
    }
  }
}
