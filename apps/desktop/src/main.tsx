import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.js";
import { appendLog } from "./ipc.js";
import "./styles.css";

// Two failure classes never reach a `catch` we wrote: a thrown render error and a rejected
// promise nobody awaited. Both used to vanish with the window still open, so an operator could
// only report "it did nothing". They land in the install's own log instead.
window.addEventListener("error", (event) => {
  void appendLog("ERROR", `window: ${event.message} @ ${event.filename}:${event.lineno}`);
});

window.addEventListener("unhandledrejection", (event) => {
  const reason: unknown = event.reason;
  const text =
    typeof reason === "string"
      ? reason
      : reason instanceof Error
        ? reason.message
        : JSON.stringify(reason);
  void appendLog("ERROR", `rejection: ${text}`);
});

const container = document.getElementById("root");
if (container === null) {
  throw new Error("missing #root container");
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
