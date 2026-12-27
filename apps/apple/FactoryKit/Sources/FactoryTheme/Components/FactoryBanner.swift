import SwiftUI

/// Tonal notice strip for stale data, connection warnings, errors, or confirmations.
/// Keeps text and action side by side at standard sizes and stacks cleanly at accessibility sizes.
public struct FactoryBanner<Action: View>: View {
    @Environment(\.factoryTheme) private var theme
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    public let tone: FactoryTone
    public let title: String
    public let message: String?
    private let action: Action

    public init(
        tone: FactoryTone,
        title: String,
        message: String? = nil,
        @ViewBuilder action: () -> Action
    ) {
        self.tone = tone
        self.title = title
        self.message = message
        self.action = action()
    }

    public var body: some View {
        let shape = RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
        let isLarge = dynamicTypeSize.isAccessibilitySize
        let layout = isLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: FactorySpacing.md))
            : AnyLayout(HStackLayout(alignment: .center, spacing: FactorySpacing.md))
        let markLabel = title.localizedCaseInsensitiveContains(tone.accessibilityLabel)
            ? nil
            : tone.accessibilityLabel

        layout {
            HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
                FactoryToneMark(tone: tone, size: 11, accessibilityLabel: markLabel)
                VStack(alignment: .leading, spacing: FactorySpacing.xs) {
                    Text(title)
                        .factoryFont(.bodyStrong)
                        .foregroundStyle(theme.textStrong)
                        .fixedSize(horizontal: false, vertical: true)
                    if let message {
                        Text(message)
                            .factoryFont(.detail)
                            .foregroundStyle(theme.text)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if Action.self != EmptyView.self {
                action
            }
        }
        .padding(FactorySpacing.lg)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.fill(tone))
        .background(theme.surface)
        .overlay(alignment: .leading) {
            Rectangle()
                .fill(theme.mark(tone))
                .frame(width: FactorySpacing.xs)
                .accessibilityHidden(true)
        }
        .clipShape(shape)
        .overlay(shape.strokeBorder(theme.mark(tone), lineWidth: FactoryMetrics.borderWidth))
        .accessibilityElement(children: .contain)
    }
}

public extension FactoryBanner where Action == EmptyView {
    init(tone: FactoryTone, title: String, message: String? = nil) {
        self.init(tone: tone, title: title, message: message) {
            EmptyView()
        }
    }
}

#Preview("Banners — Solarized Dark") {
    ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.md) {
            FactoryBanner(
                tone: .attention,
                title: "Last update 4 minutes ago",
                message: "This may have changed since the last refresh."
            ) {
                Button("Check now") {}
                    .buttonStyle(.borderedProminent)
            }
            FactoryBanner(
                tone: .danger,
                title: "Could not reach the factory",
                message: "Read-only mode until the connection returns."
            )
            FactoryBanner(
                tone: .success,
                title: "Approval recorded",
                message: "The run resumed with the confirmed digest."
            )
            FactoryBanner(
                tone: .info,
                title: "Waiting for a free runner"
            )
        }
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.solarizedDark.background)
    .factoryTheme(.solarizedDark)
}

#Preview("Banners — Paper (AX5)") {
    ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.md) {
            FactoryBanner(
                tone: .attention,
                title: "Offline",
                message: "Read and draft only while disconnected."
            ) {
                Button("Retry") {}
                    .buttonStyle(.borderedProminent)
            }
        }
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.paper.background)
    .factoryTheme(.paper)
    .environment(\.dynamicTypeSize, .accessibility5)
}
