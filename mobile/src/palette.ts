import type { Scheme } from "../../web/src/appearance.ts";

// Fixed brand colors are used on the green graph, gold add button and avatars.
export const pine = "#103F36",
  mint = "#9EF2C8",
  gold = "#FFC46A",
  white = "#FFFFFF";
const light = {
  paper: "#F7F7F0",
  surface: white,
  ink: "#163C35",
  muted: "#526C64",
  accent: pine,
  onAccent: white,
  line: "#E2E9E1",
  fieldBorder: "#BDCDC3",
  red: "#A63436",
  control: "#E5ECE4",
  selected: white,
  selectedText: pine,
  tint: "#E7F5EA",
  warning: "#FFE7BD",
  scrim: "#041F1B77",
};
type Palette = typeof light;
export const palettes: Record<Scheme, Palette> = {
  light,
  dark: {
    paper: "#0D1C19",
    surface: "#192D28",
    ink: "#F1FAF4",
    muted: "#ACC6BB",
    accent: mint,
    onAccent: pine,
    line: "#304B43",
    fieldBorder: "#547368",
    red: "#FFA4A3",
    control: "#233D35",
    selected: mint,
    selectedText: pine,
    tint: "#21493C",
    warning: "#513B1E",
    scrim: "#020A08A6",
  },
};
