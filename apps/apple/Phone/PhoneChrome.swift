import FactoryModel
import FactoryTheme
import SwiftUI

enum PhoneRoute: Hashable {
  case item(ItemID)
  case approval(ApprovalSummary)
  case ticket(TicketQueue.Ticket)
}

enum PhoneTab: String, Hashable {
  case needsYou
  case board
}

extension Attention {
  var tone: FactoryTone {
    switch self {
    case .stuck, .failed: .danger
    case .needsYou: .attention
    case .working: .active
    case .waiting: .info
    case .delivered: .success
    case .unknown, .cancelled: .neutral
    }
  }
}

extension Critical {
  var isCriticalOrUnknown: Bool {
    switch self {
    case .critical, .unknown: true
    case .notCritical: false
    }
  }

  var chipTitle: String? {
    switch self {
    case .critical: "Critical change"
    case .unknown: "Criticality unknown"
    case .notCritical: nil
    }
  }
}

struct StaleNotice: Equatable {
  let title: String
  let message: String
  let tone: FactoryTone

  static func forState<Value>(_ state: ScreenState<Value>, now: Date = Date()) -> StaleNotice? {
    guard case .stale(_, let readAt, let problem) = state else { return nil }
    let age = Clock.age(of: readAt, at: now)
    let time = Clock.short(readAt)
    if let problem {
      return StaleNotice(
        title: "Showing \(time) (\(age))",
        message: "\(problem.text) Decisions are locked until data is fresh.",
        tone: .danger
      )
    }
    return StaleNotice(
      title: "Last update \(time) (\(age))",
      message: "This may have changed. Decisions are locked until refreshed.",
      tone: .attention
    )
  }
}

struct StaleBanner<Value: Sendable>: View {
  let state: ScreenState<Value>
  let isAsking: Bool
  let onRefresh: () async -> Void

  var body: some View {
    if let notice = StaleNotice.forState(state) {
      FactoryBanner(tone: notice.tone, title: notice.title, message: notice.message) {
        Button(isAsking ? "Checking…" : "Check now") {
          Task { await onRefresh() }
        }
        .buttonStyle(PhoneButtonStyle(.secondary))
        .disabled(isAsking)
      }
    }
  }
}

struct CommandBannerModel: Equatable {
  let tone: FactoryTone
  let title: String
  let message: String
  let isBusy: Bool
  let canSendAgain: Bool
  let canDismiss: Bool

  static func from(_ state: CommandState) -> CommandBannerModel? {
    switch state {
    case .ready:
      return nil
    case .sending(let command):
      return CommandBannerModel(
        tone: .info, title: "Sending \(command.action.noun)…",
        message: "Waiting for the factory to answer.", isBusy: true, canSendAgain: false, canDismiss: false)
    case .accepted(let command):
      return CommandBannerModel(
        tone: .active, title: "\(command.action.capitalizedNoun) accepted",
        message: "The factory has it and is applying it. Checking for confirmation.", isBusy: true,
        canSendAgain: false, canDismiss: false)
    case .answerUnknown(let command):
      return CommandBannerModel(
        tone: .attention, title: "Answer lost — result unknown",
        message:
          "We do not know yet whether your \(command.action.noun) arrived. Nothing is shown as succeeded and nothing new will be sent. Request ID: \(command.id.uuidString.prefix(8)).",
        isBusy: false, canSendAgain: true, canDismiss: false)
    case .done(let command):
      return CommandBannerModel(
        tone: .success, title: "\(command.action.capitalizedNoun) recorded",
        message: "The factory confirmed your \(command.action.noun).", isBusy: false,
        canSendAgain: false, canDismiss: true)
    case .refused(_, let refusal):
      return CommandBannerModel(
        tone: .danger, title: "Not done",
        message: refusal.text, isBusy: false, canSendAgain: false, canDismiss: true)
    }
  }
}

extension FactoryCommand.Action {
  var noun: String {
    switch self {
    case .approve: "approval"
    case .reject: "rejection"
    case .resume: "resume"
    case .cancel: "cancellation"
    }
  }

  var capitalizedNoun: String {
    noun.prefix(1).uppercased() + noun.dropFirst()
  }
}

struct CommandStatusBanner: View {
  let controller: CommandController

  var body: some View {
    if let model = CommandBannerModel.from(controller.state) {
      FactoryBanner(tone: model.tone, title: model.title, message: model.message) {
        if model.isBusy {
          ProgressView()
            .accessibilityLabel(model.title)
        } else if model.canSendAgain {
          Button("Check same request") {
            Task { await controller.sendAgain() }
          }
          .buttonStyle(PhoneButtonStyle(.secondary))
        } else if model.canDismiss {
          Button("Dismiss") { controller.dismiss() }
            .buttonStyle(PhoneButtonStyle(.secondary))
        }
      }
    }
  }
}

struct SectionHeading: View {
  @Environment(\.factoryTheme) private var theme
  let title: String
  var detail: String?

  var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      Text(title)
        .factoryFont(.h3)
        .foregroundStyle(theme.heading)
        .accessibilityAddTraits(.isHeader)
      if let detail {
        Text(detail)
          .factoryFont(.detail)
          .foregroundStyle(theme.textSecondary)
      }
    }
    .fixedSize(horizontal: false, vertical: true)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct QuoteBlock: View {
  @Environment(\.factoryTheme) private var theme
  let text: String
  var source: String?

  var body: some View {
    HStack(alignment: .top, spacing: FactorySpacing.md) {
      Rectangle()
        .fill(theme.borderControl)
        .frame(width: 3)
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: FactorySpacing.xs) {
        Text(verbatim: text)
          .factoryFont(.body)
          .foregroundStyle(theme.textStrong)
          .fixedSize(horizontal: false, vertical: true)
        if let source {
          Text(source)
            .factoryFont(.caption)
            .foregroundStyle(theme.textSecondary)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct PhoneDock<Actions: View>: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let note: String?
  let tone: FactoryTone
  private let actions: Actions

  init(note: String? = nil, tone: FactoryTone = .neutral, @ViewBuilder actions: () -> Actions) {
    self.note = note
    self.tone = tone
    self.actions = actions()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      if let note, !dynamicTypeSize.isAccessibilitySize {
        HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
          FactoryToneMark(tone: tone, size: 10)
          Text(note)
            .factoryFont(.detailStrong)
            .foregroundStyle(tone == .neutral ? theme.text : theme.text(tone))
            .fixedSize(horizontal: false, vertical: true)
        }
      }
      actions
    }
    .padding(.horizontal, FactorySpacing.lg)
    .padding(.top, FactorySpacing.md)
    .padding(.bottom, FactorySpacing.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(theme.surface.ignoresSafeArea(edges: .bottom))
    .overlay(alignment: .top) {
      Rectangle().fill(theme.borderEmphasized).frame(height: FactoryMetrics.borderWidth)
    }
  }
}

struct PhoneButtonStyle: ButtonStyle {
  enum Kind { case primary, secondary, danger }
  @Environment(\.factoryTheme) private var theme
  @Environment(\.isEnabled) private var isEnabled
  let kind: Kind

  init(_ kind: Kind) { self.kind = kind }

  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
    let foreground: Color =
      if !isEnabled { theme.textMuted } else {
        switch kind {
        case .primary: theme.onAccent
        case .secondary: theme.textStrong
        case .danger: theme.text(.danger)
        }
      }
    let fill: Color =
      if !isEnabled { theme.surfaceAlt } else {
        switch kind {
        case .primary: theme.accent.opacity(configuration.isPressed ? 0.8 : 1)
        case .secondary: configuration.isPressed ? theme.surfacePopover : theme.surfaceAlt
        case .danger: configuration.isPressed ? theme.fill(.danger) : theme.surfaceAlt
        }
      }
    let border: Color =
      if !isEnabled { theme.border } else {
        switch kind {
        case .primary: .clear
        case .secondary: theme.borderControl
        case .danger: theme.mark(.danger)
        }
      }

    configuration.label
      .factoryFont(.bodyStrong)
      .multilineTextAlignment(.center)
      .foregroundStyle(foreground)
      .padding(.horizontal, FactorySpacing.lg)
      .padding(.vertical, FactorySpacing.md)
      .frame(maxWidth: .infinity, minHeight: FactoryMetrics.controlLg)
      .background(shape.fill(fill))
      .overlay(shape.strokeBorder(border, lineWidth: FactoryMetrics.borderWidth))
      .contentShape(Rectangle())
  }
}

struct ThemeToggleButton: View {
  let appearance: FactoryAppearance

  var body: some View {
    Button {
      appearance.toggleTheme()
    } label: {
      Image(systemName: appearance.themeID == .solarizedDark ? "sun.max" : "moon")
    }
    .accessibilityLabel(
      appearance.themeID == .solarizedDark ? "Switch to Paper light theme" : "Switch to Solarized Dark theme")
  }
}
