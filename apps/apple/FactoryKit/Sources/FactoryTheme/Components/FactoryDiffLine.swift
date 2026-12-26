import SwiftUI

/// Single monospaced diff line with high-contrast tonal tinting, optional line numbers,
/// explicit left-to-right code direction, and Dynamic Type support up to `.accessibility5`.
public struct FactoryDiffLine: View {
    public enum Kind: String, CaseIterable, Identifiable, Sendable, Codable {
        case context
        case added
        case removed
        case hunk
        case notice

        public var id: String { rawValue }

        public var signText: String {
            switch self {
            case .context: " "
            case .added: "+"
            case .removed: "−"
            case .hunk: "@"
            case .notice: "!"
            }
        }

        public var spokenPrefix: String {
            switch self {
            case .context: "Unchanged"
            case .added: "Added"
            case .removed: "Removed"
            case .hunk: "Section"
            case .notice: "Notice"
            }
        }
    }

    @Environment(\.factoryTheme) private var theme

    public let kind: Kind
    public let content: String
    public let oldLineNumber: Int?
    public let newLineNumber: Int?

    private let oldNumberText: String
    private let newNumberText: String
    private let showsNumbers: Bool
    private let displayText: String
    private let accessibilityText: String

    public init(
        kind: Kind,
        content: String,
        oldLineNumber: Int? = nil,
        newLineNumber: Int? = nil
    ) {
        self.kind = kind
        self.content = content
        self.oldLineNumber = oldLineNumber
        self.newLineNumber = newLineNumber
        self.oldNumberText = oldLineNumber.map(String.init) ?? ""
        self.newNumberText = newLineNumber.map(String.init) ?? ""
        self.showsNumbers = oldLineNumber != nil || newLineNumber != nil
        self.displayText = content.isEmpty ? " " : content
        self.accessibilityText = "\(kind.spokenPrefix): \(content)"
    }

    public init(
        rawLine: String,
        oldLineNumber: Int? = nil,
        newLineNumber: Int? = nil
    ) {
        let parsed = Self.parse(rawLine: rawLine)
        self.init(
            kind: parsed.kind,
            content: parsed.content,
            oldLineNumber: oldLineNumber,
            newLineNumber: newLineNumber
        )
    }

    /// Parses a single unified-diff line prefix into its kind and body text.
    public nonisolated static func parse(rawLine: String) -> (kind: Kind, content: String) {
        guard let first = rawLine.first else {
            return (.context, "")
        }
        switch first {
        case "+":
            return (.added, String(rawLine.dropFirst()))
        case "-":
            return (.removed, String(rawLine.dropFirst()))
        case "@":
            return (.hunk, rawLine)
        case "!":
            return (.notice, String(rawLine.dropFirst()))
        case " ":
            return (.context, String(rawLine.dropFirst()))
        default:
            return (.context, rawLine)
        }
    }

    public var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
            if showsNumbers {
                HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.xs) {
                    Text(oldNumberText)
                        .frame(minWidth: 28, alignment: .trailing)
                    Text(newNumberText)
                        .frame(minWidth: 28, alignment: .trailing)
                }
                .monospacedDigit()
                .foregroundStyle(gutterColor)
                .accessibilityHidden(true)
            }

            if kind != .hunk {
                Text(kind.signText)
                    .fontWeight(.bold)
                    .foregroundStyle(signColor)
                    .accessibilityHidden(true)
            }

            Text(displayText)
                .foregroundStyle(contentColor)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .factoryFont(.codeSmall)
        .environment(\.layoutDirection, .leftToRight)
        .padding(.horizontal, FactorySpacing.md)
        .padding(.vertical, FactorySpacing.xs)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(backgroundColor)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
        .accessibilityAddTraits(.isStaticText)
    }

    private var backgroundColor: Color {
        switch kind {
        case .context: .clear
        case .added: theme.fill(.success)
        case .removed: theme.fill(.danger)
        case .hunk: theme.surfaceAlt
        case .notice: theme.fill(.attention)
        }
    }

    private var signColor: Color {
        switch kind {
        case .context: theme.textSecondary
        case .added: theme.text(.success)
        case .removed: theme.text(.danger)
        case .hunk: theme.text(.info)
        case .notice: theme.text(.attention)
        }
    }

    private var gutterColor: Color {
        switch kind {
        case .context, .hunk: theme.textSecondary
        case .added, .removed, .notice: theme.text
        }
    }

    private var contentColor: Color {
        switch kind {
        case .context: theme.text
        case .added, .removed, .notice: theme.textStrong
        case .hunk: theme.text(.info)
        }
    }
}

#Preview("Diff Lines — Solarized Dark") {
    ScrollView {
        VStack(alignment: .leading, spacing: 0) {
            FactoryDiffLine(rawLine: "@@ -12,4 +12,5 @@ func applyTheme()")
            FactoryDiffLine(rawLine: " let theme = FactoryTheme.default", oldLineNumber: 12, newLineNumber: 12)
            FactoryDiffLine(rawLine: "-return theme.surface", oldLineNumber: 13)
            FactoryDiffLine(rawLine: "+return theme.background", newLineNumber: 13)
            FactoryDiffLine(rawLine: "+// Default stays Solarized Dark.", newLineNumber: 14)
            FactoryDiffLine(rawLine: "!BINARY FILE: assets/icon.png")
        }
        .background(FactoryTheme.solarizedDark.surface)
        .clipShape(RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
                .strokeBorder(FactoryTheme.solarizedDark.border, lineWidth: FactoryMetrics.borderWidth)
        )
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.solarizedDark.background)
    .factoryTheme(.solarizedDark)
}

#Preview("Diff Lines — Paper (AX5)") {
    ScrollView {
        VStack(alignment: .leading, spacing: 0) {
            FactoryDiffLine(rawLine: "@@ -4,3 +4,3 @@ struct Card")
            FactoryDiffLine(rawLine: " let radius = FactoryRadius.container", oldLineNumber: 4, newLineNumber: 4)
            FactoryDiffLine(rawLine: "-let padding: CGFloat = 12", oldLineNumber: 5)
            FactoryDiffLine(rawLine: "+let padding = FactorySpacing.card", newLineNumber: 5)
            FactoryDiffLine(rawLine: "!Truncated after 5,000 lines")
        }
        .background(FactoryTheme.paper.surface)
        .clipShape(RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: FactoryRadius.container, style: .continuous)
                .strokeBorder(FactoryTheme.paper.border, lineWidth: FactoryMetrics.borderWidth)
        )
        .padding(FactorySpacing.card)
    }
    .background(FactoryTheme.paper.background)
    .factoryTheme(.paper)
    .environment(\.dynamicTypeSize, .accessibility5)
}
