import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./openui/disableAutoDevtools";
import "./styles/tokens.css";
import "./styles/motion.css";
import "./styles/aurora.css";
import "./styles/studio.css";
import "./styles/home.css";
import { App } from "./App";
import { installMainResumeHandshake } from "./desktop/native/mainHandshake";
import { installNativeFetch, isNativeWebview } from "./utils/nativeFetch";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root mount element");

if (isNativeWebview()) {
  installNativeFetch();
  installMainResumeHandshake();
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
