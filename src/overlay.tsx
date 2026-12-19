import { createRoot } from "react-dom/client";
import "./openui/disableAutoDevtools";
import "./styles/tokens.css";
import "./styles/motion.css";
import "./styles/studio.css";
import { NativeOverlayRoot } from "./desktop/native/NativeOverlayRoot";
import { openExternalUrl } from "./engine/externalUrl";
import { installNativeFetch } from "./utils/nativeFetch";

installNativeFetch();

document.addEventListener("click", (event: MouseEvent) => {
  if (event.defaultPrevented) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest<HTMLAnchorElement>('a[target="_blank"][href]');
  if (!anchor) return;
  const href = anchor.getAttribute("href")?.trim() ?? "";
  if (!/^https?:\/\//i.test(href)) return;
  event.preventDefault();
  void openExternalUrl(href);
});

// Live proof telemetry: opt-in only (Rust injects the flag when FORMA_NATIVE_DIAG=1); zero prod cost.
if ((window as Window & { __FORMA_NATIVE_DIAG__?: boolean }).__FORMA_NATIVE_DIAG__ === true) {
  void import("./desktop/native/diag").then((mod) => mod.installNativeDiag()).catch(() => undefined);
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(<NativeOverlayRoot />);
}
