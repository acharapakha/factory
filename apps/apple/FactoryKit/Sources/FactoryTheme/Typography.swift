import SwiftUI

public enum FactoryTypeStyle: String, CaseIterable, Identifiable, Sendable {
    case h1
    case h2
    case h3
    case h4
    case body
    case bodyStrong
    case detail
    case detailStrong
    case caption
    case captionStrong
    case code
    case codeSmall

    public var id: String { rawValue }

    public var baseSize: CGFloat {
        switch self {
        case .h1: GeneratedTokens.Typography.h1
        case .h2: GeneratedTokens.Typography.h2
        case .h3: GeneratedTokens.Typography.h3
        case .h4: GeneratedTokens.Typography.h4
        case .body, .bodyStrong:
            #if os(iOS)
            GeneratedTokens.Typography.bodyCompact
            #else
            GeneratedTokens.Typography.body
            #endif
        case .detail, .detailStrong: GeneratedTokens.Typography.sm
        case .caption, .captionStrong: GeneratedTokens.Typography.xs
        case .code: GeneratedTokens.Typography.code
        case .codeSmall: GeneratedTokens.Typography.xs
        }
    }

    public var weight: Font.Weight {
        switch self {
        case .h1, .h2, .h3, .h4: .bold
        case .bodyStrong, .detailStrong, .captionStrong: .semibold
        case .body, .detail, .caption, .code, .codeSmall: .regular
        }
    }

    public var design: Font.Design {
        switch self {
        case .code, .codeSmall: .monospaced
        default: .default
        }
    }

    public var textStyle: Font.TextStyle {
        switch self {
        case .h1: .largeTitle
        case .h2: .title2
        case .h3: .title3
        case .h4: .headline
        case .body, .bodyStrong: .body
        case .detail, .detailStrong: .subheadline
        case .caption, .captionStrong: .footnote
        case .code: .callout
        case .codeSmall: .footnote
        }
    }

    public var lineHeightMultiple: CGFloat {
        switch self {
        case .h1, .h2, .h3, .h4: GeneratedTokens.Typography.lineHeightHeading
        case .body, .bodyStrong: GeneratedTokens.Typography.lineHeightBody
        case .detail, .detailStrong: GeneratedTokens.Typography.lineHeightUI
        case .caption, .captionStrong: GeneratedTokens.Typography.lineHeightTight
        case .code, .codeSmall: GeneratedTokens.Typography.lineHeightCode
        }
    }

    /// Extra vertical spacing added between lines for a given rendered point size.
    public func lineSpacing(forPointSize pointSize: CGFloat) -> CGFloat {
        // System fonts carry ~1.2x intrinsic leading; add the difference to reach the token line-height.
        max(0, ((lineHeightMultiple - 1.2) * pointSize).rounded(.toNearestOrAwayFromZero))
    }

    public func scaledPointSize(for dynamicTypeSize: DynamicTypeSize) -> CGFloat {
        (baseSize * dynamicTypeSize.factoryScaleFactor).rounded(.toNearestOrAwayFromZero)
    }

    public func font(for dynamicTypeSize: DynamicTypeSize) -> Font {
        .system(size: scaledPointSize(for: dynamicTypeSize), weight: weight, design: design)
    }
}

public extension DynamicTypeSize {
    /// Deterministic scale factor across all 12 Dynamic Type stops, up to 200% at accessibility5.
    var factoryScaleFactor: CGFloat {
        switch self {
        case .xSmall: 0.85
        case .small: 0.90
        case .medium: 0.95
        case .large: 1.00
        case .xLarge: 1.10
        case .xxLarge: 1.20
        case .xxxLarge: 1.30
        case .accessibility1: 1.40
        case .accessibility2: 1.55
        case .accessibility3: 1.70
        case .accessibility4: 1.85
        case .accessibility5: 2.00
        @unknown default: 2.00
        }
    }
}

public extension View {
    /// Applies a token-backed type style that scales with Dynamic Type up to `.accessibility5`.
    func factoryFont(_ style: FactoryTypeStyle) -> some View {
        modifier(FactoryFontModifier(style: style))
    }

    /// Constrains prose to about 70 characters per line for comfortable reading.
    func factoryReadableWidth() -> some View {
        modifier(FactoryReadableWidthModifier())
    }
}

private struct FactoryFontModifier: ViewModifier {
    let style: FactoryTypeStyle

    #if os(iOS)
    @ScaledMetric private var scaledSize: CGFloat

    init(style: FactoryTypeStyle) {
        self.style = style
        self._scaledSize = ScaledMetric(wrappedValue: style.baseSize, relativeTo: style.textStyle)
    }

    func body(content: Content) -> some View {
        content
            .font(.system(size: scaledSize, weight: style.weight, design: style.design))
            .lineSpacing(style.lineSpacing(forPointSize: scaledSize))
    }
    #else
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    func body(content: Content) -> some View {
        let size = style.scaledPointSize(for: dynamicTypeSize)
        content
            .font(.system(size: size, weight: style.weight, design: style.design))
            .lineSpacing(style.lineSpacing(forPointSize: size))
    }
    #endif
}

private struct FactoryReadableWidthModifier: ViewModifier {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    func body(content: Content) -> some View {
        // Approximate 70ch at body size (~9.7pt per character at 17pt).
        let maxWidth = CGFloat(GeneratedTokens.Typography.maxLineLengthCh) * 9.7 * min(dynamicTypeSize.factoryScaleFactor, 1.5)
        content
            .frame(maxWidth: maxWidth, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}
