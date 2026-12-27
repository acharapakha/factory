import FactoryEntry
import FactoryModel
import FactoryTheme
import SwiftUI

typealias PhoneRoute = FactoryDesk.Subject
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
  let tone: FactoryTone, title: String, message: String
  var isBusy = false, canAsk = false, canStopAsking = false, canAcknowledge = false

  static func from(_ state: CommandState, problem: SourceProblem? = nil, isStuck: Bool = false) -> CommandBannerModel? {
    if state == .ready, let problem {
      return .init(tone: .attention, title: "Saved requests could not be read",
        message: "\(problem.text) Nothing can be sent until this is read.", canAsk: true)
    }
    let stuck = isStuck ? " \(CommandController.stuckText)" : ""
    return switch state {
    case .ready: nil
    case .sending(let c):
      .init(tone: .info, title: "Sending…", message: "\(c.action.text). Waiting for the factory.", isBusy: true)
    case .accepted(let c, let why?):
      .init(tone: .attention, title: "Accepted by the factory", message: "\(c.action.text). \(why.textAfterAcceptance)", canAsk: true, canStopAsking: state.canGiveUp)
    case .accepted(let c, nil):
      .init(tone: .active, title: "Accepted by the factory", message: "\(c.action.text). \(CommandAnswer.accepted.text)", isBusy: true, canStopAsking: state.canGiveUp)
    case .answerUnknown(let c):
      .init(tone: .attention, title: "No answer yet", message: "\(c.action.text). The connection dropped before an answer came. Asking what became of it.", isBusy: true, canStopAsking: state.canGiveUp)
    case .unresolved(let c, let why):
      .init(tone: .attention, title: "Outcome unknown", message: "\(c.action.text). \(why.text)", canAsk: true, canStopAsking: state.canGiveUp)
    case .done(let c):
      .init(tone: .success, title: "Done", message: "\(c.action.text). \(CommandAnswer.done.text)\(stuck)", canAcknowledge: true)
    case .refused(let c, let r):
      .init(tone: .danger, title: "Not done", message: "\(r.text) (\(c.action.text).)\(stuck)", canAcknowledge: true)
    }
  }
}

/// What became of a command, at the bottom of its page: there it is in sight wherever the page is scrolled to. It stays
/// until OK.
struct CommandDock: View {
  let controller: CommandController
  /// For an approval that can still be taken back. Whoever does that has read how it ended.
  var takeBack: (() -> Void)?
  @Environment(FactoryDesk.self) private var desk

  var body: some View {
    let model = CommandBannerModel.from(controller.state, problem: controller.problem, isStuck: controller.isStuck)
    VStack(spacing: 0) {
      if let m = model {
        PhoneDock(title: m.title, note: m.message, tone: m.tone, isBusy: m.isBusy) {
          if m.canAsk { Button("Ask again") { Task { await controller.ask() } }.buttonStyle(PhoneButtonStyle(.secondary)) }
          if m.canStopAsking, let subject = controller.state.command?.action.subject {
            Button("Stop asking…") { desk.confirm(.giveUp, about: subject) }.buttonStyle(PhoneButtonStyle(.secondary))
          }
          if m.canAcknowledge { Button("OK") { Task { await controller.dismiss() } }.buttonStyle(PhoneButtonStyle(.secondary)) }
          if m.canAcknowledge, let takeBack {
            Button("Take back…") { Task { if await controller.dismiss() { takeBack() } } }.buttonStyle(PhoneButtonStyle(.danger))
          }
        }
      }
    }
    .onChange(of: model) { _, m in
      if let m { AccessibilityNotification.Announcement("\(m.title). \(m.message)").post() }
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
    }.scrollDismissesKeyboard(.interactively).background(theme.background.ignoresSafeArea())
  }
}

struct PhoneSheet<Content: View, Bar: View>: View {
  let title: String
  let onClose: () -> Void
  @ViewBuilder let content: Content
  /// Stands above the keyboard.
  @ViewBuilder let bar: (ScrollViewProxy) -> Bar
  var body: some View {
    NavigationStack {
      ScrollViewReader { proxy in
        PhoneScroll { content }
          .safeAreaInset(edge: .bottom, spacing: 0) { bar(proxy) }
          // The system brings the cursor above the keyboard, but not above the bar.
          .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
            withAnimation { proxy.scrollTo(PhoneField.place, anchor: .bottom) }
          }
      }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Go back", action: onClose) } }
    }.presentationDetents([.large])
  }
}

struct PhoneField: View {
  static let place = "field"
  @Environment(\.factoryTheme) private var theme
  let label, prompt: String
  @Binding var text: String
  var isSecure = false
  /// Called when the whole box is in sight.
  var onSight: () -> Void = {}
  @FocusState private var isWriting: Bool
  var body: some View {
    // The system's own placeholder is too pale to read.
    let prompt = Text(prompt).foregroundStyle(theme.textSecondary)
    Text(label).factoryFont(.detailStrong).foregroundStyle(theme.heading)
    Group {
      if isSecure {
        SecureField(label, text: $text, prompt: prompt)
          .keyboardType(.numberPad).textContentType(.oneTimeCode)
          .autocorrectionDisabled().textInputAutocapitalization(.never)
      } else {
        TextField(label, text: $text, prompt: prompt, axis: .vertical).lineLimit(3...6)
      }
    }.accessibilityLabel(label).focused($isWriting)
      .factoryFont(.body).foregroundStyle(theme.textStrong).padding(FactorySpacing.md)
      .frame(minHeight: FactoryMetrics.controlMin)
      // The whole box can be touched. Not by a larger shape of the field itself: with that the system takes it for in
      // reach when the bar at the bottom covers it, and doesn't scroll to it.
      .background(RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous).fill(theme.surfaceAlt).onTapGesture { isWriting = true })
      .overlay(RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous).strokeBorder(theme.borderControl, lineWidth: FactoryMetrics.borderWidth))
      .id(Self.place)
      .onGeometryChange(for: Bool.self) { box in
        box.bounds(of: .scrollView).map { $0.minY <= 1 && $0.maxY >= box.size.height - 1 } ?? true
      } action: { if $0 { onSight() } }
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

/// Stands at the bottom of a page. Words that need more room than it may take scroll, and the buttons stay.
struct PhoneDock<Actions: View>: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @Environment(\.verticalSizeClass) private var height
  var title: String?
  let note: String?
  let tone: FactoryTone
  var isBusy = false
  @ViewBuilder let actions: Actions
  @State private var wordsHeight: CGFloat = 0

  var body: some View {
    let isLow = height == .compact
    let page = isLow ? AnyLayout(HStackLayout(spacing: FactorySpacing.lg)) : AnyLayout(VStackLayout(alignment: .leading, spacing: FactorySpacing.sm))
    let row = dynamicTypeSize.isAccessibilitySize && !isLow ? AnyLayout(VStackLayout(spacing: FactorySpacing.sm)) : AnyLayout(HStackLayout(spacing: FactorySpacing.sm))
    page {
      if title != nil || note != nil {
        ScrollView { words.onGeometryChange(for: CGFloat.self) { $0.size.height } action: { wordsHeight = $0 } }
          .scrollBounceBehavior(.basedOnSize)
          .frame(height: min(wordsHeight, isLow ? 96 : dynamicTypeSize.isAccessibilitySize ? 180 : 240))
      }
      row { actions }
    }.padding(.horizontal, FactorySpacing.lg).padding(.top, FactorySpacing.md).padding(.bottom, FactorySpacing.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background {
        theme.surface.overlay(alignment: .top) {
          Rectangle().fill(title == nil ? theme.borderEmphasized : theme.mark(tone)).frame(height: title == nil ? FactoryMetrics.borderWidth : 2)
        }.ignoresSafeArea(edges: [.bottom, .horizontal])
      }
  }

  private var words: some View {
    HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
      if isBusy { ProgressView().controlSize(.small) } else { FactoryToneMark(tone: tone, size: 11) }
      VStack(alignment: .leading, spacing: FactorySpacing.xs) {
        if let title { Text(title).factoryFont(.bodyStrong).foregroundStyle(theme.textStrong) }
        if let note {
          Text(verbatim: note).factoryFont(title == nil ? .detailStrong : .detail)
            .foregroundStyle(title != nil || tone == .neutral ? theme.text : theme.text(tone))
        }
      }.fixedSize(horizontal: false, vertical: true)
    }.frame(maxWidth: .infinity, alignment: .leading)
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

struct OutstandingMenu: ToolbarContent {
  let desk: FactoryDesk

  var current: PhoneRoute?

  var subjects: [PhoneRoute] {
    desk.outstanding.filter { $0 != current }.sorted { desk.name(of: $0) < desk.name(of: $1) }
  }

  var body: some ToolbarContent {
    if !subjects.isEmpty {
      ToolbarItem(placement: .topBarTrailing) {
        Menu {
          ForEach(subjects, id: \.self) { subject in
            NavigationLink(value: subject) {
              let action = desk.command(subject)?.state.command?.action.text ?? "Check approval"
              Text(verbatim: "\(action) — \(desk.name(of: subject))")
            }
          }
        } label: {
          Label("Sent", systemImage: "paperplane").labelStyle(.titleAndIcon)
        }.accessibilityLabel("Sent requests and results")
      }
    }
  }
}

struct PhoneToolbarControls: ToolbarContent {
  @Environment(FactoryDesk.self) private var desk
  let appearance: FactoryAppearance
  var body: some ToolbarContent {
    OutstandingMenu(desk: desk)
    ToolbarItemGroup(placement: .topBarTrailing) {
      Button { appearance.toggleTheme() } label: { Image(systemName: appearance.themeID == .solarizedDark ? "sun.max" : "moon") }
        .accessibilityLabel(appearance.themeID == .solarizedDark ? "Switch to Paper light theme" : "Switch to Solarized Dark theme")
      SignOutButton()
    }
  }
}
