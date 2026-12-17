import { createRoot } from "react-dom/client";
import "./openui/disableAutoDevtools";
import "./styles/tokens.css";
import "./styles/motion.css";
import "./styles/aurora.css";
import "./styles/studio.css";
import "./styles/home.css";
import { NativeOverlayRoot } from "./desktop/native/NativeOverlayRoot";
import { installNativeFetch } from "./utils/nativeFetch";

installNativeFetch();

// Live proof telemetry: opt-in only (Rust injects the flag when FORMA_NATIVE_DIAG=1); zero prod cost.
if ((window as Window & { __FORMA_NATIVE_DIAG__?: boolean }).__FORMA_NATIVE_DIAG__ === true) {
  void import("./desktop/native/diag").then((mod) => mod.installNativeDiag()).catch(() => undefined);
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<NativeOverlayRoot />);
}
