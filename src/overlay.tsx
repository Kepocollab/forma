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

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<NativeOverlayRoot />);
}
