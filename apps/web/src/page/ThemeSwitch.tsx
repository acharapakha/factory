import { LayerProvider } from "@astryxdesign/core/Layer";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Theme } from "@astryxdesign/core/theme";
import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useMemo, useState } from "react";
import {
  astryxThemes,
  DEFAULT_THEME_ID,
  isThemeId,
  THEME_IDS,
  THEME_STORAGE_KEY,
  type ThemeId,
  tokens,
} from "./themes.ts";

interface ThemeControl {
  readonly themeId: ThemeId;
  readonly setThemeId: (next: ThemeId) => void;
}

const ThemeControlContext = createContext<ThemeControl | null>(null);

function readStoredTheme(): ThemeId {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeId(stored)) return stored;
  } catch {
    // Storage may be unavailable; keep the default theme.
  }
  return DEFAULT_THEME_ID;
}

export function ThemeProvider({ children }: { readonly children: ReactNode }) {
  const [themeId, setThemeIdState] = useState<ThemeId>(readStoredTheme);

  const setThemeId = useCallback((next: ThemeId) => {
    setThemeIdState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage may be unavailable; the chosen theme still applies in memory.
    }
  }, []);

  useLayoutEffect(() => {
    const spec = tokens.themes[themeId];
    document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", spec.colorScheme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", spec.themeColor);
  }, [themeId]);

  const control = useMemo<ThemeControl>(() => ({ themeId, setThemeId }), [themeId, setThemeId]);
  const mode = tokens.themes[themeId].colorScheme === "light" ? "light" : "dark";

  return (
    <ThemeControlContext.Provider value={control}>
      <Theme theme={astryxThemes[themeId]} mode={mode}>
        <LayerProvider>{children}</LayerProvider>
      </Theme>
    </ThemeControlContext.Provider>
  );
}

export function ThemeSwitch() {
  const control = useContext(ThemeControlContext);
  if (!control) throw new Error("ThemeSwitch must be rendered inside ThemeProvider");
  return (
    <SegmentedControl
      className="themeSwitch"
      label="Theme"
      size="sm"
      value={control.themeId}
      onChange={(next) => {
        if (isThemeId(next)) control.setThemeId(next);
      }}
    >
      {THEME_IDS.map((id) => (
        <SegmentedControlItem key={id} value={id} label={tokens.themes[id].label} />
      ))}
    </SegmentedControl>
  );
}
