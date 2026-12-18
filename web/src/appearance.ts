export const appearanceOptions = ["System", "Light", "Dark"] as const;
export type AppearanceChoice = (typeof appearanceOptions)[number];
export type Scheme = "light" | "dark";
export const appearanceKey = "scooby.appearance";

export function parseAppearance(value: unknown): AppearanceChoice {
  return appearanceOptions.find((option) => option === value) ?? "System";
}

export function readAppearance(load: () => unknown): AppearanceChoice {
  try {
    return parseAppearance(load());
  } catch {
    return "System";
  }
}

export function resolveAppearance(
  choice: AppearanceChoice,
  system: Scheme | null | undefined,
): Scheme {
  if (choice === "System") return system ?? "light";
  return choice === "Dark" ? "dark" : "light";
}
