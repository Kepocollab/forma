import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./openui/disableAutoDevtools";
import "./styles/tokens.css";
import "./styles/motion.css";
import "./styles/aurora.css";
import "./styles/studio.css";
import "./styles/home.css";
import "./styles/lasso.css";
import { App } from "./App";
import { AppErrorBoundary, installChunkPreloadRecovery } from "./components/AppErrorBoundary";
import { handleGoogleRedirectPopup } from "./engine/googleBrowserAuth";
import { installMainResumeHandshake } from "./desktop/native/mainHandshake";
import { installNativeFetch, isNativeWebview } from "./utils/nativeFetch";

installChunkPreloadRecovery();
const popupHandled = handleGoogleRedirectPopup();
const rootEl = document.getElementById("root");
if (!popupHandled && rootEl) {
  if (isNativeWebview()) {
    installNativeFetch();
    installMainResumeHandshake();
  }

  createRoot(rootEl).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>,
  );
} else if (!popupHandled && !rootEl) {
  throw new Error("Missing #root mount element");
}
