import { beforeEach, expect, it, vi } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import * as api from "../src/api";
import { weightsCsv, exportPhotos, archive, partSize } from "../src/exportData";
import { reading, image, page } from "./fixtures";
vi.mock("../src/api", () => ({
  history: vi.fn(),
  photo: vi.fn(),
  galleryPhoto: vi.fn(),
}));
const photo = vi.mocked(api.galleryPhoto);
const run = (
  items: ReturnType<typeof exportPhotos>,
  ctl = new AbortController(),
  progress = vi.fn(),
) => archive("scooby", "Mochi", items, ctl.signal, progress);
beforeEach(() => {
  vi.resetAllMocks();
  photo.mockResolvedValue("YWJj");
  vi.mocked(api.photo).mockResolvedValue("eHl6");
});
it("exports recorded weights in order with exact units, timestamps, multiline notes and no deleted rows", () => {
  const data = weightsCsv("Fíona", [
    { ...reading("b", "15.123"), note: 'He said "hello",\nthen left' },
    { ...reading("a", "1.10", "2020-01-01") },
    { ...reading("c", "8.666"), deleted: true },
  ]);
  expect(data.startsWith("\uFEFF")).toBe(true);
  expect(data.indexOf("1.10")).toBeLessThan(data.indexOf("15.123"));
  expect(data).toContain('"Fíona"');
  expect(data).toContain(
    '"2025-03-01T12:00:00.000Z","15.123","lb","He said ""hello"",\nthen left"',
  );
  expect(data).not.toContain("8.666");
});
it.each(["=2+2", "  +10", "-1+2", "@example", "\tformula", "＝2"])(
  "escapes spreadsheet formulas for %s",
  (value) => {
    const text = weightsCsv(value, [{ ...reading(), note: value }]);
    expect(text.split("'" + value)).toHaveLength(3);
  },
);
it("includes same-day photos, captions, favorites and legacy files only once", async () => {
  const rows = [
    { ...reading(), hasPhoto: true },
    { ...reading("b"), deleted: true, hasPhoto: true },
  ];
  const images = [
    { ...image(), caption: "=unsafe", favorite: true },
    { ...image("x"), deleted: true },
    image("z", "2022-12-25"),
  ];
  const items = exportPhotos(rows, images);
  vi.mocked(api.history).mockResolvedValue({ ...page("scooby", rows), images });
  const progress = vi.fn();
  const zip = unzipSync(await run(items, undefined, progress));
  expect(progress).toHaveBeenLastCalledWith(3);
  expect(Object.keys(zip)).toHaveLength(4);
  expect(strFromU8(zip["2022-12-25-001.jpg"])).toBe("abc");
  expect(strFromU8(zip["2025-03-01-003.jpg"])).toBe("xyz");
  expect(strFromU8(zip["photos.csv"])).toContain(`"'=unsafe","Yes","Gallery"`);
  expect(photo).toHaveBeenCalledTimes(2);
  expect(api.photo).toHaveBeenCalledWith("scooby", "first");
});
it("rejects partial or stale archives", async () => {
  const items = exportPhotos([], [image()]);
  photo.mockRejectedValueOnce(new Error("offline"));
  await expect(run(items)).rejects.toThrow("offline");
  vi.mocked(api.history).mockResolvedValue({
    ...page(),
    images: [{ ...image(), version: 2 }],
  });
  await expect(run(items)).rejects.toThrow("Photos changed");
});
it("bounds memory and stops queued downloads when cancelled", async () => {
  const ctl = new AbortController();
  const photos = exportPhotos(
    [],
    Array.from({ length: partSize + 1 }, (_, i) => image(String(i))),
  );
  await expect(run(photos)).rejects.toThrow("Choose");
  await expect(run([])).rejects.toThrow("Choose");
  const promise = run(photos.slice(1), ctl);
  ctl.abort();
  await expect(promise).rejects.toThrow();
  expect(photo).toHaveBeenCalledTimes(3);
  expect(api.history).not.toHaveBeenCalled();
});
