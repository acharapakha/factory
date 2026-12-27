// Generated from apps/apple/tokens.json by apps/apple/scripts/generate-tokens.py.
// Do not edit by hand; re-run `python3 apps/apple/scripts/generate-tokens.py`.

import Foundation
import SwiftUI

public struct HexColor: Sendable, Equatable, Hashable {
    public let hex: String
    public let r: UInt8
    public let g: UInt8
    public let b: UInt8
    public let a: UInt8

    public init(hex: String, r: UInt8, g: UInt8, b: UInt8, a: UInt8 = 255) {
        self.hex = hex
        self.r = r
        self.g = g
        self.b = b
        self.a = a
    }

    public var color: Color {
        Color(
            .sRGB,
            red: Double(r) / 255.0,
            green: Double(g) / 255.0,
            blue: Double(b) / 255.0,
            opacity: Double(a) / 255.0
        )
    }

    public var relativeLuminance: Double {
        func channel(_ c: UInt8) -> Double {
            let v = Double(c) / 255.0
            return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }

    /// Alpha-composites this color over an opaque base color.
    public func over(_ base: HexColor) -> HexColor {
        let alpha = Double(a) / 255.0
        func mix(_ top: UInt8, _ bottom: UInt8) -> UInt8 {
            UInt8((Double(top) * alpha + Double(bottom) * (1.0 - alpha)).rounded())
        }
        let nr = mix(r, base.r)
        let ng = mix(g, base.g)
        let nb = mix(b, base.b)
        return HexColor(
            hex: String(format: "#%02x%02x%02x", nr, ng, nb),
            r: nr,
            g: ng,
            b: nb,
            a: 255
        )
    }

    /// WCAG 2.1 contrast ratio against another opaque color.
    public func contrastRatio(against other: HexColor) -> Double {
        let l1 = max(relativeLuminance, other.relativeLuminance)
        let l2 = min(relativeLuminance, other.relativeLuminance)
        return (l1 + 0.05) / (l2 + 0.05)
    }
}

public struct TonePalette: Sendable, Equatable, Hashable {
    public let solid: HexColor
    public let onSolid: HexColor
    public let muted: HexColor
    public let text: HexColor
    public let dot: HexColor

    public init(
        solid: HexColor,
        onSolid: HexColor,
        muted: HexColor,
        text: HexColor,
        dot: HexColor
    ) {
        self.solid = solid
        self.onSolid = onSolid
        self.muted = muted
        self.text = text
        self.dot = dot
    }
}

public struct ThemePalette: Sendable, Equatable, Hashable {
    public let label: String
    public let colorScheme: ColorScheme
    public let background: HexColor
    public let surface: HexColor
    public let surfaceAlt: HexColor
    public let surfacePopover: HexColor
    public let overlay: HexColor
    public let text: HexColor
    public let textStrong: HexColor
    public let textSecondary: HexColor
    public let textMuted: HexColor
    public let accent: HexColor
    public let accentText: HexColor
    public let accentMuted: HexColor
    public let onAccent: HexColor
    public let link: HexColor
    public let focus: HexColor
    public let border: HexColor
    public let borderEmphasized: HexColor
    public let borderControl: HexColor
    public let success: TonePalette
    public let warning: TonePalette
    public let danger: TonePalette
    public let info: TonePalette
    public let statusRunning: TonePalette
    public let statusWaitingForHuman: TonePalette
    public let statusFailed: TonePalette
    public let statusDone: TonePalette
}

public enum GeneratedTokens {
    public static let version: Int = 1
    public static let defaultThemeKey: String = "solarized-dark"

    public enum Typography {
        public static let xs: CGFloat = 13.0
        public static let sm: CGFloat = 15.0
        public static let body: CGFloat = 17.0
        public static let bodyCompact: CGFloat = 16.5
        public static let code: CGFloat = 15.0
        public static let h4: CGFloat = 17.0
        public static let h3: CGFloat = 20.0
        public static let h2: CGFloat = 24.0
        public static let h1: CGFloat = 32.0

        public static let lineHeightTight: CGFloat = 1.25
        public static let lineHeightHeading: CGFloat = 1.35
        public static let lineHeightUI: CGFloat = 1.45
        public static let lineHeightCode: CGFloat = 1.55
        public static let lineHeightBody: CGFloat = 1.65

        public static let maxLineLengthCh: Int = 70
    }

    public enum Spacing {
        public static let s0: CGFloat = 0.0
        public static let s1: CGFloat = 4.0
        public static let s2: CGFloat = 8.0
        public static let s3: CGFloat = 12.0
        public static let s4: CGFloat = 16.0
        public static let card: CGFloat = 20.0
        public static let s6: CGFloat = 24.0
        public static let s8: CGFloat = 32.0
        public static let s10: CGFloat = 40.0
        public static let s12: CGFloat = 48.0
    }

    public enum Radius {
        public static let none: CGFloat = 0.0
        public static let inner: CGFloat = 4.0
        public static let element: CGFloat = 8.0
        public static let container: CGFloat = 10.0
        public static let page: CGFloat = 12.0
        public static let full: CGFloat = 9999.0
    }

    public enum Size {
        public static let controlMin: CGFloat = 44.0
        public static let controlLg: CGFloat = 48.0
        public static let borderWidth: CGFloat = 1.0
        public static let focusWidth: CGFloat = 2.0
        public static let focusOffset: CGFloat = 3.0
    }

    public static let solarizedDark = ThemePalette(
        label: "Solarized Dark",
        colorScheme: .dark,
        background: HexColor(hex: "#002b36", r: 0, g: 43, b: 54, a: 255),
        surface: HexColor(hex: "#073642", r: 7, g: 54, b: 66, a: 255),
        surfaceAlt: HexColor(hex: "#03313c", r: 3, g: 49, b: 60, a: 255),
        surfacePopover: HexColor(hex: "#073642", r: 7, g: 54, b: 66, a: 255),
        overlay: HexColor(hex: "#001b22b3", r: 0, g: 27, b: 34, a: 179),
        text: HexColor(hex: "#c5cfcf", r: 197, g: 207, b: 207, a: 255),
        textStrong: HexColor(hex: "#eee8d5", r: 238, g: 232, b: 213, a: 255),
        textSecondary: HexColor(hex: "#93a1a1", r: 147, g: 161, b: 161, a: 255),
        textMuted: HexColor(hex: "#8b9d9f", r: 139, g: 157, b: 159, a: 255),
        accent: HexColor(hex: "#2aa198", r: 42, g: 161, b: 152, a: 255),
        accentText: HexColor(hex: "#4dd0c6", r: 77, g: 208, b: 198, a: 255),
        accentMuted: HexColor(hex: "#2aa19833", r: 42, g: 161, b: 152, a: 51),
        onAccent: HexColor(hex: "#002b36", r: 0, g: 43, b: 54, a: 255),
        link: HexColor(hex: "#4ea8e6", r: 78, g: 168, b: 230, a: 255),
        focus: HexColor(hex: "#b58900", r: 181, g: 137, b: 0, a: 255),
        border: HexColor(hex: "#1d4a55", r: 29, g: 74, b: 85, a: 255),
        borderEmphasized: HexColor(hex: "#6b828a", r: 107, g: 130, b: 138, a: 255),
        borderControl: HexColor(hex: "#6b828a", r: 107, g: 130, b: 138, a: 255),
        success: TonePalette(
            solid: HexColor(hex: "#859900", r: 133, g: 153, b: 0, a: 255),
            onSolid: HexColor(hex: "#002b36", r: 0, g: 43, b: 54, a: 255),
            muted: HexColor(hex: "#85990033", r: 133, g: 153, b: 0, a: 51),
            text: HexColor(hex: "#a5bd1c", r: 165, g: 189, b: 28, a: 255),
            dot: HexColor(hex: "#9bb314", r: 155, g: 179, b: 20, a: 255)
        ),
        warning: TonePalette(
            solid: HexColor(hex: "#b58900", r: 181, g: 137, b: 0, a: 255),
            onSolid: HexColor(hex: "#002b36", r: 0, g: 43, b: 54, a: 255),
            muted: HexColor(hex: "#b5890033", r: 181, g: 137, b: 0, a: 51),
            text: HexColor(hex: "#deb024", r: 222, g: 176, b: 36, a: 255),
            dot: HexColor(hex: "#d8a81c", r: 216, g: 168, b: 28, a: 255)
        ),
        danger: TonePalette(
            solid: HexColor(hex: "#b52522", r: 181, g: 37, b: 34, a: 255),
            onSolid: HexColor(hex: "#eee8d5", r: 238, g: 232, b: 213, a: 255),
            muted: HexColor(hex: "#dc322f38", r: 220, g: 50, b: 47, a: 56),
            text: HexColor(hex: "#ff807d", r: 255, g: 128, b: 125, a: 255),
            dot: HexColor(hex: "#f26b68", r: 242, g: 107, b: 104, a: 255)
        ),
        info: TonePalette(
            solid: HexColor(hex: "#4ea8e6", r: 78, g: 168, b: 230, a: 255),
            onSolid: HexColor(hex: "#002b36", r: 0, g: 43, b: 54, a: 255),
            muted: HexColor(hex: "#268bd233", r: 38, g: 139, b: 210, a: 51),
            text: HexColor(hex: "#67b7ee", r: 103, g: 183, b: 238, a: 255),
            dot: HexColor(hex: "#4ea8e6", r: 78, g: 168, b: 230, a: 255)
        ),
        statusRunning: TonePalette(
            solid: HexColor(hex: "#2aa198", r: 42, g: 161, b: 152, a: 255),
            onSolid: HexColor(hex: "#002b36", r: 0, g: 43, b: 54, a: 255),
            muted: HexColor(hex: "#2aa19833", r: 42, g: 161, b: 152, a: 51),
            text: HexColor(hex: "#5cd4ca", r: 92, g: 212, b: 202, a: 255),
            dot: HexColor(hex: "#3fc2b8", r: 63, g: 194, b: 184, a: 255)
        ),
        statusWaitingForHuman: TonePalette(
            solid: HexColor(hex: "#b58900", r: 181, g: 137, b: 0, a: 255),
            onSolid: HexColor(hex: "#002b36", r: 0, g: 43, b: 54, a: 255),
            muted: HexColor(hex: "#b5890033", r: 181, g: 137, b: 0, a: 51),
            text: HexColor(hex: "#e3b830", r: 227, g: 184, b: 48, a: 255),
            dot: HexColor(hex: "#d8a81c", r: 216, g: 168, b: 28, a: 255)
        ),
        statusFailed: TonePalette(
            solid: HexColor(hex: "#b52522", r: 181, g: 37, b: 34, a: 255),
            onSolid: HexColor(hex: "#eee8d5", r: 238, g: 232, b: 213, a: 255),
            muted: HexColor(hex: "#dc322f38", r: 220, g: 50, b: 47, a: 56),
            text: HexColor(hex: "#ff8582", r: 255, g: 133, b: 130, a: 255),
            dot: HexColor(hex: "#f26b68", r: 242, g: 107, b: 104, a: 255)
        ),
        statusDone: TonePalette(
            solid: HexColor(hex: "#859900", r: 133, g: 153, b: 0, a: 255),
            onSolid: HexColor(hex: "#002b36", r: 0, g: 43, b: 54, a: 255),
            muted: HexColor(hex: "#85990033", r: 133, g: 153, b: 0, a: 51),
            text: HexColor(hex: "#acc424", r: 172, g: 196, b: 36, a: 255),
            dot: HexColor(hex: "#9bb314", r: 155, g: 179, b: 20, a: 255)
        )
    )

    public static let paper = ThemePalette(
        label: "Paper",
        colorScheme: .light,
        background: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
        surface: HexColor(hex: "#f7f6f3", r: 247, g: 246, b: 243, a: 255),
        surfaceAlt: HexColor(hex: "#efeee9", r: 239, g: 238, b: 233, a: 255),
        surfacePopover: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
        overlay: HexColor(hex: "#19181666", r: 25, g: 24, b: 22, a: 102),
        text: HexColor(hex: "#2f2e2b", r: 47, g: 46, b: 43, a: 255),
        textStrong: HexColor(hex: "#191816", r: 25, g: 24, b: 22, a: 255),
        textSecondary: HexColor(hex: "#575550", r: 87, g: 85, b: 80, a: 255),
        textMuted: HexColor(hex: "#6b6963", r: 107, g: 105, b: 99, a: 255),
        accent: HexColor(hex: "#1f5f96", r: 31, g: 95, b: 150, a: 255),
        accentText: HexColor(hex: "#1f5f96", r: 31, g: 95, b: 150, a: 255),
        accentMuted: HexColor(hex: "#1f5f961f", r: 31, g: 95, b: 150, a: 31),
        onAccent: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
        link: HexColor(hex: "#1a568a", r: 26, g: 86, b: 138, a: 255),
        focus: HexColor(hex: "#1a568a", r: 26, g: 86, b: 138, a: 255),
        border: HexColor(hex: "#e3e1da", r: 227, g: 225, b: 218, a: 255),
        borderEmphasized: HexColor(hex: "#c9c6bc", r: 201, g: 198, b: 188, a: 255),
        borderControl: HexColor(hex: "#76746c", r: 118, g: 116, b: 108, a: 255),
        success: TonePalette(
            solid: HexColor(hex: "#1f6a37", r: 31, g: 106, b: 55, a: 255),
            onSolid: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
            muted: HexColor(hex: "#1f6a371f", r: 31, g: 106, b: 55, a: 31),
            text: HexColor(hex: "#1a5c2f", r: 26, g: 92, b: 47, a: 255),
            dot: HexColor(hex: "#1f6a37", r: 31, g: 106, b: 55, a: 255)
        ),
        warning: TonePalette(
            solid: HexColor(hex: "#8f5100", r: 143, g: 81, b: 0, a: 255),
            onSolid: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
            muted: HexColor(hex: "#b56c0024", r: 181, g: 108, b: 0, a: 36),
            text: HexColor(hex: "#7a4400", r: 122, g: 68, b: 0, a: 255),
            dot: HexColor(hex: "#8f5100", r: 143, g: 81, b: 0, a: 255)
        ),
        danger: TonePalette(
            solid: HexColor(hex: "#b42318", r: 180, g: 35, b: 24, a: 255),
            onSolid: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
            muted: HexColor(hex: "#b423181f", r: 180, g: 35, b: 24, a: 31),
            text: HexColor(hex: "#9e1c13", r: 158, g: 28, b: 19, a: 255),
            dot: HexColor(hex: "#b42318", r: 180, g: 35, b: 24, a: 255)
        ),
        info: TonePalette(
            solid: HexColor(hex: "#1f5f96", r: 31, g: 95, b: 150, a: 255),
            onSolid: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
            muted: HexColor(hex: "#1f5f961f", r: 31, g: 95, b: 150, a: 31),
            text: HexColor(hex: "#1a5282", r: 26, g: 82, b: 130, a: 255),
            dot: HexColor(hex: "#1f5f96", r: 31, g: 95, b: 150, a: 255)
        ),
        statusRunning: TonePalette(
            solid: HexColor(hex: "#196472", r: 25, g: 100, b: 114, a: 255),
            onSolid: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
            muted: HexColor(hex: "#1964721f", r: 25, g: 100, b: 114, a: 31),
            text: HexColor(hex: "#14535f", r: 20, g: 83, b: 95, a: 255),
            dot: HexColor(hex: "#196472", r: 25, g: 100, b: 114, a: 255)
        ),
        statusWaitingForHuman: TonePalette(
            solid: HexColor(hex: "#8f5100", r: 143, g: 81, b: 0, a: 255),
            onSolid: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
            muted: HexColor(hex: "#b56c0024", r: 181, g: 108, b: 0, a: 36),
            text: HexColor(hex: "#7a4400", r: 122, g: 68, b: 0, a: 255),
            dot: HexColor(hex: "#8f5100", r: 143, g: 81, b: 0, a: 255)
        ),
        statusFailed: TonePalette(
            solid: HexColor(hex: "#b42318", r: 180, g: 35, b: 24, a: 255),
            onSolid: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
            muted: HexColor(hex: "#b423181f", r: 180, g: 35, b: 24, a: 31),
            text: HexColor(hex: "#9e1c13", r: 158, g: 28, b: 19, a: 255),
            dot: HexColor(hex: "#b42318", r: 180, g: 35, b: 24, a: 255)
        ),
        statusDone: TonePalette(
            solid: HexColor(hex: "#1f6a37", r: 31, g: 106, b: 55, a: 255),
            onSolid: HexColor(hex: "#ffffff", r: 255, g: 255, b: 255, a: 255),
            muted: HexColor(hex: "#1f6a371f", r: 31, g: 106, b: 55, a: 31),
            text: HexColor(hex: "#1a5c2f", r: 26, g: 92, b: 47, a: 255),
            dot: HexColor(hex: "#1f6a37", r: 31, g: 106, b: 55, a: 255)
        )
    )
}
