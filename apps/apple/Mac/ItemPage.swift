import FactoryModel
import FactoryTheme
import SwiftUI

/// One item: what happens now, what came before and what the agents said and used.
struct ItemPage: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk
  let id: ItemID
  var body: some View {
    AnsweredPage(desk: desk, place: .item(id)) { Document { page } }
      .task { await desk.detail?.run() }
      .task { await desk.core.command(.item(id))?.run() }
  }

  @ViewBuilder private var page: some View {
    Answered(controller: desk.board) { board in
      if let item = board.item(id) {
        facts(item, at: board.asOf)
      } else {
        FactoryEmptyState(title: "Not on the board", message: "The factory's newest items no longer hold this one.")
      }
    }
    if let detail = desk.detail {
      Answered(controller: detail) { detail in
        ReviewCard(review: detail.review)
        UsageCard(usage: detail.usage)
      }
    }
  }

  @ViewBuilder private func facts(_ item: WorkItem, at now: Date) -> some View {
    // An old answer promises and offers nothing.
    let isFresh = desk.board.state.isFresh
    let status = item.status(in: desk.board.state)
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      HStack(spacing: FactorySpacing.md) {
        FactoryStateChip(status.attention.word, tone: status.attention.tone)
        Text(verbatim: item.ticket.rawValue).factoryFont(.detail).foregroundStyle(theme.textSecondary)
      }
      Text(verbatim: item.title ?? "No title").factoryFont(.h2).foregroundStyle(theme.textStrong)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
    }
    TitledCard(title: "Now", tone: status.attention.tone) {
      Words(status.now)
      if isFresh { Words("Next: \(status.next)") }
      if let command = status.recoveryCommand {
        Text(verbatim: command).factoryFont(.code).foregroundStyle(theme.textStrong).textSelection(.enabled)
      }
      ForEach(item.approvals) { request in
        Button("Read the request") { desk.open(.approval(request.id)) }.buttonStyle(DeskButton(isMain: true))
      }
    }
    TitledCard(title: "History") {
      FactoryKeyValueRow("Started", value: Clock.short(item.startedAt), detail: Clock.age(of: item.startedAt, at: now))
      if let last = item.record.facts.lastChange {
        FactoryKeyValueRow("Last step", value: Clock.short(last), detail: Clock.age(of: last, at: now))
      } else {
        FactoryKeyValueRow("Last step", value: "Unknown")
      }
      pullRequest(item.pullRequest)
    }
  }

  @ViewBuilder private func pullRequest(_ pull: PullRequest) -> some View {
    switch pull {
    case .none: FactoryKeyValueRow("Pull request", value: "None yet")
    case .unknown: FactoryKeyValueRow("Pull request", value: "Unknown whether there is one")
    case .known(let repository, let number, let url, let commit):
      FactoryKeyValueRow(
        "Pull request", value: "\(repository) \(number)", detail: commit.map { "Merged as \($0.prefix(12))" })
      if let url {
        Link("Open pull request \(number)", destination: url).factoryFont(.bodyStrong).foregroundStyle(theme.link)
      }
    }
  }
}

/// What the second agent said. It decides nothing, and its words are a quote.
struct ReviewCard: View {
  let review: Review?
  /// The change that a decision would be about, or nil on the page of an item. A review of another one is not shown.
  var decides: ChangeAnswer?

  var body: some View {
    TitledCard(title: "Review by a second agent", tone: tone) {
      switch review {
      case nil: Words("The review could not be read.", tone: .attention)
      case .some(.none): Words("No second agent has reviewed this.")
      case .underWay(let subject): Words("A second agent is reviewing commit \(subject.commit.prefix(12)).")
      case .unanswered(let subject):
        Words("The review of commit \(subject.commit.prefix(12)) ended without a valid answer.", tone: .attention)
      case .answered(let subject, let answer):
        if isAboutThis {
          said(answer)
        } else {
          Words(
            "This review is not about the change of this request, or nobody can say so. The item's page shows it.",
            .bodyStrong, tone: .attention)
        }
        Words("About commit \(subject.commit.prefix(12)). A review decides nothing.", .detail)
      }
    }
  }

  @ViewBuilder private func said(_ answer: Review.Answer) -> some View {
    Words(verdict(answer.verdict), .bodyStrong)
    Words("“\(answer.summary)”")
    ForEach(answer.reasons, id: \.self) { reason in
      VStack(alignment: .leading, spacing: FactorySpacing.xs) {
        Words("“\(reason.text)”")
        Words(([reason.code] + reason.paths).joined(separator: "  "), .codeSmall)
      }
    }
    if !answer.lookedAt.isEmpty { Words("Looked at: \(answer.lookedAt.joined(separator: "; "))", .detail) }
  }
  private func verdict(_ verdict: Open<Review.Answer.Verdict>) -> String {
    switch verdict {
    case .known(.approve): "It would approve."
    case .known(.askOwner): "It wants you to decide."
    case .other(let word): "Its answer is one that this app doesn't know: \(word)"
    }
  }
  private var tone: FactoryTone? {
    switch review {
    case .answered(_, let answer):
      answer.verdict == .known(.approve) && isAboutThis ? nil : .attention
    case .unanswered, nil: .attention
    case .some(.none), .underWay: nil
    }
  }
  private var isAboutThis: Bool {
    switch decides {
    case nil: true
    case .shown(let change): review?.isAbout(change) ?? false
    case .some: false
    }
  }
}

private struct UsageCard: View {
  let usage: Usage?

  var body: some View {
    TitledCard(title: "What the agents used") {
      if let usage {
        FactoryKeyValueRow("Turns", value: usage.turns.formatted())
        FactoryKeyValueRow(
          "Time at work", value: usage.agentTime?.formatted(.units(allowed: [.hours, .minutes])) ?? "None counted")
        if let tokens = usage.tokens {
          FactoryKeyValueRow("New input", value: count(tokens.newInput))
          FactoryKeyValueRow("Cached input", value: count(tokens.cachedInput))
          FactoryKeyValueRow("Output", value: count(tokens.output))
        } else {
          FactoryKeyValueRow("Tokens", value: "None counted yet")
        }
        if usage.turnsWithoutTokens > 0 {
          Words("The tokens of \(usage.turnsWithoutTokens) of the turns are missing here.", .detail)
        }
      } else {
        Words("The usage could not be read.", tone: .attention)
      }
    }
  }
  private func count(_ tokens: Int?) -> String { tokens.map { "\($0.formatted()) tokens" } ?? "Unknown" }
}
