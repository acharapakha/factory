import FactoryModel
import FactoryTheme
import SwiftUI

struct ItemConfirmation: Identifiable, Equatable {
  enum Kind: Equatable { case resume, cancel }
  let kind: Kind, itemID: ItemID, ticket: TicketKey, title: String?, facts: ItemFacts
  var id: Kind { kind }
  static let cancelWarning =
    "Ending this work item stops its remaining work for good. It cannot undo commits, pull requests or merges that were already published."
  static let resumeNote =
    "Lets the stopped run go on. If the agent had not finished this step, it starts again from the beginning and its work so far is lost."
  func action(reason: String? = nil) -> FactoryCommand.Action { kind == .resume ? .resume(itemID) : .cancel(itemID, reason: reason) }
  func closureReason(command: CommandController, board: ScreenController<Board>, queue: ScreenController<TicketQueue>) -> String? {
    if !board.state.isFresh { return "The item's state is no longer current. Refresh before trying again. Nothing was sent." }
    guard let current = board.state.value?.item(itemID) else { return "This item is no longer on the board. Nothing was sent." }
    if current.ticket != ticket || current.title != title || current.record.facts != facts {
      return "This item changed while you were confirming. Read its current state before trying again. Nothing was sent."
    }
    return command.offers(action(), board, queue) ? nil : "This action is no longer offered for \(ticket.rawValue). Nothing was sent."
  }
}

struct ItemDetailScreen: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.scenePhase) private var phase
  let itemID: ItemID, board: ScreenController<Board>, queue: ScreenController<TicketQueue>, appearance: FactoryAppearance
  @State private var detail: ScreenController<ItemDetail>
  @State private var command: CommandController
  @State private var confirmation: ItemConfirmation?
  @State private var closedNotice: String?
  @State private var cancelReason = ""

  init(itemID: ItemID, board: ScreenController<Board>, queue: ScreenController<TicketQueue>, source: any FactorySource, appearance: FactoryAppearance) {
    self.itemID = itemID; self.board = board; self.queue = queue; self.appearance = appearance
    _detail = State(initialValue: .detail(of: itemID, source))
    _command = State(initialValue: CommandController(source, about: .item(itemID)))
  }

  private func syncConfirmation() {
    if let active = confirmation, let reason = active.closureReason(command: command, board: board, queue: queue) {
      confirmation = nil; closedNotice = reason
    }
  }

  var body: some View {
    PhoneScroll {
      StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() }
      if board.state.isFresh { StaleBanner(state: detail.state, isAsking: detail.isAsking) { await detail.refresh() } }
      CommandStatusBanner(controller: command)
      ConfirmationClosedBanner(message: $closedNotice)
      if let item = board.state.value?.item(itemID) { itemBody(item) }
      else if case .failed(let problem) = board.state {
        FactoryEmptyState(title: "Could not load item", message: problem.text, tone: .danger) {
          Button("Try again") { Task { await board.refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
        }
      } else if case .loading = board.state { LoadingCard("Loading item…") }
      else { FactoryEmptyState(title: "Item not found", message: "This item is no longer on the board.", tone: .neutral) }
    }
    .refreshable { async let b: Void = board.refresh(); async let d: Void = detail.refresh(); _ = await (b, d) }
    .navigationTitle(board.state.value?.item(itemID)?.ticket.rawValue ?? itemID.rawValue)
    .navigationBarTitleDisplayMode(.inline).toolbarVisibility(.hidden, for: .tabBar)
    .task(id: phase == .background) {
      guard phase != .background else { return }
      async let d: Void = detail.run(); async let c: Void = command.run(); _ = await (d, c)
    }
    .onChange(of: board.state) { syncConfirmation() }
    .onChange(of: command.state) { syncConfirmation() }
    .onChange(of: command.problem) { syncConfirmation() }
    .sheet(item: $confirmation) { active in
      let ticket = active.ticket.rawValue
      let valid = active.closureReason(command: command, board: board, queue: queue) == nil
      FactoryThemeRoot(appearance: appearance) {
        PhoneSheet(title: active.kind == .cancel ? "End item" : "Resume run", onClose: { confirmation = nil }) {
          Text(active.kind == .cancel ? "End \(ticket)?" : "Let \(ticket) go on?").factoryFont(.h2).foregroundStyle(theme.heading)
          if let title = active.title { FactoryCard { Text(verbatim: title).factoryFont(.bodyStrong).foregroundStyle(theme.heading) } }
          if active.kind == .cancel {
            FactoryBanner(tone: .danger, title: "Cannot be undone", message: ItemConfirmation.cancelWarning)
            PhoneField(label: "Reason (optional)", prompt: "Why end this item?", text: $cancelReason, multiline: true)
          } else {
            FactoryCard { Text(ItemConfirmation.resumeNote).factoryFont(.body).foregroundStyle(theme.text) }
          }
          Button(active.kind == .cancel ? "End \(ticket)" : "Let \(ticket) go on") {
            if let reason = active.closureReason(command: command, board: board, queue: queue) { confirmation = nil; closedNotice = reason; return }
            let reason = cancelReason.trimmingCharacters(in: .whitespacesAndNewlines)
            confirmation = nil
            Task {
              if await !command.send(active.action(reason: reason.isEmpty ? nil : reason), board, queue) {
                closedNotice = active.closureReason(command: command, board: board, queue: queue) ?? "This action is no longer offered for \(ticket). Nothing was sent."
              }
              await board.refresh()
            }
          }.buttonStyle(PhoneButtonStyle(active.kind == .cancel ? .danger : .primary)).disabled(!valid)
        }
      }
    }
  }

  @ViewBuilder
  private func itemBody(_ item: WorkItem) -> some View {
    let status = item.status(in: board.state)
    let isEnded = [.delivered, .failed, .cancelled].contains(status.attention)
    FactoryStateChip(status.attention.word, tone: status.attention.tone)
    Text(verbatim: item.title ?? "No title").factoryFont(.h2).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)

    if !item.approvals.isEmpty {
      SectionHeading(title: "Waiting for your decision")
      ForEach(item.approvals) { approval in
        let tone: FactoryTone = approval.critical.isCriticalOrUnknown ? .danger : .attention
        NavigationLink(value: PhoneRoute.approval(approval)) {
          FactoryCard(tone: tone, padding: FactorySpacing.lg) {
            FactoryStateChip(approval.critical.chipTitle ?? "Approval waiting", tone: tone, showsIndicator: false)
            Text(verbatim: approval.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
            Text("Asked at \(Clock.short(approval.askedAt)) · Tap to read before deciding").factoryFont(.detail).foregroundStyle(theme.link)
          }
        }.buttonStyle(.plain)
      }
    }

    FactoryCard(tone: status.attention.tone == .danger ? .danger : nil) {
      Text(status.now).factoryFont(.bodyStrong).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)
      Text("Next: \(status.next)").factoryFont(.detail).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
    }

    SectionHeading(title: "History")
    FactoryCard {
      FactoryKeyValueRow("Started", value: Clock.short(item.startedAt))
      if let changed = item.record.facts.lastChange {
        FactoryKeyValueRow(isEnded ? "Ended" : "Last step", value: Clock.short(changed))
      }
      forEachApprovalTime(item.approvals)
      if let until = item.record.facts.waitUntil {
        FactoryKeyValueRow("Waits until", value: Clock.short(until), tone: .attention)
      }
    }

    SectionHeading(title: "Pull request")
    FactoryCard {
      switch item.pullRequest {
      case .none: Text("No pull request yet.").factoryFont(.body).foregroundStyle(theme.textSecondary)
      case .unknown: Text("The factory cannot tell whether a pull request was opened.").factoryFont(.body).foregroundStyle(theme.text(.attention))
      case .known(let repo, let number, let url, let mergedAs):
        FactoryKeyValueRow("Pull request", value: "\(repo) #\(number)", monospacedValue: true)
        if let mergedAs { FactoryKeyValueRow("Merged as", value: String(mergedAs.prefix(12)), tone: .success, monospacedValue: true) }
        if let url { Link(destination: url) { Label("Open pull request #\(number)", systemImage: "arrow.up.right.square") }.buttonStyle(PhoneButtonStyle(.secondary)) }
      }
    }

    ReviewSection(detail: detail, expectedChange: nil, showsStaleBanner: !board.state.isFresh)
    if let value = detail.state.value { usageSection(value.usage) }

    itemActions(item, status: status)
  }

  @ViewBuilder
  private func forEachApprovalTime(_ approvals: [ApprovalSummary]) -> some View {
    ForEach(approvals) { approval in
      FactoryKeyValueRow("Approval asked", value: Clock.short(approval.askedAt))
    }
  }

  @ViewBuilder
  private func itemActions(_ item: WorkItem, status: ItemStatus) -> some View {
    let canResume = command.offers(.resume(itemID), board, queue)
    let canCancel = command.offers(.cancel(itemID, reason: nil), board, queue)
    if !item.status.offers.isEmpty {
      SectionHeading(title: "Actions")
      if !command.isAvailable || (!command.offers(.resume) && !command.offers(.cancel)) {
        Text("This action is not offered from here. Use the terminal.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
      } else if status.offers.isEmpty {
        Text("Refresh first before taking action on old data.").factoryFont(.detail).foregroundStyle(theme.text(.attention))
      } else if command.problem != nil || command.state.isUnsettled {
        Text("Wait for the current request above to be resolved first.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
      } else if command.state != .ready {
        Text("Dismiss the notice above with OK before taking another action.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
      } else {
        if canResume {
          Button("Let stopped run go on…") {
            closedNotice = nil
            confirmation = ItemConfirmation(kind: .resume, itemID: itemID, ticket: item.ticket, title: item.title, facts: item.record.facts)
          }.buttonStyle(PhoneButtonStyle(.secondary))
        }
        if canCancel {
          Button("End item…") {
            closedNotice = nil; cancelReason = ""
            confirmation = ItemConfirmation(kind: .cancel, itemID: itemID, ticket: item.ticket, title: item.title, facts: item.record.facts)
          }.buttonStyle(PhoneButtonStyle(.danger))
        }
      }
      Color.clear.frame(height: 1).id("actions")
    }
  }

  @ViewBuilder
  private func usageSection(_ usage: Usage?) -> some View {
    SectionHeading(title: "Usage")
    if let usage {
      FactoryCard {
        FactoryKeyValueRow("Agent time", value: usage.agentTime.map { Clock.span(minutes: Int($0.components.seconds / 60)) } ?? "None counted")
        FactoryKeyValueRow("Turns", value: "\(usage.turns)", monospacedValue: true)
        if let tokens = usage.tokens {
          FactoryKeyValueRow("New input", value: tokens.newInput.map { "\($0)" } ?? "Unknown", monospacedValue: true)
          FactoryKeyValueRow("Cached input", value: tokens.cachedInput.map { "\($0)" } ?? "Unknown", monospacedValue: true)
          FactoryKeyValueRow("Output", value: "\(tokens.output)", monospacedValue: true)
        } else { FactoryKeyValueRow("Tokens", value: "None counted") }
        Text(usage.turnsWithoutTokens > 0 ? "\(usage.turnsWithoutTokens) turn(s) missing token counts. Cost is not recorded." : "Cost is not recorded.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
      }
    } else { Text("Usage could not be read.").factoryFont(.detail).foregroundStyle(theme.textSecondary) }
  }
}

struct ReviewVerdictBadge: Equatable {
  let text: String, tone: FactoryTone, staleNote: String?
  static func make(verdict: Open<Review.Answer.Verdict>, detailState: ScreenState<ItemDetail>) -> ReviewVerdictBadge {
    let stale = detailState.staleNote
    let (base, tone): (String, FactoryTone) = switch verdict {
    case .known(.approve): ("No objection", stale == nil ? .success : .neutral)
    case .known(.askOwner): ("It asks you to look at the change", .attention)
    case .other: ("Unrecognized verdict", .attention)
    }
    return ReviewVerdictBadge(text: stale == nil ? base : "Last known: \(base)", tone: tone, staleNote: stale)
  }
}

struct ReviewSection: View {
  @Environment(\.factoryTheme) private var theme
  let detail: ScreenController<ItemDetail>
  let expectedChange: Change?
  var showsStaleBanner = true

  var body: some View {
    SectionHeading(title: "Review by a second agent", detail: "It decides nothing.")
    if showsStaleBanner { StaleBanner(state: detail.state, isAsking: detail.isAsking) { await detail.refresh() } }
    switch detail.state {
    case .loading: LoadingCard("Reading review…")
    case .failed(let problem):
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        FactoryBanner(tone: .attention, title: "Review could not be read", message: problem.text)
        Button("Try again") { Task { await detail.refresh() } }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    case .fresh(let value, _), .stale(let value, _, _):
      if let review = value.review {
        switch review {
        case .none: Text("No review by a second agent is recorded.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
        case .underWay(let s):
          FactoryCard(tone: .info) {
            FactoryStateChip("Under way", tone: .info, showsIndicator: false)
            FactoryKeyValueRow("Commit", value: s.commit, monospacedValue: true)
          }
        case .unanswered(let s):
          FactoryBanner(tone: .attention, title: "No valid answer", message: "The review of commit \(s.commit) ended without a usable answer.")
        case .answered(let s, let answer):
          let badge = ReviewVerdictBadge.make(verdict: answer.verdict, detailState: detail.state)
          if let expectedChange, !review.isAbout(expectedChange) {
            FactoryBanner(tone: .attention, title: "Review is of an earlier change", message: "The review read an earlier change, not the one in this request.")
          }
          let cardTone: FactoryTone? = badge.tone == .attention ? .attention : nil
          FactoryCard(tone: cardTone) {
            FactoryStateChip(badge.text, tone: badge.tone, showsIndicator: cardTone == nil)
            QuoteBlock(text: answer.summary, source: "In its own words · commit \(s.commit)")
            ForEach(Array(answer.reasons.enumerated()), id: \.offset) { _, r in
              QuoteBlock(text: r.text, source: r.paths.isEmpty ? nil : "In \(r.paths.joined(separator: ", "))")
            }
            if !answer.lookedAt.isEmpty { FactoryKeyValueRow("Looked at", value: answer.lookedAt.joined(separator: "; ")) }
          }
        }
      } else { Text("Review could not be read.").factoryFont(.detail).foregroundStyle(theme.textSecondary) }
    }
  }
}
