import SwiftUI

/// Bordered surface card with generous padding and an optional tonal stripe, geometric mark,
/// and accessible tone description so state is never conveyed by color alone.
public struct FactoryCard<Content: View>: View {
    @Environment(\.factoryTheme) private var theme

    public let tone: FactoryTone?
    public let toneLabel: String?
    public let padding: CGFloat
    public let focused: Bool
    private let content: Content

    public init(
        tone: FactoryTone? = nil,
        toneLabel: String? = nil,
        padding: CGFloat = FactorySpacing.card,
        focused: Bool = false,
        @ViewBuilder content: () -> Content
    ) {
        self.tone = tone
        self.toneLabel = toneLabel
        self.padding = padding
        self.focused = focused
        self.content = content()
    }

    /// What VoiceOver says for the mark of a toned card. `nil` for a plain card, and for an empty `toneLabel`: that is for a
    /// card whose own words say the state already.
    public var resolvedToneAccessibilityLabel: String? {
        guard let tone else { return nil }
        let label = toneLabel ?? tone.accessibilityLabel
        return label.isEmpty ? nil : label
    }

    public var body: some View {
        let shape = RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
        HStack(alignment: .top, spacing: FactorySpacing.sm) {
            if let tone {
                FactoryToneMark(
                    tone: tone,
                    size: 12,
                    accessibilityLabel: resolvedToneAccessibilityLabel
                )
                .padding(.top, FactorySpacing.xs)
            }
            VStack(alignment: .leading, spacing: FactorySpacing.md) {
                content
            }
            .frame(maxWidth: .infinity, alignment: .leading)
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
        .accessibilityElement(children: .contain)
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
                Text("A leading tonal stripe and geometric mark identify state without relying on color alone.")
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
