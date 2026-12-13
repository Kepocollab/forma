import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./openui/disableAutoDevtools";
import "./styles/tokens.css";
import "./styles/motion.css";
import "./styles/evidence.css";
import "./styles/ledger.css";
import "./styles/day.css";
import "./styles/quotes.css";
import "./openui/components/quotes/quoteChanges.css";
import "./styles/table-editor.css";
import "./openui/components/interactive/measureEntry.css";
import "./openui/components/composition/assignment.css";
import "./styles/studio.css";
import "./styles/home.css";
import { App } from "./App";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root mount element");

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
