import FactoryModel
import FactoryTheme
import SwiftUI

/// One request: what it would do, what speaks against it and the change itself. The answer bar stays below it.
struct DecisionPage: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk
  let decision: Desk.Decision

  var body: some View {
    GeometryReader { window in
      VStack(spacing: 0) {
        Document {
          heading
          if let card = decision.controller.card.state.value {
            if case .stale(_, let readAt, _) = decision.controller.card.state {
              StaleNotice(readAt: readAt, note: decision.controller.card.state.staleNote) {
                Task { await decision.controller.card.refresh() }
              }
            }
            // What was opened stays on the page only as long as it is what the request asks for.
            if card.digest == decision.summary.digest { parts(card) }
          }
        }
        .frame(minHeight: window.size.height * 0.4)
        AnswerBar(desk: desk, decision: decision).layoutPriority(1)
      }
    }
    .task { await decision.controller.run() }
    .task { await decision.detail?.run() }
  }

  private var heading: some View {
    let summary = decision.summary
    let item = desk.board.state.value?.item(summary.item)
    return VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      FactoryStateChip(summary.critical.word, tone: summary.critical == .notCritical ? .neutral : .danger)
      Text(verbatim: summary.title).factoryFont(.h2).foregroundStyle(theme.textStrong)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
      Words("Asked \(Clock.short(summary.askedAt))", .detail)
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
    if let detail = decision.detail {
      Answered(controller: detail) { ReviewCard(review: $0.review, decides: card.change) }
    }
    ChangeCard(change: card.change)
  }
}

extension ApprovalCard {
  /// The one commit that all of the request is about, or nil when there is no such.
  var commit: String? {
    if case .shown(let change) = change { return change.commit }
    let commits = Set(steps.compactMap(\.commit))
    return commits.count == 1 ? commits.first : nil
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
        FactoryKeyValueRow(evidence.name, value: String(evidence.digest.rawValue.prefix(19)), monospacedValue: true)
      }
    }
  }
}

private struct ChangeCard: View {
  let change: ChangeAnswer

  var body: some View {
    switch change {
    case .shown(let change):
      TitledCard(title: "The change") {
        Words(
          "\(change.files.count) \(change.files.count == 1 ? "file" : "files"), \(change.added) lines added, "
            + "\(change.removed) removed, commit \(change.commit.prefix(12))")
        if change.writtenOut > 0 {
          Words("\(change.writtenOut) lines hold unseen signs. They are written out and marked.", tone: .attention)
        }
        if change.files.contains(where: \.isBinary) {
          Words("Binary files are in the change. Their content is not shown.", tone: .attention)
        }
      }
      ChangeLines(change: change)
    case .none: notShown("The request has no single change of files.")
    case .unreadable: notShown("The stored change could not be read.")
    case .differs: notShown("What the factory sent is not what the request is about, so nothing of it is shown.")
    }
  }
  private func notShown(_ text: String) -> some View {
    TitledCard(title: "The change can't be shown", tone: .danger) { Words(text) }
  }
}
