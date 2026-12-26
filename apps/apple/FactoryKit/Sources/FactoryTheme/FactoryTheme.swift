import SwiftUI

public enum FactoryThemeID: String, CaseIterable, Identifiable, Sendable, Codable {
    case solarizedDark = "solarized-dark"
    case paper = "paper"

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .solarizedDark: GeneratedTokens.solarizedDark.label
        case .paper: GeneratedTokens.paper.label
        }
    }

    public var colorScheme: ColorScheme {
        switch self {
        case .solarizedDark: GeneratedTokens.solarizedDark.colorScheme
        case .paper: GeneratedTokens.paper.colorScheme
        }
    }

    public static func parse(_ raw: String) -> FactoryThemeID? {
        let normalized = raw.lowercased()
            .replacingOccurrences(of: "-", with: "")
            .replacingOccurrences(of: "_", with: "")
            .replacingOccurrences(of: " ", with: "")
        switch normalized {
        case "solarizeddark", "solarized", "dark":
            return .solarizedDark
        case "paper", "light":
            return .paper
        default:
            return nil
        }
    }
}

/// Semantic meaning of a colored surface, text, or mark.
public enum FactoryTone: String, CaseIterable, Identifiable, Sendable, Codable {
    case neutral
    case active
    case attention
    case danger
    case success
    case info

    public var id: String { rawValue }

    /// Spoken meaning of this tone so VoiceOver never relies on color alone.
    public var accessibilityLabel: String {
        switch self {
        case .neutral: "Neutral"
        case .active: "Active"
        case .attention: "Needs attention"
        case .danger: "Alert"
        case .success: "Success"
        case .info: "Information"
        }
    }
}

public struct FactoryToneColors: Sendable, Equatable {
    public let textToken: HexColor
    public let markToken: HexColor
    public let fillToken: HexColor
    public let solidToken: HexColor
    public let onSolidToken: HexColor

    public let text: Color
    public let mark: Color
    public let fill: Color
    public let solid: Color
    public let onSolid: Color

    init(
        text: HexColor,
        mark: HexColor,
        fill: HexColor,
        solid: HexColor,
        onSolid: HexColor
    ) {
        self.textToken = text
        self.markToken = mark
        self.fillToken = fill
        self.solidToken = solid
        self.onSolidToken = onSolid
        self.text = text.color
        self.mark = mark.color
        self.fill = fill.color
        self.solid = solid.color
        self.onSolid = onSolid.color
    }
}

public struct FactoryDiffLineColors: Sendable, Equatable {
    /// Translucent or opaque fill painted over the containing surface, or `nil` when transparent.
    public let backgroundToken: HexColor?
    public let contentToken: HexColor
    public let signToken: HexColor
    public let gutterToken: HexColor

    public let background: Color
    public let content: Color
    public let sign: Color
    public let gutter: Color

    init(
        background: HexColor?,
        content: HexColor,
        sign: HexColor,
        gutter: HexColor
    ) {
        self.backgroundToken = background
        self.contentToken = content
        self.signToken = sign
        self.gutterToken = gutter
        self.background = background?.color ?? .clear
        self.content = content.color
        self.sign = sign.color
        self.gutter = gutter.color
    }

    public func resolvedBackground(over base: HexColor) -> HexColor {
        guard let backgroundToken else { return base }
        return backgroundToken.over(base)
    }
}

public struct FactoryTheme: Sendable, Equatable {
    public let id: FactoryThemeID
    public let palette: ThemePalette
    public let colorScheme: ColorScheme

    public let background: Color
    public let surface: Color
    public let surfaceAlt: Color
    public let surfacePopover: Color
    public let overlay: Color

    public let text: Color
    public let textStrong: Color
    public let textSecondary: Color
    public let textMuted: Color

    public let accent: Color
    public let accentText: Color
    public let accentMuted: Color
    public let onAccent: Color
    public let link: Color
    public let focus: Color

    public let border: Color
    public let borderEmphasized: Color
    public let borderControl: Color

    private let neutralTone: FactoryToneColors
    private let activeTone: FactoryToneColors
    private let attentionTone: FactoryToneColors
    private let dangerTone: FactoryToneColors
    private let successTone: FactoryToneColors
    private let infoTone: FactoryToneColors

    private let contextDiffColors: FactoryDiffLineColors
    private let addedDiffColors: FactoryDiffLineColors
    private let removedDiffColors: FactoryDiffLineColors
    private let hunkDiffColors: FactoryDiffLineColors
    private let noticeDiffColors: FactoryDiffLineColors

    public init(id: FactoryThemeID) {
        self.id = id
        self.colorScheme = id.colorScheme
        let p: ThemePalette = switch id {
        case .solarizedDark: GeneratedTokens.solarizedDark
        case .paper: GeneratedTokens.paper
        }
        self.palette = p

        self.background = p.background.color
        self.surface = p.surface.color
        self.surfaceAlt = p.surfaceAlt.color
        self.surfacePopover = p.surfacePopover.color
        self.overlay = p.overlay.color

        self.text = p.text.color
        self.textStrong = p.textStrong.color
        self.textSecondary = p.textSecondary.color
        self.textMuted = p.textMuted.color

        self.accent = p.accent.color
        self.accentText = p.accentText.color
        self.accentMuted = p.accentMuted.color
        self.onAccent = p.onAccent.color
        self.link = p.link.color
        self.focus = p.focus.color

        self.border = p.border.color
        self.borderEmphasized = p.borderEmphasized.color
        self.borderControl = p.borderControl.color

        self.neutralTone = FactoryToneColors(
            text: p.textSecondary,
            mark: p.borderControl,
            fill: p.surfaceAlt,
            solid: p.surfaceAlt,
            onSolid: p.textStrong
        )
        self.activeTone = FactoryToneColors(
            text: p.statusRunning.text,
            mark: p.statusRunning.dot,
            fill: p.statusRunning.muted,
            solid: p.statusRunning.solid,
            onSolid: p.statusRunning.onSolid
        )
        self.attentionTone = FactoryToneColors(
            text: p.statusWaitingForHuman.text,
            mark: p.statusWaitingForHuman.dot,
            fill: p.statusWaitingForHuman.muted,
            solid: p.statusWaitingForHuman.solid,
            onSolid: p.statusWaitingForHuman.onSolid
        )
        self.dangerTone = FactoryToneColors(
            text: p.statusFailed.text,
            mark: p.statusFailed.dot,
            fill: p.statusFailed.muted,
            solid: p.statusFailed.solid,
            onSolid: p.statusFailed.onSolid
        )
        self.successTone = FactoryToneColors(
            text: p.statusDone.text,
            mark: p.statusDone.dot,
            fill: p.statusDone.muted,
            solid: p.statusDone.solid,
            onSolid: p.statusDone.onSolid
        )
        self.infoTone = FactoryToneColors(
            text: p.info.text,
            mark: p.info.dot,
            fill: p.info.muted,
            solid: p.info.solid,
            onSolid: p.info.onSolid
        )

        self.contextDiffColors = FactoryDiffLineColors(
            background: nil,
            content: p.text,
            sign: p.textSecondary,
            gutter: p.textSecondary
        )
        self.addedDiffColors = FactoryDiffLineColors(
            background: p.statusDone.muted,
            content: p.textStrong,
            sign: p.statusDone.text,
            gutter: p.text
        )
        self.removedDiffColors = FactoryDiffLineColors(
            background: p.statusFailed.muted,
            content: p.textStrong,
            sign: p.statusFailed.text,
            gutter: p.text
        )
        self.hunkDiffColors = FactoryDiffLineColors(
            background: p.surfaceAlt,
            content: p.info.text,
            sign: p.info.text,
            gutter: p.textSecondary
        )
        self.noticeDiffColors = FactoryDiffLineColors(
            background: p.statusWaitingForHuman.muted,
            content: p.textStrong,
            sign: p.statusWaitingForHuman.text,
            gutter: p.text
        )
    }

    public static let solarizedDark = FactoryTheme(id: .solarizedDark)
    public static let paper = FactoryTheme(id: .paper)
    public static let `default` = solarizedDark

    /// Emphasis / heading text color (`textStrong`).
    public var heading: Color { textStrong }

    public func colors(for tone: FactoryTone) -> FactoryToneColors {
        switch tone {
        case .neutral: neutralTone
        case .active: activeTone
        case .attention: attentionTone
        case .danger: dangerTone
        case .success: successTone
        case .info: infoTone
        }
    }

    public func text(_ tone: FactoryTone) -> Color { colors(for: tone).text }
    public func mark(_ tone: FactoryTone) -> Color { colors(for: tone).mark }
    public func fill(_ tone: FactoryTone) -> Color { colors(for: tone).fill }
    public func solid(_ tone: FactoryTone) -> Color { colors(for: tone).solid }
    public func onSolid(_ tone: FactoryTone) -> Color { colors(for: tone).onSolid }

    public func diffLineColors(for kind: FactoryDiffLine.Kind) -> FactoryDiffLineColors {
        switch kind {
        case .context: contextDiffColors
        case .added: addedDiffColors
        case .removed: removedDiffColors
        case .hunk: hunkDiffColors
        case .notice: noticeDiffColors
        }
    }
}

public enum FactorySpacing {
    public static let none: CGFloat = GeneratedTokens.Spacing.s0
    public static let xs: CGFloat = GeneratedTokens.Spacing.s1
    public static let sm: CGFloat = GeneratedTokens.Spacing.s2
    public static let md: CGFloat = GeneratedTokens.Spacing.s3
    public static let lg: CGFloat = GeneratedTokens.Spacing.s4
    public static let card: CGFloat = GeneratedTokens.Spacing.card
    public static let xl: CGFloat = GeneratedTokens.Spacing.s6
    public static let xxl: CGFloat = GeneratedTokens.Spacing.s8
    public static let xxxl: CGFloat = GeneratedTokens.Spacing.s10
    public static let huge: CGFloat = GeneratedTokens.Spacing.s12
}

public enum FactoryRadius {
    public static let none: CGFloat = GeneratedTokens.Radius.none
    public static let inner: CGFloat = GeneratedTokens.Radius.inner
    public static let element: CGFloat = GeneratedTokens.Radius.element
    public static let container: CGFloat = GeneratedTokens.Radius.container
    public static let page: CGFloat = GeneratedTokens.Radius.page
    public static let full: CGFloat = GeneratedTokens.Radius.full
}

public enum FactoryMetrics {
    public static let controlMin: CGFloat = GeneratedTokens.Size.controlMin
    public static let controlLg: CGFloat = GeneratedTokens.Size.controlLg
    public static let borderWidth: CGFloat = GeneratedTokens.Size.borderWidth
    public static let focusWidth: CGFloat = GeneratedTokens.Size.focusWidth
    public static let focusOffset: CGFloat = GeneratedTokens.Size.focusOffset
}

private struct FactoryThemeKey: EnvironmentKey {
    static let defaultValue: FactoryTheme = .default
}

public extension EnvironmentValues {
    var factoryTheme: FactoryTheme {
        get { self[FactoryThemeKey.self] }
        set { self[FactoryThemeKey.self] = newValue }
    }
}

@MainActor
@Observable
public final class FactoryAppearance {
    public var themeID: FactoryThemeID
    public var dynamicTypeSizeOverride: DynamicTypeSize?

    public init(
        themeID: FactoryThemeID = .solarizedDark,
        dynamicTypeSizeOverride: DynamicTypeSize? = nil
    ) {
        self.themeID = themeID
        self.dynamicTypeSizeOverride = dynamicTypeSizeOverride
    }

    public var theme: FactoryTheme {
        switch themeID {
        case .solarizedDark: .solarizedDark
        case .paper: .paper
        }
    }

    public func toggleTheme() {
        themeID = (themeID == .solarizedDark) ? .paper : .solarizedDark
    }
}

public struct FactoryThemeRoot<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var inheritedDynamicTypeSize
    public let appearance: FactoryAppearance
    private let content: Content

    public init(
        appearance: FactoryAppearance,
        @ViewBuilder content: () -> Content
    ) {
        self.appearance = appearance
        self.content = content()
    }

    public var body: some View {
        content
            .environment(\.dynamicTypeSize, appearance.dynamicTypeSizeOverride ?? inheritedDynamicTypeSize)
            .factoryTheme(appearance.theme)
    }
}

public extension View {
    func factoryTheme(_ theme: FactoryTheme) -> some View {
        environment(\.factoryTheme, theme)
            .preferredColorScheme(theme.colorScheme)
            .tint(theme.accent)
            .foregroundStyle(theme.text)
    }

    func factoryFocusRing(_ isFocused: Bool, cornerRadius: CGFloat = FactoryRadius.element) -> some View {
        modifier(FactoryFocusRingModifier(isFocused: isFocused, cornerRadius: cornerRadius))
    }
}

private struct FactoryFocusRingModifier: ViewModifier {
    @Environment(\.factoryTheme) private var theme
    let isFocused: Bool
    let cornerRadius: CGFloat

    func body(content: Content) -> some View {
        content.overlay {
            if isFocused {
                RoundedRectangle(
                    cornerRadius: cornerRadius + FactoryMetrics.focusOffset,
                    style: .continuous
                )
                .strokeBorder(theme.focus, lineWidth: FactoryMetrics.focusWidth)
                .padding(-(FactoryMetrics.focusOffset + FactoryMetrics.focusWidth / 2))
                .allowsHitTesting(false)
            }
        }
    }
}
