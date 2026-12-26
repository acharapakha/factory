import FactoryModel
import FactoryTheme
import SwiftUI

struct ApprovalPresentation: Equatable {
  let dockNote: String
  let dockTone: FactoryTone
  let irreversibleWarning: String

  static func forState(standing: ApprovalController.Standing, card: ApprovalCard?, canWithdraw: Bool = false) -> ApprovalPresentation {
    let warning: String = if let card {
      switch card.critical {
      case .critical(let hits): "Critical change. Pushing and merging cannot be undone automatically. \(hits.map(\.reason).joined(separator: " "))"
      case .unknown: "Nobody could check whether this change is critical. Treat pushing and merging as irreversible."
      case .notCritical: "Approving runs the listed steps on this exact commit. Rejecting ends the work on this ticket and cannot be undone."
      }
    } else { "Read the card and change before deciding." }

    let (note, tone): (String, FactoryTone) = switch standing {
    case .loading: ("Reading request…", .neutral)
    case .failed: ("Could not read request.", .danger)
    case .changed: ("Request changed. This version cannot be decided.", .danger)
    case .closedElsewhere:
      canWithdraw ? ("Approved. Can still be taken back before shipping begins.", .attention) : ("Already closed.", .neutral)
    case .unsettled: ("Outcome unknown. See notice above.", .attention)
    case .decided:
      canWithdraw ? ("Approved. Can still be taken back before shipping begins.", .success) : ("Decision recorded.", .success)
    case .notNow(.stale): ("Old answer. Check now before deciding.", .attention)
    case .notNow(.notDecidable): ("Factory takes no decision on this now.", .neutral)
    case .notNow(.notFromHere): ("Decisions are not offered from here.", .neutral)
    case .open:
      if let card, case .shown = card.change {
        card.critical.isCriticalOrUnknown ? ("Critical change. Cannot be undone once merged.", .danger) : ("Read the card, review and change before deciding.", .attention)
      } else { ("Change cannot be read — approve is off.", .danger) }
    }
    return ApprovalPresentation(dockNote: note, dockTone: tone, irreversibleWarning: warning)
  }

  static func evidenceLabel(_ raw: String) -> String {
    if raw.hasPrefix("diff:") { return "Change" + raw.dropFirst(4) }
    if raw.hasPrefix("check_result:") { return "Check result" + raw.dropFirst(12) }
    if raw.hasPrefix("critical_mark:") { return "Critical check" + raw.dropFirst(13) }
    return raw.replacingOccurrences(of: "_", with: " ")
  }
}

struct ApprovalScreen: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss

  let summary: ApprovalSummary
  let board: ScreenController<Board>
  let appearance: FactoryAppearance
  @State private var approval: ApprovalController
  @State private var detail: ScreenController<ItemDetail>?
  @State private var sheet: DecisionSheet?
  @State private var code = ""
  @State private var rejectReason = ""
  @State private var isPreparing = false
  @State private var atDecision = false
  #if DEBUG
    @State private var didRunAutoAction = false
  #endif
  private enum DecisionSheet: Identifiable { case approve, reject, withdraw; var id: Self { self } }

  init(summary: ApprovalSummary, board: ScreenController<Board>, source: any FactorySource, appearance: FactoryAppearance) {
    self.summary = summary; self.board = board; self.appearance = appearance
    _approval = State(initialValue: ApprovalController(summary, board: board, source))
    _detail = State(initialValue: summary.item.map { .detail(of: $0, source) })
  }

  var body: some View {
    let presentation = ApprovalPresentation.forState(
      standing: approval.standing, card: approval.card.state.value, canWithdraw: approval.canWithdraw)
    ScrollViewReader { proxy in
      PhoneScroll {
        StaleBanner(state: approval.card.state, isAsking: approval.card.isAsking) { await approval.card.refresh() }
        if approval.card.state.isFresh {
          StaleBanner(state: board.state, isAsking: board.isAsking) { await board.refresh() }
        }
        CommandStatusBanner(controller: approval.command)
        standingBanner
        cardBody(presentation: presentation)
      }
      .refreshable { async let b: Void = board.refresh(); async let c: Void = approval.card.refresh(); async let d: Void = detail?.refresh() ?? (); _ = await (b, c, d) }
      .safeAreaInset(edge: .bottom, spacing: 0) { dock(presentation, proxy: proxy) }
      #if DEBUG
        .onChange(of: approval.card.state.value) {
          if let target = PhoneLaunchOptions.scrollTarget {
            Task {
              try? await Task.sleep(for: .milliseconds(150))
              proxy.scrollTo(target, anchor: .bottom)
            }
          }
        }
      #endif
    }
    .navigationTitle("Decision").navigationBarTitleDisplayMode(.inline).toolbarVisibility(.hidden, for: .tabBar)
    .task(id: phase == .background) {
      guard phase != .background else { return }
      async let a: Void = approval.run(); async let d: Void = detail?.run() ?? (); _ = await (a, d)
    }
    .onChange(of: approval.standing) { syncSheetWithEligibility() }
    .onChange(of: approval.canWithdraw) { syncSheetWithEligibility() }
    #if DEBUG
      .onChange(of: approval.canApprove) { runAutoActionIfNeeded() }
      .onChange(of: approval.canReject) { runAutoActionIfNeeded() }
    #endif
    .sheet(item: $sheet) { active in
      FactoryThemeRoot(appearance: appearance) {
        if let card = approval.card.state.value { decisionSheet(active, card: card, warning: presentation.irreversibleWarning) }
      }
    }
  }

  private func syncSheetWithEligibility() {
    switch sheet {
    case .approve where !approval.canApprove: sheet = nil
    case .reject where !approval.canReject: sheet = nil
    case .withdraw where !approval.canWithdraw: sheet = nil
    default: break
    }
  }

  #if DEBUG
    private func runAutoActionIfNeeded() {
      guard !didRunAutoAction, let action = PhoneLaunchOptions.autoAction else { return }
      if action == "lostReject", approval.canReject {
        didRunAutoAction = true
        Task { await approval.reject(reason: "Needs replay check") }
      } else if action == "approveNow", approval.canApprove {
        didRunAutoAction = true
        Task { await approval.prepare(); await approval.approve() }
      } else if action == "confirmApprove", approval.canApprove {
        didRunAutoAction = true
        Task { await approval.prepare(); sheet = .approve }
      } else if action == "confirmReject", approval.canReject {
        didRunAutoAction = true
        sheet = .reject
      } else if action == "confirmWithdraw", approval.canApprove {
        didRunAutoAction = true
        Task {
          await approval.prepare()
          await approval.approve()
          if approval.canWithdraw { sheet = .withdraw }
        }
      }
    }
  #endif

  @ViewBuilder
  private func cardBody(presentation: ApprovalPresentation) -> some View {
    switch approval.card.state {
    case .loading: LoadingCard("Reading approval card…")
    case .failed(.gone) where approval.standing == .unsettled:
      FactoryCard(tone: .attention) {
        Text(verbatim: summary.title).factoryFont(.h3).foregroundStyle(theme.heading)
        Text("This request is no longer open while the app checks what became of your decision. Do not decide again until the outcome is known.")
          .factoryFont(.body).foregroundStyle(theme.text).fixedSize(horizontal: false, vertical: true)
      }
      digestFooter(summary.digest)
    case .failed(.gone) where approval.standing == .decided:
      FactoryCard(tone: .success) {
        Text(verbatim: summary.title).factoryFont(.h3).foregroundStyle(theme.heading)
        Text("Your decision was recorded and this request is closed.").factoryFont(.body).foregroundStyle(theme.text)
      }
      digestFooter(summary.digest)
    case .failed(let problem):
      FactoryEmptyState(title: "Could not read request", message: problem.text, tone: .danger) {
        Button("Try again") { Task { await approval.card.refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
      }
    case .fresh(let card, _), .stale(let card, _, _):
      cardContent(card, presentation: presentation)
    }
  }

  @ViewBuilder
  private var standingBanner: some View {
    switch approval.standing {
    case .changed:
      FactoryBanner(tone: .danger, title: "This request changed while it was open", message: "Nothing was decided. Go back and open the new request.")
    case .closedElsewhere where !approval.canWithdraw:
      FactoryBanner(tone: .attention, title: "Already closed", message: "This request is no longer pending. Nothing more is needed.")
    case .notNow(.notDecidable):
      FactoryBanner(tone: .neutral, title: "Not decidable right now", message: "The factory takes no decision on this request now.")
    case .notNow(.notFromHere):
      FactoryBanner(tone: .neutral, title: "Read-only from here", message: "This factory does not offer decisions to this app. Decide in the terminal.")
    default: EmptyView()
    }
  }

  @ViewBuilder
  private func cardContent(_ card: ApprovalCard, presentation: ApprovalPresentation) -> some View {
    let tone: FactoryTone = card.critical.isCriticalOrUnknown ? .danger : .attention
    FactoryStateChip(
      card.isPending ? (card.critical.chipTitle ?? "Waiting for decision") : "Approved",
      tone: card.isPending ? tone : .success)
    Text(verbatim: card.title).factoryFont(.h2).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)
    Text("Asked at \(Clock.short(summary.askedAt))").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    if !card.isPending, approval.canWithdraw {
      withdrawPrompt
    }
    if let itemID = summary.item {
      NavigationLink(value: PhoneRoute.item(itemID)) { Label("Open work item", systemImage: "doc.text") }.buttonStyle(PhoneButtonStyle(.secondary))
    }

    SectionHeading(title: "What approving would do")
    switch card.critical {
    case .critical(let hits):
      FactoryCard(tone: .danger) {
        Text("Critical change").factoryFont(.h4).foregroundStyle(theme.text(.danger))
        ForEach(Array(hits.enumerated()), id: \.offset) { _, hit in
          Text(verbatim: hit.reason).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
          ForEach(hit.subjects, id: \.self) { subject in
            Text(verbatim: subject).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
          }
          if hit.subjectCount > hit.subjects.count {
            Text("and \(hit.subjectCount - hit.subjects.count) more").factoryFont(.detail).foregroundStyle(theme.textSecondary)
          }
        }
      }
    case .unknown:
      FactoryBanner(tone: .danger, title: "Criticality unknown", message: "Nobody could verify whether this change hits a critical rule. Treat it as critical.")
    case .notCritical: EmptyView()
    }

    FactoryCard {
      if card.isUntrusted {
        Text("Parts of this come from the ticket and the agent. They stand in quotes.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
      }
      ForEach(Array(card.lines.enumerated()), id: \.offset) { _, line in
        Text(verbatim: line.text).factoryFont(line.isWarning ? .detailStrong : .detail)
          .foregroundStyle(line.isWarning ? theme.text(.attention) : theme.text).fixedSize(horizontal: false, vertical: true)
      }
    }

    if !card.steps.isEmpty {
      SectionHeading(title: "Steps")
      FactoryCard {
        ForEach(Array(card.steps.enumerated()), id: \.element.id) { idx, step in
          let actionWord = step.action.prefix(1).uppercased() + step.action.dropFirst()
          VStack(alignment: .leading, spacing: FactorySpacing.xs) {
            Text(verbatim: "\(idx + 1). \(actionWord) on \(step.target)").factoryFont(.bodyStrong).foregroundStyle(theme.heading)
            if let rev = step.revision { Text(verbatim: "Branch: \(rev)").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary) }
            if let commit = step.commit { Text(verbatim: "Commit: \(commit.prefix(12))").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary) }
            if !step.conditions.isEmpty {
              Text(verbatim: "Only when \(step.conditions.joined(separator: ", "))").factoryFont(.detail).foregroundStyle(theme.text(.attention))
            }
          }
        }
      }
    }

    if !card.evidence.isEmpty {
      SectionHeading(title: "Checks and evidence")
      FactoryCard {
        ForEach(card.evidence, id: \.name) { item in
          FactoryKeyValueRow(ApprovalPresentation.evidenceLabel(item.name), value: String(item.digest.rawValue.prefix(19)), monospacedValue: true)
        }
      }
    }

    if let detail {
      let shownChange: Change? = if case .shown(let c) = card.change { c } else { nil }
      switch detail.state {
      case .loading: SectionHeading(title: "Review by a second agent"); LoadingCard("Reading review…")
      case .failed(let problem): SectionHeading(title: "Review by a second agent"); FactoryBanner(tone: .attention, title: "Review could not be read", message: problem.text)
      case .fresh(let value, _), .stale(let value, _, _): ReviewSection(review: value.review, expectedChange: shownChange)
      }
    }

    SectionHeading(title: "The change")
    ChangeDiffSlot(change: card.change, appearance: appearance)

    decisionSection(card, presentation: presentation).id("decide").onScrollVisibilityChange(threshold: 0.05) { atDecision = $0 }

    digestFooter(card.digest).id("digest")
  }

  private func digestFooter(_ digest: Digest) -> some View {
    FactoryCard {
      FactoryKeyValueRow("Request digest", value: digest.rawValue, monospacedValue: true)
    }
  }

  @ViewBuilder
  private var withdrawPrompt: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      FactoryBanner(
        tone: .attention, title: "Approval can still be taken back",
        message: "No shipping step has begun yet. Taking back the approval stops it before any push or merge.")
      Button("Take back approval…") { sheet = .withdraw }.buttonStyle(PhoneButtonStyle(.danger))
    }
  }

  @ViewBuilder
  private func decisionSection(_ card: ApprovalCard, presentation: ApprovalPresentation) -> some View {
    let showsTopWithdraw = !card.isPending && approval.canWithdraw
    if approval.canApprove || approval.canReject || (!showsTopWithdraw && approval.canWithdraw) || approval.standing == .open || approval.standing == .notNow(.stale) {
      SectionHeading(title: "Your decision")
    }
    if approval.standing == .open {
      FactoryBanner(tone: card.critical.isCriticalOrUnknown ? .danger : .attention, title: "Before you decide", message: presentation.irreversibleWarning)
    }
    if let problem = approval.questionProblem {
      FactoryBanner(tone: .danger, title: "Could not start confirmation", message: problem.text)
    }
    if approval.canApprove {
      Button(isPreparing ? "Checking confirmation…" : "Approve…") {
        isPreparing = true
        Task { await approval.prepare(); isPreparing = false; if approval.question != nil || approval.questionProblem != nil { sheet = .approve } }
      }.buttonStyle(PhoneButtonStyle(.primary)).disabled(isPreparing)
    } else if approval.standing == .open {
      if approval.command.state != .ready {
        Text("Dismiss the notice above with OK before deciding again.")
          .factoryFont(.detail).foregroundStyle(theme.textSecondary)
      } else if case .shown = card.change {
        EmptyView()
      } else {
        Text("Don't approve what you can't read. Approve is unavailable until the change can be shown.")
          .factoryFont(.detail).foregroundStyle(theme.text(.danger))
      }
    }
    if approval.canReject {
      Button("Reject and end item…") { sheet = .reject }.buttonStyle(PhoneButtonStyle(.danger))
    }
    if !showsTopWithdraw, approval.canWithdraw {
      withdrawPrompt
    }
    if approval.standing == .open {
      Button("Leave for now") { dismiss() }.buttonStyle(PhoneButtonStyle(.secondary))
      Text("Leaving keeps this request open. Nothing ships and nothing ends.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
    } else if approval.standing == .notNow(.stale) {
      Text("Whether this still waits is unknown on old data. Check now above before deciding.")
        .factoryFont(.detailStrong).foregroundStyle(theme.text(.attention))
    }
  }

  @ViewBuilder
  private func dock(_ presentation: ApprovalPresentation, proxy: ScrollViewProxy) -> some View {
    switch approval.standing {
    case .open where approval.command.state == .ready:
      if !(atDecision && dynamicTypeSize.isAccessibilitySize) {
        PhoneDock(note: presentation.dockNote, tone: presentation.dockTone) {
          if !atDecision { Button("Go to decision") { proxy.scrollTo("decide", anchor: .top) }.buttonStyle(PhoneButtonStyle(.secondary)) }
        }
      }
    case .unsettled, .decided, .changed, .closedElsewhere:
      PhoneDock(note: presentation.dockNote, tone: presentation.dockTone) {
        Button("Back to list") { dismiss() }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    default: EmptyView()
    }
  }

  @ViewBuilder
  private func decisionSheet(_ active: DecisionSheet, card: ApprovalCard, warning: String) -> some View {
    switch active {
    case .withdraw:
      PhoneSheet(title: "Take back approval", onClose: { sheet = nil }) {
        Text("Take back this approval?").factoryFont(.h2).foregroundStyle(theme.heading)
        FactoryBanner(
          tone: .attention, title: "Only before shipping begins",
          message: "Takes back your approval of this exact request as long as no push or merge step has started.")
        FactoryCard {
          Text(verbatim: card.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
          FactoryKeyValueRow("Request digest", value: String(card.digest.rawValue.prefix(19)), monospacedValue: true)
        }
        Button("Take back approval") {
          sheet = nil
          Task { await approval.withdraw(); await board.refresh() }
        }.buttonStyle(PhoneButtonStyle(.danger))
      }
    case .approve, .reject:
      let isApprove = active == .approve
      let trimmedCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
      let trimmedReason = rejectReason.trimmingCharacters(in: .whitespacesAndNewlines)
      let ready = isApprove ? (approval.question == .yes || (approval.question == .code && !trimmedCode.isEmpty)) : !trimmedReason.isEmpty
      PhoneSheet(title: isApprove ? "Confirm approval" : "Confirm rejection", onClose: { sheet = nil }) {
        Text(isApprove ? "Approve this change?" : "Reject and end item?").factoryFont(.h2).foregroundStyle(theme.heading)
        FactoryBanner(
          tone: (!isApprove || card.critical.isCriticalOrUnknown) ? .danger : .attention,
          title: isApprove ? (card.critical.isCriticalOrUnknown ? "Critical — cannot be undone" : "Confirm exact request") : "Cannot be undone",
          message: isApprove ? warning : "Rejecting ends the work on this ticket permanently. Nothing will ship.")
        FactoryCard {
          Text(verbatim: card.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
          if isApprove, let commit = card.steps.compactMap(\.commit).first {
            FactoryKeyValueRow("Commit", value: String(commit.prefix(12)), monospacedValue: true)
          }
          FactoryKeyValueRow("Request digest", value: String(card.digest.rawValue.prefix(19)), monospacedValue: true)
        }
        if isApprove, let problem = approval.questionProblem {
          FactoryBanner(tone: .danger, title: "Confirmation unavailable", message: problem.text)
          Button("Try again") { Task { await approval.prepare() } }.buttonStyle(PhoneButtonStyle(.secondary))
        } else if isApprove, approval.question == .code {
          PhoneField(label: "One-time authenticator code", prompt: "6-digit code", text: $code)
        } else if !isApprove {
          PhoneField(label: "Reason (required)", prompt: "Why reject this change?", text: $rejectReason, multiline: true)
        }
        Button(isApprove ? "Confirm approval" : "Reject and end item") {
          sheet = nil
          if isApprove {
            let c: String? = approval.question == .code ? trimmedCode : nil; code = ""
            Task { await approval.approve(code: c); await board.refresh() }
          } else {
            Task { await approval.reject(reason: trimmedReason); await board.refresh() }
          }
        }.buttonStyle(PhoneButtonStyle(isApprove ? .primary : .danger)).disabled(!ready)
      }
    }
  }
}
