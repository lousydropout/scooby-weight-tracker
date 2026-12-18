// @vitest-environment jsdom
import { render, screen, waitFor, fireEvent } from "./render";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { Editor, AddPet } from "../src/Editor";
import { Sheet } from "../src/Sheet";
import { prepare } from "../src/prepare";
import { page, prepared, reading } from "./fixtures";
import { button, click, input, photoFile } from "./ui";

vi.mock("../src/prepare", () => ({ prepare: vi.fn() }));
function setup(profile = "pet-1", row?: ReturnType<typeof reading>) {
  const commit = vi.fn();
  render(() => (
    <Editor
      page={page(profile)}
      row={row}
      commit={commit}
      busy={false}
      error=""
    />
  ));
  return commit;
}
it("defaults to pet only and retains a different weight draft per pet", () => {
  const save = setup();
  expect(button("Pet only")).toHaveAttribute("aria-pressed", "true");
  input(/Mochi’s weight/, "6,51");
  input("Pet", "scooby");
  expect(screen.getByLabelText(/Scooby’s weight/)).toHaveValue("");
  input(/Scooby’s weight/, "37");
  input("Pet", "pet-1");
  click("Save weight");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ weight: "6.51", pair: undefined, action: "add" }),
    "pet-1",
  );
});
it("subtracts the selected person and clears obsolete inputs when the pet or person changes", () => {
  const save = setup();
  click("Person + pet");
  expect(screen.getByLabelText("Person")).toHaveValue("vincent");
  input("Together (lb)", "134.02");
  input("Vincent alone (lb)", "123.111");
  expect(screen.getByRole("status")).toHaveTextContent("10.909 lb");
  input("Pet", "scooby");
  expect(screen.getByLabelText("Together (lb)")).toHaveValue("");
  input("Person", "jackie");
  expect(screen.getByLabelText("Jackie alone (lb)")).toHaveValue("");
  input("Together (lb)", "143");
  input("Jackie alone (lb)", "116");
  click("Save both weights");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      weight: "27",
      pair: { human: "116", combined: "143", person: "jackie", pet: "scooby" },
    }),
    "scooby",
  );
});
it("rejects a combined reading below the person’s weight", () => {
  const save = setup("jackie");
  click("Person + pet");
  input("Together (lb)", "140");
  input("Jackie alone (lb)", "141");
  expect(screen.getByRole("alert")).toHaveTextContent(/higher/);
  expect(button("Save both weights")).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
});
it("human first retains the selected human as the primary entry for notes and photos", async () => {
  const save = setup("fiona");
  expect(button("Person only")).toHaveAttribute("aria-pressed", "true");
  click("Person + pet");
  input("Pet", "pet-1");
  input("Together (lb)", "141");
  input("Fiona alone (lb)", "126");
  input("Date and time", "2025-05-15T08:05");
  input(/Note/, "  Morning  ");
  vi.mocked(prepare).mockResolvedValueOnce(prepared);
  await userEvent.upload(screen.getByLabelText("Choose a photo"), photoFile());
  await screen.findByAltText("Selected weigh-in");
  click("Save both weights");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      weight: "126",
      note: "Morning",
      galleryPhoto: { ...prepared, day: "2025-05-15", caption: "" },
    }),
    "fiona",
  );
});
it("never reuses a stale pair when switching back to a direct measurement", () => {
  const save = setup();
  click("Person + pet");
  input("Together (lb)", "102");
  input("Vincent alone (lb)", "100");
  click("Person only");
  input(/Vincent’s weight/, "110");
  click("Save weight");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ weight: "110", pair: undefined }),
    "vincent",
  );
});
it("retains the request ID for a retry and issues a new one after changes", () => {
  const save = setup();
  input(/Mochi’s weight/, "-4");
  click("Save weight");
  expect(screen.getByRole("alert")).toHaveTextContent(/positive/);
  expect(save).not.toHaveBeenCalled();
  input(/Mochi’s weight/, "4");
  click("Save weight");
  click("Save weight");
  input(/Note/, "Updated");
  click("Save weight");
  const [a, b, c] = save.mock.calls.map(([change]) => change.requestId);
  expect(a).toBeTruthy();
  expect(a).toBe(b);
  expect(b).not.toBe(c);
});
it("keeps original time and precision when adding a note to a legacy reading", () => {
  const row = {
    ...reading(),
    at: "2025-05-03T02:34:56.123456Z",
    weight: "9.500000000000001",
  };
  const save = setup("scooby", row);
  expect(screen.queryByText("Pet only")).toBeNull();
  input(/Note/, "vet");
  click("Save changes");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      id: row.id,
      version: 1,
      weight: undefined,
      at: row.at,
      note: "vet",
    }),
    "scooby",
  );
});
it("handles photo processing errors, reselection and removal", async () => {
  setup();
  vi.mocked(prepare)
    .mockRejectedValueOnce(new Error("decode"))
    .mockResolvedValueOnce(prepared);
  const choose = screen.getByLabelText("Take a photo");
  fireEvent.change(choose, { target: { files: [photoFile()] } });
  expect(button("Save weight")).toBeDisabled();
  expect(await screen.findByRole("alert")).toHaveTextContent(/prepare/);
  fireEvent.change(choose, { target: { files: [photoFile()] } });
  await screen.findByAltText("Selected weigh-in");
  click("Remove photo");
  await waitFor(() =>
    expect(screen.queryByAltText("Selected weigh-in")).toBeNull(),
  );
});
it("trims the pet name, rejects spaces and reuses the token across retries", () => {
  const create = vi.fn();
  render(() => <AddPet error="" create={create} busy={false} />);
  input("Pet name", "    ");
  expect(button("Add pet")).toBeDisabled();
  input("Pet name", "  Mochi  ");
  click("Add pet");
  click("Add pet");
  input("Pet name", "Biscuit");
  click("Add pet");
  expect(create.mock.calls[0][0]).toBe("Mochi");
  expect(create.mock.calls[0]).toEqual(create.mock.calls[1]);
  expect(create.mock.calls[2][1]).not.toBe(create.mock.calls[1][1]);
});

it.each([true, false])(
  "guards close, escape and backdrop actions while busy=%s",
  (busy) => {
    const close = vi.fn();
    render(() => (
      <Sheet title="Confirm" busy={busy} close={close}>
        <p>Inside</p>
      </Sheet>
    ));
    const modal = screen.getByRole("dialog");
    fireEvent.click(screen.getByText("Inside"));
    expect(close).not.toHaveBeenCalled();
    fireEvent(modal, new Event("cancel", { cancelable: true }));
    fireEvent.click(modal);
    click("Close");
    expect(close).toHaveBeenCalledTimes(busy ? 0 : 3);
  },
);
it("lets a pet-first pair attach the note and photo to the selected person", async () => {
  const save = setup();
  click("Person + pet");
  expect(button("Mochi")).toHaveAttribute("aria-pressed", "true");
  click("Vincent");
  input("Person", "jackie");
  expect(button("Jackie")).toHaveAttribute("aria-pressed", "true");
  input("Together (lb)", "130");
  input("Jackie alone (lb)", "119");
  input(/Note for Jackie/, "Morning");
  vi.mocked(prepare).mockResolvedValueOnce(prepared);
  await userEvent.upload(screen.getByLabelText("Choose a photo"), photoFile());
  await screen.findByAltText("Selected weigh-in");
  click("Save both weights");
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      weight: "119",
      note: "Morning",
      galleryPhoto: expect.objectContaining(prepared),
      pair: { pet: "pet-1", person: "jackie", human: "119", combined: "130" },
    }),
    "jackie",
  );
});
it("retains a dirty form on cancel, then requires explicit discard on backdrop close", () => {
  const close = vi.fn();
  render(() => (
    <Sheet title="Log" busy={false} close={close}>
      <Editor page={page("pet-1")} commit={vi.fn()} busy={false} error="" />
    </Sheet>
  ));
  const modal = screen.getByRole("dialog");
  input(/Note/, "Test draft");
  fireEvent(modal, new Event("cancel", { cancelable: true }));
  expect(button("Keep editing")).toHaveFocus();
  click("Keep editing");
  expect(screen.getByLabelText(/Note/)).toHaveValue("Test draft");
  fireEvent.click(modal);
  expect(close).not.toHaveBeenCalled();
  click("Discard changes");
  expect(close).toHaveBeenCalledOnce();
});
