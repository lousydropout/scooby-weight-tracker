// @vitest-environment jsdom
import { render, screen, fireEvent } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { ageAt } from "../src/pets";
import { button, click, input, photoFile } from "./ui";
import { prepare } from "../src/prepare";
import { prepared } from "./fixtures";
import PetEditor from "../src/PetEditor";
vi.mock("../src/prepare", () => ({ prepare: vi.fn() }));
it.each([
  ["", "2026-02-07", ""],
  ["2024-04-10", "2024-04-09", ""],
  ["2024-04-10", "2024-04-10", "0 days"],
  ["2024-04-10", "2024-04-11", "1 day"],
  ["2024-03-01", "2024-03-31", "30 days"],
  ["2024-01-31", "2024-02-29", "1 mo"],
  ["2024-02-29", "2025-02-28", "1 yr"],
  ["2024-12-23", "2025-12-22", "11 mo"],
  ["2024-08-29", "2026-01-30", "1 yr 5 mo"],
])("uses completed calendar units from %s to %s", (birthday, day, text) =>
  expect(ageAt(birthday, day)).toBe(text),
);
function editor() {
  const save = vi.fn(),
    close = vi.fn();
  render(
    <PetEditor
      id="pet-1"
      title="Luna"
      busy={false}
      error=""
      save={save}
      close={close}
    />,
  );
  return { save, close };
}
it("keeps a profile draft after failed picture decoding and sends just a resized portrait", async () => {
  const { save } = editor();
  vi.mocked(prepare)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(prepared);
  const upload = () =>
    fireEvent.change(screen.getByLabelText("Pet picture"), {
      target: { files: [photoFile()] },
    });
  click("Choose picture");
  upload();
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t read");
  input("Pet name", "Mochi");
  input(/Breed/, "Mixed");
  input(/Birthday/, "2024-04-01");
  input(/Adoption date/, "2024-03-01");
  expect(button("Save profile")).toBeDisabled();
  input(/Adoption date/, "2024-05-01");
  upload();
  await screen.findByAltText("Pet portrait");
  expect(button("Archive pet")).toBeDisabled();
  click("Close");
  click("Keep editing");
  click("Save profile");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      id: "pet-1",
      name: "Mochi",
      breed: "Mixed",
      version: 0,
      avatar: prepared.thumb,
      birthday: "2024-04-01",
      adopted: "2024-05-01",
      action: "editPet",
    }),
  );
  expect(save.mock.calls[0][0]).not.toHaveProperty("jpeg");
  click("Remove");
  expect(screen.queryByAltText("Pet portrait")).toBeNull();
});
it("requires confirmation on archive and allows cancelling", () => {
  const { save } = editor();
  click("Archive pet");
  click("Cancel");
  expect(save).not.toHaveBeenCalled();
  click("Archive pet");
  click("Archive pet");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ version: 0, id: "pet-1", action: "archivePet" }),
  );
});
