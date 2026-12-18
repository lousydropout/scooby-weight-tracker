import { expect, it } from "bun:test";
import {
  appearanceOptions,
  resolveAppearance,
  readAppearance,
  parseAppearance,
} from "../../web/src/appearance.ts";
import { palettes, pine, mint, white, gold } from "../src/palette";

it("offers System, Light and Dark in the same order as the PWA", () => {
  expect([...appearanceOptions]).toEqual(["System", "Light", "Dark"]);
  for (const choice of appearanceOptions)
    expect(readAppearance(() => choice)).toBe(choice);
});
it("uses System for first launch, invalid preferences and unreadable storage", () => {
  for (const v of [null, undefined, "", "blue", 42])
    expect(parseAppearance(v)).toBe("System");
  expect(
    readAppearance(() => {
      throw new Error("unavailable");
    }),
  ).toBe("System");
});
it("uses the current system setting unless overridden", () => {
  for (const system of [null, undefined, "light", "dark"] as const) {
    expect(resolveAppearance("System", system)).toBe(system ?? "light");
    expect(resolveAppearance("Light", system)).toBe("light");
    expect(resolveAppearance("Dark", system)).toBe("dark");
  }
});
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function readable(text: string, background: string) {
  const a = luminance(text),
    b = luminance(background);
  expect(
    (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
  ).toBeGreaterThanOrEqual(4.5);
}
for (const scheme of ["dark", "light"] as const)
  it("has legible " + scheme + " text, controls and error messages", () => {
    const p = palettes[scheme];
    for (const bg of [p.paper, p.surface]) {
      for (const color of [p.ink, p.muted, p.accent, p.red])
        readable(color, bg);
    }
    readable(p.muted, p.control);
    readable(p.selectedText, p.selected);
    readable(p.onAccent, p.accent);
    readable(p.ink, p.warning);
  });
it("keeps the chart and avatar colors readable", () => {
  for (const color of [mint, gold, white]) readable(color, pine);
});
