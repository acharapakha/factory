#!/usr/bin/env python3
"""Generate FactoryTheme Swift tokens from apps/apple/tokens.json.

Every key in apps/apple/tokens.json must be recognized and emitted into Swift;
unknown or missing keys fail generation so token drift cannot hide.

Usage:
    python3 apps/apple/scripts/generate-tokens.py           # write GeneratedTokens.swift
    python3 apps/apple/scripts/generate-tokens.py --check   # exit 1 if out of sync
    python3 apps/apple/scripts/generate-tokens.py --stdout  # print generated Swift
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

APPLE_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INPUT = APPLE_ROOT / "tokens.json"
DEFAULT_OUTPUT = (
    APPLE_ROOT
    / "FactoryKit"
    / "Sources"
    / "FactoryTheme"
    / "GeneratedTokens.swift"
)


def require_exact_keys(mapping: dict, expected: set[str], path: str) -> None:
    actual = set(mapping.keys())
    extra = sorted(actual - expected)
    missing = sorted(expected - actual)
    if missing or extra:
        parts = []
        if missing:
            parts.append(f"missing keys: {missing}")
        if extra:
            parts.append(f"unsupported keys: {extra}")
        raise ValueError(f"{path}: {', '.join(parts)}")


def parse_hex(value: str) -> tuple[str, int, int, int, int]:
    raw = value.strip()
    if not raw.startswith("#"):
        raise ValueError(f"Expected hex color starting with '#': {value!r}")
    digits = raw[1:]
    if len(digits) not in (6, 8):
        raise ValueError(f"Expected 6- or 8-digit hex color: {value!r}")
    r = int(digits[0:2], 16)
    g = int(digits[2:4], 16)
    b = int(digits[4:6], 16)
    a = int(digits[6:8], 16) if len(digits) == 8 else 255
    return "#" + digits.lower(), r, g, b, a


def swift_hex(value: str) -> str:
    normalized, r, g, b, a = parse_hex(value)
    return f'HexColor(hex: "{normalized}", r: {r}, g: {g}, b: {b}, a: {a})'


def swift_string(value: str) -> str:
    escaped = value.replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def swift_color_scheme(value: str, path: str) -> str:
    if value == "dark":
        return ".dark"
    if value == "light":
        return ".light"
    raise ValueError(f"{path}: expected 'dark' or 'light', got {value!r}")


def swift_tone(group: dict[str, str], indent: str, path: str) -> str:
    require_exact_keys(group, {"solid", "on-solid", "muted", "text", "dot"}, path)
    return "\n".join([
        "TonePalette(",
        f"{indent}    solid: {swift_hex(group['solid'])},",
        f"{indent}    onSolid: {swift_hex(group['on-solid'])},",
        f"{indent}    muted: {swift_hex(group['muted'])},",
        f"{indent}    text: {swift_hex(group['text'])},",
        f"{indent}    dot: {swift_hex(group['dot'])}",
        f"{indent})",
    ])


def swift_theme(name: str, theme: dict, path: str) -> str:
    require_exact_keys(theme, {"label", "colorScheme", "colors"}, path)
    colors = theme["colors"]
    require_exact_keys(
        colors,
        {
            "background",
            "surface",
            "surface-alt",
            "surface-popover",
            "overlay",
            "text",
            "text-strong",
            "text-secondary",
            "text-muted",
            "accent",
            "accent-text",
            "accent-muted",
            "on-accent",
            "link",
            "focus",
            "border",
            "border-emphasized",
            "border-control",
            "success",
            "warning",
            "danger",
            "info",
            "status",
        },
        f"{path}.colors",
    )
    status = colors["status"]
    require_exact_keys(
        status,
        {"running", "waiting-for-human", "failed", "done"},
        f"{path}.colors.status",
    )

    indent = "        "
    fields = [
        ("label", swift_string(theme["label"])),
        ("colorScheme", swift_color_scheme(theme["colorScheme"], f"{path}.colorScheme")),
        ("background", swift_hex(colors["background"])),
        ("surface", swift_hex(colors["surface"])),
        ("surfaceAlt", swift_hex(colors["surface-alt"])),
        ("surfacePopover", swift_hex(colors["surface-popover"])),
        ("overlay", swift_hex(colors["overlay"])),
        ("text", swift_hex(colors["text"])),
        ("textStrong", swift_hex(colors["text-strong"])),
        ("textSecondary", swift_hex(colors["text-secondary"])),
        ("textMuted", swift_hex(colors["text-muted"])),
        ("accent", swift_hex(colors["accent"])),
        ("accentText", swift_hex(colors["accent-text"])),
        ("accentMuted", swift_hex(colors["accent-muted"])),
        ("onAccent", swift_hex(colors["on-accent"])),
        ("link", swift_hex(colors["link"])),
        ("focus", swift_hex(colors["focus"])),
        ("border", swift_hex(colors["border"])),
        ("borderEmphasized", swift_hex(colors["border-emphasized"])),
        ("borderControl", swift_hex(colors["border-control"])),
        ("success", swift_tone(colors["success"], indent, f"{path}.colors.success")),
        ("warning", swift_tone(colors["warning"], indent, f"{path}.colors.warning")),
        ("danger", swift_tone(colors["danger"], indent, f"{path}.colors.danger")),
        ("info", swift_tone(colors["info"], indent, f"{path}.colors.info")),
        ("statusRunning", swift_tone(status["running"], indent, f"{path}.colors.status.running")),
        (
            "statusWaitingForHuman",
            swift_tone(status["waiting-for-human"], indent, f"{path}.colors.status.waiting-for-human"),
        ),
        ("statusFailed", swift_tone(status["failed"], indent, f"{path}.colors.status.failed")),
        ("statusDone", swift_tone(status["done"], indent, f"{path}.colors.status.done")),
    ]
    lines = [f"    public static let {name} = ThemePalette("]
    for index, (field, value) in enumerate(fields):
        comma = "," if index < len(fields) - 1 else ""
        lines.append(f"{indent}{field}: {value}{comma}")
    lines.append("    )")
    return "\n".join(lines)


def fmt_float(value: int | float) -> str:
    num = float(value)
    return f"{num:.1f}" if num.is_integer() else f"{num:g}"


def render(tokens: dict) -> str:
    require_exact_keys(
        tokens,
        {"version", "defaultTheme", "typography", "spacingPx", "radiusPx", "sizePx", "themes"},
        "tokens",
    )
    typo = tokens["typography"]
    require_exact_keys(typo, {"sizePx", "lineHeight", "maxLineLengthCh"}, "tokens.typography")
    size_px = typo["sizePx"]
    require_exact_keys(
        size_px,
        {"xs", "sm", "body", "bodyCompact", "code", "h4", "h3", "h2", "h1"},
        "tokens.typography.sizePx",
    )
    line_height = typo["lineHeight"]
    require_exact_keys(
        line_height,
        {"tight", "heading", "ui", "code", "body"},
        "tokens.typography.lineHeight",
    )
    spacing = tokens["spacingPx"]
    require_exact_keys(
        spacing,
        {"0", "1", "2", "3", "4", "card", "6", "8", "10", "12"},
        "tokens.spacingPx",
    )
    radius = tokens["radiusPx"]
    require_exact_keys(
        radius,
        {"none", "inner", "element", "container", "page", "full"},
        "tokens.radiusPx",
    )
    size = tokens["sizePx"]
    require_exact_keys(
        size,
        {"controlMin", "controlLg", "borderWidth", "focusWidth", "focusOffset"},
        "tokens.sizePx",
    )
    themes = tokens["themes"]
    require_exact_keys(themes, {"solarized-dark", "paper"}, "tokens.themes")

    return f"""// Generated from apps/apple/tokens.json by apps/apple/scripts/generate-tokens.py.
// Do not edit by hand; re-run `python3 apps/apple/scripts/generate-tokens.py`.

import Foundation
import SwiftUI

public struct HexColor: Sendable, Equatable, Hashable {{
    public let hex: String
    public let r: UInt8
    public let g: UInt8
    public let b: UInt8
    public let a: UInt8

    public init(hex: String, r: UInt8, g: UInt8, b: UInt8, a: UInt8 = 255) {{
        self.hex = hex
        self.r = r
        self.g = g
        self.b = b
        self.a = a
    }}

    public var color: Color {{
        Color(
            .sRGB,
            red: Double(r) / 255.0,
            green: Double(g) / 255.0,
            blue: Double(b) / 255.0,
            opacity: Double(a) / 255.0
        )
    }}

    public var relativeLuminance: Double {{
        func channel(_ c: UInt8) -> Double {{
            let v = Double(c) / 255.0
            return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }}
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }}

    /// Alpha-composites this color over an opaque base color.
    public func over(_ base: HexColor) -> HexColor {{
        let alpha = Double(a) / 255.0
        func mix(_ top: UInt8, _ bottom: UInt8) -> UInt8 {{
            UInt8((Double(top) * alpha + Double(bottom) * (1.0 - alpha)).rounded())
        }}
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
    }}

    /// WCAG 2.1 contrast ratio against another opaque color.
    public func contrastRatio(against other: HexColor) -> Double {{
        let l1 = max(relativeLuminance, other.relativeLuminance)
        let l2 = min(relativeLuminance, other.relativeLuminance)
        return (l1 + 0.05) / (l2 + 0.05)
    }}
}}

public struct TonePalette: Sendable, Equatable, Hashable {{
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
    ) {{
        self.solid = solid
        self.onSolid = onSolid
        self.muted = muted
        self.text = text
        self.dot = dot
    }}
}}

public struct ThemePalette: Sendable, Equatable, Hashable {{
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
}}

public enum GeneratedTokens {{
    public static let version: Int = {int(tokens["version"])}
    public static let defaultThemeKey: String = {swift_string(tokens["defaultTheme"])}

    public enum Typography {{
        public static let xs: CGFloat = {fmt_float(size_px["xs"])}
        public static let sm: CGFloat = {fmt_float(size_px["sm"])}
        public static let body: CGFloat = {fmt_float(size_px["body"])}
        public static let bodyCompact: CGFloat = {fmt_float(size_px["bodyCompact"])}
        public static let code: CGFloat = {fmt_float(size_px["code"])}
        public static let h4: CGFloat = {fmt_float(size_px["h4"])}
        public static let h3: CGFloat = {fmt_float(size_px["h3"])}
        public static let h2: CGFloat = {fmt_float(size_px["h2"])}
        public static let h1: CGFloat = {fmt_float(size_px["h1"])}

        public static let lineHeightTight: CGFloat = {fmt_float(line_height["tight"])}
        public static let lineHeightHeading: CGFloat = {fmt_float(line_height["heading"])}
        public static let lineHeightUI: CGFloat = {fmt_float(line_height["ui"])}
        public static let lineHeightCode: CGFloat = {fmt_float(line_height["code"])}
        public static let lineHeightBody: CGFloat = {fmt_float(line_height["body"])}

        public static let maxLineLengthCh: Int = {int(typo["maxLineLengthCh"])}
    }}

    public enum Spacing {{
        public static let s0: CGFloat = {fmt_float(spacing["0"])}
        public static let s1: CGFloat = {fmt_float(spacing["1"])}
        public static let s2: CGFloat = {fmt_float(spacing["2"])}
        public static let s3: CGFloat = {fmt_float(spacing["3"])}
        public static let s4: CGFloat = {fmt_float(spacing["4"])}
        public static let card: CGFloat = {fmt_float(spacing["card"])}
        public static let s6: CGFloat = {fmt_float(spacing["6"])}
        public static let s8: CGFloat = {fmt_float(spacing["8"])}
        public static let s10: CGFloat = {fmt_float(spacing["10"])}
        public static let s12: CGFloat = {fmt_float(spacing["12"])}
    }}

    public enum Radius {{
        public static let none: CGFloat = {fmt_float(radius["none"])}
        public static let inner: CGFloat = {fmt_float(radius["inner"])}
        public static let element: CGFloat = {fmt_float(radius["element"])}
        public static let container: CGFloat = {fmt_float(radius["container"])}
        public static let page: CGFloat = {fmt_float(radius["page"])}
        public static let full: CGFloat = {fmt_float(radius["full"])}
    }}

    public enum Size {{
        public static let controlMin: CGFloat = {fmt_float(size["controlMin"])}
        public static let controlLg: CGFloat = {fmt_float(size["controlLg"])}
        public static let borderWidth: CGFloat = {fmt_float(size["borderWidth"])}
        public static let focusWidth: CGFloat = {fmt_float(size["focusWidth"])}
        public static let focusOffset: CGFloat = {fmt_float(size["focusOffset"])}
    }}

{swift_theme("solarizedDark", themes["solarized-dark"], "tokens.themes.solarized-dark")}

{swift_theme("paper", themes["paper"], "tokens.themes.paper")}
}}
"""


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate Swift theme tokens from tokens.json.")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="Path to tokens.json")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Path to GeneratedTokens.swift")
    parser.add_argument("--check", action="store_true", help="Exit non-zero if output differs from generated text")
    parser.add_argument("--stdout", action="store_true", help="Print generated Swift to stdout instead of writing")
    args = parser.parse_args(argv)

    tokens = json.loads(args.input.read_text(encoding="utf-8"))
    generated = render(tokens)

    if args.stdout:
        sys.stdout.write(generated)
        return 0

    if args.check:
        if not args.output.exists():
            print(f"Missing generated file: {args.output}", file=sys.stderr)
            return 1
        current = args.output.read_text(encoding="utf-8")
        if current != generated:
            print(
                f"{args.output} is out of date with {args.input}. "
                "Re-run `python3 apps/apple/scripts/generate-tokens.py`.",
                file=sys.stderr,
            )
            return 1
        return 0

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(generated, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
