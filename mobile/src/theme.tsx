import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { Appearance, StyleSheet, useColorScheme } from "react-native";
import Storage from "expo-sqlite/kv-store";
import {
  appearanceKey,
  readAppearance,
  resolveAppearance,
  type AppearanceChoice,
  type Scheme,
} from "../../web/src/appearance.ts";
import { palettes } from "./palette";

function makeTheme(scheme: Scheme) {
  const colors = palettes[scheme];
  const { paper, surface, ink, line, fieldBorder } = colors;
  const s = StyleSheet.create({
    screen: { flex: 1, backgroundColor: paper },
    row: { flexDirection: "row", alignItems: "center", gap: 10 },
    spread: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    center: { alignItems: "center", justifyContent: "center" },
    input: {
      backgroundColor: surface,
      borderRadius: 17,
      borderWidth: 1,
      borderColor: fieldBorder,
      paddingHorizontal: 16,
      minHeight: 55,
      color: ink,
      fontSize: 17,
      fontFamily: "medium",
    },
    panel: { backgroundColor: surface, borderRadius: 22, padding: 18, gap: 12 },
    divider: { height: 1, backgroundColor: line },
  });
  return { ...colors, scheme, s };
}
const themes = { light: makeTheme("light"), dark: makeTheme("dark") };
type Theme = ReturnType<typeof makeTheme> & {
  choice: AppearanceChoice;
  select: (next: AppearanceChoice) => void;
  unsaved: boolean;
};
const Context = createContext<Theme | null>(null);
export function useTheme() {
  const value = useContext(Context);
  if (!value) throw new Error("ThemeProvider is missing");
  return value;
}
export function ThemeProvider({ children }: { children: ReactNode }) {
  // This device preference is independent of the signed-in household and its encrypted cache.
  const [choice, setChoice] = useState(() =>
    readAppearance(() => Storage.getItemSync(appearanceKey)),
  );
  const [unsaved, setUnsaved] = useState(false);
  const system = useColorScheme();
  const scheme = resolveAppearance(choice, system);
  useLayoutEffect(() => {
    // Reset the OS override when returning to automatic mode.
    Appearance.setColorScheme(choice === "System" ? "auto" : scheme);
  }, [choice, scheme]);
  function select(next: AppearanceChoice) {
    setChoice(next);
    try {
      Storage.setItemSync(appearanceKey, next);
      setUnsaved(false);
    } catch {
      setUnsaved(true);
    }
  }
  return (
    <Context.Provider value={{ ...themes[scheme], choice, select, unsaved }}>
      {children}
    </Context.Provider>
  );
}
