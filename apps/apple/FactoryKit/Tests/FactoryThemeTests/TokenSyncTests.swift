import Foundation
import Testing
import FactoryTheme

@Suite("Token generation sync")
struct TokenSyncTests {
    private static var appleDirectory: URL {
        // .../apps/apple/FactoryKit/Tests/FactoryThemeTests/TokenSyncTests.swift -> .../apps/apple
        URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
    }

    @Test("GeneratedTokens matches apps/apple/tokens.json for every token")
    func generatedTokensMatchJSON() throws {
        let tokensURL = Self.appleDirectory.appendingPathComponent("tokens.json")
        let data = try Data(contentsOf: tokensURL)
        let doc = try JSONDecoder().decode(TokensFile.self, from: data)

        #expect(GeneratedTokens.version == doc.version)
        #expect(GeneratedTokens.defaultThemeKey == doc.defaultTheme)

        #expect(GeneratedTokens.Typography.xs == CGFloat(doc.typography.sizePx.xs))
        #expect(GeneratedTokens.Typography.sm == CGFloat(doc.typography.sizePx.sm))
        #expect(GeneratedTokens.Typography.body == CGFloat(doc.typography.sizePx.body))
        #expect(GeneratedTokens.Typography.bodyCompact == CGFloat(doc.typography.sizePx.bodyCompact))
        #expect(GeneratedTokens.Typography.code == CGFloat(doc.typography.sizePx.code))
        #expect(GeneratedTokens.Typography.h4 == CGFloat(doc.typography.sizePx.h4))
        #expect(GeneratedTokens.Typography.h3 == CGFloat(doc.typography.sizePx.h3))
        #expect(GeneratedTokens.Typography.h2 == CGFloat(doc.typography.sizePx.h2))
        #expect(GeneratedTokens.Typography.h1 == CGFloat(doc.typography.sizePx.h1))

        #expect(GeneratedTokens.Typography.lineHeightTight == CGFloat(doc.typography.lineHeight.tight))
        #expect(GeneratedTokens.Typography.lineHeightHeading == CGFloat(doc.typography.lineHeight.heading))
        #expect(GeneratedTokens.Typography.lineHeightUI == CGFloat(doc.typography.lineHeight.ui))
        #expect(GeneratedTokens.Typography.lineHeightCode == CGFloat(doc.typography.lineHeight.code))
        #expect(GeneratedTokens.Typography.lineHeightBody == CGFloat(doc.typography.lineHeight.body))
        #expect(GeneratedTokens.Typography.maxLineLengthCh == doc.typography.maxLineLengthCh)

        #expect(GeneratedTokens.Spacing.s0 == CGFloat(try #require(doc.spacingPx["0"])))
        #expect(GeneratedTokens.Spacing.s1 == CGFloat(try #require(doc.spacingPx["1"])))
        #expect(GeneratedTokens.Spacing.s2 == CGFloat(try #require(doc.spacingPx["2"])))
        #expect(GeneratedTokens.Spacing.s3 == CGFloat(try #require(doc.spacingPx["3"])))
        #expect(GeneratedTokens.Spacing.s4 == CGFloat(try #require(doc.spacingPx["4"])))
        #expect(GeneratedTokens.Spacing.card == CGFloat(try #require(doc.spacingPx["card"])))
        #expect(GeneratedTokens.Spacing.s6 == CGFloat(try #require(doc.spacingPx["6"])))
        #expect(GeneratedTokens.Spacing.s8 == CGFloat(try #require(doc.spacingPx["8"])))
        #expect(GeneratedTokens.Spacing.s10 == CGFloat(try #require(doc.spacingPx["10"])))
        #expect(GeneratedTokens.Spacing.s12 == CGFloat(try #require(doc.spacingPx["12"])))

        #expect(GeneratedTokens.Radius.none == CGFloat(doc.radiusPx.none))
        #expect(GeneratedTokens.Radius.inner == CGFloat(doc.radiusPx.inner))
        #expect(GeneratedTokens.Radius.element == CGFloat(doc.radiusPx.element))
        #expect(GeneratedTokens.Radius.container == CGFloat(doc.radiusPx.container))
        #expect(GeneratedTokens.Radius.page == CGFloat(doc.radiusPx.page))
        #expect(GeneratedTokens.Radius.full == CGFloat(doc.radiusPx.full))

        #expect(GeneratedTokens.Size.controlMin == CGFloat(doc.sizePx.controlMin))
        #expect(GeneratedTokens.Size.controlLg == CGFloat(doc.sizePx.controlLg))
        #expect(GeneratedTokens.Size.borderWidth == CGFloat(doc.sizePx.borderWidth))
        #expect(GeneratedTokens.Size.focusWidth == CGFloat(doc.sizePx.focusWidth))
        #expect(GeneratedTokens.Size.focusOffset == CGFloat(doc.sizePx.focusOffset))

        assertTheme(GeneratedTokens.solarizedDark, matches: try #require(doc.themes["solarized-dark"]), label: "solarized-dark")
        assertTheme(GeneratedTokens.paper, matches: try #require(doc.themes["paper"]), label: "paper")
    }

    #if os(macOS)
    @Test("GeneratedTokens.swift matches output of generate-tokens.py")
    func generatedFileMatchesGeneratorScript() throws {
        let scriptURL = Self.appleDirectory.appendingPathComponent("scripts/generate-tokens.py")
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        process.arguments = ["python3", scriptURL.path, "--check"]

        let stderrPipe = Pipe()
        process.standardError = stderrPipe
        try process.run()
        process.waitUntilExit()

        let stderrText = String(data: stderrPipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        #expect(process.terminationStatus == 0, "generate-tokens.py --check failed: \(stderrText)")
    }
    #endif

    private func assertTheme(_ palette: ThemePalette, matches theme: ThemeFile, label: String) {
        #expect(palette.label == theme.label, "\(label).label")
        let expectedScheme: String = (palette.colorScheme == .dark) ? "dark" : "light"
        #expect(expectedScheme == theme.colorScheme, "\(label).colorScheme")
        assertPalette(palette, matches: theme.colors, label: label)
    }

    private func assertPalette(_ palette: ThemePalette, matches raw: ThemeColorsFile, label: String) {
        #expect(palette.background.hex == raw.background.lowercased(), "\(label).background")
        #expect(palette.surface.hex == raw.surface.lowercased(), "\(label).surface")
        #expect(palette.surfaceAlt.hex == raw.surfaceAlt.lowercased(), "\(label).surface-alt")
        #expect(palette.surfacePopover.hex == raw.surfacePopover.lowercased(), "\(label).surface-popover")
        #expect(palette.overlay.hex == raw.overlay.lowercased(), "\(label).overlay")
        #expect(palette.text.hex == raw.text.lowercased(), "\(label).text")
        #expect(palette.textStrong.hex == raw.textStrong.lowercased(), "\(label).text-strong")
        #expect(palette.textSecondary.hex == raw.textSecondary.lowercased(), "\(label).text-secondary")
        #expect(palette.textMuted.hex == raw.textMuted.lowercased(), "\(label).text-muted")
        #expect(palette.accent.hex == raw.accent.lowercased(), "\(label).accent")
        #expect(palette.accentText.hex == raw.accentText.lowercased(), "\(label).accent-text")
        #expect(palette.accentMuted.hex == raw.accentMuted.lowercased(), "\(label).accent-muted")
        #expect(palette.onAccent.hex == raw.onAccent.lowercased(), "\(label).on-accent")
        #expect(palette.link.hex == raw.link.lowercased(), "\(label).link")
        #expect(palette.focus.hex == raw.focus.lowercased(), "\(label).focus")
        #expect(palette.border.hex == raw.border.lowercased(), "\(label).border")
        #expect(palette.borderEmphasized.hex == raw.borderEmphasized.lowercased(), "\(label).border-emphasized")
        #expect(palette.borderControl.hex == raw.borderControl.lowercased(), "\(label).border-control")

        assertTone(palette.success, matches: raw.success, label: "\(label).success")
        assertTone(palette.warning, matches: raw.warning, label: "\(label).warning")
        assertTone(palette.danger, matches: raw.danger, label: "\(label).danger")
        assertTone(palette.info, matches: raw.info, label: "\(label).info")
        assertTone(palette.statusRunning, matches: raw.status.running, label: "\(label).status.running")
        assertTone(palette.statusWaitingForHuman, matches: raw.status.waitingForHuman, label: "\(label).status.waiting-for-human")
        assertTone(palette.statusFailed, matches: raw.status.failed, label: "\(label).status.failed")
        assertTone(palette.statusDone, matches: raw.status.done, label: "\(label).status.done")
    }

    private func assertTone(_ tone: TonePalette, matches raw: ToneFile, label: String) {
        #expect(tone.solid.hex == raw.solid.lowercased(), "\(label).solid")
        #expect(tone.onSolid.hex == raw.onSolid.lowercased(), "\(label).on-solid")
        #expect(tone.muted.hex == raw.muted.lowercased(), "\(label).muted")
        #expect(tone.text.hex == raw.text.lowercased(), "\(label).text")
        #expect(tone.dot.hex == raw.dot.lowercased(), "\(label).dot")
    }
}

private struct TokensFile: Decodable {
    let version: Int
    let defaultTheme: String
    let typography: TypographyFile
    let spacingPx: [String: Double]
    let radiusPx: RadiusFile
    let sizePx: SizeFile
    let themes: [String: ThemeFile]
}

private struct TypographyFile: Decodable {
    let sizePx: TypeSizeFile
    let lineHeight: LineHeightFile
    let maxLineLengthCh: Int
}

private struct TypeSizeFile: Decodable {
    let xs: Double
    let sm: Double
    let body: Double
    let bodyCompact: Double
    let code: Double
    let h4: Double
    let h3: Double
    let h2: Double
    let h1: Double
}

private struct LineHeightFile: Decodable {
    let tight: Double
    let heading: Double
    let ui: Double
    let code: Double
    let body: Double
}

private struct RadiusFile: Decodable {
    let none: Double
    let inner: Double
    let element: Double
    let container: Double
    let page: Double
    let full: Double
}

private struct SizeFile: Decodable {
    let controlMin: Double
    let controlLg: Double
    let borderWidth: Double
    let focusWidth: Double
    let focusOffset: Double
}

private struct ThemeFile: Decodable {
    let label: String
    let colorScheme: String
    let colors: ThemeColorsFile
}

private struct ThemeColorsFile: Decodable {
    let background: String
    let surface: String
    let surfaceAlt: String
    let surfacePopover: String
    let overlay: String
    let text: String
    let textStrong: String
    let textSecondary: String
    let textMuted: String
    let accent: String
    let accentText: String
    let accentMuted: String
    let onAccent: String
    let link: String
    let focus: String
    let border: String
    let borderEmphasized: String
    let borderControl: String
    let success: ToneFile
    let warning: ToneFile
    let danger: ToneFile
    let info: ToneFile
    let status: StatusFile

    enum CodingKeys: String, CodingKey {
        case background
        case surface
        case surfaceAlt = "surface-alt"
        case surfacePopover = "surface-popover"
        case overlay
        case text
        case textStrong = "text-strong"
        case textSecondary = "text-secondary"
        case textMuted = "text-muted"
        case accent
        case accentText = "accent-text"
        case accentMuted = "accent-muted"
        case onAccent = "on-accent"
        case link
        case focus
        case border
        case borderEmphasized = "border-emphasized"
        case borderControl = "border-control"
        case success
        case warning
        case danger
        case info
        case status
    }
}

private struct StatusFile: Decodable {
    let running: ToneFile
    let waitingForHuman: ToneFile
    let failed: ToneFile
    let done: ToneFile

    enum CodingKeys: String, CodingKey {
        case running
        case waitingForHuman = "waiting-for-human"
        case failed
        case done
    }
}

private struct ToneFile: Decodable {
    let solid: String
    let onSolid: String
    let muted: String
    let text: String
    let dot: String

    enum CodingKeys: String, CodingKey {
        case solid
        case onSolid = "on-solid"
        case muted
        case text
        case dot
    }
}
