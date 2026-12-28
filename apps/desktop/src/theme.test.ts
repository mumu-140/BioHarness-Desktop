import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyTheme, readTheme, rememberTheme } from "./theme.js";

// The renderer always has a window; the unit test does not, so the two globals theme.ts
// touches are stubbed here instead of switching the whole suite to a DOM environment.
function stubGlobals(store: Map<string, string>): { root: { dataset: Record<string, string> } } {
  const root = { dataset: {} as Record<string, string> };
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    },
  });
  vi.stubGlobal("document", { documentElement: root });
  return { root };
}

describe("theme", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("没有记录时按浅色处理", () => {
    stubGlobals(new Map());
    expect(readTheme()).toBe("light");
  });

  it("记住深色后再读回来还是深色", () => {
    const store = new Map<string, string>();
    stubGlobals(store);
    rememberTheme("dark");
    expect(store.get("bh.theme")).toBe("dark");
    expect(readTheme()).toBe("dark");
  });

  it("存了别的值时不当作深色", () => {
    stubGlobals(new Map([["bh.theme", "blue"]]));
    expect(readTheme()).toBe("light");
  });

  it("applyTheme 把主题写到根元素上，浅色也写", () => {
    const { root } = stubGlobals(new Map());
    applyTheme("dark");
    expect(root.dataset["theme"]).toBe("dark");
    applyTheme("light");
    expect(root.dataset["theme"]).toBe("light");
  });
});
