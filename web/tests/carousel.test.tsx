// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "./render";
import { it, expect, vi } from "vitest";
import { PhotoCarousel } from "../src/PhotoCarousel";
import { photoPoint, samples, chartWeight } from "../src/playback";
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
  const { unmount } = render(PhotoCarousel, {
    photos: photos,
    rows: [],
  });
  expect(get).not.toHaveBeenCalled();
  unmount();
  const getWide = landscape();
  render(PhotoCarousel, {
    photos: photos,
    rows: [],
    range: {
      start: 1,
      end: 5,
    },
  });
  expect(getWide).not.toHaveBeenCalled();
});
it("places favorites first, respects reduced motion and wraps across all dates", async () => {
  const get = landscape(true);
  const { rerender } = render(PhotoCarousel, {
    photos: photos,
    rows: [],
  });
  await screen.findByAltText("Beach");
  expect(button("Start photo rotation")).toBeVisible();
  click("Next photo");
  await screen.findByAltText("Park");
  click("Next photo");
  await screen.findByAltText("Snow");
  click("Next photo");
  await screen.findByAltText("Beach");
  expect(get.mock.calls.map((c) => c[1])).toEqual(["favorite", "new", "old"]);
  const day = parseDay("2025-01-01");
  rerender({
    photos: photos,
    rows: [],
    range: {
      start: day,
      end: day,
    },
  });
  await screen.findByAltText("Snow");
  expect(screen.queryByRole("button")).toBeNull();
});
it("steps by assigned day in both directions even when upload and capture order disagree", async () => {
  landscape(true);
  const images = [
    {
      ...image("b", "2025-01-02"),
      created: "2025-04-01T10:00:00Z",
      captured: "",
      caption: "Middle",
    },
    {
      ...image("c", "2025-01-03"),
      created: "2025-04-02T10:00:00Z",
      captured: "2024-11-01T10:00:00Z",
      caption: "Latest",
    },
    {
      ...image("a", "2024-12-31"),
      created: "2025-04-03T10:00:00Z",
      captured: "2025-02-01T10:00:00Z",
      caption: "Earliest",
    },
  ];
  const onBrowse = vi.fn();
  render(PhotoCarousel, {
    photos: {
      profile: "pet-1",
      images,
    },
    rows: [],
    onBrowse: onBrowse,
  });
  await screen.findByAltText("Latest");
  for (const [direction, photo] of [
    ["Previous", images[0]],
    ["Previous", images[2]],
    ["Next", images[0]],
    ["Next", images[1]],
  ] as const) {
    click(direction + " photo");
    await screen.findByAltText(photo.caption);
    expect(onBrowse).toHaveBeenLastCalledWith(photo);
  }
});
const finger = {
  pointerId: 1,
  pointerType: "touch",
  isPrimary: true,
  button: 0,
  clientX: 120,
  clientY: 40,
};
async function swipePanel(images = photos.images) {
  landscape();
  const onBrowse = vi.fn();
  render(PhotoCarousel, {
    photos: {
      ...photos,
      images,
    },
    rows: [],
    onBrowse: onBrowse,
  });
  const img = await screen.findByAltText("Beach");
  const frame = img.parentElement!;
  frame.setPointerCapture = vi.fn();
  return { frame, img, onBrowse };
}
it("swipes one photo at a time, pauses rotation and wraps across dates", async () => {
  const { frame, img, onBrowse } = await swipePanel();
  fireEvent.pointerDown(img, finger);
  expect(frame.setPointerCapture).toHaveBeenCalledWith(1);
  fireEvent.pointerUp(frame, { ...finger, clientX: 30, clientY: 48 });
  await screen.findByAltText("Park");
  expect(button("Start photo rotation")).toBeVisible();
  fireEvent.pointerDown(frame, finger);
  fireEvent.pointerUp(frame, { ...finger, clientX: -100 });
  await screen.findByAltText("Snow");
  fireEvent.pointerDown(frame, finger);
  fireEvent.pointerUp(frame, { ...finger, clientX: 200 });
  await screen.findByAltText("Park");
  expect(onBrowse.mock.calls.map(([photo]) => photo.id)).toEqual([
    "new",
    "old",
    "new",
  ]);
});
it("ignores taps, scrolling, diagonal drags, pinch and cancelled pointers", async () => {
  const { frame, onBrowse } = await swipePanel();
  for (const [dx, dy] of [
    [0, 0],
    [15, 0],
    [50, 90],
    [65, 60],
  ]) {
    fireEvent.pointerDown(frame, finger);
    fireEvent.pointerUp(frame, {
      ...finger,
      clientX: finger.clientX + dx,
      clientY: finger.clientY + dy,
    });
  }
  for (const interrupt of [
    () => fireEvent.pointerCancel(frame, finger),
    () => fireEvent.lostPointerCapture(frame, finger),
    () =>
      fireEvent.pointerDown(frame, {
        ...finger,
        pointerId: 2,
        isPrimary: false,
      }),
  ]) {
    fireEvent.pointerDown(frame, finger);
    interrupt();
    fireEvent.pointerUp(frame, { ...finger, clientX: 0 });
  }
  expect(onBrowse).not.toHaveBeenCalled();
  expect(button("Pause photo rotation")).toBeVisible();
});
it("leaves a single photo alone on swipe", async () => {
  const { frame, onBrowse } = await swipePanel([photos.images[2]]);
  fireEvent.pointerDown(frame, finger);
  fireEvent.pointerUp(frame, { ...finger, clientX: 0 });
  expect(frame.setPointerCapture).not.toHaveBeenCalled();
  expect(onBrowse).not.toHaveBeenCalled();
});
it("rotates every eight seconds while visible and stops after pause or manual navigation", async () => {
  landscape();
  vi.useFakeTimers();
  await act(async () => {
    render(PhotoCarousel, {
      photos: photos,
      rows: [],
    });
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
  const frame = screen.getByAltText("Beach").parentElement!;
  frame.setPointerCapture = vi.fn();
  fireEvent.pointerDown(frame, finger);
  await advance();
  expect(screen.getByAltText("Beach")).toBeVisible();
  fireEvent.pointerCancel(frame, finger);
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
  const view = render(PhotoCarousel, {
    photos: photos,
    rows: [],
  });
  await screen.findByText("Retry photo");
  click("Retry photo");
  await screen.findByAltText("Beach");
  get.mockReturnValueOnce(new Promise(() => {}));
  view.rerender({
    photos: {
      ...photos,
      profile: "other",
    },
    rows: [],
  });
  expect(screen.queryByRole("img")).toBeNull();
  await vi.waitFor(() =>
    expect(get).toHaveBeenLastCalledWith("other", "favorite"),
  );
  expect(screen.queryByRole("img")).toBeNull();
});
it("includes old weigh-in attachments and ignores deleted readings", async () => {
  landscape();
  const get = vi.spyOn(api, "photo").mockResolvedValue("YWJj");
  render(PhotoCarousel, {
    photos: {
      profile: "pet-1",
      images: [],
    },
    rows: [
      {
        ...reading("old"),
        hasPhoto: true,
      },
      {
        ...reading("bin"),
        hasPhoto: true,
        deleted: true,
      },
    ],
  });
  await screen.findByAltText(/Photo from Mar/);
  expect(get).toHaveBeenCalledWith("pet-1", "old");
  expect(screen.queryByRole("button")).toBeNull();
});

it("uses the gallery day, retains a matching selection and otherwise picks the last live weigh-in", () => {
  const first = reading("first");
  const last = { ...reading("last"), at: "2025-03-01T13:00:00Z" };
  const rows = [
    last,
    first,
    { ...reading("gone"), at: "2025-03-01T14:00:00Z", deleted: true },
  ];
  const photo = { ...image(), captured: "2025-03-02T01:00:00+10:00" };
  const points = samples(rows);
  expect(photoPoint(points, photo)?.row).toBe(last);
  expect(photoPoint(points, photo, "gone")?.row).toBe(last);
  expect(photoPoint(points, photo, "first")?.row).toBe(first);
  expect(
    photoPoint(points, { ...photo, legacy: true, id: "first" }, "last")?.row,
  ).toBe(first);
  expect(
    photoPoint(points, image("outside", "2025-03-02"), "first"),
  ).toBeUndefined();
  expect(photoPoint([], photo)).toBeUndefined();
});
it("keeps the selected photo while resuming rotation and clears the manual selection", async () => {
  landscape();
  const onBrowse = vi.fn();
  const { rerender } = render(PhotoCarousel, {
    selected: {
      day: "2025-01-01",
    },
    photos: photos,
    rows: [],
    onBrowse: onBrowse,
  });
  await screen.findByAltText("Snow");
  click("Previous photo");
  expect(onBrowse).toHaveBeenCalledWith(photos.images[1]);
  rerender({
    selected: photos.images[1],
    photos: photos,
    rows: [],
    onBrowse: onBrowse,
  });
  await screen.findByAltText("Park");
  click("Start photo rotation");
  expect(onBrowse).toHaveBeenLastCalledWith();
  rerender({
    photos: photos,
    rows: [],
    onBrowse: onBrowse,
  });
  expect(screen.getByAltText("Park")).toBeVisible();
  expect(button("Pause photo rotation")).toBeVisible();
});
it("interpolates by calendar days across daylight saving without rounding the input or extrapolating", () => {
  const a = reading("a", "11.123", "2025-03-08"),
    b = reading("b", "12.22", "2025-03-10");
  const points = samples([
    b,
    { ...reading("x", "20", "2025-03-09"), deleted: true },
    a,
  ]);
  const result = photoPoint(points, image("gap", "2025-03-09"), "b")!;
  expect(result.row).toBeUndefined();
  expect(result.y).toBeCloseTo(11.6715);
  expect(result.x).toBeCloseTo((points[0].x + points[1].x) / 2);
  expect(chartWeight(result.y)).toBe("11.7");
  expect(a.weight).toBe("11.123");
  expect(photoPoint(points, image("before", "2025-03-07"))).toBeUndefined();
  expect(photoPoint(points, image("after", "2025-03-11"))).toBeUndefined();
});
it("uses the last measurement before and first after a photo, with one decimal even for whole pounds", () => {
  const points = samples([
    reading("first", "24", "2026-10-14"),
    { ...reading("second", "36", "2026-10-14"), at: "2026-10-14T15:00:00Z" },
    reading("third", "36.2", "2026-12-03"),
    { ...reading("fourth", "38", "2026-12-03"), at: "2026-12-03T16:00:00Z" },
  ]);
  const result = photoPoint(points, image("gap", "2026-11-20"))!;
  expect(result.y).toBeCloseTo(36.148);
  expect(chartWeight(result.y)).toBe("36.1");
  expect(chartWeight(36)).toBe("36.0");
  expect(chartWeight(36.15)).toBe("36.2");
});
it("clears a displayed photo on a day without pictures and returns to the selected day without remounting", async () => {
  landscape(true);
  const rows: never[] = [];
  const { rerender } = render(PhotoCarousel, { photos, rows });
  await screen.findByAltText("Beach");
  rerender({ photos, rows, selected: { day: "2025-01-15" } });
  expect(screen.getByText(/No photo on Jan 15/)).toBeVisible();
  expect(screen.queryByRole("img")).toBeNull();
  rerender({ photos, rows, selected: { day: "2025-01-01" } });
  expect(await screen.findByAltText("Snow")).toBeVisible();
});
