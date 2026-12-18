// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "./render";
import { beforeEach, it, expect, vi } from "vitest";
import * as api from "../src/api";
import { prepare } from "../src/prepare";
import Gallery from "../src/Gallery";
import { ordered } from "../src/PhotoViewer";
import { SavedPhoto } from "../src/Photo";
import { image, prepared, reading } from "./fixtures";
import { button, click, input, dialog, photoFile } from "./ui";

vi.mock("../src/prepare", () => ({
  prepare: vi.fn(),
  taken: vi.fn(),
  maxPhotoBytes: 32 * 1024 * 1024,
}));
vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  gallery: vi.fn(),
  galleryPhoto: vi.fn(),
  changePhoto: vi.fn(),
  photo: vi.fn(),
}));
const change = vi.mocked(api.changePhoto);
const preview = vi.mocked(api.galleryPhoto);
beforeEach(() => {
  vi.mocked(prepare).mockResolvedValue(prepared);
  preview.mockResolvedValue("dGh1bWI=");
  change.mockResolvedValue(image());
  vi.mocked(api.gallery).mockResolvedValue([image()]);
});
function open(images = [image()], initialDay = "") {
  const actions = {
    updated: vi.fn(),
    authFailed: vi.fn(() => false),
    present: vi.fn(),
  };
  render(() => (
    <Gallery
      {...actions}
      title="Mochi"
      profile="pet-1"
      initialDay={initialDay}
      images={images}
      rows={[reading()]}
    />
  ));
  return actions;
}
function upload(n: number, name = "Choose photos") {
  fireEvent.change(screen.getByLabelText(name), {
    target: { files: Array.from({ length: n }, photoFile) },
  });
}
const btn = (name: string | RegExp) => screen.findByRole("button", { name });
const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

it("filters by month and paginates the active gallery independently of deleted photos", async () => {
  const records = Array.from({ length: 37 }, (_, i) => image(String(i)));
  open([...records, image("feb", "2025-02-17")]);
  expect(screen.getAllByRole("button", { name: /Open Mar/ })).toHaveLength(36);
  click("Show more photos");
  expect(await btn(/Open Mar.*photo 37/)).toBeVisible();
  input("Filter photos by year or month", "2025-02");
  expect(screen.getByText("No weigh-in")).toBeVisible();
  expect(screen.queryByText(/Mar 1/)).toBeNull();
  await screen.findByAltText("Sunrise");
});
it("loads full images on demand, retries and sends a versioned favorite change", async () => {
  preview
    .mockResolvedValueOnce("bG93")
    .mockRejectedValueOnce(new Error("offline"));
  const { updated, present } = open();
  await screen.findByAltText("Sunrise");
  expect(preview).toHaveBeenCalledWith("pet-1", "sun", true);
  click("Present");
  expect(present).toHaveBeenCalledOnce();
  click(/Open Mar/);
  fireEvent.click(await btn("Retry photo"));
  await within(dialog()).findByAltText("Sunrise");
  expect(preview).toHaveBeenLastCalledWith("pet-1", "sun");
  click("Edit");
  click("Favorite");
  await closed();
  expect(change).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({
      action: "favoritePhoto",
      version: 1,
      favorite: true,
      id: "sun",
    }),
  );
  expect(updated).toHaveBeenCalledWith([image()]);
});
it("moves a photo without replacing its capture metadata and refreshes on conflict", async () => {
  change.mockRejectedValueOnce(new api.ApiError("Already changed", 409));
  const { updated } = open();
  click(/Open Mar/);
  click("Edit");
  click(/^Gallery date,/);
  click("Next month");
  click("Apr 12, 2025, No weigh-in");
  input("Caption", "Walk");
  expect(button("Favorite")).toBeDisabled();
  click("Save changes");
  expect(await screen.findByRole("alert")).toHaveTextContent("Already changed");
  expect(updated).toHaveBeenCalled();
  const body = change.mock.calls[0][1];
  expect(body).toMatchObject({
    action: "editPhoto",
    caption: "Walk",
    day: "2025-04-12",
  });
  expect(body).not.toHaveProperty("captured");
  expect(body).not.toHaveProperty("jpeg");
});
it("previews, undoes and saves a replacement only after confirmation", async () => {
  open();
  click(/Open Mar/);
  click("Edit");
  const replace = () => upload(1, "Replacement photo");
  vi.mocked(prepare).mockRejectedValueOnce(new Error());
  replace();
  expect(await screen.findByRole("alert")).toHaveTextContent(/open this photo/);
  replace();
  await screen.findByAltText("New photo");
  click("Undo replace");
  expect(change).not.toHaveBeenCalled();
  replace();
  fireEvent.click(await btn("Save replacement"));
  await closed();
  expect(change).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({ ...prepared, action: "editPhoto" }),
  );
});
it("supports cancelling deletion and restoring from the deleted list", async () => {
  open([image(), { ...image("gone"), deleted: true }]);
  click(/Open Mar/);
  click("Edit");
  click("Delete photo");
  click("Cancel");
  expect(change).not.toHaveBeenCalled();
  click("Delete photo");
  click("Delete photo");
  await closed();
  expect(change.mock.calls[0][1]).toMatchObject({
    action: "deletePhoto",
    id: "sun",
  });
  click(/Deleted photos/);
  click(/Open Mar/);
  click("Restore photo");
  await closed();
  expect(change.mock.calls[1][1]).toMatchObject({
    action: "restorePhoto",
    id: "gone",
  });
  click("Return to photos");
  await screen.findByAltText("Sunrise");
});
it("reviews missing dates and applies a fallback only to undated files", async () => {
  vi.mocked(prepare).mockResolvedValueOnce({ ...prepared, captured: "" });
  vi.mocked(prepare)
    .mockResolvedValueOnce(prepared)
    .mockResolvedValueOnce({ ...prepared, captured: "" });
  open([]);
  upload(3);
  await btn("Apply to 2 undated photos");
  expect(button("Choose next date · 2 left")).toBeEnabled();
  click(/^Date for undated photos,/);
  input("Year", "2024");
  input("Month", "11");
  click("Dec 30, 2024, No weigh-in");
  click("Apply to 2 undated photos");
  expect(button(/^Gallery date 3,/)).toHaveTextContent("Dec 30, 2024");
  expect(button(/^Gallery date 2,/)).toHaveTextContent("Mar 1, 2025");
  click(/^Gallery date 2,/);
  click("Mar 2, 2025, No weigh-in");
  input("Caption 2", "Mochi");
  click("Remove selection 3");
  expect(change).not.toHaveBeenCalled();
  click("Upload 2 photos");
  await screen.findByText(/2 photos added/);
  expect(change.mock.calls[0][1]).toMatchObject({
    day: "2024-12-30",
    captured: "",
  });
  expect(change.mock.calls[1][1]).toMatchObject({
    day: "2025-03-02",
    caption: "Mochi",
    captured: prepared.captured,
  });
  expect(change.mock.calls[1][1]).not.toHaveProperty("name");
});
it("keeps successful files out of a retry and reuses the same ID for an uncertain write", async () => {
  change
    .mockResolvedValueOnce(image())
    .mockRejectedValueOnce(new api.ApiError("Try later", 503));
  open([]);
  upload(3);
  fireEvent.click(await btn("Upload 3 photos"));
  await btn("Retry 1 photo");
  expect(change).toHaveBeenCalledTimes(3);
  click("Retry 1 photo");
  await screen.findByText(/3 photos added/);
  expect(change.mock.calls[3]).toEqual(change.mock.calls[1]);
  expect(change.mock.calls[0][1]).not.toEqual(change.mock.calls[1][1]);
  expect(change).toHaveBeenCalledTimes(4);
});
it("stops a batch on connection loss and confirms discard", async () => {
  change.mockRejectedValueOnce(new api.ApiError("Connection lost", 0));
  open([]);
  upload(2);
  fireEvent.click(await btn("Upload 2 photos"));
  await btn("Retry 2 photos");
  expect(change).toHaveBeenCalledOnce();
  click("Close");
  click("Keep reviewing");
  click("Close");
  click("Discard");
  await closed();
});
it("keeps manual date overrides when adding via the day button and handles refresh failures", async () => {
  vi.mocked(api.gallery).mockRejectedValueOnce(new Error());
  open([image("a", "2025-02-02")], "2025-02-02");
  click(/Add photos for/);
  upload(1);
  await btn("Upload 1 photo");
  expect(button(/^Gallery date 1,/)).toHaveTextContent("Feb 2, 2025");
  click("Upload 1 photo");
  await closed();
  click("Refresh");
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
it("allows dismissing unreadable selections without uploading them", async () => {
  vi.mocked(prepare).mockRejectedValueOnce(new Error());
  open([]);
  upload(1);
  expect(await screen.findByRole("alert")).toHaveTextContent(/read this file/);
  click("Done");
  await closed();
  expect(change).not.toHaveBeenCalled();
});
it("loads, retries and closes a legacy weigh-in attachment", async () => {
  vi.mocked(api.photo)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce("aW1hZ2U=");
  render(() => <SavedPhoto profile="scooby" row={reading()} />);
  fireEvent.click(await btn("Retry photo"));
  fireEvent.click(await btn("View full photo"));
  expect(dialog()).toBeVisible();
  click("Close photo");
  await closed();
});
it("defers thumbnail downloads until a tile enters the viewport and cleans up the observer", async () => {
  const disconnect = vi.fn();
  let target!: Element;
  let notify!: (
    entries: { target: Element; isIntersecting: boolean }[],
  ) => void;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: typeof notify) {
        notify = callback;
      }
      observe(el: Element) {
        target = el;
      }
      unobserve() {}
      disconnect = disconnect;
    },
  );
  open();
  notify([{ target, isIntersecting: false }]);
  expect(preview).not.toHaveBeenCalled();
  notify([{ target, isIntersecting: true }]);
  await screen.findByAltText("Sunrise");
  expect(preview).toHaveBeenCalledWith("pet-1", "sun", true);
  click("Compact grid");
  expect(disconnect).toHaveBeenCalled();
});
it("shows a placeholder for a broken thumbnail but still lets the user view the full image", async () => {
  preview.mockRejectedValueOnce(new Error("missing thumbnail"));
  open();
  await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
  click(/Open Mar/);
  await within(dialog()).findByAltText("Sunrise");
  expect(preview).toHaveBeenLastCalledWith("pet-1", "sun");
});
it("stops importing on an expired session without attempting the next upload", async () => {
  const { authFailed } = open([]);
  authFailed.mockReturnValue(true);
  const error = new api.ApiError("Session expired", 401);
  change.mockRejectedValueOnce(error);
  upload(2);
  fireEvent.click(await btn("Upload 2 photos"));
  await waitFor(() => expect(authFailed).toHaveBeenCalledWith(error));
  expect(change).toHaveBeenCalledOnce();
  expect(api.gallery).not.toHaveBeenCalled();
});
it("uses the selected date for a camera capture opened from a filtered gallery", async () => {
  open([], "2024-03-10");
  click("Take photo");
  upload(1, "Capture photo");
  await btn("Upload 1 photo");
  expect(button(/^Gallery date 1,/)).toHaveTextContent("Mar 10, 2024");
});
it("shows the old attachment as a preview while editing", async () => {
  vi.mocked(api.photo).mockResolvedValueOnce("aW1hZ2U=");
  render(() => <SavedPhoto preview profile="scooby" row={reading()} />);
  expect(await screen.findByAltText("Current attachment")).toBeVisible();
  expect(screen.queryByRole("button", { name: "View full photo" })).toBeNull();
});

it("offers one-tap weigh-in dates without changing the camera timestamp", async () => {
  const captured = "2025-03-02T00:05:00+14:00";
  vi.mocked(prepare).mockResolvedValueOnce({ ...prepared, captured });
  open([]);
  upload(1);
  await btn("Upload 1 photo");
  expect(screen.getByText("Taken Mar 2, 2025 · 00:05")).toBeVisible();
  expect(button(/^Gallery date 1,/)).toHaveTextContent("No weigh-in");
  click(/Mar 1, 2025 1 day earlier/);
  expect(button(/^Gallery date 1,/)).toHaveTextContent("1 weigh-in");
  click(/Use capture date/);
  expect(button(/^Gallery date 1,/)).toHaveTextContent("Mar 2, 2025");
  click(/Mar 1, 2025 1 day earlier/);
  click("Upload 1 photo");
  await closed();
  expect(change.mock.calls[0][1]).toMatchObject({
    day: "2025-03-01",
    captured,
  });
});

it("opens an undated upload at the latest weigh-in without assigning it until chosen", async () => {
  vi.mocked(prepare).mockResolvedValueOnce({ ...prepared, captured: "" });
  open([]);
  upload(1);
  await screen.findByText("No capture date found");
  click("Choose missing date");
  const calendar = screen.getByRole("dialog", { name: "Gallery date" });
  expect(button("Mar 1, 2025, 1 weigh-in", calendar)).toHaveClass(
    "has-reading",
  );
  click("Previous month", calendar);
  expect(screen.getByRole("group", { name: "February 2025" })).toBeVisible();
  click("Close", calendar);
  expect(change).not.toHaveBeenCalled();
  expect(button("Choose missing date")).toBeEnabled();
  click(/^Gallery date 1,/);
  click("Mar 1, 2025, 1 weigh-in");
  click("Upload 1 photo");
  await closed();
  expect(change.mock.calls[0][1]).toMatchObject({
    day: "2025-03-01",
    captured: "",
  });
});

it("updates suggestions for replacements and restores them on undo", async () => {
  open();
  click(/Open Mar/);
  click("Edit");
  vi.mocked(prepare).mockResolvedValueOnce({
    ...prepared,
    captured: "2025-02-27T19:54:30Z",
  });
  upload(1, "Replacement photo");
  await screen.findByText("Taken Feb 27, 2025 · 19:54");
  expect(button(/Mar 1, 2025 2 days later/)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  click("Undo replace");
  expect(screen.queryByText(/days later/)).toBeNull();
  expect(screen.getByText("Taken Mar 1, 2025 · 10:00")).toBeVisible();
  expect(change).not.toHaveBeenCalled();
});

it("compares chosen dates in chronological order even when uploaded in reverse", async () => {
  const a = { ...image("first", "2025-02-01"), caption: "First" };
  const b = { ...image("second", "2025-03-01"), caption: "Second" };
  open([b, a, { ...image("deleted", "2024-01-01"), deleted: true }]);
  click("Compact grid");
  click("Then & Now");
  expect(dialog()).toHaveTextContent("28 days apart");
  expect(screen.getByRole("group", { name: "Then" })).toHaveTextContent(
    "First",
  );
  expect(screen.getByRole("group", { name: "Now" })).toHaveTextContent(
    "Second",
  );
  expect(dialog()).toHaveTextContent("No weigh-in");
  click("Close comparison");
  click("Select");
  click(/Select Mar 1/);
  expect(button("Then & Now")).toBeDisabled();
  click(/Select Feb 1/);
  click("Then & Now");
  expect(dialog()).toHaveTextContent("28 days apart");
  click("Close comparison");
  click("Cancel");
  click("Date groups");
  expect(button("Date groups")).toHaveAttribute("aria-pressed", "true");
});
it("orders by assigned date, then capture time or upload time regardless of favorite", () => {
  const photos = [
    { ...image("evening"), captured: "2025-03-01T19:00:00Z", favorite: true },
    { ...image("no-camera-date"), captured: "" },
    { ...image("deleted"), deleted: true },
    {
      ...image("morning"),
      captured: "2025-03-01T06:00:00Z",
      created: "2025-07-01T09:00:00Z",
    },
    { ...image("reassigned", "2025-02-22"), captured: "2025-06-01T16:00:00Z" },
  ];
  expect(ordered(photos).map((p) => p.id)).toEqual([
    "reassigned",
    "morning",
    "no-camera-date",
    "evening",
  ]);
});
it("zooms and pans without changing photos, resets on navigation and wraps", async () => {
  open([image("first", "2025-02-01"), image("second", "2025-03-01")]);
  click(/Open Feb/);
  const modal = dialog();
  const frame = modal.querySelector(".zoom-frame") as HTMLElement;
  const img = await within(modal).findByRole("img");
  frame.setPointerCapture = vi.fn();
  vi.spyOn(frame, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 300, 300),
  );
  const touch = (type: string, pointerId: number, x: number) =>
    fireEvent(
      frame,
      new PointerEvent(type, {
        pointerId,
        clientX: x,
        clientY: 150,
        bubbles: true,
        button: 0,
      }),
    );
  Object.defineProperties(img, {
    naturalWidth: { value: 300 },
    naturalHeight: { value: 1200 },
  });
  touch("pointerdown", 1, 100);
  touch("pointercancel", 1, 20);
  expect(modal).toHaveTextContent("1 / 2");
  touch("pointerdown", 1, 100);
  touch("pointerdown", 2, 200);
  touch("pointermove", 2, 300);
  expect(button("Reset zoom")).toHaveTextContent("200%");
  touch("pointerup", 2, 300);
  touch("pointermove", 1, 30);
  touch("pointerup", 1, 30);
  expect(img.style.transform).toBe("translate(0px,0px) scale(2)");
  expect(modal).toHaveTextContent("1 / 2");
  click("Zoom out");
  fireEvent.doubleClick(frame);
  expect(button("Reset zoom")).toHaveTextContent("200%");
  click("Reset zoom");
  click("Zoom in");
  click("Previous photo");
  expect(modal).toHaveTextContent("2 / 2");
  await within(modal).findByRole("img");
  expect(
    await within(modal).findByRole("button", { name: "Reset zoom" }),
  ).toHaveTextContent("100%");
  fireEvent.keyDown(modal, { key: "ArrowRight" });
  expect(modal).toHaveTextContent("1 / 2");
  click("Next photo");
  expect(modal).toHaveTextContent("2 / 2");
  click("Close photo");
  await closed();
});
it("moves only photos whose dates change without rewriting the image", async () => {
  open([image("first", "2025-02-01"), image("second", "2025-03-01")]);
  click("Select");
  click(/Select Mar 1/);
  click(/Select Feb 1/);
  click("Change date");
  click(/New gallery date/);
  click(/Mar 1, 2025, 1 weigh-in/);
  click("Move 1 photo");
  await screen.findByText("Photo dates updated");
  expect(change).toHaveBeenCalledOnce();
  expect(change.mock.calls[0][1]).toMatchObject({
    action: "editPhoto",
    id: "first",
    caption: "Sunrise",
    day: "2025-03-01",
    version: 1,
  });
  expect(change.mock.calls[0][1]).not.toHaveProperty("jpeg");
});
it("keeps the failed and unattempted photos selected after an interrupted deletion", async () => {
  open([image("one"), image("two"), image("three")]);
  click("Select");
  for (const item of screen.getAllByRole("button", { name: /^Select Mar/ }))
    fireEvent.click(item);
  click("Delete");
  click("Cancel", dialog());
  expect(change).not.toHaveBeenCalled();
  change
    .mockResolvedValueOnce(image())
    .mockRejectedValueOnce(new api.ApiError("Offline", 0));
  click("Delete");
  click("Delete 3 photos");
  await screen.findByText(/2 unconfirmed/);
  expect(change).toHaveBeenCalledTimes(2);
  expect(screen.getByText("2 selected")).toBeVisible();
});
it("combines assigned year, favorite and missing reading filters and reuses thumbnails", async () => {
  open([
    image("matching"),
    { ...image("winter", "2025-02-12"), favorite: true },
    { ...image("older", "2024-08-17"), favorite: true },
    image("unmatched", "2025-06-07"),
  ]);
  await waitFor(() =>
    expect(screen.getAllByAltText("Sunrise")).toHaveLength(4),
  );
  input("Filter photos by year or month", "2025");
  click("Without weigh-ins");
  expect(screen.getAllByRole("button", { name: /^Open / })).toHaveLength(2);
  click("Favorites");
  expect(button(/^Open Feb/)).toBeVisible();
  expect(button("Select")).toBeVisible();
  input("Filter photos by year or month", "2025-03");
  click("Clear filters");
  await waitFor(() =>
    expect(screen.getAllByAltText("Sunrise")).toHaveLength(4),
  );
  expect(preview).toHaveBeenCalledTimes(4);
});
