import { StrictMode, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./styles/base.css";

const CatCharacter = lazy(() => import("./components/CatCharacter/CatCharacter"));
const InteractionMenu = lazy(() => import("./components/InteractionMenu/InteractionMenu"));
const SettingsPanel = lazy(() => import("./components/SettingsPanel/SettingsPanel"));

const label = getCurrentWindow().label;
document.documentElement.dataset.window = label;

function App() {
  if (label === "menu") return <InteractionMenu />;
  if (label === "settings") return <SettingsPanel />;
  return <CatCharacter />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </StrictMode>,
);
