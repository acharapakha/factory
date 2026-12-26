import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "./tokens.css";
import "./board.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { attachBrowser, createBoardController } from "./controller.ts";
import { liveSource } from "./live-source.ts";
import { ThemeProvider } from "./ThemeSwitch.tsx";

const controller = createBoardController(liveSource());
attachBrowser(controller);

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider>
        <App controller={controller} />
      </ThemeProvider>
    </StrictMode>,
  );
