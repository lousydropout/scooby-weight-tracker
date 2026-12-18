// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { PhotoCarousel } from "../src/PhotoCarousel";
import { parseDay } from "../src/dates";
import * as api from "../src/api";
import { image, reading } from "./fixtures";
import { click, button } from "./ui";

const photos = {
  profile: "pet-1",
  images: [
    { ...image("old", "2025-01-01"), caption: "Snow" },
    { ...image("new", "2025-01-05"), caption: "Park" },
    { ...image("favorite", "2025-01-05"), favorite: true, caption: "Beach" },
    { ...image("deleted", "2025-01-06"), deleted: true },
  ],
};
function landscape(reduced = false) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("orientation") || reduced,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  return vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
}
it("does not fetch photos in portrait or for an empty range", () => {
  const get = vi.spyOn(api, "galleryPhoto");
  const { unmount } = render(<PhotoCarousel photos={photos} rows={[]} />);
  expect(get).not.toHaveBeenCalled();
  unmount();
  const getWide = landscape();
  render(
    <PhotoCarousel photos={photos} rows={[]} range={{ start: 1, end: 5 }} />,
  );
  expect(getWide).not.toHaveBeenCalled();
});
it("places favorites first, respects reduced motion and restricts an inspected day to its photos", async () => {
  const get = landscape(true);
  const { rerender } = render(
    <PhotoCarousel photos={photos} rows={[]} selected="2025-01-05" />,
  );
  await screen.findByAltText("Beach");
  expect(button("Start photo rotation")).toBeVisible();
  click("Previous photo");
  await screen.findByAltText("Park");
  click("Next photo");
  await screen.findByAltText("Beach");
  expect(get.mock.calls.map((c) => c[1])).toEqual([
    "favorite",
    "new",
    "favorite",
  ]);
  const day = parseDay("2025-01-01");
  rerender(
    <PhotoCarousel
      photos={photos}
      rows={[]}
      range={{ start: day, end: day }}
    />,
  );
  await screen.findByAltText("Snow");
  expect(screen.queryByRole("button")).toBeNull();
});
it("rotates every eight seconds while visible and stops after pause or manual navigation", async () => {
  landscape();
  vi.useFakeTimers();
  await act(async () => {
    render(<PhotoCarousel photos={photos} rows={[]} />);
  });
  const panel = screen.getByRole("complementary");
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 150),
  );
  const advance = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(8000);
    });
  const dialog = document.createElement("dialog");
  dialog.open = true;
  document.body.appendChild(dialog);
  await advance();
  dialog.remove();
  expect(screen.getByAltText("Beach")).toBeVisible();
  await advance();
  expect(screen.getByAltText("Park")).toBeVisible();
  click("Pause photo rotation");
  await advance();
  expect(screen.getByAltText("Park")).toBeVisible();
  click("Start photo rotation");
  await advance();
  expect(screen.getByAltText("Snow")).toBeVisible();
  await act(async () => {
    click("Next photo");
  });
  await advance();
  expect(button("Start photo rotation")).toBeVisible();
  expect(screen.getByAltText("Beach")).toBeVisible();
});
it("retries failed images and clears the old picture immediately on a profile change", async () => {
  const get = landscape();
  get.mockRejectedValueOnce(new Error("Offline"));
  const view = render(<PhotoCarousel photos={photos} rows={[]} />);
  await screen.findByText("Retry photo");
  click("Retry photo");
  await screen.findByAltText("Beach");
  get.mockReturnValueOnce(new Promise(() => {}));
  view.rerender(
    <PhotoCarousel photos={{ ...photos, profile: "other" }} rows={[]} />,
  );
  expect(screen.queryByRole("img")).toBeNull();
  expect(get).toHaveBeenLastCalledWith("other", "favorite");
});
it("includes old weigh-in attachments and ignores deleted readings", async () => {
  landscape();
  const get = vi.spyOn(api, "photo").mockResolvedValue("YWJj");
  render(
    <PhotoCarousel
      photos={{ profile: "pet-1", images: [] }}
      rows={[
        { ...reading("old"), hasPhoto: true },
        { ...reading("bin"), hasPhoto: true, deleted: true },
      ]}
    />,
  );
  await screen.findByAltText(/Photo from Mar/);
  expect(get).toHaveBeenCalledWith("pet-1", "old");
  expect(screen.queryByRole("button")).toBeNull();
});
