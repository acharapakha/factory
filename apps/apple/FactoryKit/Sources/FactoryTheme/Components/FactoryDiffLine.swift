import SwiftUI

/// Single monospaced diff line with high-contrast tonal tinting, optional line numbers,
/// explicit left-to-right code direction, and Dynamic Type support up to `.accessibility5`.
/// For whole changes with file headers and hunks, classify lines first with `FactoryDiff.read(_:)`
/// and construct each view with `init(kind:content:oldLineNumber:newLineNumber:)`.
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
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    public let kind: Kind
    public let content: String
    public let oldLineNumber: Int?
    public let newLineNumber: Int?
    public let accessibilityLabelText: String

    private let oldNumberText: String
    private let newNumberText: String
    private let stackedNumberText: String
    private let showsNumbers: Bool
    private let displayText: String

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

        switch (oldLineNumber, newLineNumber) {
        case let (old?, new?) where old == new:
            self.stackedNumberText = "L\(new)"
            self.accessibilityLabelText = "Line \(new), \(kind.spokenPrefix): \(content)"
        case let (old?, new?):
            self.stackedNumberText = "\(old) → \(new)"
            self.accessibilityLabelText = "Old line \(old), new line \(new), \(kind.spokenPrefix): \(content)"
        case let (old?, nil):
            self.stackedNumberText = "−\(old)"
            self.accessibilityLabelText = "Old line \(old), \(kind.spokenPrefix): \(content)"
        case let (nil, new?):
            self.stackedNumberText = "+\(new)"
            self.accessibilityLabelText = "New line \(new), \(kind.spokenPrefix): \(content)"
        case (nil, nil):
            self.stackedNumberText = ""
            self.accessibilityLabelText = "\(kind.spokenPrefix): \(content)"
        }
    }

    /// Convenience initializer for an already-isolated hunk line (`+`, `-`, ` `, `@@`, `!`, `BINARY FILE: `).
    /// Prefer `FactoryDiff.read(_:)` + `init(kind:content:oldLineNumber:newLineNumber:)` for full diffs.
    public init(
        rawLine: String,
        oldLineNumber: Int? = nil,
        newLineNumber: Int? = nil
    ) {
        let classified = Self.classifyHunkLine(rawLine)
        self.init(
            kind: classified.kind,
            content: classified.content,
            oldLineNumber: oldLineNumber,
            newLineNumber: newLineNumber
        )
    }

    private nonisolated static func classifyHunkLine(_ rawLine: String) -> (kind: Kind, content: String) {
        if rawLine.hasPrefix("BINARY FILE: ") {
            return (.notice, rawLine)
        }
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
        let colors = theme.diffLineColors(for: kind)
        let stackNumbersAbove = showsNumbers && dynamicTypeSize.isAccessibilitySize

        VStack(alignment: .leading, spacing: FactorySpacing.xs) {
            if stackNumbersAbove {
                Text(stackedNumberText)
                    .monospacedDigit()
                    .foregroundStyle(colors.gutter)
                    .fixedSize(horizontal: true, vertical: false)
                    .accessibilityHidden(true)
            }

            HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
                if showsNumbers && !stackNumbersAbove {
                    HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.xs) {
                        Text(oldNumberText)
                            .frame(minWidth: 28, alignment: .trailing)
                        Text(newNumberText)
                            .frame(minWidth: 28, alignment: .trailing)
                    }
                    .monospacedDigit()
                    .foregroundStyle(colors.gutter)
                    .fixedSize(horizontal: true, vertical: false)
                    .accessibilityHidden(true)
                }

                if kind != .hunk {
                    Text(kind.signText)
                        .fontWeight(.bold)
                        .foregroundStyle(colors.sign)
                        .fixedSize(horizontal: true, vertical: false)
                        .accessibilityHidden(true)
                }

                Text(displayText)
                    .foregroundStyle(colors.content)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .factoryFont(.codeSmall)
        .environment(\.layoutDirection, .leftToRight)
        .padding(.horizontal, FactorySpacing.md)
        .padding(.vertical, FactorySpacing.xs)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colors.background)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityLabelText)
        .accessibilityAddTraits(.isStaticText)
    }
}

#Preview("Diff Lines — Solarized Dark") {
    let parsed = FactoryDiff.read([
        "diff --git a/Theme.swift b/Theme.swift",
        "--- a/Theme.swift",
        "+++ b/Theme.swift",
        "@@ -12,4 +12,5 @@ func applyTheme()",
        " let theme = FactoryTheme.default",
        "-return theme.surface",
        "+return theme.background",
        "+// Default stays Solarized Dark.",
        "BINARY FILE: assets/icon.png",
    ])
    ScrollView {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(parsed.rows.enumerated()), id: \.offset) { index, row in
                FactoryDiffLine(
                    kind: row.kind,
                    content: row.content,
                    oldLineNumber: row.kind == .removed || (row.kind == .context && index > 3) ? index + 8 : nil,
                    newLineNumber: row.kind == .added || (row.kind == .context && index > 3) ? index + 8 : nil
                )
            }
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
    let parsed = FactoryDiff.read([
        "@@ -4,3 +4,3 @@ struct Card",
        " let radius = FactoryRadius.container",
        "-let padding: CGFloat = 12",
        "+let padding = FactorySpacing.card",
        "!Truncated after 5,000 lines",
    ])
    ScrollView {
        VStack(alignment: .leading, spacing: 0) {
            FactoryDiffLine(kind: parsed.rows[0].kind, content: parsed.rows[0].content)
            FactoryDiffLine(kind: parsed.rows[1].kind, content: parsed.rows[1].content, oldLineNumber: 1204, newLineNumber: 1204)
            FactoryDiffLine(kind: parsed.rows[2].kind, content: parsed.rows[2].content, oldLineNumber: 1205)
            FactoryDiffLine(kind: parsed.rows[3].kind, content: parsed.rows[3].content, newLineNumber: 1205)
            FactoryDiffLine(kind: parsed.rows[4].kind, content: parsed.rows[4].content)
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
