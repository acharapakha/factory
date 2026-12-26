import FactoryModel
import FactoryTheme
import SwiftUI

struct ItemDetailScreen: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.scenePhase) private var phase
  let itemID: ItemID
  let board: ScreenController<Board>
  let source: any FactorySource
  let appearance: FactoryAppearance

  @State private var detail: ScreenController<ItemDetail>
  @State private var command: CommandController
  @State private var pendingAction: ItemSheetAction?
  @State private var cancelReason = ""

  init(itemID: ItemID, board: ScreenController<Board>, source: any FactorySource, appearance: FactoryAppearance) {
    self.itemID = itemID
    self.board = board
    self.source = source
    self.appearance = appearance
    _detail = State(initialValue: .detail(of: itemID, source))
    _command = State(initialValue: CommandController(source))
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: FactorySpacing.lg) {
        StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() }
        if board.state.isFresh {
          StaleBanner(state: detail.state, isAsking: detail.isAsking) { await detail.refresh() }
        }
        CommandStatusBanner(controller: command)

        if let item = board.state.value?.item(itemID) {
          itemBody(item)
        } else if case .failed(let problem) = board.state {
          FactoryEmptyState(title: "Could not load item", message: problem.text, tone: .danger) {
            Button("Try again") { Task { await board.refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
          }
        } else if case .loading = board.state {
          FactoryCard { HStack(spacing: FactorySpacing.md) { ProgressView(); Text("Loading item…").factoryFont(.bodyStrong) } }
        } else {
          FactoryEmptyState(title: "Item not found", message: "This item is no longer on the board.", tone: .neutral)
        }
      }
      .padding(FactorySpacing.lg)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .background(theme.background.ignoresSafeArea())
    .refreshable {
      async let b: Void = board.refresh()
      async let d: Void = detail.refresh()
      await b
      await d
    }
    .navigationTitle(board.state.value?.item(itemID)?.ticket.rawValue ?? itemID.rawValue)
    .navigationBarTitleDisplayMode(.inline)
    .task(id: phase == .background) {
      guard phase != .background else { return }
      async let runDetail: Void = detail.run()
      async let runCommand: Void = command.run()
      await runDetail
      await runCommand
    }
    .onChange(of: board.state.isFresh) { if !board.state.isFresh { pendingAction = nil } }
    .sheet(item: $pendingAction) { action in
      FactoryThemeRoot(appearance: appearance) {
        ItemActionSheet(
          action: action,
          ticket: board.state.value?.item(itemID)?.ticket.rawValue ?? itemID.rawValue,
          reason: $cancelReason,
          onCancel: { pendingAction = nil },
          onConfirm: {
            let reason = cancelReason.trimmingCharacters(in: .whitespacesAndNewlines)
            pendingAction = nil
            Task {
              switch action {
              case .resume: await command.send(.resume(itemID))
              case .cancel: await command.send(.cancel(itemID, reason: reason.isEmpty ? nil : reason))
              }
              await board.refresh()
            }
          }
        )
        .presentationDetents([.large])
      }
    }
  }

  @ViewBuilder
  private func itemBody(_ item: WorkItem) -> some View {
    FactoryStateChip(item.status.attention.word, tone: item.status.attention.tone)
    Text(verbatim: item.title ?? "No title")
      .factoryFont(.h2)
      .foregroundStyle(theme.heading)
      .fixedSize(horizontal: false, vertical: true)

    if !item.approvals.isEmpty {
      SectionHeading(title: "Waiting for your decision")
      ForEach(item.approvals) { approval in
        let tone: FactoryTone = approval.critical.isCriticalOrUnknown ? .danger : .attention
        NavigationLink(value: PhoneRoute.approval(approval)) {
          FactoryCard(tone: tone, padding: FactorySpacing.lg) {
            FactoryStateChip(approval.critical.chipTitle ?? "Approval waiting", tone: tone)
            Text(verbatim: approval.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
            Text("Waiting since \(Clock.short(approval.askedAt)) · Tap to read before deciding")
              .factoryFont(.detail).foregroundStyle(theme.link)
          }
        }
        .buttonStyle(.plain)
      }
    }

    FactoryCard(tone: item.status.attention.tone == .danger ? .danger : nil) {
      Text(item.status.now).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
        .fixedSize(horizontal: false, vertical: true)
      Text("Next: \(item.status.next)").factoryFont(.detail).foregroundStyle(theme.text)
        .fixedSize(horizontal: false, vertical: true)
    }

    SectionHeading(title: "History and activity")
    FactoryCard {
      FactoryKeyValueRow("Started", value: Clock.short(item.startedAt))
      if let stage = item.record.facts.stage {
        FactoryKeyValueRow("Stage", value: stage)
      }
      if let changed = item.record.facts.lastChange {
        FactoryKeyValueRow("Last change", value: Clock.short(changed))
      }
      if let until = item.record.facts.waitUntil {
        FactoryKeyValueRow("Waits until", value: Clock.short(until), tone: .attention)
      }
      if let end = item.record.facts.endReason {
        FactoryKeyValueRow(
          "Ended", value: reasonText(end),
          tone: item.status.attention == .failed ? .danger : .neutral)
      }
      if let tasks = item.record.facts.tasks {
        if tasks.isEmpty {
          FactoryKeyValueRow("Tasks", value: "None recorded")
        } else {
          ForEach(Array(tasks.enumerated()), id: \.offset) { index, task in
            let phaseWord = task.phase?.word ?? "no run"
            FactoryKeyValueRow("Task \(index + 1)", value: "\(task.state) · \(phaseWord)", monospacedValue: true)
          }
        }
      } else {
        FactoryKeyValueRow("Tasks", value: "Unknown")
      }
    }

    SectionHeading(title: "Pull request")
    FactoryCard {
      switch item.pullRequest {
      case .none:
        Text("No pull request yet.").factoryFont(.body).foregroundStyle(theme.textSecondary)
      case .unknown:
        Text("The factory cannot tell whether a pull request was opened.")
          .factoryFont(.body).foregroundStyle(theme.text(.attention))
      case .known(let repo, let number, let url, let mergedAs):
        FactoryKeyValueRow("Pull request", value: "\(repo)#\(number)", monospacedValue: true)
        if let mergedAs {
          FactoryKeyValueRow("Merged commit", value: String(mergedAs.prefix(12)), tone: .success, monospacedValue: true)
        }
        if let url {
          Link(destination: url) {
            Label("Open pull request #\(number)", systemImage: "arrow.up.right.square")
          }
          .buttonStyle(PhoneButtonStyle(.secondary))
        }
      }
    }

    detailSections

    if !item.status.offers.isEmpty {
      SectionHeading(title: "Actions")
      if !board.state.isFresh {
        Text("Data is stale. Refresh before taking action.")
          .factoryFont(.detail).foregroundStyle(theme.text(.attention))
      } else if command.state != .ready {
        Text("Wait for the current command to finish before sending another.")
          .factoryFont(.detail).foregroundStyle(theme.textSecondary)
      } else {
        if item.status.offers.contains(.resume) {
          Button("Resume stopped run…") { pendingAction = .resume }
            .buttonStyle(PhoneButtonStyle(.secondary))
        }
        if item.status.offers.contains(.cancel) {
          Button("Cancel item…") { pendingAction = .cancel }
            .buttonStyle(PhoneButtonStyle(.danger))
        }
      }
    }
  }

  @ViewBuilder
  private var detailSections: some View {
    switch detail.state {
    case .loading:
      FactoryCard { HStack(spacing: FactorySpacing.md) { ProgressView(); Text("Reading review and usage…").factoryFont(.detail) } }
    case .failed(let problem):
      FactoryBanner(tone: .danger, title: "Could not read review and usage", message: problem.text) {
        Button("Try again") { Task { await detail.refresh() } }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    case .fresh(let value, _), .stale(let value, _, _):
      ReviewSection(review: value.review, expectedCommit: nil)
      usageSection(value.usage)
    }
  }

  @ViewBuilder
  private func usageSection(_ usage: Usage?) -> some View {
    SectionHeading(title: "Usage")
    if let usage {
      FactoryCard {
        FactoryKeyValueRow(
          "Agent time",
          value: usage.agentTime.map { Clock.span(minutes: Int($0.components.seconds / 60)) } ?? "None counted")
        FactoryKeyValueRow("Turns", value: "\(usage.turns)", monospacedValue: true)
        if let tokens = usage.tokens {
          FactoryKeyValueRow("New input tokens", value: tokens.newInput.map { "\($0)" } ?? "Unknown", monospacedValue: true)
          FactoryKeyValueRow("Cached input tokens", value: tokens.cachedInput.map { "\($0)" } ?? "Unknown", monospacedValue: true)
          FactoryKeyValueRow("Output tokens", value: "\(tokens.output)", monospacedValue: true)
        } else {
          FactoryKeyValueRow("Tokens", value: "None counted")
        }
        if usage.turnsWithoutTokens > 0 {
          Text("\(usage.turnsWithoutTokens) turn(s) have no token counts. Cost is not recorded.")
            .factoryFont(.caption).foregroundStyle(theme.textSecondary)
        } else {
          Text("Cost is not recorded.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
        }
      }
    } else {
      Text("Usage could not be read.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    }
  }
}

private enum ItemSheetAction: Identifiable {
  case resume, cancel
  var id: Self { self }
}

struct ReviewMismatchCheck {
  static func matchesCommit(reviewCommit: String, expectedCommit: String?) -> Bool {
    guard let expectedCommit, !expectedCommit.isEmpty else { return true }
    return expectedCommit.hasPrefix(reviewCommit) || reviewCommit.hasPrefix(expectedCommit)
  }
}

struct ReviewSection: View {
  @Environment(\.factoryTheme) private var theme
  let review: Review?
  let expectedCommit: String?

  var body: some View {
    SectionHeading(title: "Review", detail: "From a second agent. It decides nothing.")
    if let review {
      switch review {
      case .none:
        Text("No second-agent review recorded.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
      case .underWay(let subject):
        FactoryCard(tone: .info) {
          FactoryStateChip("Review under way", tone: .info)
          FactoryKeyValueRow("Run", value: subject.run, monospacedValue: true)
          FactoryKeyValueRow("Commit", value: subject.commit, monospacedValue: true)
        }
      case .unanswered(let subject):
        FactoryBanner(
          tone: .attention,
          title: "Review ended without a valid answer",
          message: "Run \(subject.run) on commit \(subject.commit) did not produce a usable verdict."
        )
      case .answered(let subject, let answer):
        let commitMatches = ReviewMismatchCheck.matchesCommit(
          reviewCommit: subject.commit, expectedCommit: expectedCommit)
        let verdictTone: FactoryTone =
          switch answer.verdict {
          case .known(.approve): .success
          case .known(.askOwner): .attention
          case .other: .neutral
          }
        let verdictText =
          switch answer.verdict {
          case .known(.approve): "Agent suggests approve"
          case .known(.askOwner): "Agent asks owner"
          case .other(let word): word
          }
        if !commitMatches {
          FactoryBanner(
            tone: .attention,
            title: "Review is for a different commit",
            message: "Reviewed \(subject.commit); this request is for \(expectedCommit.map { String($0.prefix(12)) } ?? "another commit")."
          )
        }
        FactoryCard(tone: verdictTone == .attention ? .attention : nil) {
          FactoryStateChip(verdictText, tone: verdictTone)
          QuoteBlock(text: answer.summary, source: "Run \(subject.run) · commit \(subject.commit)")
          ForEach(Array(answer.reasons.enumerated()), id: \.offset) { _, reason in
            VStack(alignment: .leading, spacing: FactorySpacing.xs) {
              Text(verbatim: reason.code).factoryFont(.codeSmall).foregroundStyle(theme.text(.attention))
              Text(verbatim: reason.text).factoryFont(.detail).foregroundStyle(theme.textStrong)
                .fixedSize(horizontal: false, vertical: true)
              if !reason.paths.isEmpty {
                Text(verbatim: reason.paths.joined(separator: ", "))
                  .factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
              }
            }
          }
          if !answer.lookedAt.isEmpty {
            FactoryKeyValueRow("Looked at", value: answer.lookedAt.joined(separator: "; "))
          }
        }
      }
    } else {
      Text("Review could not be read.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    }
  }
}

private struct ItemActionSheet: View {
  @Environment(\.factoryTheme) private var theme
  let action: ItemSheetAction
  let ticket: String
  @Binding var reason: String
  let onCancel: () -> Void
  let onConfirm: () -> Void

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.lg) {
          Text(action == .cancel ? "Cancel \(ticket)?" : "Resume \(ticket)?")
            .factoryFont(.h2).foregroundStyle(theme.heading)
          if action == .cancel {
            FactoryBanner(
              tone: .danger,
              title: "Cannot be undone",
              message: "Cancelling ends this work item and stops its runs. Nothing will ship from this item."
            )
            Text("Reason (optional)").factoryFont(.detailStrong).foregroundStyle(theme.heading)
            TextField("Why cancel?", text: $reason, axis: .vertical)
              .lineLimit(2...5)
              .padding(FactorySpacing.md)
              .background(RoundedRectangle(cornerRadius: FactoryRadius.element).fill(theme.surfaceAlt))
              .overlay(RoundedRectangle(cornerRadius: FactoryRadius.element).strokeBorder(theme.borderControl))
          } else {
            FactoryCard {
              Text(
                "Resuming lets the stopped run go on. If the agent had not finished this step, it starts the step again and its work so far is lost."
              )
              .factoryFont(.body).foregroundStyle(theme.text)
            }
          }
          Button(action == .cancel ? "Cancel \(ticket)" : "Resume \(ticket)", action: onConfirm)
            .buttonStyle(PhoneButtonStyle(action == .cancel ? .danger : .primary))
        }
        .padding(FactorySpacing.lg)
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .background(theme.background.ignoresSafeArea())
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Go back", action: onCancel) }
      }
    }
  }
}
