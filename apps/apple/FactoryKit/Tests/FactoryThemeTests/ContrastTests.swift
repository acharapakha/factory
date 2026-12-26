import Testing
import FactoryTheme

@Suite("WCAG contrast across all used pairs")
struct ContrastTests {
    /// WCAG 2.1 AA minimum for normal text.
    private static let textMinimum = 4.5
    /// WCAG 2.1 AA minimum for non-text UI components (focus rings, control borders, tone marks).
    private static let nonTextMinimum = 3.0

    @Test("HexColor luminance, compositing, and contrast math match WCAG 2.1")
    func contrastMath() {
        let black = HexColor(hex: "#000000", r: 0, g: 0, b: 0)
        let white = HexColor(hex: "#ffffff", r: 255, g: 255, b: 255)

        #expect(abs(black.contrastRatio(against: white) - 21.0) < 0.01)
        #expect(abs(white.contrastRatio(against: white) - 1.0) < 0.001)

        let halfWhite = HexColor(hex: "#ffffff80", r: 255, g: 255, b: 255, a: 128)
        let mixed = halfWhite.over(black)
        #expect(mixed.r == 128 && mixed.g == 128 && mixed.b == 128 && mixed.a == 255)
    }

    @Test("All neutral surface text pairs reach 4.5:1 and non-text rings/borders reach 3:1 in both themes")
    func neutralSurfaces() {
        for id in FactoryThemeID.allCases {
            let p = FactoryTheme(id: id).palette
            let bases: [(String, HexColor)] = [
                ("background", p.background),
                ("surface", p.surface),
                ("surfaceAlt", p.surfaceAlt),
                ("surfacePopover", p.surfacePopover),
            ]
            let texts: [(String, HexColor)] = [
                ("text", p.text),
                ("textStrong", p.textStrong),
                ("textSecondary", p.textSecondary),
                ("textMuted", p.textMuted),
                ("accentText", p.accentText),
                ("link", p.link),
            ]
            for (baseName, base) in bases {
                for (textName, fg) in texts {
                    #expect(
                        fg.contrastRatio(against: base) >= Self.textMinimum,
                        "\(id.rawValue): text \(textName) on \(baseName) < 4.5:1"
                    )
                }
                #expect(
                    p.focus.contrastRatio(against: base) >= Self.nonTextMinimum,
                    "\(id.rawValue): non-text focus ring on \(baseName) < 3.0:1"
                )
                #expect(
                    p.borderControl.contrastRatio(against: base) >= Self.nonTextMinimum,
                    "\(id.rawValue): non-text borderControl on \(baseName) < 3.0:1"
                )
            }
            #expect(
                p.onAccent.contrastRatio(against: p.accent) >= Self.textMinimum,
                "\(id.rawValue): text onAccent on accent < 4.5:1"
            )
            for (name, group) in [
                ("success", p.success),
                ("warning", p.warning),
                ("danger", p.danger),
                ("info", p.info),
            ] {
                #expect(
                    group.onSolid.contrastRatio(against: group.solid) >= Self.textMinimum,
                    "\(id.rawValue): text \(name).onSolid on \(name).solid < 4.5:1"
                )
            }
        }
    }

    @Test("State chip, banner, card, empty state, and key-value text reach 4.5:1 and marks reach 3:1")
    func componentColorPairs() {
        for id in FactoryThemeID.allCases {
            let theme = FactoryTheme(id: id)
            let p = theme.palette
            let bases: [(String, HexColor)] = [
                ("background", p.background),
                ("surface", p.surface),
                ("surfaceAlt", p.surfaceAlt),
            ]

            for tone in FactoryTone.allCases {
                let colors = theme.colors(for: tone)

                // Solid tone text on solid fill (text >= 4.5:1)
                #expect(
                    colors.onSolidToken.contrastRatio(against: colors.solidToken) >= Self.textMinimum,
                    "\(id.rawValue): text \(tone) onSolid on solid < 4.5:1"
                )

                for (baseName, base) in bases {
                    // Key-value row toned text on neutral base (text >= 4.5:1)
                    #expect(
                        colors.textToken.contrastRatio(against: base) >= Self.textMinimum,
                        "\(id.rawValue): text \(tone) on \(baseName) < 4.5:1"
                    )
                    // Card tone stripe / tone mark on neutral base (non-text >= 3.0:1)
                    #expect(
                        colors.markToken.contrastRatio(against: base) >= Self.nonTextMinimum,
                        "\(id.rawValue): non-text \(tone) mark on \(baseName) < 3.0:1"
                    )

                    // State chip, banner, and empty-state emblem over composited fill
                    let compositedFill = colors.fillToken.over(base)
                    #expect(
                        colors.textToken.contrastRatio(against: compositedFill) >= Self.textMinimum,
                        "\(id.rawValue): text state chip \(tone) on \(baseName) < 4.5:1"
                    )
                    #expect(
                        colors.markToken.contrastRatio(against: compositedFill) >= Self.nonTextMinimum,
                        "\(id.rawValue): non-text \(tone) mark on composited fill over \(baseName) < 3.0:1"
                    )
                    #expect(
                        p.textStrong.contrastRatio(against: compositedFill) >= Self.textMinimum,
                        "\(id.rawValue): text banner \(tone) title on \(baseName) < 4.5:1"
                    )
                    #expect(
                        p.text.contrastRatio(against: compositedFill) >= Self.textMinimum,
                        "\(id.rawValue): text banner \(tone) message on \(baseName) < 4.5:1"
                    )
                }
            }
        }
    }

    @Test("Every rendered diff line color set reaches 4.5:1 for code, sign, and line numbers in both themes")
    func diffLinePairs() {
        for id in FactoryThemeID.allCases {
            let theme = FactoryTheme(id: id)
            let p = theme.palette
            let bases: [(String, HexColor)] = [
                ("background", p.background),
                ("surface", p.surface),
                ("surfaceAlt", p.surfaceAlt),
            ]

            for (baseName, base) in bases {
                for kind in FactoryDiffLine.Kind.allCases {
                    let colors = theme.diffLineColors(for: kind)
                    let bg = colors.resolvedBackground(over: base)

                    #expect(
                        colors.contentToken.contrastRatio(against: bg) >= Self.textMinimum,
                        "\(id.rawValue): text diff \(kind) content on \(baseName) < 4.5:1"
                    )
                    #expect(
                        colors.signToken.contrastRatio(against: bg) >= Self.textMinimum,
                        "\(id.rawValue): text diff \(kind) sign on \(baseName) < 4.5:1"
                    )
                    #expect(
                        colors.gutterToken.contrastRatio(against: bg) >= Self.textMinimum,
                        "\(id.rawValue): text diff \(kind) gutter on \(baseName) < 4.5:1"
                    )
                }
            }
        }
    }
}
