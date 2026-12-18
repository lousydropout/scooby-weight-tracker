import type { HistoryPage, Reading } from "../src/data";
import type { PhotoMeta } from "../src/gallery";

export function reading(
  id = "first",
  weight = "12.5",
  day = "2025-03-01",
): Reading {
  return {
    id,
    weight,
    at: day + "T12:00:00.000Z",
    note: "",
    deleted: false,
    version: 1,
  };
}
export function page(profile = "scooby", records: Reading[] = []): HistoryPage {
  return {
    profile,
    viewer: "vincent",
    profiles: ["scooby", "pet-1", "vincent", "jackie", "fiona"],
    pets: { scooby: "Scooby", "pet-1": "Mochi" },
    records,
    images: [],
  };
}
export const prepared = {
  jpeg: "YWJj",
  thumb: "YWJj",
  captured: "2025-03-01T08:00:00",
};
export function image(id = "sun", day = "2025-03-01"): PhotoMeta {
  return {
    id,
    day,
    created: day + "T14:00:00Z",
    captured: day + "T10:00:00",
    version: 1,
    caption: "Sunrise",
    favorite: false,
    deleted: false,
  };
}
