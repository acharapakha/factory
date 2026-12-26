import SwiftUI

/// Plain sRGB color value used for pure, platform-independent tint mixing.
public struct BoardRGBA: Sendable, Hashable {
    public let r: Double
    public let g: Double
    public let b: Double
    public let a: Double

    public init(r: Double, g: Double, b: Double, a: Double = 1) {
        self.r = min(1, max(0, r))
        self.g = min(1, max(0, g))
        self.b = min(1, max(0, b))
        self.a = min(1, max(0, a))
    }

    /// Parses `#RRGGBB` or `#RRGGBBAA`.
    public init?(hex: String) {
        let trimmed = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard trimmed.count == 6 || trimmed.count == 8, let value = UInt64(trimmed, radix: 16) else {
            return nil
        }
        if trimmed.count == 6 {
            self.r = Double((value >> 16) & 0xFF) / 255.0
            self.g = Double((value >> 8) & 0xFF) / 255.0
            self.b = Double(value & 0xFF) / 255.0
            self.a = 1.0
        } else {
            self.r = Double((value >> 24) & 0xFF) / 255.0
            self.g = Double((value >> 16) & 0xFF) / 255.0
            self.b = Double((value >> 8) & 0xFF) / 255.0
            self.a = Double(value & 0xFF) / 255.0
        }
    }

    public var hexRGB: String {
        let ri = Int((r * 255).rounded())
        let gi = Int((g * 255).rounded())
        let bi = Int((b * 255).rounded())
        return String(format: "#%02x%02x%02x", min(255, max(0, ri)), min(255, max(0, gi)), min(255, max(0, bi)))
    }

    public var color: Color {
        Color(.sRGB, red: r, green: g, blue: b, opacity: a)
    }
}

/// Three colors for one semantic status tone (muted fill, text, accent dot).
public struct BoardToneTokens: Sendable, Hashable {
    public let muted: BoardRGBA
    public let text: BoardRGBA
    public let dot: BoardRGBA

    public init(muted: BoardRGBA, text: BoardRGBA, dot: BoardRGBA) {
        self.muted = muted
        self.text = text
        self.dot = dot
    }
}

/// Input color tokens from which card tints are mixed, matching `tints.ts`.
public struct BoardTintTokens: Sendable, Hashable {
    public let background: BoardRGBA
    public let surface: BoardRGBA
    public let border: BoardRGBA
    public let textSecondary: BoardRGBA
    public let info: BoardToneTokens
    public let running: BoardToneTokens
    public let waitingForHuman: BoardToneTokens
    public let failed: BoardToneTokens
    public let done: BoardToneTokens

    public init(
        background: BoardRGBA,
        surface: BoardRGBA,
        border: BoardRGBA,
        textSecondary: BoardRGBA,
        info: BoardToneTokens,
        running: BoardToneTokens,
        waitingForHuman: BoardToneTokens,
        failed: BoardToneTokens,
        done: BoardToneTokens
    ) {
        self.background = background
        self.surface = surface
        self.border = border
        self.textSecondary = textSecondary
        self.info = info
        self.running = running
        self.waitingForHuman = waitingForHuman
        self.failed = failed
        self.done = done
    }
}

/// Mixed background, border, and state-word colors for a card tint.
public struct BoardCardColors: Sendable, Hashable {
    public let background: BoardRGBA
    public let edge: BoardRGBA
    public let word: BoardRGBA

    public init(background: BoardRGBA, edge: BoardRGBA, word: BoardRGBA) {
        self.background = background
        self.edge = edge
        self.word = word
    }
}

/// Pure tint mixing matching `tints.ts`.
public enum BoardColorMix {
    /// Composites `part` of `top` over an opaque `base`. An alpha channel in `top` counts too.
    public static func over(_ top: BoardRGBA, base: BoardRGBA, part: Double = 1.0) -> BoardRGBA {
        let alpha = top.a * part
        let inv = 1.0 - alpha
        let r = ((top.r * 255.0) * alpha + (base.r * 255.0) * inv).rounded() / 255.0
        let g = ((top.g * 255.0) * alpha + (base.g * 255.0) * inv).rounded() / 255.0
        let b = ((top.b * 255.0) * alpha + (base.b * 255.0) * inv).rounded() / 255.0
        return BoardRGBA(r: r, g: g, b: b, a: 1.0)
    }

    /// Mixes card background, border, and state word colors for every tint.
    /// Gold over a dark blue surface turns green (the color of Ready), so dark surfaces get a
    /// touch of red first to keep `needsYou` distinctly gold.
    public static func cardColors(from tokens: BoardTintTokens) -> [BoardTintKind: BoardCardColors] {
        func tint(_ tone: BoardToneTokens, fill: Double, edge: Double, base: BoardRGBA = tokens.surface) -> BoardCardColors {
            let bg = over(tone.muted, base: base, part: fill)
            return BoardCardColors(
                background: bg,
                edge: over(tone.dot, base: bg, part: edge),
                word: tone.text
            )
        }

        let isDark = (tokens.surface.r * 255.0) < 128.0
        let warm = isDark ? over(tokens.failed.muted, base: tokens.surface, part: 0.75) : tokens.surface

        return [
            .stuck: tint(tokens.failed, fill: 1.2, edge: 0.6),
            .failed: tint(tokens.failed, fill: 1.2, edge: 0.6),
            .needsYou: tint(tokens.waitingForHuman, fill: 1.1, edge: 0.45, base: warm),
            .waiting: tint(tokens.info, fill: 0.45, edge: 0.16),
            .working: tint(tokens.running, fill: 0.5, edge: 0.18),
            .ready: tint(tokens.done, fill: 0.28, edge: 0.3),
            .quiet: BoardCardColors(
                background: over(tokens.surface, base: tokens.background, part: 0.6),
                edge: tokens.border,
                word: tokens.textSecondary
            ),
        ]
    }
}

/// Plain color parameters injected into `MacBoardView`, `PhoneBoardView`, and `BoardListView`.
/// Keeps `FactoryBoard` decoupled from `FactoryTheme`.
public struct BoardColors: Sendable {
    public let background: Color
    public let surface: Color
    public let surfaceAlt: Color
    public let border: Color
    public let borderControl: Color
    public let heading: Color
    public let text: Color
    public let textSecondary: Color
    public let textMuted: Color
    public let accent: Color
    public let warningText: Color
    public let warningFill: Color
    public let dangerText: Color
    public let dangerFill: Color
    public let cards: [BoardTintKind: BoardCardColors]

    public init(
        background: Color,
        surface: Color,
        surfaceAlt: Color,
        border: Color,
        borderControl: Color,
        heading: Color,
        text: Color,
        textSecondary: Color,
        textMuted: Color,
        accent: Color,
        warningText: Color,
        warningFill: Color,
        dangerText: Color,
        dangerFill: Color,
        cards: [BoardTintKind: BoardCardColors]
    ) {
        self.background = background
        self.surface = surface
        self.surfaceAlt = surfaceAlt
        self.border = border
        self.borderControl = borderControl
        self.heading = heading
        self.text = text
        self.textSecondary = textSecondary
        self.textMuted = textMuted
        self.accent = accent
        self.warningText = warningText
        self.warningFill = warningFill
        self.dangerText = dangerText
        self.dangerFill = dangerFill
        self.cards = cards
    }

    public func card(_ tint: BoardTintKind) -> BoardCardColors {
        cards[tint] ?? BoardCardColors(
            background: BoardRGBA(r: 0.95, g: 0.95, b: 0.96),
            edge: BoardRGBA(r: 0.80, g: 0.81, b: 0.84),
            word: BoardRGBA(r: 0.35, g: 0.37, b: 0.42)
        )
    }

    /// Clean neutral light palette with mixed card tints.
    public static let lightDefault: BoardColors = {
        let tokens = BoardTintTokens(
            background: BoardRGBA(hex: "#f6f7f9")!,
            surface: BoardRGBA(hex: "#ffffff")!,
            border: BoardRGBA(hex: "#d8dce3")!,
            textSecondary: BoardRGBA(hex: "#525b6a")!,
            info: BoardToneTokens(
                muted: BoardRGBA(hex: "#dbeafe")!,
                text: BoardRGBA(hex: "#1e40af")!,
                dot: BoardRGBA(hex: "#2563eb")!
            ),
            running: BoardToneTokens(
                muted: BoardRGBA(hex: "#e0f2fe")!,
                text: BoardRGBA(hex: "#0369a1")!,
                dot: BoardRGBA(hex: "#0284c7")!
            ),
            waitingForHuman: BoardToneTokens(
                muted: BoardRGBA(hex: "#fef3c7")!,
                text: BoardRGBA(hex: "#92400e")!,
                dot: BoardRGBA(hex: "#d97706")!
            ),
            failed: BoardToneTokens(
                muted: BoardRGBA(hex: "#fee2e2")!,
                text: BoardRGBA(hex: "#991b1b")!,
                dot: BoardRGBA(hex: "#dc2626")!
            ),
            done: BoardToneTokens(
                muted: BoardRGBA(hex: "#dcfce7")!,
                text: BoardRGBA(hex: "#166534")!,
                dot: BoardRGBA(hex: "#16a34a")!
            )
        )
        let mixed = BoardColorMix.cardColors(from: tokens)
        return BoardColors(
            background: tokens.background.color,
            surface: tokens.surface.color,
            surfaceAlt: BoardRGBA(hex: "#eef1f5")!.color,
            border: tokens.border.color,
            borderControl: BoardRGBA(hex: "#94a3b8")!.color,
            heading: BoardRGBA(hex: "#111827")!.color,
            text: BoardRGBA(hex: "#1f2937")!.color,
            textSecondary: tokens.textSecondary.color,
            textMuted: BoardRGBA(hex: "#6b7280")!.color,
            accent: BoardRGBA(hex: "#1d4ed8")!.color,
            warningText: tokens.waitingForHuman.text.color,
            warningFill: (mixed[.needsYou]?.background ?? tokens.waitingForHuman.muted).color,
            dangerText: tokens.failed.text.color,
            dangerFill: (mixed[.stuck]?.background ?? tokens.failed.muted).color,
            cards: mixed
        )
    }()

    /// Clean neutral dark palette with warm-gold adjustment for `needsYou`.
    public static let darkDefault: BoardColors = {
        let tokens = BoardTintTokens(
            background: BoardRGBA(hex: "#10141c")!,
            surface: BoardRGBA(hex: "#171d28")!,
            border: BoardRGBA(hex: "#2d3748")!,
            textSecondary: BoardRGBA(hex: "#9aa5b5")!,
            info: BoardToneTokens(
                muted: BoardRGBA(hex: "#1e3a5f80")!,
                text: BoardRGBA(hex: "#93c5fd")!,
                dot: BoardRGBA(hex: "#60a5fa")!
            ),
            running: BoardToneTokens(
                muted: BoardRGBA(hex: "#0c4a6e80")!,
                text: BoardRGBA(hex: "#7dd3fc")!,
                dot: BoardRGBA(hex: "#38bdf8")!
            ),
            waitingForHuman: BoardToneTokens(
                muted: BoardRGBA(hex: "#78350f66")!,
                text: BoardRGBA(hex: "#fcd34d")!,
                dot: BoardRGBA(hex: "#f59e0b")!
            ),
            failed: BoardToneTokens(
                muted: BoardRGBA(hex: "#7f1d1d73")!,
                text: BoardRGBA(hex: "#fca5a5")!,
                dot: BoardRGBA(hex: "#f87171")!
            ),
            done: BoardToneTokens(
                muted: BoardRGBA(hex: "#14532d66")!,
                text: BoardRGBA(hex: "#86efac")!,
                dot: BoardRGBA(hex: "#4ade80")!
            )
        )
        let mixed = BoardColorMix.cardColors(from: tokens)
        return BoardColors(
            background: tokens.background.color,
            surface: tokens.surface.color,
            surfaceAlt: BoardRGBA(hex: "#1f2736")!.color,
            border: tokens.border.color,
            borderControl: BoardRGBA(hex: "#64748b")!.color,
            heading: BoardRGBA(hex: "#f3f4f6")!.color,
            text: BoardRGBA(hex: "#e5e7eb")!.color,
            textSecondary: tokens.textSecondary.color,
            textMuted: BoardRGBA(hex: "#7c8798")!.color,
            accent: BoardRGBA(hex: "#60a5fa")!.color,
            warningText: tokens.waitingForHuman.text.color,
            warningFill: (mixed[.needsYou]?.background ?? tokens.waitingForHuman.muted).color,
            dangerText: tokens.failed.text.color,
            dangerFill: (mixed[.stuck]?.background ?? tokens.failed.muted).color,
            cards: mixed
        )
    }()

    public static func defaultColors(for scheme: ColorScheme) -> BoardColors {
        scheme == .dark ? .darkDefault : .lightDefault
    }
}

/// Plain font parameters injected into board views.
public struct BoardFonts: Sendable {
    public let title: Font
    public let section: Font
    public let body: Font
    public let bodyStrong: Font
    public let detail: Font
    public let detailStrong: Font
    public let small: Font
    public let smallStrong: Font
    public let monoSmall: Font

    public init(
        title: Font = .title2.weight(.semibold),
        section: Font = .headline,
        body: Font = .body,
        bodyStrong: Font = .body.weight(.semibold),
        detail: Font = .subheadline,
        detailStrong: Font = .subheadline.weight(.semibold),
        small: Font = .caption,
        smallStrong: Font = .caption.weight(.semibold),
        monoSmall: Font = .caption.monospacedDigit()
    ) {
        self.title = title
        self.section = section
        self.body = body
        self.bodyStrong = bodyStrong
        self.detail = detail
        self.detailStrong = detailStrong
        self.small = small
        self.smallStrong = smallStrong
        self.monoSmall = monoSmall
    }

    public static let `default` = BoardFonts()
}

/// Bundled visual style passed into board views as a plain parameter.
public struct BoardStyle: Sendable {
    public let colors: BoardColors
    public let fonts: BoardFonts
    public let textScale: CGFloat

    public init(
        colors: BoardColors = .lightDefault,
        fonts: BoardFonts = .default,
        textScale: CGFloat = 1.0
    ) {
        self.colors = colors
        self.fonts = fonts
        self.textScale = textScale
    }
}
