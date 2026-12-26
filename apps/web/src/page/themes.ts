import { type DefinedTheme, defineTheme, generateThemeCSS } from "@astryxdesign/core/theme";
import rawTokens from "./tokens.json" with { type: "json" };

export type TokensFile = typeof rawTokens;
export type ThemeId = keyof TokensFile["themes"];
export type ThemeSpec = TokensFile["themes"][ThemeId];

export const tokens: TokensFile = rawTokens;
export const THEME_IDS = ["solarized-dark", "paper"] as const satisfies readonly ThemeId[];
export const DEFAULT_THEME_ID: ThemeId = "solarized-dark";
export const THEME_STORAGE_KEY = "board-theme";

export function isThemeId(value: string | null | undefined): value is ThemeId {
  return value === "solarized-dark" || value === "paper";
}

interface Tone {
  readonly muted: string;
  readonly text: string;
  readonly dot: string;
}
export interface CardTint {
  readonly fill: string;
  readonly edge: string;
  readonly word: string;
}
export type CardTintName = "quiet" | "failed" | "needs-you" | "waiting" | "working" | "ready";

function channels(hex: string): readonly [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

/** Lays `part` of a colour over an opaque one; an 8-digit hex token's own alpha counts too. */
export function over(color: string, base: string, part = 1): string {
  const alpha = (color.length === 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1) * part;
  const [cr, cg, cb] = channels(color);
  const [br, bg, bb] = channels(base);
  const mix = (top: number, bottom: number) =>
    Math.round(top * alpha + bottom * (1 - alpha))
      .toString(16)
      .padStart(2, "0");
  return `#${mix(cr, br)}${mix(cg, bg)}${mix(cb, bb)}`;
}

function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const luminance = (hex: string) => {
    const [r, g, b] = channels(hex).map((channel) => {
      const srgb = channel / 255;
      return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [l1, l2] = [luminance(foregroundHex), luminance(backgroundHex)];
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Soft card fills, borders and state words derived from the theme's semantic tokens. */
export function cardTints(c: ThemeSpec["colors"], isDark: boolean): Readonly<Record<CardTintName, CardTint>> {
  const tint = (tone: Tone, fillPart: number, edgePart: number, base = c.surface): CardTint => {
    const fill = over(tone.muted, base, fillPart);
    return { fill, edge: over(tone.dot, fill, edgePart), word: tone.text };
  };
  // Gold over a dark blue surface shifts green toward Ready; warming it slightly keeps it gold.
  const warm = isDark ? over(c.status.failed.muted, c.surface, 0.75) : c.surface;
  return {
    quiet: { fill: over(c.surface, c.background, 0.6), edge: c.border, word: c["text-secondary"] },
    failed: tint(c.status.failed, 1.2, 0.6),
    "needs-you": tint(c.status["waiting-for-human"], 1.1, 0.45, warm),
    waiting: tint(c.info, 0.45, 0.16),
    working: tint(c.status.running, 0.5, 0.18),
    ready: tint(c.status.done, 0.28, 0.3),
  };
}

function joinFontStack(fonts: readonly string[]): string {
  return fonts.map((font) => (font.includes(" ") ? `"${font}"` : font)).join(", ");
}

function derivedPalette(spec: ThemeSpec) {
  const c = spec.colors;
  const isDark = spec.colorScheme === "dark";
  const tints = cardTints(c, isDark);
  return {
    isDark,
    tints,
    cardLink: isDark ? over(c["text-strong"], c.link, 0.55) : c.link,
    cardRed: isDark ? over(c["text-strong"], c.danger.text, 0.45) : c.danger.text,
    cardFocus: isDark ? c.status["waiting-for-human"].text : c.focus,
  };
}

function defineRawTheme(id: ThemeId, spec: ThemeSpec): DefinedTheme {
  const c = spec.colors;
  const { isDark, tints, cardLink, cardRed, cardFocus } = derivedPalette(spec);
  const bodyFont = joinFontStack(tokens.typography.fontFamily.body);
  const headingFont = joinFontStack(tokens.typography.fontFamily.heading);
  const codeFont = joinFontStack(tokens.typography.fontFamily.code);
  const rem = (px: number) => `${px / tokens.typography.sizePx.body}rem`;

  return defineTheme({
    name: id,
    tokens: {
      "--color-background-body": c.background,
      "--color-background-surface": c.surface,
      "--color-background-card": c.surface,
      "--color-background-popover": c["surface-popover"],
      "--color-background-muted": c["surface-alt"],
      "--color-background-inverted": c["text-strong"],
      "--color-background-error-inverted": c.danger.solid,
      "--color-overlay": c.overlay,
      "--color-overlay-hover": withAlpha(c["text-strong"], isDark ? 0.08 : 0.05),
      "--color-overlay-pressed": withAlpha(c["text-strong"], isDark ? 0.14 : 0.1),
      "--color-neutral": c["surface-alt"],
      "--color-shadow": withAlpha(isDark ? c.background : c["text-strong"], isDark ? 0.45 : 0.08),
      "--color-skeleton": c["border-emphasized"],
      "--color-track": c["border-emphasized"],
      "--color-tint-hover": c["text-strong"],

      "--color-text-primary": c.text,
      "--color-text-secondary": c["text-secondary"],
      "--color-text-disabled": c["text-muted"],
      "--color-text-accent": c["accent-text"],
      "--color-icon-primary": c.text,
      "--color-icon-secondary": c["text-secondary"],
      "--color-icon-disabled": c["text-muted"],
      "--color-icon-accent": c["accent-text"],
      "--color-on-dark": tokens.themes["solarized-dark"].colors["text-strong"],
      "--color-on-light": tokens.themes.paper.colors["text-strong"],

      "--color-accent": c.accent,
      "--color-accent-muted": c["accent-muted"],
      "--color-on-accent": c["on-accent"],

      "--color-border": c.border,
      "--color-border-emphasized": c["border-emphasized"],
      "--color-border-control": c["border-control"],
      "--border-width": `${tokens.sizePx.borderWidth}px`,

      "--color-info": c.info.solid,
      "--color-info-muted": c.info.muted,
      "--color-on-info": c.info["on-solid"],
      "--color-text-info": c.info.text,
      "--color-icon-info": c.info.dot,
      "--color-border-info": c.info.dot,
      "--color-on-info-muted": c.info.text,

      "--color-success": c.success.solid,
      "--color-success-muted": c.success.muted,
      "--color-on-success": c.success["on-solid"],
      "--color-text-success": c.success.text,
      "--color-icon-success": c.success.dot,
      "--color-border-success": c.success.dot,
      "--color-on-success-muted": c.success.text,

      "--color-warning": c.warning.solid,
      "--color-warning-muted": tints["needs-you"].fill,
      "--color-on-warning": c.warning["on-solid"],
      "--color-text-warning": c.status["waiting-for-human"].text,
      "--color-icon-warning": c.status["waiting-for-human"].text,
      "--color-border-warning": c.warning.solid,
      "--color-on-warning-muted": c.status["waiting-for-human"].text,

      "--color-error": c.danger.solid,
      "--color-error-muted": c.danger.muted,
      "--color-on-error": c.danger["on-solid"],
      "--color-text-error": c.danger.text,
      "--color-icon-error": c.danger.dot,
      "--color-border-error": c.danger.dot,
      "--color-on-error-muted": c.danger.text,

      "--focus-outline-width": "3px",
      "--focus-outline-style": "solid",
      "--focus-outline-color": c.focus,
      "--focus-outline-offset": `${tokens.sizePx.focusOffset}px`,

      "--radius-none": `${tokens.radiusPx.none}px`,
      "--radius-inner": `${tokens.radiusPx.inner}px`,
      "--radius-element": `${tokens.radiusPx.element}px`,
      "--radius-container": `${tokens.radiusPx.container}px`,
      "--radius-page": `${tokens.radiusPx.page}px`,
      "--radius-full": `${tokens.radiusPx.full}px`,

      "--size-element-sm": `${tokens.sizePx.controlSm}px`,
      "--size-element-md": `${tokens.sizePx.controlMd}px`,
      "--size-element-lg": `${tokens.sizePx.controlLg}px`,

      "--font-family-body": bodyFont,
      "--font-family-heading": headingFont,
      "--font-family-code": codeFont,
      "--text-body-size": rem(tokens.typography.sizePx.body),
      "--text-body-leading": `${tokens.typography.lineHeight.body}`,
      "--text-label-size": "1rem",
      "--text-supporting-size": "0.9rem",
    },
    localTokens: {
      "--strong": c["text-strong"],
      "--link": c.link,
      "--card-link": cardLink,
      "--card-red": cardRed,
      "--card-focus": cardFocus,
      "--queue-line": c["text-secondary"],
      "--state-unknown-edge": c["border-control"],
      "--state-unknown-word": c.text,
      ...Object.fromEntries(
        Object.entries(tints).flatMap(([state, card]) => [
          [`--state-${state}-fill`, card.fill],
          [`--state-${state}-edge`, card.edge],
          [`--state-${state}-word`, card.word],
        ]),
      ),
    },
    components: {
      button: {
        base: {
          transitionProperty: "background-image, opacity, transform",
        },
        "variant:secondary": {
          backgroundColor: "var(--color-background-surface)",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--color-border-control)",
          color: "var(--strong)",
        },
      },
      "segmented-control": {
        base: {
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--color-border)",
        },
      },
      "segmented-control-item": {
        base: {
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "transparent",
          transitionDuration: "0s",
        },
        "selected:selected": {
          backgroundColor: "var(--color-background-popover)",
          borderColor: "var(--color-border-control)",
          color: "var(--strong)",
        },
      },
    },
  });
}

const rawThemes: Readonly<Record<ThemeId, DefinedTheme>> = {
  "solarized-dark": defineRawTheme("solarized-dark", tokens.themes["solarized-dark"]),
  paper: defineRawTheme("paper", tokens.themes.paper),
};

/** Pre-built Astryx themes: their CSS lives in tokens.css so `<Theme>` never injects an inline `<style>` tag. */
export const astryxThemes: Readonly<Record<ThemeId, DefinedTheme>> = {
  "solarized-dark": { ...rawThemes["solarized-dark"], __built: true },
  paper: { ...rawThemes.paper, __built: true },
};

/** Emits the pre-compiled stylesheet for both Astryx themes using Astryx's own rule generator. */
export function buildTokensCss(): string {
  const indent = (block: string) => block.replace(/^(.+)$/gm, "  $1");
  const proseBlocks: string[] = [];
  const componentBlocks: string[] = [];
  for (const id of THEME_IDS) {
    const { prose, component } = generateThemeCSS(rawThemes[id]);
    if (prose) proseBlocks.push(indent(prose));
    if (component) componentBlocks.push(indent(component));
  }
  return [
    "/* Generated from tokens.json via Astryx generateThemeCSS. */",
    "@layer reset, astryx-base, astryx-theme;",
    "",
    "@layer reset {",
    proseBlocks.join("\n\n"),
    "}",
    "",
    "@layer astryx-theme {",
    componentBlocks.join("\n\n"),
    "}",
    "",
  ].join("\n");
}

/** External render-blocking `<head>` script so a stored choice applies before the first paint without inline script. */
export function themeBootScript(): string {
  const table = Object.fromEntries(
    THEME_IDS.map((id) => [id, { scheme: tokens.themes[id].colorScheme, color: tokens.themes[id].themeColor }]),
  );
  return [
    `const themes = ${JSON.stringify(table)};`,
    `let id = ${JSON.stringify(DEFAULT_THEME_ID)};`,
    "try {",
    `  const stored = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});`,
    "  if (stored && Object.hasOwn(themes, stored)) id = stored;",
    "} catch {}",
    "const chosen = themes[id];",
    "const root = document.documentElement;",
    "root.dataset.theme = chosen.scheme;",
    "root.dataset.astryxTheme = id;",
    "const scheme = document.querySelector('meta[name=\"color-scheme\"]');",
    'if (scheme) scheme.setAttribute("content", chosen.scheme);',
    "const color = document.querySelector('meta[name=\"theme-color\"]');",
    'if (color) color.setAttribute("content", chosen.color);',
    "",
  ].join("\n");
}

export interface ContrastPair {
  readonly themeId: ThemeId;
  readonly label: string;
  readonly fg: string;
  readonly bg: string;
  readonly kind: "text" | "ui";
}

/** Every foreground/background pair that the board's CSS and Astryx controls draw in either theme. */
export function themePairs(): readonly ContrastPair[] {
  const pairs: ContrastPair[] = [];
  for (const themeId of THEME_IDS) {
    const spec = tokens.themes[themeId];
    const c = spec.colors;
    const { tints, cardLink, cardRed, cardFocus } = derivedPalette(spec);
    const add = (label: string, fg: string, bg: string, kind: "text" | "ui" = "text") =>
      pairs.push({ themeId, label, fg, bg, kind });

    for (const [surfaceName, bg] of [
      ["background", c.background],
      ["surface", c.surface],
      ["surface-alt", c["surface-alt"]],
      ["surface-popover", c["surface-popover"]],
    ] as const) {
      add(`text on ${surfaceName}`, c.text, bg);
      add(`text-strong on ${surfaceName}`, c["text-strong"], bg);
      add(`text-secondary on ${surfaceName}`, c["text-secondary"], bg);
      add(`text-muted on ${surfaceName}`, c["text-muted"], bg);
      add(`accent-text on ${surfaceName}`, c["accent-text"], bg);
      add(`link on ${surfaceName}`, c.link, bg);
      add(`focus on ${surfaceName}`, c.focus, bg, "ui");
      add(`border-control on ${surfaceName}`, c["border-control"], bg, "ui");
    }

    add("primary button on-accent on accent", c["on-accent"], c.accent);
    add("secondary button strong on surface", c["text-strong"], c.surface);
    add("segmented unselected on surface-alt", c["text-secondary"], c["surface-alt"]);
    add("segmented selected on surface-popover", c["text-strong"], c["surface-popover"]);
    add("problem text on background", c.status["waiting-for-human"].text, c.background);
    add("critical red on background", cardRed, c.background);
    add("banner warning text on warning-muted", c.status["waiting-for-human"].text, tints["needs-you"].fill);
    add("warning box text on needs-you fill", c.text, tints["needs-you"].fill);
    add("warning box strong on needs-you fill", c["text-strong"], tints["needs-you"].fill);
    add("diff + text on working fill", c.text, tints.working.fill);
    add("diff - text on failed fill", c.text, tints.failed.fill);
    add("diff @ text on quiet fill", c.info.text, tints.quiet.fill);
    add("diff ! strong on needs-you fill", c["text-strong"], tints["needs-you"].fill);

    for (const [state, card] of Object.entries(tints)) {
      add(`card ${state} word on fill`, card.word, card.fill);
      add(`card ${state} word on background`, card.word, c.background);
      add(`card ${state} text on fill`, c.text, card.fill);
      add(`card ${state} strong on fill`, c["text-strong"], card.fill);
      add(`card ${state} link on fill`, cardLink, card.fill);
      add(`card ${state} red on fill`, cardRed, card.fill);
      add(`card ${state} focus on fill`, cardFocus, card.fill, "ui");
    }
  }
  return pairs;
}
