import FactoryModel
import FactoryTheme
import SwiftUI

struct ApprovalPresentation: Equatable {
  let dockNote: String
  let dockTone: FactoryTone
  let irreversibleWarning: String

  static func forState(standing: ApprovalController.Standing, card: ApprovalCard?) -> ApprovalPresentation {
    let warning: String =
      if let card {
        switch card.critical {
        case .critical(let hits):
          "Critical change. Pushing and merging cannot be undone automatically. \(hits.map(\.reason).joined(separator: " "))"
        case .unknown:
          "Nobody could check whether this change is critical. Treat pushing and merging as irreversible."
        case .notCritical:
          "Approving runs the listed steps on this exact commit. Rejecting ends this work item and cannot be undone."
        }
      } else { "Read the card and change before deciding." }

    let (note, tone): (String, FactoryTone) =
      switch standing {
      case .loading: ("Reading request…", .neutral)
      case .failed: ("Could not read request.", .danger)
      case .changed: ("Request changed. This version cannot be decided.", .danger)
      case .closedElsewhere: ("Already closed elsewhere.", .neutral)
      case .decided: ("Decision recorded.", .success)
      case .notNow(.stale): ("Data is stale. Refresh before deciding.", .attention)
      case .notNow(.notDecidable): ("Factory is not taking a decision now.", .neutral)
      case .open:
        if let card, case .shown = card.change {
          card.critical.isCriticalOrUnknown
            ? ("Critical change. Cannot be undone once merged.", .danger)
            : ("Read the card, review and change before deciding.", .attention)
        } else {
          ("Change cannot be read — approve is off.", .danger)
        }
      }
    return ApprovalPresentation(dockNote: note, dockTone: tone, irreversibleWarning: warning)
  }
}

struct ApprovalScreen: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.scenePhase) private var phase
  @Environment(\.dismiss) private var dismiss

  let summary: ApprovalSummary
  let appearance: FactoryAppearance
  @State private var approval: ApprovalController
  @State private var detail: ScreenController<ItemDetail>?
  @State private var sheet: DecisionSheet?
  @State private var code = ""
  @State private var rejectReason = ""
  @State private var isPreparing = false

  private enum DecisionSheet: Identifiable { case approve, reject; var id: Self { self } }

  init(summary: ApprovalSummary, source: any FactorySource, appearance: FactoryAppearance) {
    self.summary = summary
    self.appearance = appearance
    _approval = State(initialValue: ApprovalController(summary, source))
    _detail = State(initialValue: summary.item.map { .detail(of: $0, source) })
  }

  var body: some View {
    let presentation = ApprovalPresentation.forState(standing: approval.standing, card: approval.card.state.value)
    ScrollViewReader { proxy in
      ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.lg) {
          StaleBanner(state: approval.card.state, isAsking: approval.card.isAsking) { await approval.card.refresh() }
          CommandStatusBanner(controller: approval.command)
          standingBanner
          switch approval.card.state {
          case .loading:
            FactoryCard { HStack(spacing: FactorySpacing.md) { ProgressView(); Text("Reading approval card…").factoryFont(.bodyStrong) } }
          case .failed(let problem):
            FactoryEmptyState(title: "Could not read request", message: problem.text, tone: .danger) {
              Button("Try again") { Task { await approval.card.refresh() } }.buttonStyle(PhoneButtonStyle(.primary))
            }
          case .fresh(let card, _), .stale(let card, _, _):
            cardContent(card, presentation: presentation)
          }
        }
        .padding(FactorySpacing.lg).frame(maxWidth: .infinity, alignment: .leading)
      }
      .background(theme.background.ignoresSafeArea())
      .refreshable { async let c: Void = approval.card.refresh(); async let d: Void = detail?.refresh() ?? (); _ = await (c, d) }
      .safeAreaInset(edge: .bottom, spacing: 0) { dock(presentation, proxy: proxy) }
    }
    .navigationTitle("Decision").navigationBarTitleDisplayMode(.inline)
    .task(id: phase == .background) {
      guard phase != .background else { return }
      async let runApproval: Void = approval.run()
      async let runDetail: Void = detail?.run() ?? ()
      _ = await (runApproval, runDetail)
    }
    .onChange(of: approval.standing) { if approval.standing != .open { sheet = nil } }
    .sheet(item: $sheet) { active in
      FactoryThemeRoot(appearance: appearance) {
        if let card = approval.card.state.value {
          decisionSheet(active, card: card, warning: presentation.irreversibleWarning).presentationDetents([.large])
        }
      }
    }
  }

  @ViewBuilder
  private var standingBanner: some View {
    switch approval.standing {
    case .changed:
      FactoryBanner(
        tone: .danger, title: "This request changed while it was open",
        message: "Nothing was decided. Go back and open the new request before deciding.")
    case .closedElsewhere:
      FactoryBanner(
        tone: .attention, title: "Already closed elsewhere",
        message: "This request is no longer pending. Nothing more is needed.")
    case .notNow(.notDecidable):
      FactoryBanner(
        tone: .neutral, title: "Not decidable right now",
        message: "The factory is not accepting a decision on this request at the moment.")
    default: EmptyView()
    }
  }

  @ViewBuilder
  private func cardContent(_ card: ApprovalCard, presentation: ApprovalPresentation) -> some View {
    let tone: FactoryTone = card.critical.isCriticalOrUnknown ? .danger : .attention
    FactoryStateChip(card.critical.chipTitle ?? "Waiting for decision", tone: tone)
    Text(verbatim: card.title).factoryFont(.h2).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)
    Text("Digest \(card.digest.rawValue.prefix(19)) · Waiting since \(Clock.short(summary.askedAt))")
      .factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
    if let itemID = summary.item {
      NavigationLink(value: PhoneRoute.item(itemID)) { Label("Open work item", systemImage: "doc.text") }
        .buttonStyle(PhoneButtonStyle(.secondary))
    }

    SectionHeading(title: "What approving would do")
    switch card.critical {
    case .critical(let hits):
      FactoryCard(tone: .danger) {
        Text("Critical change").factoryFont(.h4).foregroundStyle(theme.text(.danger))
        ForEach(Array(hits.enumerated()), id: \.offset) { _, hit in
          Text(verbatim: hit.reason).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
          Text(verbatim: "\(hit.rule) · \(hit.subjectCount) subject(s): \(hit.subjects.joined(separator: ", "))")
            .factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
        }
      }
    case .unknown:
      FactoryBanner(
        tone: .danger, title: "Criticality unknown",
        message: "Nobody could verify whether this change hits a critical rule. Treat it as critical.")
    case .notCritical: EmptyView()
    }

    FactoryCard {
      if card.isUntrusted {
        Text("Contains text from outside the factory, shown verbatim.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
      }
      ForEach(Array(card.lines.enumerated()), id: \.offset) { _, line in
        Text(verbatim: line.text).factoryFont(line.isWarning ? .detailStrong : .detail)
          .foregroundStyle(line.isWarning ? theme.text(.attention) : theme.text).fixedSize(horizontal: false, vertical: true)
      }
    }

    if !card.steps.isEmpty {
      SectionHeading(title: "Steps")
      FactoryCard {
        ForEach(Array(card.steps.enumerated()), id: \.element.id) { index, step in
          VStack(alignment: .leading, spacing: FactorySpacing.xs) {
            Text("\(index + 1). \(step.action) → \(step.target)").factoryFont(.bodyStrong).foregroundStyle(theme.heading)
            if let rev = step.revision { Text(verbatim: "Revision: \(rev)").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary) }
            if let commit = step.commit { Text(verbatim: "Commit: \(commit.prefix(12))").factoryFont(.codeSmall).foregroundStyle(theme.textSecondary) }
            if !step.conditions.isEmpty {
              Text(verbatim: "Checks required: \(step.conditions.joined(separator: ", "))").factoryFont(.detail).foregroundStyle(theme.text(.attention))
            }
          }
        }
      }
    }

    SectionHeading(title: "Checks and evidence")
    if card.evidence.isEmpty {
      Text("No evidence attached.").factoryFont(.detail).foregroundStyle(theme.textSecondary)
    } else {
      FactoryCard {
        ForEach(card.evidence, id: \.name) { item in
          FactoryKeyValueRow(item.name, value: String(item.digest.rawValue.prefix(19)), monospacedValue: true)
        }
      }
    }

    if let detail {
      switch detail.state {
      case .loading:
        SectionHeading(title: "Review")
        FactoryCard { HStack(spacing: FactorySpacing.md) { ProgressView(); Text("Reading review…").factoryFont(.detail) } }
      case .failed(let problem):
        SectionHeading(title: "Review")
        FactoryBanner(tone: .attention, title: "Review could not be read", message: problem.text)
      case .fresh(let value, _), .stale(let value, _, _):
        ReviewSection(review: value.review, expectedCommit: card.steps.compactMap(\.commit).first)
      }
    }

    SectionHeading(title: "The change")
    ChangeDiffSlot(change: card.change, appearance: appearance)

    decisionSection(card, presentation: presentation).id("decide")
  }

  @ViewBuilder
  private func decisionSection(_ card: ApprovalCard, presentation: ApprovalPresentation) -> some View {
    SectionHeading(title: "Your decision")
    FactoryBanner(
      tone: card.critical.isCriticalOrUnknown ? .danger : .attention,
      title: "Before you decide", message: presentation.irreversibleWarning)
    if let problem = approval.questionProblem {
      FactoryBanner(tone: .danger, title: "Could not start confirmation", message: problem.text)
    }
    if approval.standing == .open {
      if approval.canApprove {
        Button(isPreparing ? "Checking confirmation…" : "Approve…") {
          isPreparing = true
          Task {
            await approval.prepare()
            isPreparing = false
            if approval.question != nil || approval.questionProblem != nil { sheet = .approve }
          }
        }.buttonStyle(PhoneButtonStyle(.primary)).disabled(isPreparing)
      } else {
        Text("Approve is unavailable while the change cannot be read or a command is in flight.")
          .factoryFont(.detail).foregroundStyle(theme.text(.danger))
      }
      if approval.canReject {
        Button("Reject and end item…") { sheet = .reject }.buttonStyle(PhoneButtonStyle(.danger))
      }
      Button("Leave for now") { dismiss() }.buttonStyle(PhoneButtonStyle(.secondary))
      Text("Leaving keeps this request open. Nothing ships and nothing ends.").factoryFont(.caption).foregroundStyle(theme.textSecondary)
    } else if approval.standing == .notNow(.stale) {
      Text("Data is stale. Refresh before making a decision.").factoryFont(.detailStrong).foregroundStyle(theme.text(.attention))
    }
  }

  @ViewBuilder
  private func dock(_ presentation: ApprovalPresentation, proxy: ScrollViewProxy) -> some View {
    switch approval.standing {
    case .open where approval.command.state == .ready:
      PhoneDock(note: presentation.dockNote, tone: presentation.dockTone) {
        Button("Go to decision") { proxy.scrollTo("decide", anchor: .top) }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    case .decided, .changed, .closedElsewhere:
      PhoneDock(note: presentation.dockNote, tone: presentation.dockTone) {
        Button("Back to list") { dismiss() }.buttonStyle(PhoneButtonStyle(.primary))
      }
    default: EmptyView()
    }
  }

  @ViewBuilder
  private func decisionSheet(_ active: DecisionSheet, card: ApprovalCard, warning: String) -> some View {
    let isApprove = active == .approve
    let trimmedCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedReason = rejectReason.trimmingCharacters(in: .whitespacesAndNewlines)
    let ready = isApprove ? (approval.question == .yes || (approval.question == .code && !trimmedCode.isEmpty)) : !trimmedReason.isEmpty
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.lg) {
          Text(isApprove ? "Approve this change?" : "Reject and end item?").factoryFont(.h2).foregroundStyle(theme.heading)
          FactoryBanner(
            tone: (!isApprove || card.critical.isCriticalOrUnknown) ? .danger : .attention,
            title: isApprove ? (card.critical.isCriticalOrUnknown ? "Critical — cannot be undone" : "Confirm exact digest") : "Cannot be undone",
            message: isApprove ? warning : "Rejecting ends this work item permanently. Nothing will ship.")
          FactoryCard {
            Text(verbatim: card.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
            FactoryKeyValueRow("Digest", value: String(card.digest.rawValue.prefix(19)), monospacedValue: true)
            if isApprove, let commit = card.steps.compactMap(\.commit).first {
              FactoryKeyValueRow("Commit", value: String(commit.prefix(12)), monospacedValue: true)
            }
          }
          if isApprove, let problem = approval.questionProblem {
            FactoryBanner(tone: .danger, title: "Confirmation unavailable", message: problem.text) {
              Button("Try again") { Task { await approval.prepare() } }.buttonStyle(PhoneButtonStyle(.secondary))
            }
          } else if isApprove, approval.question == .code {
            Text("One-time authenticator code").factoryFont(.detailStrong).foregroundStyle(theme.heading)
            TextField("6-digit code", text: $code).keyboardType(.numberPad).textContentType(.oneTimeCode)
              .padding(FactorySpacing.md)
              .background(RoundedRectangle(cornerRadius: FactoryRadius.element).fill(theme.surfaceAlt))
              .overlay(RoundedRectangle(cornerRadius: FactoryRadius.element).strokeBorder(theme.borderControl))
          } else if !isApprove {
            Text("Reason (required)").factoryFont(.detailStrong).foregroundStyle(theme.heading)
            TextField("Why reject this change?", text: $rejectReason, axis: .vertical).lineLimit(3...6)
              .padding(FactorySpacing.md)
              .background(RoundedRectangle(cornerRadius: FactoryRadius.element).fill(theme.surfaceAlt))
              .overlay(RoundedRectangle(cornerRadius: FactoryRadius.element).strokeBorder(theme.borderControl))
          }
          Button(isApprove ? "Confirm approval" : "Reject and end item") {
            sheet = nil
            if isApprove {
              let sentCode: String? = approval.question == .code ? trimmedCode : nil
              code = ""
              Task { await approval.approve(code: sentCode) }
            } else {
              Task { await approval.reject(reason: trimmedReason) }
            }
          }.buttonStyle(PhoneButtonStyle(isApprove ? .primary : .danger)).disabled(!ready)
        }
        .padding(FactorySpacing.lg).frame(maxWidth: .infinity, alignment: .leading)
      }
      .background(theme.background.ignoresSafeArea())
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Go back") { sheet = nil } } }
    }
  }
}
