import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./openui/disableAutoDevtools";
import "./styles/tokens.css";
import "./styles/motion.css";
import "./styles/aurora.css";
import "./styles/studio.css";
import "./styles/home.css";
import { App } from "./App";
import { installNativeFetch, isNativeWebview } from "./utils/nativeFetch";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root mount element");

if (isNativeWebview()) {
  document.documentElement.dataset.shell = "native";
  installNativeFetch();
  void import("./desktop/native/NativeOverlayRoot")
    .then(({ NativeOverlayRoot }) => {
      createRoot(rootEl).render(<NativeOverlayRoot />);
    })
    .catch(() => {
      rootEl.textContent = "Forma could not load its desktop shell.";
    });
} else {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
