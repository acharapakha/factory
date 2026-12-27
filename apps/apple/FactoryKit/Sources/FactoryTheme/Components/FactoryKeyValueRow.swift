import SwiftUI

/// Label-value metadata row that sits side by side at standard sizes and stacks cleanly at large Dynamic Type sizes.
/// When a `tone` is supplied, renders a distinct geometric mark and includes the tone's meaning for VoiceOver.
public struct FactoryKeyValueRow: View {
    @Environment(\.factoryTheme) private var theme
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    public let label: String
    public let value: String
    public let detail: String?
    public let tone: FactoryTone?
    public let monospacedValue: Bool
    public let accessibilityValueText: String

    public init(
        _ label: String,
        value: String,
        detail: String? = nil,
        tone: FactoryTone? = nil,
        monospacedValue: Bool = false
    ) {
        self.label = label
        self.value = value
        self.detail = detail
        self.tone = tone
        self.monospacedValue = monospacedValue

        var parts: [String] = []
        if let tone, !value.localizedCaseInsensitiveContains(tone.accessibilityLabel) {
            parts.append(tone.accessibilityLabel)
        }
        parts.append(value)
        if let detail {
            parts.append(detail)
        }
        self.accessibilityValueText = parts.joined(separator: ", ")
    }

    public var body: some View {
        let stacked = dynamicTypeSize > .xLarge
        let layout = stacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: FactorySpacing.xs))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: FactorySpacing.md))

        VStack(alignment: .leading, spacing: FactorySpacing.xs) {
            layout {
                Text(label)
                    .factoryFont(.detail)
                    .foregroundStyle(theme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)

                if !stacked {
                    Spacer(minLength: FactorySpacing.sm)
                }

                HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.xs + 2) {
                    if let tone {
                        FactoryToneMark(tone: tone, size: 9)
                    }
                    Text(value)
                        .factoryFont(monospacedValue ? .code : .detailStrong)
                        .foregroundStyle(tone.map(theme.text) ?? theme.textStrong)
                        .multilineTextAlignment(stacked ? .leading : .trailing)
                        .textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if let detail {
                Text(detail)
                    .factoryFont(.detail)
                    .foregroundStyle(theme.text)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(accessibilityValueText)
        .accessibilityAddTraits(.isStaticText)
    }
}

#Preview("Key-Value Rows — Solarized Dark") {
    ScrollView {
        FactoryCard {
            FactoryKeyValueRow("State", value: "Running", tone: .active)
            FactoryKeyValueRow("Checks", value: "2 failed", tone: .danger)
            FactoryKeyValueRow("Branch", value: "apps/apple-theme", monospacedValue: true)
            FactoryKeyValueRow(
                "Updated",
                value: "14:22",
                detail: "3 minutes ago"
            )
        }
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.solarizedDark.background)
    .factoryTheme(.solarizedDark)
}

#Preview("Key-Value Rows — Paper (AX5)") {
    ScrollView {
        FactoryCard {
            FactoryKeyValueRow("State", value: "Needs you", tone: .attention)
            FactoryKeyValueRow("Branch", value: "apps/apple-theme", monospacedValue: true)
            FactoryKeyValueRow("Checks", value: "All passed", tone: .success)
        }
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.paper.background)
    .factoryTheme(.paper)
    .environment(\.dynamicTypeSize, .accessibility5)
}
