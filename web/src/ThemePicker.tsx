import { useLayoutEffect, useState } from "react";
import { DevicesIcon, MoonIcon, SunIcon } from "@phosphor-icons/react";
import {
  appearanceKey,
  appearanceOptions,
  parseAppearance,
  readAppearance,
  resolveAppearance,
  type AppearanceChoice,
} from "./appearance";

// Keep the preference above authentication and profile changes.
export function useAppearance() {
  const [choice, setChoice] = useState(() =>
    readAppearance(() => localStorage.getItem(appearanceKey)),
  );

  useLayoutEffect(() => {
    const query = window.matchMedia?.("(prefers-color-scheme: dark)");
    function apply() {
      const root = document.documentElement;
      root.dataset.theme = resolveAppearance(
        choice,
        query?.matches ? "dark" : "light",
      );
      const meta = document.querySelector<HTMLMetaElement>(
        'meta[name="theme-color"]',
      );
      if (meta)
        meta.content = getComputedStyle(root).getPropertyValue("--bg").trim();
    }
    apply();
    if (choice === "System") {
      query?.addEventListener?.("change", apply);
      return () => query?.removeEventListener?.("change", apply);
    }
  }, [choice]);

  useLayoutEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === appearanceKey || event.key === null)
        setChoice(parseAppearance(event.newValue));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  function select(next: AppearanceChoice) {
    setChoice(next);
    try {
      localStorage.setItem(appearanceKey, next);
    } catch {
      // When browser storage is blocked, the choice still works in this tab.
    }
  }
  return { choice, select };
}

const icons = { System: DevicesIcon, Light: SunIcon, Dark: MoonIcon };
export function ThemePicker({
  choice,
  select,
}: ReturnType<typeof useAppearance>) {
  return (
    <fieldset className="appearance">
      <legend>Appearance</legend>
      <div className="mode-switch">
        {appearanceOptions.map((option) => {
          const Icon = icons[option];
          return (
            <label key={option}>
              <input
                type="radio"
                name="appearance"
                value={option}
                checked={choice === option}
                onChange={() => select(option)}
              />
              <Icon aria-hidden="true" />
              {option}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
