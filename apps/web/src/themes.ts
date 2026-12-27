import { defineTheme, generateThemeCSS } from "@astryxdesign/core/theme";
// Astryx ships its tooltip positioning rules beside Layer but doesn't export them from its entry point.
import { slideRulesCss } from "../node_modules/@astryxdesign/core/dist/Layer/layerSlideRules.js";
import tokens from "../tokens.json" with { type: "json" };

type Colors = (typeof tokens.themes)[keyof typeof tokens.themes]["colors"];

function channels(hex: string): readonly [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

/** Lays `part` of a colour over an opaque one; an 8-digit hex token's own alpha counts too. */
function over(color: string, base: string, part = 1): string {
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

/** Soft card fills, borders and state words derived from the theme's semantic tokens. */
function cardTints(c: Colors, isDark: boolean) {
  const tint = (tone: Colors["info"], fillPart: number, edgePart: number, base = c.surface) => {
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

function rules(name: string, c: Colors, dark: boolean) {
  const { typography, sizePx, radiusPx, spacingPx } = tokens;
  const { sizePx: font, lineHeight, fontFamily } = typography;
  const stack = (names: string[]) => names.map((s) => (s.includes(" ") ? JSON.stringify(s) : s)).join(", ");
  const rem = (px: number) => `${px / font.body}rem`;
  const tints = cardTints(c, dark);
  const border = { borderWidth: "var(--border-width)", borderStyle: "solid" };
  return generateThemeCSS(
    defineTheme({
      name,
      tokens: {
        "--color-background-body": c.background,
        "--color-background-surface": c.surface,
        "--color-background-popover": c["surface-popover"],
        "--color-neutral": c["surface-alt"],
        "--color-overlay-hover": withAlpha(c["text-strong"], dark ? 0.08 : 0.05),
        "--color-overlay-pressed": withAlpha(c["text-strong"], dark ? 0.14 : 0.1),
        "--color-text-primary": c.text,
        "--color-text-secondary": c["text-secondary"],
        "--color-accent": c.accent,
        "--color-on-accent": c["on-accent"],
        "--color-border": c.border,
        "--color-border-emphasized": c["border-emphasized"],
        "--color-border-control": c["border-control"],
        "--color-warning": c.status["waiting-for-human"].dot,
        "--color-warning-muted": tints["needs-you"].fill,
        "--border-width": `${sizePx.borderWidth}px`,
        "--focus-outline-width": `${sizePx.focusWidth}px`,
        "--focus-outline-color": c.focus,
        "--focus-outline-offset": `${sizePx.focusOffset}px`,
        "--radius-element": `${radiusPx.element}px`,
        "--radius-container": `${radiusPx.container}px`,
        "--size-element-sm": `${sizePx.controlMin}px`,
        "--size-element-md": `${sizePx.controlMin}px`,
        "--font-family-body": stack(fontFamily.body),
        "--font-family-heading": stack(fontFamily.body),
        "--font-family-code": stack(fontFamily.code),
        "--text-body-size": "1rem",
        "--text-body-leading": String(lineHeight.body),
        "--text-label-size": "1rem",
        "--text-supporting-size": rem(font.sm),
        "--text-code-size": rem(font.code),
        "--text-code-leading": String(lineHeight.code),
        "--text-heading-1-size": rem(font.h1),
        "--text-heading-2-size": rem(font.h2),
        "--text-heading-3-size": rem(font.h3),
        "--text-heading-4-size": rem(font.h4),
        "--spacing-1": `${spacingPx[1]}px`,
        "--spacing-2": `${spacingPx[2]}px`,
        "--spacing-3": `${spacingPx[3]}px`,
        "--spacing-4": `${spacingPx[4]}px`,
        "--spacing-8": `${spacingPx[8]}px`,
        "--spacing-10": `${spacingPx[10]}px`,
      },
      localTokens: {
        // Percentages of the browser's default size keep the reader's text preference.
        "--body-size": `${(font.body / 16) * 100}%`,
        "--compact-size": `${(font.bodyCompact / 16) * 100}%`,
        "--heading-leading": String(lineHeight.heading),
        "--line-length": `${typography.proseLineLengthCh}ch`,
        "--code-line-length": `${typography.maxLineLengthCh}ch`,
        "--spacing-card": `${spacingPx.card}px`,
        "--strong": c["text-strong"],
        "--link": c.link,
        "--card-link": dark ? over(c["text-strong"], c.link, 0.55) : c.link,
        "--card-red": dark ? over(c["text-strong"], c.danger.text, 0.45) : c.danger.text,
        "--card-focus": dark ? c.status["waiting-for-human"].text : c.focus,
        ...Object.fromEntries(
          Object.entries(tints).flatMap(([state, card]) =>
            Object.entries(card).map(([role, value]) => [`--state-${state}-${role}`, value]),
          ),
        ),
      },
      components: {
        button: {
          // Keep the full label in the page, so clipped text needs no tooltip layer.
          base: {
            whiteSpace: "normal",
            height: "auto",
            minHeight: "var(--size-element-md)",
            transitionProperty: "background-image, transform",
          },
          "variant:secondary": {
            ...border,
            backgroundColor: "var(--color-background-surface)",
            borderColor: "var(--color-border-control)",
            color: "var(--strong)",
          },
        },
        "banner-description": { base: { fontSize: "var(--text-body-size)" } },
        "segmented-control": { base: { ...border, borderColor: "var(--color-border)" } },
        "segmented-control-item": {
          base: {
            ...border,
            minHeight: "var(--size-element-md)",
            borderColor: "transparent",
            color: "var(--color-text-primary)",
            transitionDuration: "0s",
          },
          "selected:selected": {
            backgroundColor: "var(--color-background-popover)",
            borderColor: "var(--color-border-control)",
            color: "var(--strong)",
          },
        },
      },
    }),
  );
}

/** The document is the Astryx scope, including before React starts. Its policy permits only external CSS. */
export function buildTokensCss(): string {
  const themes = Object.entries(tokens.themes).map(([id, spec]) => rules(id, spec.colors, spec.colorScheme === "dark"));
  return `@layer reset, astryx-base, astryx-theme;
@layer reset { ${themes.map((t) => t.prose).join("\n")} }
@layer astryx-theme { ${themes.map((t) => t.component).join("\n")} }
${slideRulesCss()}\n`;
}

export function themeBootScript(): string {
  const themes = Object.fromEntries(
    Object.entries(tokens.themes).map(([id, spec]) => [
      id,
      { scheme: spec.colorScheme, color: spec.colors.background },
    ]),
  );
  return `{
    const themes = ${JSON.stringify(themes)};
    let id = ${JSON.stringify(tokens.defaultTheme)};
    try {
      const saved = localStorage.getItem("board-theme");
      if (saved && Object.hasOwn(themes, saved)) id = saved;
    } catch {}
    document.documentElement.dataset.astryxTheme = id;
    document.documentElement.dataset.theme = themes[id].scheme;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", themes[id].scheme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themes[id].color);
  }`;
}
