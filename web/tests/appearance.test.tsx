// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "./render";
import { expect, it, vi } from "vitest";
import { ThemePicker, useAppearance } from "../src/ThemePicker";
import { appearanceKey } from "../src/appearance";

function Picker() {
  return <ThemePicker {...useAppearance()} />;
}
const theme = () => document.documentElement.dataset.theme;
const radio = (name: string) => screen.getByRole("radio", { name });
function system(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  const query = {
    get matches() {
      return matches;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal("matchMedia", () => query);
  return {
    listeners,
    change(dark: boolean) {
      matches = dark;
      act(() => listeners.forEach((fn) => fn()));
    },
  };
}

it("follows the device on first launch and stops listening on unmount", () => {
  const os = system(false);
  const view = render(() => <Picker />);
  expect(radio("System")).toBeChecked();
  expect(theme()).toBe("light");
  os.change(true);
  expect(theme()).toBe("dark");
  view.unmount();
  expect(os.listeners.size).toBe(0);
});
it.each(["Light", "Dark"])(
  "remembers %s and ignores system changes until reset",
  (choice) => {
    const dark = choice === "Dark";
    const os = system(!dark);
    const view = render(() => <Picker />);
    fireEvent.click(radio(choice));
    expect(os.listeners.size).toBe(0);
    expect(localStorage.getItem(appearanceKey)).toBe(choice);
    os.change(dark);
    os.change(!dark);
    expect(theme()).toBe(choice.toLowerCase());
    view.unmount();
    render(() => <Picker />);
    expect(radio(choice)).toBeChecked();
    expect(theme()).toBe(choice.toLowerCase());
    fireEvent.click(radio("System"));
    expect(theme()).toBe(dark ? "light" : "dark");
    os.change(dark);
    expect(theme()).toBe(choice.toLowerCase());
  },
);
it("handles another tab changing or clearing the setting", () => {
  system(true);
  render(() => <Picker />);
  fireEvent(
    window,
    new StorageEvent("storage", { key: appearanceKey, newValue: "Light" }),
  );
  expect(theme()).toBe("light");
  fireEvent(
    window,
    new StorageEvent("storage", { key: "other", newValue: "Dark" }),
  );
  expect(theme()).toBe("light");
  fireEvent(window, new StorageEvent("storage"));
  expect(radio("System")).toBeChecked();
  expect(theme()).toBe("dark");
});
it("ignores malformed preferences", () => {
  localStorage.setItem(appearanceKey, "purple");
  system(false);
  render(() => <Picker />);
  expect(radio("System")).toBeChecked();
  expect(theme()).toBe("light");
});
it("can change the current tab when storage is unavailable", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw Error("blocked");
  });
  system(true);
  render(() => <Picker />);
  expect(radio("System")).toBeChecked();
  fireEvent.click(radio("Light"));
  expect(theme()).toBe("light");
});
