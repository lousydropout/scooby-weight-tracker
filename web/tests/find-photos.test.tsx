// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor } from "./render";
import { it, expect, vi } from "vitest";
import FindPhotos, { matchWindow } from "../src/FindPhotos";
import { parseDay } from "../src/dates";
import { taken } from "../src/prepare";
import { button, click, photoFile } from "./ui";

vi.mock("../src/prepare", () => ({
  maxPhotoBytes: 32 * 1024 * 1024,
  taken: vi.fn(),
}));

it("includes both two-day boundaries over leap day and excludes the third day", () => {
  const days = matchWindow(["2024-02-29"]);
  expect(days.size).toBe(5);
  for (const date of ["2024-02-27", "2024-03-02"])
    expect(days.get(parseDay(date))).toEqual({
      day: "2024-02-29",
      distance: 2,
    });
  for (const date of ["2024-02-26", "2024-03-03"])
    expect(days.has(parseDay(date))).toBe(false);
});

it("uses exact dates first, resolves ties to the earlier day, and deduplicates overlapping windows", () => {
  const days = matchWindow(["2025-01-02", "2024-12-31", "2025-01-02"]);
  expect(days.size).toBe(7);
  expect(days.get(parseDay("2025-01-01"))?.day).toBe("2024-12-31");
  expect(days.get(parseDay("2025-01-02"))?.distance).toBe(0);
  expect(days.get(parseDay("2025-01-03"))?.day).toBe("2025-01-02");
  expect(matchWindow([]).size).toBe(0);
});
function setup() {
  const close = vi.fn(),
    review = vi.fn(),
    revoke = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = () => "blob:test";
      static revokeObjectURL = revoke;
    },
  );
  const view = render(() => (
    <FindPhotos
      dates={["2025-03-09"]}
      title="Mochi"
      review={review}
      close={close}
    />
  ));
  const search = (files: File[]) =>
    fireEvent.change(screen.getByLabelText("Photos to search"), {
      target: { files },
    });
  return { close, review, search, revoke, ...view };
}
it("skips non-images, oversize files, missing camera dates and out-of-range photos, then supports a new search", async () => {
  const { search, review } = setup();
  const big = photoFile();
  Object.defineProperty(big, "size", { value: 33 * 1024 * 1024 });
  vi.mocked(taken)
    .mockResolvedValueOnce("")
    .mockResolvedValueOnce("2025-03-12T00:00:00Z");
  search([]);
  search([big, new File(["x"], "notes.txt"), photoFile(), photoFile()]);
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(
      /No matches.*1 outside.*1 without.*2 non-images/,
    ),
  );
  expect(taken).toHaveBeenCalledTimes(2);
  click("Search again");
  expect(button("Choose photos to search")).toBeVisible();
  expect(review).not.toHaveBeenCalled();
});
it("only passes checked matches to review across pages and releases local previews", async () => {
  const { search, review, revoke, unmount } = setup();
  const items = Array.from(
    { length: 25 },
    (_, i) => new File(["x"], i + ".jpg", { type: "image/jpeg" }),
  );
  const captured = "2025-03-09T00:01:00+13:00";
  vi.mocked(taken).mockResolvedValue(captured);
  search(items);
  const first = await screen.findByRole("checkbox", { name: /\b0\.jpg/ });
  expect(screen.getAllByRole("checkbox")).toHaveLength(24);
  expect(first).not.toBeChecked();
  fireEvent.click(first);
  click("Next");
  expect(revoke).toHaveBeenCalledTimes(24);
  fireEvent.click(screen.getByRole("checkbox"));
  click("Previous");
  expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
  fireEvent.click(screen.getAllByRole("checkbox")[0]);
  click("Review 1 photo");
  expect(review).toHaveBeenCalledWith([
    { file: items[24], captured, day: "2025-03-09", distance: 0 },
  ]);
  unmount();
  expect(revoke).toHaveBeenCalledTimes(49);
});
it("stops reading after cancelling a search", async () => {
  const { close, search, unmount } = setup();
  let complete!: (stamp: string) => void;
  vi.mocked(taken).mockReturnValueOnce(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  search([photoFile(), photoFile()]);
  click("Cancel search");
  expect(close).toHaveBeenCalledOnce();
  unmount();
  complete("");
  await waitFor(() => expect(taken).toHaveBeenCalledTimes(1));
});
it("passes undated originals to date review without requiring reselection", async () => {
  const { review, search } = setup();
  const files = [photoFile(), photoFile()];
  vi.mocked(taken).mockResolvedValue("");
  search(files);
  fireEvent.click(
    await screen.findByRole("button", { name: "Choose dates for 2 photos" }),
  );
  expect(review).toHaveBeenCalledWith(
    files.map((file) => ({ file, captured: "", day: "" })),
  );
});
it("keeps dated matches checked and includes only explicitly chosen undated photos", async () => {
  const { review, search } = setup();
  const files = [photoFile(), photoFile(), photoFile()];
  vi.mocked(taken)
    .mockResolvedValueOnce("2025-03-09T12:00:00Z")
    .mockResolvedValue("");
  search(files);
  fireEvent.click(await screen.findByRole("checkbox"));
  expect(button("Review 1 photo")).toBeVisible();
  click("Select undated photos");
  fireEvent.click(screen.getAllByRole("checkbox")[1]);
  click("Review 2 photos");
  expect(review.mock.calls[0][0]).toEqual([
    expect.objectContaining({ file: files[0], day: "2025-03-09" }),
    { file: files[2], captured: "", day: "" },
  ]);
});
