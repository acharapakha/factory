import SwiftUI

/// Compact tonal label for a state (running, needs you, failed, done, waiting, neutral).
public struct FactoryStateChip: View {
    @Environment(\.factoryTheme) private var theme

    public let title: String
    public let tone: FactoryTone
    public let showsIndicator: Bool

    public init(
        _ title: String,
        tone: FactoryTone = .neutral,
        showsIndicator: Bool = true
    ) {
        self.title = title
        self.tone = tone
        self.showsIndicator = showsIndicator
    }

    public var body: some View {
        let shape = RoundedRectangle(cornerRadius: FactoryRadius.inner, style: .continuous)
        HStack(spacing: FactorySpacing.xs + 2) {
            if showsIndicator {
                FactoryToneMark(tone: tone, size: 9)
            }
            Text(title)
                .factoryFont(.captionStrong)
                .foregroundStyle(theme.text(tone))
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, FactorySpacing.sm)
        .padding(.vertical, FactorySpacing.xs)
        .background(shape.fill(theme.fill(tone)))
        .overlay {
            if tone == .neutral {
                shape.strokeBorder(theme.borderEmphasized, lineWidth: FactoryMetrics.borderWidth)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

#Preview("State Chips — Solarized Dark") {
    VStack(alignment: .leading, spacing: FactorySpacing.md) {
        FactoryStateChip("Running", tone: .active)
        FactoryStateChip("Needs you", tone: .attention)
        FactoryStateChip("Failed", tone: .danger)
        FactoryStateChip("Done", tone: .success)
        FactoryStateChip("Waiting", tone: .info)
        FactoryStateChip("Stopped", tone: .neutral)
    }
    .padding(FactorySpacing.card)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(FactoryTheme.solarizedDark.background)
    .factoryTheme(.solarizedDark)
}

#Preview("State Chips — Paper (AX5)") {
    ScrollView {
        VStack(alignment: .leading, spacing: FactorySpacing.md) {
            FactoryStateChip("Running", tone: .active)
            FactoryStateChip("Needs you", tone: .attention)
            FactoryStateChip("Failed", tone: .danger)
            FactoryStateChip("Done", tone: .success)
            FactoryStateChip("Waiting", tone: .info)
            FactoryStateChip("Stopped", tone: .neutral)
        }
        .padding(FactorySpacing.card)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    .background(FactoryTheme.paper.background)
    .factoryTheme(.paper)
    .environment(\.dynamicTypeSize, .accessibility5)
}
