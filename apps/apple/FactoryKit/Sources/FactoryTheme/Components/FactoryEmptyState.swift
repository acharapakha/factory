import SwiftUI

/// Calm empty state with a geometric shape emblem, heading, optional message, and optional action.
public struct FactoryEmptyState<Action: View>: View {
    @Environment(\.factoryTheme) private var theme

    public let title: String
    public let message: String?
    public let tone: FactoryTone
    private let action: Action

    public init(
        title: String,
        message: String? = nil,
        tone: FactoryTone = .neutral,
        @ViewBuilder action: () -> Action
    ) {
        self.title = title
        self.message = message
        self.tone = tone
        self.action = action()
    }

    public var body: some View {
        let shape = RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
        let markLabel: String? = (tone == .neutral || title.localizedCaseInsensitiveContains(tone.accessibilityLabel))
            ? nil
            : tone.accessibilityLabel
        VStack(alignment: .leading, spacing: FactorySpacing.md) {
            FactoryToneMark(tone: tone, size: 16, accessibilityLabel: markLabel)
                .padding(FactorySpacing.sm)
                .frame(minWidth: FactoryMetrics.controlMin, minHeight: FactoryMetrics.controlMin)
                .background(
                    RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous)
                        .fill(theme.fill(tone))
                )
                .overlay(
                    RoundedRectangle(cornerRadius: FactoryRadius.element, style: .continuous)
                        .strokeBorder(
                            tone == .neutral ? theme.borderEmphasized : theme.mark(tone),
                            lineWidth: FactoryMetrics.borderWidth
                        )
                )

            VStack(alignment: .leading, spacing: FactorySpacing.xs) {
                Text(title)
                    .factoryFont(.h3)
                    .foregroundStyle(theme.textStrong)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)

                if let message {
                    Text(message)
                        .factoryFont(.body)
                        .foregroundStyle(theme.text)
                        .factoryReadableWidth()
                }
            }

            if Action.self != EmptyView.self {
                action
            }
        }
        .padding(FactorySpacing.xl)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.surface)
        .clipShape(shape)
        .overlay(shape.strokeBorder(theme.border, lineWidth: FactoryMetrics.borderWidth))
    }
}

public extension FactoryEmptyState where Action == EmptyView {
    init(title: String, message: String? = nil, tone: FactoryTone = .neutral) {
        self.init(title: title, message: message, tone: tone) {
            EmptyView()
        }
    }
}

#Preview("Empty State — Solarized Dark") {
    ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.lg) {
            FactoryEmptyState(
                title: "Nothing needs you",
                message: "All active runs are moving forward without open approvals or questions.",
                tone: .success
            )
            FactoryEmptyState(
                title: "No matching items",
                message: "Clear the search filter to show every work item in this project.",
                tone: .neutral
            ) {
                Button("Clear filter") {}
                    .buttonStyle(.borderedProminent)
            }
        }
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.solarizedDark.background)
    .factoryTheme(.solarizedDark)
}

#Preview("Empty State — Paper (AX5)") {
    ScrollView {
        FactoryEmptyState(
            title: "No active runs",
            message: "Start a ready ticket from the queue when you are ready to run it.",
            tone: .info
        ) {
            Button("Open queue") {}
                .buttonStyle(.borderedProminent)
        }
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.paper.background)
    .factoryTheme(.paper)
    .environment(\.dynamicTypeSize, .accessibility5)
}
