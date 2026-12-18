// @vitest-environment jsdom
import { render, screen, waitFor, fireEvent } from "./render";
import { vi, beforeEach, it, expect } from "vitest";
import { createSignal } from "solid-js";
import Health from "../src/Health";
import { type Entry } from "../src/care";
import { button, click, input, dialog } from "./ui";
import { image, reading, page } from "./fixtures";
import * as api from "../src/api";
import { vetPdf } from "../src/vetPdf";
vi.mock("../src/api", () => ({
  changeCare: vi.fn(),
  history: vi.fn(),
  galleryPhoto: vi.fn(),
}));
vi.mock("../src/vetPdf", () => ({
  vetPdf: vi.fn(async () => new Blob(["PDF"])),
}));
const entry: Entry = {
  id: "e",
  day: "2026-06-08",
  deleted: false,
  version: 2,
  title: "Annual visit",
  kind: "appointment",
  note: "Hello",
  due: "2026-06-14",
  repeatDays: 7,
};
const old: Entry = {
  ...entry,
  id: "f",
  day: "2023-01-01",
  kind: "medication",
  active: true,
  dosage: "Sample",
  title: "Example medicine",
  due: "",
  repeatDays: 0,
};
const change = vi.mocked(api.changeCare);
const images = [image("a", entry.day), image("b", entry.day)];
const rows = [reading("a", "14", entry.day)];
const gallery = vi.fn(),
  updated = vi.fn(),
  authFailed = vi.fn(() => false);
const now = "2026-06-20";
function open(entries = [entry, old]) {
  function Parent() {
    const [exercise, startExercise] = createSignal(false);
    return (
      <Health
        {...{
          entries,
          images,
          rows,
          exercise: exercise(),
          startExercise,
          gallery,
          updated,
          authFailed,
        }}
        profile="pet-1"
        title="Peach"
        today={now}
        visits={[]}
      />
    );
  }
  render(() => <Parent />);
}
beforeEach(() => {
  change.mockResolvedValue(entry);
  vi.mocked(api.galleryPhoto).mockResolvedValue("YWJj");
  vi.mocked(api.history).mockResolvedValue({
    ...page("pet-1", rows),
    images,
    care: [entry, old],
  });
  Object.assign(URL, {
    createObjectURL: vi.fn(() => "blob:report"),
    revokeObjectURL: vi.fn(),
  });
});
it("retries an entry after a failed save, reusing the request id", async () => {
  open([]);
  change.mockRejectedValueOnce(new Error("offline"));
  click("Add entry");
  input("Type", "medication");
  input("Title", "Medicine");
  input("Dosage and schedule", "Sample");
  input(/Note/, "Note text");
  input(/Reminder date/, entry.day);
  input("Repeat every (days)", "7");
  click("Save entry");
  expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  click("Save entry");
  await waitFor(() => expect(updated).toHaveBeenCalled());
  expect(change.mock.calls[0]).toEqual(change.mock.calls[1]);
  expect(change).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({
      kind: "medication",
      active: true,
      dosage: "Sample",
      repeatDays: 7,
      due: entry.day,
    }),
  );
});
it("drops reminders when medication is marked stopped", async () => {
  open();
  click("Edit Example medicine");
  input(/Reminder date/, now);
  click(/Currently taking/);
  click("Save entry");
  await waitFor(() => expect(updated).toHaveBeenCalled());
  expect(change).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({ active: false, due: "", action: "editCare" }),
  );
});
it("completes and advances reminders without losing notes", async () => {
  open();
  click("Mark Annual visit done");
  expect(dialog()).toHaveTextContent("Jun 21, 2026");
  click("Complete");
  await waitFor(() => expect(updated).toHaveBeenCalled());
  expect(change).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({
      action: "editCare",
      id: "e",
      version: 2,
      due: "2026-06-21",
      note: "Hello",
    }),
  );
});
it("filters, opens the gallery and confirms deletion", async () => {
  open();
  input("Filter journal", "appointment");
  expect(screen.queryByText(old.title)).toBeNull();
  click("View photos");
  expect(gallery).toHaveBeenCalledWith(entry.day);
  click("Edit Annual visit");
  click("Delete entry");
  click("Cancel");
  expect(change).not.toHaveBeenCalled();
  click("Delete entry");
  click(/^Delete$/, dialog());
  await waitFor(() => expect(updated).toHaveBeenCalled());
  expect(change).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({ action: "deleteCare" }),
  );
});
it("restores soft deleted entries", async () => {
  open([{ ...entry, deleted: true }]);
  click(/Restore Annual visit/);
  click(/^Restore$/, dialog());
  await waitFor(() => expect(updated).toHaveBeenCalled());
  expect(change).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({ action: "restoreCare" }),
  );
});
it("allows timing without GPS and correcting the result before saving", async () => {
  open();
  click("Exercise");
  click(/GPS distance/);
  click("Start exercise");
  click("Stop exercise");
  input("Minutes", "26");
  input("Seconds", "15");
  input("Distance (mi)", "1.25");
  input("Date", "2026-06-05");
  click("Save exercise");
  await waitFor(() => expect(updated).toHaveBeenCalled());
  expect(change).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({
      kind: "exercise",
      day: "2026-06-05",
      seconds: 1575,
      meters: 2012,
      distanceSource: "manual",
    }),
  );
});
it("checks source versions and downloads only selected private photos", async () => {
  open();
  click("Vet report");
  await screen.findByText("Prepare PDF");
  expect(button(/Include notes/)).toHaveAttribute("aria-pressed", "false");
  input("From", "2026-06-01");
  input("Through", now);
  fireEvent.click(screen.getByText(/Choose photos/));
  const photo = screen.getAllByRole("button", { name: "Jun 8, 2026" })[1];
  fireEvent.click(photo);
  click(/Include notes/);
  click("Prepare PDF");
  await screen.findByRole("link", { name: "Download PDF" });
  expect(vetPdf).toHaveBeenCalledWith(
    expect.objectContaining({
      notes: true,
      care: [entry, old],
      photos: [{ day: entry.day, jpeg: "YWJj" }],
    }),
  );
  expect(api.galleryPhoto).toHaveBeenCalledWith("pet-1", "b");
  expect(api.galleryPhoto).not.toHaveBeenCalledWith("pet-1", "a");
  click("Change report");
  expect(URL.revokeObjectURL).toHaveBeenCalled();
});
it("blocks a download if a record was removed since the report opened", async () => {
  vi.mocked(api.history).mockResolvedValueOnce(page("pet-1"));
  open();
  click("Vet report");
  await screen.findByText("Prepare PDF");
  click("Prepare PDF");
  expect(await screen.findByRole("alert")).toHaveTextContent("Records changed");
  expect(screen.queryByRole("link")).toBeNull();
});
