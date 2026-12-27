import FactoryEntry
import FactoryModel
import FactoryTheme
import SwiftUI

enum PhoneRoute: Hashable { case item(ItemID), approval(ApprovalSummary), ticket(TicketQueue.Ticket) }
enum PhoneTab: String, Hashable { case needsYou, board }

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
  var isCriticalOrUnknown: Bool { if case .notCritical = self { false } else { true } }
  var chipTitle: String? {
    switch self { case .critical: "Critical change"; case .unknown: "Criticality unknown"; case .notCritical: nil }
  }
}

struct StaleNotice: Equatable {
  let message: String
  let tone: FactoryTone
  static func forState<Value>(_ state: ScreenState<Value>) -> StaleNotice? {
    guard let note = state.staleNote, case .stale(_, _, let problem) = state else { return nil }
    return StaleNotice(message: note, tone: problem == nil ? .attention : .danger)
  }
}

/// Full-width stale notice using the core's `staleNote`, with the refresh button standing below the text.
struct StaleBanner<Value: Sendable>: View {
  let state: ScreenState<Value>
  let isAsking: Bool
  let onRefresh: () async -> Void
  var body: some View {
    if let notice = StaleNotice.forState(state) {
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        FactoryBanner(tone: notice.tone, title: "Old answer", message: notice.message)
        Button(isAsking ? "Checking…" : "Check now") { Task { await onRefresh() } }
          .buttonStyle(PhoneButtonStyle(.secondary)).disabled(isAsking)
      }
    }
  }
}

struct CommandBannerModel: Equatable {
  let tone: FactoryTone
  let title, message: String
  let isBusy, canAsk, canStopAsking, canAcknowledge: Bool

  static func from(_ state: CommandState, problem: SourceProblem? = nil) -> CommandBannerModel? {
    if state == .ready, let problem {
      return .init(
        tone: .attention, title: "Saved requests could not be read",
        message: "\(problem.text) Nothing can be sent until this is read.",
        isBusy: false, canAsk: true, canStopAsking: false, canAcknowledge: false)
    }
    switch state {
    case .ready:
      return nil
    case .sending(let c):
      return .init(
        tone: .info, title: "Sending…", message: "\(c.action.text). Waiting for the factory.",
        isBusy: true, canAsk: false, canStopAsking: false, canAcknowledge: false)
    case .accepted(let c):
      return .init(
        tone: .active, title: "Accepted by the factory",
        message: "\(c.action.text). \(CommandAnswer.accepted.text)",
        isBusy: true, canAsk: false, canStopAsking: state.canGiveUp, canAcknowledge: false)
    case .answerUnknown(let c):
      return .init(
        tone: .attention, title: "No answer yet",
        message: "\(c.action.text). The connection dropped before an answer came. Asking what became of it.",
        isBusy: true, canAsk: false, canStopAsking: state.canGiveUp, canAcknowledge: false)
    case .unresolved(let c, let why):
      return .init(
        tone: .attention, title: "Outcome unknown",
        message: "\(c.action.text). \(why.text)",
        isBusy: false, canAsk: true, canStopAsking: state.canGiveUp, canAcknowledge: false)
    case .done(let c):
      return .init(
        tone: .success, title: "Done",
        message: "\(c.action.text). \(CommandAnswer.done.text)",
        isBusy: false, canAsk: false, canStopAsking: false, canAcknowledge: true)
    case .refused(let c, let r):
      return .init(
        tone: .danger, title: "Not done",
        message: "\(c.action.text). \(r.text)",
        isBusy: false, canAsk: false, canStopAsking: false, canAcknowledge: true)
    }
  }
}

/// Full-width command notice with action buttons standing below it. Ended commands stay until OK.
struct CommandStatusBanner: View {
  let controller: CommandController
  @State private var forgetFailed = false

  var body: some View {
    if let m = CommandBannerModel.from(controller.state, problem: controller.problem) {
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        FactoryBanner(tone: m.tone, title: m.title, message: m.message)
        if m.isBusy {
          HStack(spacing: FactorySpacing.sm) {
            ProgressView()
            Text("Checking with the factory…").factoryFont(.detail)
          }
        }
        if m.canAsk {
          Button("Ask again") { Task { await controller.ask() } }
            .buttonStyle(PhoneButtonStyle(.secondary))
        }
        if m.canStopAsking {
          Button("Stop asking") {
            Task { forgetFailed = await !controller.giveUp() }
          }
          .buttonStyle(PhoneButtonStyle(.secondary))
        }
        if m.canAcknowledge {
          Button("OK") { controller.dismiss() }
            .buttonStyle(PhoneButtonStyle(.secondary))
        }
      }
      .alert("Not everything could be removed", isPresented: $forgetFailed) {
      } message: {
        Text("Unlock the device and try again.")
      }
    }
  }
}

struct CardHeader: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let chip: String
  let tone: FactoryTone
  var showsIndicator = true
  var meta: String?
  var key: String?
  var body: some View {
    let stacked = dynamicTypeSize > .xLarge
    let layout = stacked ? AnyLayout(VStackLayout(alignment: .leading, spacing: FactorySpacing.xs)) : AnyLayout(HStackLayout(alignment: .center, spacing: FactorySpacing.sm))
    layout {
      FactoryStateChip(chip, tone: tone, showsIndicator: showsIndicator)
      if let meta { Text(verbatim: meta).factoryFont(.captionStrong).foregroundStyle(theme.textSecondary) }
      if !stacked { Spacer(minLength: FactorySpacing.xs) }
      if let key { Text(verbatim: key).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary) }
    }.frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct PhoneScroll<Content: View>: View {
  @Environment(\.factoryTheme) private var theme
  @ViewBuilder let content: Content
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: FactorySpacing.lg) { content }
        .padding(FactorySpacing.lg).frame(maxWidth: .infinity, alignment: .leading)
    }.background(theme.background.ignoresSafeArea())
  }
}

struct PhoneSheet<Content: View>: View {
  let title: String
  let onClose: () -> Void
  @ViewBuilder let content: Content
  var body: some View {
    NavigationStack {
      PhoneScroll { content }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Go back", action: onClose) } }
    }.presentationDetents([.large])
  }
}

struct ConfirmationClosedBanner: View {
  @Binding var message: String?
  var body: some View {
    if let text = message {
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        FactoryBanner(tone: .attention, title: "Confirmation closed", message: text)
        Button("OK") { message = nil }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    }
  }
}

struct PhoneField: View {
  @Environment(\.factoryTheme) private var theme
  let label, prompt: String
  @Binding var text: String
  var multiline = false
  var isSecure = false
  var body: some View {
    Text(label).factoryFont(.detailStrong).foregroundStyle(theme.heading)
    Group {
      if multiline {
        TextField(prompt, text: $text, axis: .vertical).lineLimit(3...6)
      } else if isSecure {
        SecureField(prompt, text: $text)
          .keyboardType(.numberPad).textContentType(.oneTimeCode)
          .autocorrectionDisabled().textInputAutocapitalization(.never)
      } else {
        TextField(prompt, text: $text).keyboardType(.numberPad).textContentType(.oneTimeCode)
      }
    }.factoryFont(.body).foregroundStyle(theme.textStrong).padding(FactorySpacing.md)
      .background(RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous).fill(theme.surfaceAlt))
      .overlay(RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous).strokeBorder(theme.borderControl, lineWidth: FactoryMetrics.borderWidth))
  }
}

struct LoadingCard: View {
  @Environment(\.factoryTheme) private var theme
  let text: String
  init(_ text: String) { self.text = text }
  var body: some View { FactoryCard { HStack(spacing: FactorySpacing.md) { ProgressView(); Text(text).factoryFont(.bodyStrong).foregroundStyle(theme.heading) } } }
}

struct SectionHeading: View {
  @Environment(\.factoryTheme) private var theme
  let title: String
  var detail: String?
  var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      Text(title).factoryFont(.h3).foregroundStyle(theme.heading).accessibilityAddTraits(.isHeader)
      if let detail { Text(detail).factoryFont(.detail).foregroundStyle(theme.textSecondary) }
    }.fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct QuoteBlock: View {
  @Environment(\.factoryTheme) private var theme
  let text: String
  var source: String?
  var body: some View {
    HStack(alignment: .top, spacing: FactorySpacing.md) {
      Rectangle().fill(theme.borderControl).frame(width: FactorySpacing.xs).accessibilityHidden(true)
      VStack(alignment: .leading, spacing: FactorySpacing.xs) {
        Text(verbatim: text).factoryFont(.body).foregroundStyle(theme.textStrong).fixedSize(horizontal: false, vertical: true)
        if let source { Text(source).factoryFont(.caption).foregroundStyle(theme.textSecondary) }
      }
    }.frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct PhoneDock<Actions: View>: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let note: String?
  let tone: FactoryTone
  @ViewBuilder let actions: Actions
  var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      if let note, !dynamicTypeSize.isAccessibilitySize {
        HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
          FactoryToneMark(tone: tone)
          Text(note).factoryFont(.detailStrong).foregroundStyle(tone == .neutral ? theme.text : theme.text(tone)).fixedSize(horizontal: false, vertical: true)
        }
      }
      actions
    }.padding(.horizontal, FactorySpacing.lg).padding(.top, FactorySpacing.md).padding(.bottom, FactorySpacing.sm)
      .frame(maxWidth: .infinity, alignment: .leading).background(theme.surface.ignoresSafeArea(edges: .bottom))
      .overlay(alignment: .top) { Rectangle().fill(theme.borderEmphasized).frame(height: FactoryMetrics.borderWidth) }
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
    let fg = !isEnabled ? theme.textMuted : kind == .primary ? theme.onAccent : kind == .danger ? theme.text(.danger) : theme.textStrong
    let bg = !isEnabled ? theme.surfaceAlt : kind == .primary ? theme.accent.opacity(configuration.isPressed ? 0.8 : 1) : configuration.isPressed ? (kind == .danger ? theme.fill(.danger) : theme.surfacePopover) : theme.surfaceAlt
    let border = !isEnabled ? theme.border : kind == .primary ? .clear : kind == .danger ? theme.mark(.danger) : theme.borderControl
    configuration.label.factoryFont(.bodyStrong).multilineTextAlignment(.center).foregroundStyle(fg)
      .padding(.horizontal, FactorySpacing.lg).padding(.vertical, FactorySpacing.md)
      .frame(maxWidth: .infinity, minHeight: FactoryMetrics.controlLg)
      .background(shape.fill(bg)).overlay(shape.strokeBorder(border, lineWidth: FactoryMetrics.borderWidth)).contentShape(Rectangle())
  }
}

struct PhoneToolbarControls: ToolbarContent {
  let appearance: FactoryAppearance
  var body: some ToolbarContent {
    ToolbarItemGroup(placement: .topBarTrailing) {
      Button { appearance.toggleTheme() } label: { Image(systemName: appearance.themeID == .solarizedDark ? "sun.max" : "moon") }
        .accessibilityLabel(appearance.themeID == .solarizedDark ? "Switch to Paper light theme" : "Switch to Solarized Dark theme")
      SignOutButton()
    }
  }
}
