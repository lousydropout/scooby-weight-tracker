// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { it, expect, vi, beforeEach } from "vitest";
import Memories from "../src/Memories";
import { type Milestone } from "../src/memoryData";
import * as api from "../src/api";
import { image } from "./fixtures";
import { click, input, button, dialog } from "./ui";
vi.mock("../src/api", () => ({
  changeMilestone: vi.fn(),
  galleryPhoto: vi.fn(),
}));
const event: Milestone = {
  id: "first",
  version: 1,
  deleted: false,
  title: "First swim",
  day: "2024-05-05",
  kind: "other",
  note: "Beach day",
};
const save = vi.mocked(api.changeMilestone);
beforeEach(() => {
  vi.resetAllMocks();
  save.mockResolvedValue(event);
  vi.mocked(api.galleryPhoto).mockResolvedValue("YWJj");
});
function setup(
  saved: Milestone[] = [],
  images: ReturnType<typeof image>[] = [],
) {
  const actions = {
    gallery: vi.fn(),
    updated: vi.fn(),
    authFailed: vi.fn(() => false),
  };
  render(
    <Memories
      {...actions}
      title="Poppy"
      profile="pet-1"
      isPet
      today="2025-05-05"
      saved={saved}
      events={saved.filter((e) => !e.deleted)}
      upcoming={[]}
      rows={[]}
      images={images}
    />,
  );
  return actions;
}
it("retries an interrupted save with the same ID and preserves the draft", async () => {
  const { updated } = setup();
  save.mockRejectedValueOnce(new Error("Offline"));
  click("Add milestone");
  expect(button("Save milestone")).toBeDisabled();
  input("Milestone title", "First swim");
  input("Event date", "2024-05-05");
  input("Category", "grooming");
  input(/Note/, "Beach day");
  click("Save milestone");
  expect(await screen.findByRole("alert")).toHaveTextContent("Offline");
  click("Save milestone");
  await waitFor(() => expect(updated).toHaveBeenCalledWith(event));
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);
  expect(save).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({
      kind: "grooming",
      day: event.day,
      note: event.note,
      action: "addMilestone",
    }),
  );
});
it("sends the original version when editing and confirms deletion", async () => {
  setup([event]);
  click("Edit First swim");
  click("Delete milestone");
  click("Cancel");
  expect(save).not.toHaveBeenCalled();
  input("Milestone title", "New title");
  click("Save milestone");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(save).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({
      id: event.id,
      version: 1,
      action: "editMilestone",
      title: "New title",
    }),
  );
  click("Edit First swim");
  click("Delete milestone");
  click(/^Delete$/);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(save).toHaveBeenLastCalledWith(
    "pet-1",
    expect.objectContaining({
      id: event.id,
      version: 1,
      action: "deleteMilestone",
    }),
  );
});
it("keeps deleted events out of the timeline and restores from the bin", async () => {
  const { updated } = setup([{ ...event, deleted: true }]);
  expect(screen.queryByText(event.note)).toBeNull();
  click(/^Restore First swim/);
  click(/^Restore$/, dialog());
  await waitFor(() => expect(updated).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith(
    "pet-1",
    expect.objectContaining({ action: "restoreMilestone" }),
  );
});
it("connects a milestone to its gallery date, even without images", () => {
  const { gallery } = setup([event]);
  click("Add photos");
  expect(gallery).toHaveBeenCalledWith(event.day);
  click("Open photos");
  expect(gallery).toHaveBeenLastCalledWith("");
});
it("opens comparisons, past photos and the matching day's gallery", async () => {
  const { gallery } = setup(
    [event],
    [image("a", event.day), image("b", "2025-04-02")],
  );
  expect(screen.getByText(/On this day/)).toBeVisible();
  click("Compare then and now");
  expect(dialog()).toHaveAccessibleName("Then & Now");
  click("Close comparison");
  click("Open photo for First swim");
  expect(dialog()).toHaveAccessibleName("Photo viewer");
  click("Close photo");
  click("1 photo");
  expect(gallery).toHaveBeenCalledWith(event.day);
  click(/View photo from Apr/);
  click(/^Edit$/, dialog());
  expect(gallery).toHaveBeenLastCalledWith("2025-04-02", "b");
  await waitFor(() =>
    expect(vi.mocked(api.galleryPhoto)).toHaveBeenCalledWith(
      "pet-1",
      "a",
      true,
    ),
  );
});
