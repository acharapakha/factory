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

extension FactoryCommand.Action {
  var noun: String {
    switch self { case .approve: "approval"; case .reject: "rejection"; case .resume: "resume"; case .cancel: "cancellation" }
  }
}

struct StaleNotice: Equatable {
  let title, message: String
  let tone: FactoryTone
  static func forState<Value>(_ state: ScreenState<Value>, now: Date = Date()) -> StaleNotice? {
    guard let note = state.staleNote, case .stale(_, let readAt, let problem) = state else { return nil }
    let age = Clock.age(of: readAt, at: now)
    return StaleNotice(
      title: "Data is \(age)",
      message: "\(note) Decisions are locked until fresh.",
      tone: problem == nil ? .attention : .danger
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
        Button(isAsking ? "Checking…" : "Check now") { Task { await onRefresh() } }
          .buttonStyle(PhoneButtonStyle(.secondary, fullWidth: false)).disabled(isAsking)
      }
    }
  }
}

struct CommandBannerModel: Equatable {
  let tone: FactoryTone
  let title, message: String
  let isBusy, canAsk, canGiveUp, canDismiss: Bool
  static func from(_ state: CommandState) -> CommandBannerModel? {
    switch state {
    case .ready: nil
    case .sending(let c):
      .init(tone: .info, title: "Sending \(c.action.noun)…", message: "Waiting for the factory.", isBusy: true, canAsk: false, canGiveUp: false, canDismiss: false)
    case .accepted(let c):
      .init(tone: .active, title: "\(c.action.noun.capitalized) accepted", message: "The factory has it and is applying it. Checking for confirmation.", isBusy: true, canAsk: true, canGiveUp: true, canDismiss: false)
    case .answerUnknown(let c):
      .init(tone: .attention, title: "Outcome unknown", message: "Your \(c.action.noun) was sent and the answer was lost. Asking the factory what became of it. ID: \(c.id.uuidString.prefix(8)).", isBusy: true, canAsk: true, canGiveUp: false, canDismiss: false)
    case .unresolved(let c, let why):
      .init(tone: .attention, title: "Outcome unknown", message: "\(why.text) ID: \(c.id.uuidString.prefix(8)).", isBusy: false, canAsk: true, canGiveUp: true, canDismiss: false)
    case .done(let c):
      .init(tone: .success, title: "\(c.action.noun.capitalized) recorded", message: "The factory confirmed your \(c.action.noun).", isBusy: false, canAsk: false, canGiveUp: false, canDismiss: true)
    case .refused(_, let r):
      .init(tone: .danger, title: "Not done", message: r.text, isBusy: false, canAsk: false, canGiveUp: false, canDismiss: true)
    }
  }
}

struct CommandStatusBanner: View {
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let controller: CommandController
  var body: some View {
    if let m = CommandBannerModel.from(controller.state) {
      FactoryBanner(tone: m.tone, title: m.title, message: m.message) {
        if m.isBusy {
          ProgressView().accessibilityLabel(m.title)
        } else if m.canAsk || m.canGiveUp {
          VStack(alignment: dynamicTypeSize.isAccessibilitySize ? .leading : .trailing, spacing: FactorySpacing.sm) {
            if m.canAsk { Button("Ask again") { Task { await controller.ask() } }.buttonStyle(PhoneButtonStyle(.secondary, fullWidth: dynamicTypeSize.isAccessibilitySize)) }
            if m.canGiveUp { Button("Give up") { Task { await controller.giveUp() } }.buttonStyle(PhoneButtonStyle(.secondary, fullWidth: dynamicTypeSize.isAccessibilitySize)) }
          }
        } else if m.canDismiss {
          Button("Dismiss") { controller.dismiss() }.buttonStyle(PhoneButtonStyle(.secondary, fullWidth: false))
        }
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
  let onClose: () -> Void
  @ViewBuilder let content: Content
  var body: some View {
    NavigationStack { PhoneScroll { content }.toolbar { ToolbarItem(placement: .cancellationAction) { Button("Go back", action: onClose) } } }
      .presentationDetents([.large])
  }
}

struct PhoneField: View {
  @Environment(\.factoryTheme) private var theme
  let label, prompt: String
  @Binding var text: String
  var multiline = false
  var body: some View {
    Text(label).factoryFont(.detailStrong).foregroundStyle(theme.heading)
    Group {
      if multiline { TextField(prompt, text: $text, axis: .vertical).lineLimit(3...6) }
      else { TextField(prompt, text: $text).keyboardType(.numberPad).textContentType(.oneTimeCode) }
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
  let fullWidth: Bool
  init(_ kind: Kind, fullWidth: Bool = true) { self.kind = kind; self.fullWidth = fullWidth }
  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
    let fg = !isEnabled ? theme.textMuted : kind == .primary ? theme.onAccent : kind == .danger ? theme.text(.danger) : theme.textStrong
    let bg = !isEnabled ? theme.surfaceAlt : kind == .primary ? theme.accent.opacity(configuration.isPressed ? 0.8 : 1) : configuration.isPressed ? (kind == .danger ? theme.fill(.danger) : theme.surfacePopover) : theme.surfaceAlt
    let border = !isEnabled ? theme.border : kind == .primary ? .clear : kind == .danger ? theme.mark(.danger) : theme.borderControl
    configuration.label.factoryFont(.bodyStrong).multilineTextAlignment(.center).foregroundStyle(fg)
      .padding(.horizontal, FactorySpacing.lg).padding(.vertical, FactorySpacing.md)
      .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: fullWidth ? FactoryMetrics.controlLg : FactoryMetrics.controlMin)
      .background(shape.fill(bg)).overlay(shape.strokeBorder(border, lineWidth: FactoryMetrics.borderWidth)).contentShape(Rectangle())
  }
}

struct ThemeToggleButton: View {
  let appearance: FactoryAppearance
  var body: some View {
    Button { appearance.toggleTheme() } label: { Image(systemName: appearance.themeID == .solarizedDark ? "sun.max" : "moon") }
      .accessibilityLabel(appearance.themeID == .solarizedDark ? "Switch to Paper light theme" : "Switch to Solarized Dark theme")
  }
}
