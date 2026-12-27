import FactoryModel
import Foundation

// From the form of the contract to what the screens show. Text from outside has its unseen characters written out.

extension Wire.ApprovalView {
  var isDecidable: Bool { actions.contains { $0.operationId == .known(.submitApprovalDecision) } }
}

extension ItemRecord {
  init(_ item: Wire.WorkList.Item) {
    self.init(
      id: ItemID(item.status.itemId), ticket: TicketKey(item.ticket.key), title: item.ticket.title.map(written),
      startedAt: item.startedAt, facts: ItemFacts(item), version: ItemVersion(item.status))
  }
}

extension ItemVersion {
  /// Nil while the factory doesn't know the item's state.
  init?(_ work: Wire.WorkStatus) {
    guard let revision = work.revision else { return nil }
    // A run that is still being stopped takes a resume right after that.
    let runs =
      if case .known(let known) = work.tasks {
        known.items.compactMap(\.run).filter { ["stopping", "stopped"].contains($0.phase.word) }.map(\.runId)
      } else { [String]() }
    self.init(revision: revision, stoppedRuns: runs)
  }
}

extension ItemFacts {
  init(_ item: Wire.WorkList.Item) {
    let tasks: [Task]? =
      if case .known(let known) = item.status.tasks {
        known.items.map { Task(state: $0.state.word, phase: $0.run.map { Open($0.phase.word) }) }
      } else { nil }
    self.init(
      state: Open(item.status.status.word), lastChange: item.status.lastTransitionAt,
      stage: item.status.stage?.stageId, tasks: tasks, endReason: item.reason.endReason,
      waitUntil: item.reason.ciWaitUntil,
      waitsFor: item.progress.waitsFor.map { Wait(Open($0.kind.word), reason: $0.reason) },
      pullRequest: PullRequest(item.progress.pullRequest))
  }
}

extension PullRequest {
  init(_ wire: Wire.WorkProgress.PullRequest) {
    switch wire {
    case .none: self = .none
    case .unknown, .other: self = .unknown
    case .known(let known):
      self = .known(
        repository: known.repository, number: known.number, url: known.url.flatMap(webAddress),
        mergedAs: known.mergeRevision)
    }
  }
}

/// Only a secure web address is ever opened.
private func webAddress(_ text: String) -> URL? {
  URL(string: text).flatMap { $0.scheme == "https" && $0.host() != nil ? $0 : nil }
}

extension Review {
  /// Nil for a form that this app doesn't know.
  init?(_ wire: Wire.WorkReview.Review) {
    switch wire {
    case .none: self = .none
    case .running(let run): self = .underWay(.init(run: run.runId, commit: run.headRevision))
    case .unanswered(let run): self = .unanswered(.init(run: run.runId, commit: run.headRevision))
    case .answered(let said):
      self = .answered(
        .init(run: said.runId, commit: said.headRevision),
        .init(
          verdict: Open(said.answer.word), summary: written(said.summary),
          reasons: said.reasons.map { .init(code: $0.code, text: written($0.text), paths: $0.paths.map(written)) },
          lookedAt: said.lookedAt.map(written), change: Digest(said.diffDigest)))
    case .other: return nil
    }
  }
}

extension Usage {
  init(_ quantities: [Wire.UsageQuantity]) {
    func amount(_ unit: String) -> Int? { quantities.first { $0.unit == unit }?.quantity }
    let seconds = amount("agent_seconds") ?? 0
    self.init(
      agentTime: seconds > 0 ? .seconds(seconds) : nil,
      tokens: amount("output_tokens").map {
        Tokens(newInput: amount("new_input_tokens"), cachedInput: amount("cached_input_tokens"), output: $0)
      },
      turns: amount("turns") ?? 0, turnsWithoutTokens: amount("turns_without_tokens") ?? 0)
  }
}

extension TicketQueue {
  init(_ wire: Wire.TicketQueue) throws(SourceProblem) {
    guard wire.answer?.list.tickets.allSatisfy({ $0.state == .known(.unstarted) || $0.state == .known(.started) }) != false
    else { throw .noAnswer }
    // Every list and every start goes by the key. With one key for two tickets nobody can say which is meant.
    if let tickets = wire.answer?.list.tickets, Set(tickets.map(\.key)).count != tickets.count { throw .noAnswer }
    let answer = wire.answer.map { answer in
      Answer(
        at: answer.at,
        tickets: answer.list.tickets.map { ticket in
          Ticket(
            key: TicketKey(ticket.key), title: written(ticket.title), url: webAddress(ticket.url),
            isStarted: ticket.state == .known(.started), priority: Open(ticket.priority.word),
            createdAt: ticket.createdAt, isReady: ticket.ready,
            dependsOn: ticket.dependsOn.map { .init(key: TicketKey($0.key), state: Open($0.state.word)) })
        },
        isComplete: answer.list.complete, backlogCount: answer.list.backlog.count,
        isBacklogComplete: answer.list.backlog.complete)
    }
    self.init(
      answer: answer, failure: wire.failure.map { .init(at: $0.at, reason: $0.reason) }, isAsking: wire.asking,
      canRefreshFrom: wire.refreshFrom, source: wire.source)
  }
}

extension TicketText {
  init(_ wire: Wire.TicketText.Answer.Ticket) {
    self.init(
      title: written(wire.title), description: writtenLines(wire.description), comments: wire.comments.map(writtenLines),
      revision: wire.revision)
  }
}
