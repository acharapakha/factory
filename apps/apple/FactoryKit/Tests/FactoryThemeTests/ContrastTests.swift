import Testing
import FactoryTheme

@Suite("WCAG contrast across all used pairs")
struct ContrastTests {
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

    @Test("All neutral surface text pairs reach 4.5:1 and controls reach 3:1 in both themes")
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
                        fg.contrastRatio(against: base) >= 4.5,
                        "\(id.rawValue): \(textName) on \(baseName) < 4.5:1"
                    )
                }
                #expect(
                    p.focus.contrastRatio(against: base) >= 3.0,
                    "\(id.rawValue): focus ring on \(baseName) < 3.0:1"
                )
                #expect(
                    p.borderControl.contrastRatio(against: base) >= 3.0,
                    "\(id.rawValue): borderControl on \(baseName) < 3.0:1"
                )
            }
            #expect(
                p.onAccent.contrastRatio(against: p.accent) >= 4.5,
                "\(id.rawValue): onAccent on accent < 4.5:1"
            )
            for (name, group) in [
                ("success", p.success),
                ("warning", p.warning),
                ("danger", p.danger),
                ("info", p.info),
            ] {
                #expect(
                    group.onSolid.contrastRatio(against: group.solid) >= 4.5,
                    "\(id.rawValue): \(name).onSolid on \(name).solid < 4.5:1"
                )
            }
        }
    }

    @Test("State chip, banner, card, empty state, and key-value pairs reach 4.5:1 in both themes")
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
                // Solid tone buttons / pills
                #expect(
                    theme.onSolidHex(tone).contrastRatio(against: theme.solidHex(tone)) >= 4.5,
                    "\(id.rawValue): \(tone) onSolid on solid < 4.5:1"
                )

                for (baseName, base) in bases {
                    // Key-value row toned value on neutral base
                    #expect(
                        theme.textHex(tone).contrastRatio(against: base) >= 4.5,
                        "\(id.rawValue): \(tone) text on \(baseName) < 4.5:1"
                    )
                    // Card tone stripe / tone mark on neutral base
                    #expect(
                        theme.markHex(tone).contrastRatio(against: base) >= 3.0,
                        "\(id.rawValue): \(tone) mark on \(baseName) < 3.0:1"
                    )

                    // State chip & banner composited tonal surface
                    let chipFill = theme.fillHex(tone).over(base)
                    #expect(
                        theme.textHex(tone).contrastRatio(against: chipFill) >= 4.5,
                        "\(id.rawValue): state chip \(tone) text on \(baseName) < 4.5:1"
                    )
                    #expect(
                        theme.markHex(tone).contrastRatio(against: chipFill) >= 3.0,
                        "\(id.rawValue): state chip \(tone) mark on \(baseName) < 3.0:1"
                    )
                    #expect(
                        p.textStrong.contrastRatio(against: chipFill) >= 4.5,
                        "\(id.rawValue): banner \(tone) title on \(baseName) < 4.5:1"
                    )
                    #expect(
                        p.text.contrastRatio(against: chipFill) >= 4.5,
                        "\(id.rawValue): banner \(tone) message on \(baseName) < 4.5:1"
                    )
                }
            }
        }
    }

    @Test("Every monospaced diff line kind reaches 4.5:1 for code, sign, and line numbers in both themes")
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
                    let bg: HexColor
                    let content: HexColor
                    let sign: HexColor
                    let gutter: HexColor

                    switch kind {
                    case .context:
                        bg = base
                        content = p.text
                        sign = p.textSecondary
                        gutter = p.textSecondary
                    case .added:
                        bg = theme.fillHex(.success).over(base)
                        content = p.textStrong
                        sign = theme.textHex(.success)
                        gutter = p.text
                    case .removed:
                        bg = theme.fillHex(.danger).over(base)
                        content = p.textStrong
                        sign = theme.textHex(.danger)
                        gutter = p.text
                    case .hunk:
                        bg = p.surfaceAlt
                        content = theme.textHex(.info)
                        sign = theme.textHex(.info)
                        gutter = p.textSecondary
                    case .notice:
                        bg = theme.fillHex(.attention).over(base)
                        content = p.textStrong
                        sign = theme.textHex(.attention)
                        gutter = p.text
                    }

                    #expect(
                        content.contrastRatio(against: bg) >= 4.5,
                        "\(id.rawValue): diff \(kind) content on \(baseName) < 4.5:1"
                    )
                    #expect(
                        sign.contrastRatio(against: bg) >= 4.5,
                        "\(id.rawValue): diff \(kind) sign on \(baseName) < 4.5:1"
                    )
                    #expect(
                        gutter.contrastRatio(against: bg) >= 4.5,
                        "\(id.rawValue): diff \(kind) gutter on \(baseName) < 4.5:1"
                    )
                }
            }
        }
    }
}
