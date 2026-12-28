// Theme is a rendering preference, not a fact about the owner: it is remembered per machine and
// applied on the document root, so every surface that reads a `--bh-*` token follows along.

export type Theme = "light" | "dark";

const THEME_KEY = "bh.theme";

/** The remembered theme, or light when nothing has been chosen yet. */
export function readTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    // A webview without storage still gets a usable theme; it just will not remember it.
    return "light";
  }
}

export function rememberTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Not remembering is acceptable; failing the render is not.
  }
}

/** Put the theme on the root element so CSS can switch the token set. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset["theme"] = theme;
}
