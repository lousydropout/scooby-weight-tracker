import { createSignal, createEffect, onSettled } from "solid-js";
import { watch } from "./reactive";
import { DevicesIcon, MoonIcon, SunIcon } from "./icons";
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
  const [choice, setChoice] = createSignal(
    readAppearance(() => localStorage.getItem(appearanceKey)),
  );
  createEffect(
    watch(() => [choice()]),
    ([value]) => {
      const query = window.matchMedia?.("(prefers-color-scheme: dark)");
      function apply() {
        const root = document.documentElement;
        root.dataset.theme = resolveAppearance(
          value,
          query?.matches ? "dark" : "light",
        );
        const meta = document.querySelector<HTMLMetaElement>(
          'meta[name="theme-color"]',
        );
        if (meta)
          meta.content = getComputedStyle(root).getPropertyValue("--bg").trim();
      }
      apply();
      if (value === "System") {
        query?.addEventListener?.("change", apply);
        return () => query?.removeEventListener?.("change", apply);
      }
    },
  );
  onSettled(() => {
    function sync(event: StorageEvent) {
      if (event.key === appearanceKey || event.key === null)
        setChoice(parseAppearance(event.newValue));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  });
  function select(next: AppearanceChoice) {
    setChoice(next);
    try {
      localStorage.setItem(appearanceKey, next);
    } catch {
      // When browser storage is blocked, the choice still works in this tab.
    }
  }
  return {
    get choice() {
      return choice();
    },
    select,
  };
}
const icons = {
  System: DevicesIcon,
  Light: SunIcon,
  Dark: MoonIcon,
};
export function ThemePicker(props: ReturnType<typeof useAppearance>) {
  return (
    <fieldset class="appearance">
      <legend>Appearance</legend>
      <div class="mode-switch">
        {appearanceOptions.map((option) => {
          const Icon = icons[option];
          return (
            <label>
              <input
                type="radio"
                name="appearance"
                value={option}
                checked={props.choice === option}
                onChange={() => props.select(option)}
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
