import FactoryBoard
import FactoryDiff
import FactoryModel
import FactoryTheme
import SwiftUI

struct ApprovalPresentation: Equatable {
  let dockNote: String
  let dockTone: FactoryTone

  static func endChip(_ end: ApprovalEnd) -> (title: String, tone: FactoryTone) {
    switch end {
    case .approved, .used: ("Approved", .success)
    case .denied: ("Rejected", .neutral)
    case .expired: ("Expired", .neutral)
    case .withdrawn: ("Approval taken back", .neutral)
    case .voided, .unknown: ("Closed", .neutral)
    }
  }

  static func cardChip(_ card: ApprovalCard, approval: ApprovalController) -> (title: String, tone: FactoryTone) {
    if let end = approval.end { return endChip(end) }
    let pendingTone: FactoryTone = card.critical.isCriticalOrUnknown ? .danger : .attention
    return (card.critical.chipTitle ?? "Waiting for decision", pendingTone)
  }

  /// For a request about which nothing is on its way. What was sent has a notice of its own.
  static func forState(standing: ApprovalController.Standing, card: ApprovalCard?, canWithdraw: Bool = false) -> ApprovalPresentation {
    let (note, tone): (String, FactoryTone) = switch standing {
    case .loading: ("Reading request…", .neutral)
    case .failed: ("Could not read request.", .danger)
    case .changed: ("Request changed. This version cannot be decided.", .danger)
    case .closedElsewhere(let end):
      if canWithdraw { ("Approved. It can still be taken back, before shipping begins.", .attention) }
      else { (end.text, (end == .approved || end == .used) ? .success : .neutral) }
    case .unsettled: ("Outcome unknown.", .attention)
    case .decided: ("Decision recorded.", .neutral)
    case .notNow(.stale): ("Old answer. Check now before deciding.", .attention)
    case .notNow(.notDecidable): ("Factory takes no decision on this now.", .neutral)
    case .notNow(.notFromHere): ("Decisions are not offered from here.", .neutral)
    case .open:
      if let card, case .shown(let change) = card.change, change.isComplete {
        card.critical.isCriticalOrUnknown ? ("Critical change. Cannot be undone once merged.", .danger) : ("Read the card, review and change before deciding.", .attention)
      } else { ("Change cannot be shown in full — approve is off.", .danger) }
    }
    return ApprovalPresentation(dockNote: note, dockTone: tone)
  }

  static func approvalIsFinal(canTakeBack: Bool) -> String {
    canTakeBack
      ? "You can take an approval back only as long as nothing was done under it. A push or a merge can't be undone from here."
      : "An approval can't be taken back from here, and a push or a merge can't be undone."
  }
  static let withdrawConsequence =
    "Takes back your approval of this exact request as long as no push or merge step has started. Nothing is pushed or merged under it. The factory asks again, and only you can approve the new request."
  static let rejectConsequence =
    "Rejecting refuses this request and ends remaining work on the item for good."

  static func needsAckBeforeWithdraw(card: ApprovalCard, approval: ApprovalController) -> Bool {
    approval.end == .approved && !approval.canWithdraw && card.isWithdrawable && card.digest == approval.digest
      && approval.card.state.isFresh && approval.command.offers(.withdraw)
      && approval.command.problem == nil && !approval.command.state.isUnsettled && approval.command.state != .ready
  }
}

struct ApprovalScreen: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss

  let approval: ApprovalController
  let desk: FactoryDesk
  private var board: ScreenController<Board> { desk.board }
  private var subject: PhoneRoute { .approval(approval.id) }
  @State private var detail: ScreenController<ItemDetail>?
  @State private var atDecision = false
  @State private var isReadingChange = false
  @State private var hasOpenedChange = false

  init(approval: ApprovalController, desk: FactoryDesk) {
    self.approval = approval; self.desk = desk
    _detail = State(initialValue: approval.listed?.item.map { .detail(of: $0, desk.source) })
  }

  var body: some View {
    let presentation = ApprovalPresentation.forState(
      standing: approval.standing, card: approval.card.state.value, canWithdraw: approval.canWithdraw)
    ScrollViewReader { proxy in
      PhoneScroll {
        StaleBanner(state: approval.card.state, isAsking: approval.card.isAsking) { await approval.card.refresh() }
        if approval.card.state.isFresh { StaleBanner(state: board.state, isAsking: board.isAsking) { await desk.refresh() } }
        standingBanner
        cardBody
      }
      .refreshable { await refresh() }
      .safeAreaInset(edge: .bottom, spacing: 0) { dock(presentation, proxy: proxy) }
    }
    .fullScreenCover(isPresented: $isReadingChange) { changeReader }
    .navigationTitle("Decision").navigationBarTitleDisplayMode(.inline).toolbarVisibility(.hidden, for: .tabBar)
    .task(id: phase == .background) {
      guard phase != .background else { return }
      async let a: Void = approval.run(); async let d: Void = detail?.run() ?? (); _ = await (a, d)
    }
  }

  /// After a refusal the project has to be readable again before anything of it is asked for.
  private func refresh() async {
    await desk.refresh()
    async let c: Void = approval.card.refresh(); async let d: Void = detail?.refresh() ?? (); _ = await (c, d)
  }

  @ViewBuilder
  private var cardBody: some View {
    switch approval.card.state {
    case .loading: LoadingCard("Reading approval card…")
    case .failed(.gone) where approval.standing == .unsettled:
      FactoryCard(tone: .attention) {
        title(.h3)
        Text("This request is no longer open while the app checks what became of your decision. Do not decide again until the outcome is known.")
          .factoryFont(.body).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
      }
      details(approval.digest)
    case .failed(.gone) where approval.standing == .decided:
      let isApproved: Bool = if case .done(let cmd) = approval.command.state { cmd.action.kind == .approve } else { false }
      FactoryCard(tone: isApproved ? .success : nil) {
        title(.h3)
        Text("Your decision was recorded and this request is closed.").factoryFont(.body).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
      }
      details(approval.digest)
    // After OK the request is gone because of what was done here. That is no failure.
    case .failed(.gone) where approval.end != nil:
      let end = approval.end ?? .unknown, chip = ApprovalPresentation.endChip(end)
      FactoryStateChip(chip.title, tone: chip.tone)
      FactoryCard {
        title(.h3)
        Text(end.text).factoryFont(.body).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
        Text("Nothing is left to do here.").factoryFont(.body).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
      }
      details(approval.digest)
    case .failed(let problem):
      FactoryEmptyState(title: "Could not read request", message: problem.text, tone: .danger) {
        Button("Try again") { Task { await refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
      }
    case .fresh(let card, _), .stale(let card, _, _):
      cardContent(card)
    }
  }

  private func title(_ style: FactoryTypeStyle) -> some View {
    OutsideTitleView(approval.outsideTitle, style, isHeading: true, otherwise: desk.name(of: subject))
  }

  @ViewBuilder
  private var standingBanner: some View {
    switch approval.standing {
    case .changed:
      FactoryBanner(tone: .danger, title: "This request changed while it was open", message: "Nothing was decided. Go back and open the new request.")
    // Without a card the page itself says how it ended.
    case .closedElsewhere where approval.end != nil && approval.card.state.value == nil: EmptyView()
    case .closedElsewhere(let end) where !approval.canWithdraw:
      let isYes = end == .approved || end == .used
      FactoryBanner(tone: isYes ? .success : .neutral, title: isYes ? "Approved" : "Request closed", message: end.text)
    case .notNow(.notDecidable):
      FactoryBanner(tone: .neutral, title: "Not decidable right now", message: "The factory takes no decision on this request now.")
    case .notNow(.notFromHere):
      FactoryBanner(tone: .neutral, title: "Read-only from here", message: "This factory does not offer decisions to this app. Decide in the terminal.")
    default: EmptyView()
    }
  }

  @ViewBuilder
  private func cardContent(_ card: ApprovalCard) -> some View {
    let chip = ApprovalPresentation.cardChip(card, approval: approval)
    FactoryStateChip(chip.title, tone: chip.tone)
    title(.h2)
    if let summary = approval.listed {
      Text("Asked at \(Clock.short(summary.askedAt))").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    }
    if let itemID = approval.listed?.item {
      NavigationLink(value: PhoneRoute.item(itemID)) { Label("Open work item", systemImage: "doc.text") }.buttonStyle(PhoneButtonStyle(.secondary))
    }

    WarningsCard(lines: card.finalLines.filter(\.isWarning))

    // The steps in the factory's own words. A card without them has its list of steps, which says less.
    // A request can have thousands of lines, so none is looked for in a list.
    let checks = Set(card.checks)
    let steps = card.finalLines.filter { !$0.isWarning && !checks.contains($0) }, isStep = Set(steps)
    SectionHeading(title: "What approving would do")
    FactoryCard {
      if card.isUntrusted {
        Text("Parts of this come from the ticket and the agent. They stand in quotes.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
      }
      let lines = card.otherLines.filter { !checks.contains($0) }, shown = Set(lines)
      LazyVStack(alignment: .leading, spacing: FactorySpacing.md) {
        ForEach(Array((lines + steps.filter { !shown.contains($0) }).enumerated()), id: \.offset) { _, line in
          Text(verbatim: isStep.contains(line) ? line.text.withShortCommits : line.text).factoryFont(.detail)
            .foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
        }
      }
    }

    SectionHeading(title: "Checks")
    checksCard(card)

    if let detail {
      ReviewSection(detail: detail, decides: card.change)
    }

    SectionHeading(title: "The change")
    switch card.change {
    case .none: Text("No single file change is attached to this request.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    case .unreadable:
      FactoryBanner(tone: .danger, title: "The change could not be read", message: "Approve is unavailable because the stored change cannot be read. You can still reject it.")
    case .differs:
      FactoryBanner(tone: .danger, title: "Change does not match this request", message: "What the factory sent differs from the request digest. Nothing is shown and it cannot be approved.")
    case .shown(let change):
      Text("\(change.fileCount == 1 ? "1 file" : "\(change.fileCount.formatted()) files"), commit \(change.commit.prefix(12))")
        .factoryFont(.detail).foregroundStyle(theme.text)
      Button("Read the change") { (isReadingChange, hasOpenedChange) = (true, true) }.buttonStyle(PhoneButtonStyle(.secondary))
    }

    decisionSection(card).id("decide").onScrollVisibilityChange(threshold: 0.05) { atDecision = $0 }

    details(card.digest, evidence: card.evidence)
  }

  private func checksCard(_ card: ApprovalCard) -> some View {
    FactoryCard {
      ForEach(Array(card.checks.enumerated()), id: \.offset) { _, line in
        Text(verbatim: line.text).factoryFont(.detailStrong).foregroundStyle(theme.textStrong).fixedSize(horizontal: false, vertical: true)
      }
      ForEach(card.steps.filter { !$0.conditions.isEmpty }) { step in
        Text(verbatim: "Right before \(step.action): \(step.conditions.joined(separator: "; ")).".withShortCommits)
          .factoryFont(.detail).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
      }
      Text("This app can't show yet how each single check ended.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    }
  }

  private func details(_ digest: Digest, evidence: [ApprovalCard.Evidence] = []) -> some View {
    DisclosureGroup {
      VStack(alignment: .leading, spacing: FactorySpacing.md) {
        FactoryKeyValueRow("Request digest", value: digest.rawValue, monospacedValue: true)
        ForEach(evidence, id: \.self) { FactoryKeyValueRow($0.label, value: String($0.digest.rawValue.prefix(19)), monospacedValue: true) }
      }.padding(.top, FactorySpacing.sm)
    } label: {
      Text("Details").factoryFont(.bodyStrong).foregroundStyle(theme.heading).frame(minHeight: FactoryMetrics.controlMin)
    }
  }

  /// A page of its own: inside the request it would be a small window that scrolls in a page that scrolls.
  private var changeReader: some View {
    NavigationStack {
      VStack(spacing: 0) {
        if approval.standing == .changed {
          FactoryBanner(tone: .danger, title: "This request changed while it was open", message: "Nothing was decided.").padding(FactorySpacing.sm)
        }
        if case .shown(let change) = approval.card.state.value?.change { DiffView(change: change) }
        else {
          FactoryEmptyState(title: "The change is no longer shown", message: "Go back to the request to see why.", tone: .attention)
            .padding(FactorySpacing.lg).frame(maxHeight: .infinity, alignment: .top)
        }
      }
      .background(theme.background)
      .navigationTitle("The change").navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Back to request") { isReadingChange = false } } }
    }
    .factoryTheme(theme).dynamicTypeSize(dynamicTypeSize)
  }

  @ViewBuilder
  private func decisionSection(_ card: ApprovalCard) -> some View {
    let offers = desk.offers(subject)
    if approval.standing == .open || approval.standing == .notNow(.stale) {
      SectionHeading(title: "Your decision")
    }
    if approval.standing == .open {
      FactoryBanner(tone: card.critical.isCriticalOrUnknown ? .danger : .attention, title: "Before you decide", message: beforeDeciding(card))
    }
    if offers.contains(.approve) {
      Button("Approve…") { desk.confirm(.command(.approve), about: subject) }.buttonStyle(PhoneButtonStyle(.primary))
    } else if approval.standing == .open {
      if approval.command.state != .ready {
        Text("First read the result below and tap OK. Then you can decide again.")
          .factoryFont(.detail).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
      } else if let problem = approval.incompleteChange {
        Text(verbatim: problem).factoryFont(.detail).foregroundStyle(theme.text(.danger))
      } else if case .shown = card.change {
        EmptyView()
      } else {
        Text("Don't approve what you can't read. Approve is unavailable until the change can be shown.")
          .factoryFont(.detail).foregroundStyle(theme.text(.danger))
      }
    }
    if offers.contains(.reject) {
      Button("Reject and end item…") { desk.confirm(.command(.reject), about: subject) }.buttonStyle(PhoneButtonStyle(.danger))
    }
    if approval.standing == .open {
      Button("Leave for now") { dismiss() }.buttonStyle(PhoneButtonStyle(.secondary))
      Text("Leaving keeps this request open. Nothing ships and nothing ends.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
    } else if approval.standing == .notNow(.stale) {
      Text("Whether this still waits is unknown on old data. You can decide when the factory has answered.")
        .factoryFont(.detailStrong).foregroundStyle(theme.text(.attention)).fixedSize(horizontal: false, vertical: true)
      let isAsking = approval.card.isAsking || board.isAsking
      Button(isAsking ? "Checking…" : "Check now") {
        Task { async let c: Void = approval.card.refresh(); async let b: Void = desk.refresh(); _ = await (c, b) }
      }.buttonStyle(PhoneButtonStyle(.secondary)).disabled(isAsking)
    }
  }

  private func beforeDeciding(_ card: ApprovalCard) -> String {
    let critical: String? = switch card.critical {
    case .critical: "This change is critical."
    case .unknown: "Nobody could check whether this change is critical. Treat it as critical."
    case .notCritical: nil
    }
    let isUnread: Bool = if case .shown = card.change { !hasOpenedChange } else { false }
    return [
      critical, isUnread ? "You have not opened the change yet." : nil,
      ApprovalPresentation.approvalIsFinal(canTakeBack: approval.command.offers(.withdraw)),
      "Rejecting ends the work on this ticket for good.",
    ].compactMap(\.self).joined(separator: " ")
  }

  @ViewBuilder
  private func dock(_ presentation: ApprovalPresentation, proxy: ScrollViewProxy) -> some View {
    if approval.command.state != .ready || approval.command.problem != nil {
      let canTakeBack = approval.card.state.value.map { ApprovalPresentation.needsAckBeforeWithdraw(card: $0, approval: approval) } ?? false
      CommandDock(controller: approval.command, takeBack: canTakeBack ? { desk.confirm(.command(.withdraw), about: subject) } : nil)
    } else {
      standingDock(presentation, proxy: proxy)
    }
  }

  @ViewBuilder
  private func standingDock(_ presentation: ApprovalPresentation, proxy: ScrollViewProxy) -> some View {
    switch approval.standing {
    case .open:
      // At the decision the page itself says all of this, and needs the room.
      if !atDecision {
        PhoneDock(note: dynamicTypeSize.isAccessibilitySize ? nil : presentation.dockNote, tone: presentation.dockTone) {
          Button("Go to decision") { proxy.scrollTo("decide", anchor: .top) }.buttonStyle(PhoneButtonStyle(.secondary))
        }
      }
    case .closedElsewhere where approval.canWithdraw:
      PhoneDock(note: presentation.dockNote, tone: presentation.dockTone) {
        Button("Take back approval…") { desk.confirm(.command(.withdraw), about: subject) }.buttonStyle(PhoneButtonStyle(.danger))
      }
    case .changed, .closedElsewhere:
      PhoneDock(note: presentation.dockNote, tone: presentation.dockTone) {
        Button("Back to list") { dismiss() }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    default: EmptyView()
    }
  }
}
