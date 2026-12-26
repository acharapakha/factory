import SwiftUI

/// Bordered surface card with generous padding and an optional leading tonal stripe.
public struct FactoryCard<Content: View>: View {
    @Environment(\.factoryTheme) private var theme

    public let tone: FactoryTone?
    public let padding: CGFloat
    public let focused: Bool
    private let content: Content

    public init(
        tone: FactoryTone? = nil,
        padding: CGFloat = FactorySpacing.card,
        focused: Bool = false,
        @ViewBuilder content: () -> Content
    ) {
        self.tone = tone
        self.padding = padding
        self.focused = focused
        self.content = content()
    }

    public var body: some View {
        let shape = RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
        VStack(alignment: .leading, spacing: FactorySpacing.md) {
            content
        }
        .padding(padding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.surface)
        .overlay(alignment: .leading) {
            if let tone {
                Rectangle()
                    .fill(theme.mark(tone))
                    .frame(width: FactorySpacing.xs)
                    .accessibilityHidden(true)
            }
        }
        .clipShape(shape)
        .overlay(
            shape.strokeBorder(
                focused ? theme.focus : theme.border,
                lineWidth: focused ? FactoryMetrics.focusWidth : FactoryMetrics.borderWidth
            )
        )
    }
}

#Preview("Cards — Solarized Dark") {
    ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.lg) {
            FactoryCard {
                Text("Standard card")
                    .factoryFont(.h4)
                    .foregroundStyle(FactoryTheme.solarizedDark.textStrong)
                Text("Generous padding, continuous corners, and crisp contrast on the surface color.")
                    .factoryFont(.body)
            }
            FactoryCard(tone: .attention, focused: true) {
                FactoryStateChip("Needs you", tone: .attention)
                Text("Approval waiting for review")
                    .factoryFont(.h4)
                    .foregroundStyle(FactoryTheme.solarizedDark.textStrong)
                Text("A leading tonal stripe marks attention without lowering contrast inside the card.")
                    .factoryFont(.detail)
            }
        }
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.solarizedDark.background)
    .factoryTheme(.solarizedDark)
}

#Preview("Cards — Paper (AX5)") {
    ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.lg) {
            FactoryCard(tone: .danger) {
                FactoryStateChip("Failed", tone: .danger)
                Text("Build check failed")
                    .factoryFont(.h4)
                    .foregroundStyle(FactoryTheme.paper.textStrong)
                Text("Tests failed on the verification step.")
                    .factoryFont(.body)
            }
        }
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.paper.background)
    .factoryTheme(.paper)
    .environment(\.dynamicTypeSize, .accessibility5)
}
