import FactoryModel
import FactoryTheme
import SwiftUI

extension Attention {
  var tone: FactoryTone {
    switch self {
    case .stuck, .failed: .danger
    case .needsYou: .attention
    case .waiting: .info
    case .working: .active
    case .delivered: .success
    case .unknown, .cancelled: .neutral
    }
  }
}

/// Shows each state of a controller. `content` stays the same view when an answer becomes old, so nothing scrolls away.
struct Answered<Value: Sendable, Content: View>: View {
  let controller: ScreenController<Value>
  /// What "Ask again" asks for. Without it that is only this answer.
  var ask: (() async -> Void)?
  @ViewBuilder let content: (Value) -> Content

  var body: some View {
    if let value = controller.state.value {
      VStack(alignment: .leading, spacing: FactorySpacing.lg) {
        if case .stale(_, let readAt, _) = controller.state {
          StaleNotice(readAt: readAt, note: controller.state.staleNote, ask: again)
        }
        content(value)
      }
    } else if case .failed(let problem) = controller.state {
      FactoryEmptyState(title: "No answer", message: problem.text, tone: .danger) {
        Button("Ask again", action: again).buttonStyle(DeskButton())
      }
    } else {
      ProgressView { Text("Asking the factory").factoryFont(.detail) }
        .frame(maxWidth: .infinity)
        .padding(FactorySpacing.xl)
    }
  }
  private func again() { Task { await (ask ?? controller.refresh)() } }
}

/// Says how old the shown answer is, and keeps counting.
struct StaleNotice: View {
  let readAt: Date
  let note: String?
  let ask: () -> Void

  var body: some View {
    TimelineView(.periodic(from: .now, by: 20)) { time in
      FactoryBanner(
        tone: .attention, title: "This is from \(Clock.age(of: readAt, at: time.date))",
        message: note
      ) {
        Button("Ask again", action: ask).buttonStyle(DeskButton())
      }
    }
  }
}

/// A card with a heading that says what it is about.
struct TitledCard<Content: View>: View {
  @Environment(\.factoryTheme) private var theme
  let title: String
  var tone: FactoryTone?
  @ViewBuilder let content: Content

  var body: some View {
    FactoryCard(tone: tone) {
      Text(title).factoryFont(.h4).foregroundStyle(theme.textStrong).accessibilityAddTraits(.isHeader)
      content
    }
  }
}

/// A paragraph. It is always plain text, because much of it comes from outside.
struct Words: View {
  @Environment(\.factoryTheme) private var theme
  let text: String
  var style = FactoryTypeStyle.body
  var tone: FactoryTone?
  init(_ text: String, _ style: FactoryTypeStyle = .body, tone: FactoryTone? = nil) {
    (self.text, self.style, self.tone) = (text, style, tone)
  }
  var body: some View {
    Text(verbatim: text).factoryFont(style).foregroundStyle(tone.map(theme.text) ?? theme.text)
      .textSelection(.enabled).factoryReadableWidth()
  }
}

/// A button whose words grow with the text size, which the system's own on the Mac do not.
struct DeskButton: ButtonStyle {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.isEnabled) private var isEnabled
  @Environment(\.isFocused) private var isFocused
  var tone: FactoryTone?
  var isMain = false

  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous)
    let isMain = isMain && isEnabled
    let tone = isEnabled ? tone : nil
    configuration.label
      .factoryFont(.bodyStrong)
      .foregroundStyle(
        isMain ? theme.onAccent : tone.map(theme.text) ?? (isEnabled ? theme.textStrong : theme.textMuted)
      )
      .padding(.horizontal, FactorySpacing.lg)
      .padding(.vertical, FactorySpacing.sm)
      .frame(minHeight: FactoryMetrics.controlMin)
      .background(isMain ? theme.accent : theme.surface, in: shape)
      .overlay(
        shape.strokeBorder(isMain ? .clear : tone.map(theme.mark) ?? (isEnabled ? theme.borderControl : theme.border))
      )
      .contentShape(shape)
      .opacity(configuration.isPressed ? 0.75 : 1)
      .factoryFocusRing(isFocused)
  }
}

/// A page that scrolls, with its words at a readable width.
struct Document<Content: View>: View {
  @ViewBuilder let content: Content
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: FactorySpacing.lg) { content }
        .padding(.vertical, FactorySpacing.xl)
        .asColumn()
    }
  }
}
extension View {
  /// The place of all that stands above and in a `Document`.
  func asColumn() -> some View {
    frame(maxWidth: 900, alignment: .leading)
      .padding(.horizontal, FactorySpacing.xl)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}
