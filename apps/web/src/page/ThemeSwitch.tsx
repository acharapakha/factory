import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { useState } from "react";
import tokens from "../../tokens.json" with { type: "json" };

export function ThemeSwitch() {
  const root = document.documentElement;
  const [theme, setTheme] = useState(root.dataset.astryxTheme ?? tokens.defaultTheme);
  const [temporary, setTemporary] = useState(false);

  function choose(id: string) {
    if (!Object.hasOwn(tokens.themes, id)) return;
    const spec = tokens.themes[id as keyof typeof tokens.themes];
    root.dataset.astryxTheme = id;
    root.dataset.theme = spec.colorScheme;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", spec.colorScheme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", spec.colors.background);
    setTheme(id);
    try {
      localStorage.setItem("board-theme", id);
      setTemporary(localStorage.getItem("board-theme") !== id);
    } catch {
      setTemporary(true);
    }
  }

  return (
    <div className="themeSwitch">
      <SegmentedControl label="Theme" size="sm" value={theme} onChange={choose}>
        {Object.entries(tokens.themes).map(([id, spec]) => (
          <SegmentedControlItem key={id} value={id} label={spec.label} />
        ))}
      </SegmentedControl>
      <p role="status">{temporary && "This browser couldn't save the theme. It applies until you reload."}</p>
    </div>
  );
}
