// @vitest-environment jsdom
import { render, screen, fireEvent, act } from "./render";
import { beforeEach, expect, it, vi } from "vitest";
import * as api from "../src/api";
import { App } from "../src/App";
import { button, click, dialog, input } from "./ui";
import { image, page, reading } from "./fixtures";

vi.mock("../src/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/api")>()),
  history: vi.fn(),
  save: vi.fn(),
  addPet: vi.fn(),
  changePet: vi.fn(),
  gallery: vi.fn(),
  galleryPhoto: vi.fn(),
  signIn: vi.fn(),
  sendCode: vi.fn(),
  logout: vi.fn(),
  clearAccess: vi.fn(),
}));
const history = vi.mocked(api.history),
  save = vi.mocked(api.save);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.galleryPhoto).mockResolvedValue("YWJj");
});
const blocked = new api.ApiError("Private", 401);
const offline = new api.ApiError("Offline", 0);
const heading = (name: string) => screen.findByRole("heading", { name });
const ready = async (data = page()) => {
  history.mockResolvedValueOnce(data);
  render(() => <App />);
  await screen.findByLabelText("Choose profile");
  await act(async () => {}); // Let the profile's window listeners mount before simulating focus.
};
async function login() {
  history.mockRejectedValueOnce(blocked);
  render(() => <App />);
  await screen.findByLabelText("Email address");
  input("Email address", "member@example.org");
}
function ios() {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    "iPhone AppleWebKit Mobile",
  );
}

it("signs in after a rejected code and signs back out", async () => {
  await login();
  vi.mocked(api.sendCode).mockResolvedValueOnce("challenge");
  click("Email me a code");
  await screen.findByLabelText("Email code");
  expect(button(/Resend in/)).toBeDisabled();
  vi.mocked(api.signIn)
    .mockRejectedValueOnce(new Error("Code expired"))
    .mockResolvedValueOnce();
  input("Email code", "12a34");
  click("Sign in");
  expect(await screen.findByRole("alert")).toHaveTextContent("Code expired");
  expect(api.signIn).toHaveBeenCalledWith(
    "member@example.org",
    "1234",
    "challenge",
  );
  history.mockResolvedValueOnce({ ...page("scooby"), viewer: "jackie" });
  input("Email code", "987654");
  click("Sign in");
  await screen.findByLabelText("Choose profile");
  await heading("Scooby");
  expect(history).toHaveBeenLastCalledWith("scooby");
  click("Settings");
  vi.mocked(api.logout).mockRejectedValueOnce(offline).mockResolvedValueOnce();
  click("Sign out");
  expect(await screen.findByRole("alert")).toHaveTextContent(/Reconnect/);
  click("Sign out");
  await screen.findByLabelText("Email address");
  expect(screen.queryByText("Jackie")).not.toBeInTheDocument();
});
it("supports retrying an email request and changing the email", async () => {
  await login();
  vi.mocked(api.sendCode)
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce("id");
  click("Email me a code");
  expect(await screen.findByRole("alert")).toHaveTextContent("Offline");
  click("Email me a code");
  await heading("Check your email");
  click("Change email");
  expect(screen.getByLabelText("Email address")).toHaveValue(
    "member@example.org",
  );
});
it("offers retry rather than a fresh login for an initial network outage", async () => {
  history.mockRejectedValueOnce(offline).mockResolvedValueOnce(page());
  render(() => <App />);
  await screen.findByRole("alert");
  click("Try again");
  await heading("Scooby");
});
it("shows, dismisses and reopens the iOS guide from settings", async () => {
  ios();
  await ready();
  click("Add to Home Screen");
  expect(dialog()).toHaveTextContent("Open as Web App");
  click("Got it");
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(localStorage.getItem("scooby.iosInstallDismissed")).toBe("1");
  click("Settings");
  click("Add to Home Screen");
  click("Close");
  expect(screen.queryByRole("dialog")).toBeNull();
});
it.each(["storage", "appinstalled"])(
  "hides the banner in other sessions on %s",
  async (event) => {
    ios();
    await ready();
    expect(button("Dismiss install prompt")).toBeVisible();
    fireEvent(
      window,
      event === "storage"
        ? new StorageEvent("storage", {
            key: "scooby.iosInstallDismissed",
            newValue: "1",
          })
        : new Event("appinstalled"),
    );
    expect(screen.queryByText("Add to Home Screen")).toBeNull();
  },
);
it("retains the profile after a failed switch, then refreshes the selector on reconnect", async () => {
  await ready(page("vincent"));
  history.mockRejectedValueOnce(offline);
  click("View Scooby’s history");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Still viewing Vincent/,
  );
  fireEvent(window, new Event("offline"));
  expect(screen.getByRole("status")).toHaveTextContent(/Offline/);
  const changed = page("vincent");
  changed.profiles.push("pet-2");
  changed.pets["pet-2"] = "Biscuit";
  history.mockResolvedValueOnce(changed);
  fireEvent(window, new Event("online"));
  await screen.findByRole("option", { name: "Biscuit" });
  history.mockResolvedValueOnce(page("pet-1"));
  input("Choose profile", "pet-1");
  await heading("Mochi");
});
it("handles a pet-name conflict, then opens the new empty pet gallery", async () => {
  await ready();
  input("Choose profile", "add-pet");
  vi.mocked(api.addPet)
    .mockRejectedValueOnce(new api.ApiError("Duplicate", 409))
    .mockResolvedValueOnce("pet-1");
  input("Pet name", "Scooby");
  click("Add pet");
  await screen.findByText("Duplicate");
  history.mockResolvedValueOnce(page("pet-1"));
  input("Pet name", "Mochi");
  click("Add pet");
  await heading("Mochi");
  click("Photos");
  await heading("Mochi’s photos");
  click("History");
  await heading("No weigh-ins for Mochi yet");
});
it("recovers when pet creation succeeded but its initial load failed", async () => {
  await ready();
  click("Settings");
  click("Add pet");
  vi.mocked(api.addPet)
    .mockResolvedValueOnce("pet-1")
    .mockResolvedValueOnce("pet-1");
  history.mockRejectedValueOnce(offline).mockResolvedValueOnce(page("pet-1"));
  input("Pet name", "Mochi");
  click("Add pet");
  await screen.findByText(/Pet added/);
  click("Add pet");
  await heading("Mochi");
  expect(vi.mocked(api.addPet).mock.calls[0]).toEqual(
    vi.mocked(api.addPet).mock.calls[1],
  );
});
it("saves to a different profile and switches only after confirmation", async () => {
  await ready(page("vincent"));
  click("Log weight");
  click("Pet only");
  input("Pet", "pet-1");
  input(/Mochi’s weight/, "9");
  save
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce(reading("one", "9"));
  history.mockResolvedValueOnce(page("pet-1", [reading("one", "9")]));
  click("Save weight");
  await screen.findByText("Offline");
  expect(screen.getByLabelText(/Mochi’s weight/)).toHaveValue("9");
  click("Save weight");
  await heading("Mochi");
  await heading("Weigh-ins");
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);
});
it("does not resubmit if only the post-save profile reload failed", async () => {
  await ready();
  click("Log weight");
  input("Pet", "pet-1");
  input(/Mochi’s weight/, "9");
  save.mockResolvedValueOnce(reading());
  history.mockRejectedValueOnce(offline);
  click("Save weight");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Saved. Select Mochi/,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(save).toHaveBeenCalledTimes(1);
});
it("keeps edits after a conflict, then deletes and restores the updated version", async () => {
  const row = reading();
  await ready(page("scooby", [row]));
  click("Edit");
  input(/Note/, "Updated");
  const updated = { ...row, version: 2, note: "Updated" };
  save
    .mockRejectedValueOnce(new api.ApiError("Changed elsewhere", 409))
    .mockResolvedValueOnce(updated)
    .mockResolvedValueOnce({ ...updated, deleted: true, version: 3 })
    .mockResolvedValueOnce({ ...updated, version: 4 });
  click("Save changes");
  await screen.findByText("Changed elsewhere");
  expect(screen.getByLabelText(/Note/)).toHaveValue("Updated");
  click("Save changes");
  await screen.findByText("Changes saved");
  click("Delete");
  click("Cancel");
  click("Delete");
  click("Delete", dialog());
  await heading("No weigh-ins for Scooby yet");
  click("Undo");
  await screen.findByText("Weigh-in restored");
  expect(save).toHaveBeenLastCalledWith(
    "scooby",
    expect.objectContaining({ action: "restore", version: 3, id: row.id }),
  );
  expect(screen.getByText("Updated")).toBeVisible();
});
it("restores older deletions through Settings", async () => {
  const row = reading();
  await ready(page("scooby", [{ ...row, deleted: true }]));
  click("Settings");
  click(/Deleted weigh-ins/);
  await heading("Deleted weigh-ins");
  click(/12.5 lb/);
  save.mockResolvedValueOnce(row);
  click("Restore");
  await heading("Weigh-ins");
  expect(screen.queryByText("Return to history")).toBeNull();
});
it("paginates and filters a long history, then opens the selected day’s gallery", async () => {
  const data = page(
    "scooby",
    Array.from({ length: 45 }, (_, i) =>
      reading(String(i), String(10 + i), i ? "2025-02-01" : "2025-03-01"),
    ),
  );
  data.images = [image()];
  await ready(data);
  click("Show older weigh-ins");
  expect(button(/54.0 lb/)).toBeVisible();
  input("Filter history by month", "2025-03");
  expect(screen.queryByRole("button", { name: /54.0 lb/ })).toBeNull();
  vi.mocked(api.galleryPhoto).mockResolvedValueOnce("YWJj");
  click(/Photo attached/);
  click("1 photo on this day");
  await heading("Mar 1, 2025");
  expect(button("All dates")).toBeVisible();
});
it("ignores a stale refresh after a profile switch", async () => {
  await ready();
  let resolve!: (data: ReturnType<typeof page>) => void;
  history
    .mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    )
    .mockResolvedValueOnce(page("jackie"));
  fireEvent(document, new Event("visibilitychange"));
  input("Choose profile", "jackie");
  await heading("Jackie");
  await act(async () => resolve(page("scooby", [reading()])));
  expect(screen.queryByText("Weigh-ins")).toBeNull();
});
it("returns to sign-in when a session expires while saving", async () => {
  await ready();
  click("Log weight");
  input(/Scooby’s weight/, "10");
  save.mockRejectedValueOnce(blocked);
  click("Save weight");
  await screen.findByLabelText("Email address");
  expect(api.clearAccess).toHaveBeenCalled();
});
it("keeps the sign-out action available if revocation fails and retries it", async () => {
  await ready();
  vi.mocked(api.logout)
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce(undefined);
  click("Settings");
  click("Sign out");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Reconnect to finish/,
  );
  click("Sign out");
  await screen.findByLabelText("Email address");
  expect(api.logout).toHaveBeenCalledTimes(2);
  expect(screen.queryByLabelText("Choose profile")).toBeNull();
});
it("keeps the last successful history after a failed refresh and recovers on retry", async () => {
  await ready(page("scooby", [reading()]));
  history
    .mockRejectedValueOnce(offline)
    .mockResolvedValueOnce(page("scooby", [reading("first", "13.7")]));
  fireEvent(document, new Event("visibilitychange"));
  expect(await screen.findByRole("alert")).toHaveTextContent(/Refresh failed/);
  expect(button(/12.5 lb/)).toBeVisible();
  click("Refresh");
  await screen.findByRole("button", { name: /13.7 lb/ });
  expect(screen.queryByText(/Refresh failed/)).toBeNull();
});
it("reveals an older photo's reading without scrolling away and keeps the displayed photo in range on play", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("orientation") || query.includes("reduced-motion"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.mocked(api.galleryPhoto).mockResolvedValue("YWJj");
  const data = page("scooby", [
    ...Array.from({ length: 41 }, (_, i) =>
      reading(String(i), "15", "2020-03-02"),
    ),
    reading("older", "12", "2020-02-01"),
  ]);
  data.images = [
    { ...image("one", "2020-03-02"), caption: "Newer" },
    { ...image("two", "2020-02-01"), caption: "Older" },
  ];
  await ready(data);
  await screen.findByAltText("Newer");
  input("Filter history by month", "2020-03");
  expect(screen.queryByRole("button", { name: /12.0 lb/ })).toBeNull();
  expect(screen.getByLabelText("Trend range")).toHaveValue("0");
  click("Previous photo");
  await screen.findByAltText("Older");
  expect(button(/12.0 lb/)).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByLabelText("Filter history by month")).toHaveValue("");
  expect(screen.getByLabelText("Trend range")).toHaveValue("0");
  expect(HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled();
  click("Start photo rotation");
  expect(screen.getByLabelText("Trend range")).toHaveValue("0");
  input("Trend range", "6");
  await screen.findByText("No photos in this range");
  expect(screen.getByLabelText("Trend range")).toHaveValue("6");
});
it("keeps the automatic photo estimate, latest value and expanded graph in sync across pause", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("orientation"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.mocked(api.galleryPhoto).mockResolvedValue("YWJj");
  const data = page("scooby", [
    reading("last", "36.4", "2026-12-18"),
    reading("first", "36", "2026-10-14"),
  ]);
  data.images = [image("mid", "2026-11-20"), image("first", "2026-10-14")];
  await ready(data);
  await screen.findByText("Photo · Nov 20, 2026");
  const current = document.querySelector(".summary .current");
  expect(current).toHaveTextContent("≈36.2 lb");
  expect(current).toHaveTextContent("Latest · 36.4 lb");
  click("Pause photo rotation");
  expect(current).toHaveTextContent("≈36.2 lb");
  click("Open full screen graph");
  expect(document.querySelector(".graph-reading")).toHaveTextContent(
    "≈36.2 lb",
  );
});

it("shows insights through the first two saves and opens the starting entry", async () => {
  await ready();
  click("Insights");
  await screen.findByText(/first weight to start tracking/);
  save.mockResolvedValueOnce(reading("first", "35", "2024-01-01"));
  click("Log weight");
  input(/Scooby’s weight/, "35");
  click("Save weight");
  await screen.findByText(/Log another weight/);
  expect(screen.queryByText("Lowest")).toBeNull();
  save.mockResolvedValueOnce(reading("second", "34.5", "2024-01-04"));
  click("Log weight");
  input(/Scooby’s weight/, "34.5");
  click("Save weight");
  await screen.findByText(/Less than 30 days logged/);
  expect(document.querySelector(".insight-summary")).toHaveTextContent(
    "−0.5 lb",
  );
  click(/First weigh-in/);
  expect(button("History")).toHaveAttribute("aria-pressed", "true");
  expect(button(/35.0 lb/)).toHaveAttribute("aria-expanded", "true");
});
it("links to historical milestones beyond pagination, even after a month filter", async () => {
  await ready(
    page("scooby", [
      ...Array.from({ length: 45 }, (_, i) =>
        reading("day" + i, "35", "2025-04-18"),
      ),
      reading("old", "30", "2024-03-28"),
      { ...reading("deleted", "200", "2025-05-01"), deleted: true },
    ]),
  );
  input("Filter history by month", "2025-04");
  click("Insights");
  await screen.findByText("46 weigh-ins");
  expect(button(/Highest/)).toHaveTextContent("35.0 lb");
  click(/Lowest/);
  expect(screen.getByLabelText("Filter history by month")).toHaveValue("");
  expect(button(/30.0 lb/)).toHaveAttribute("aria-expanded", "true");
});
it("keeps targets separate by profile, supports clearing them and forgets them on sign-out", async () => {
  const dog = page("scooby", [reading("a", "36")]);
  const person = page("vincent", [reading("b", "136")]);
  await ready(dog);
  click("Insights");
  await screen.findByText("Compare with a target");
  click("Compare with a target");
  input(/Target or lower/, "38");
  input(/Upper limit/, "35");
  expect(button("Apply target")).toBeDisabled();
  input(/Upper limit/, "40");
  click("Apply target");
  expect(button(/Target ·/)).toHaveTextContent("2.0 lb below target");
  history.mockResolvedValueOnce(person);
  input("Choose profile", "vincent");
  await heading("Vincent");
  click("Compare with a target");
  input(/Target or lower/, "120");
  click("Apply target");
  expect(button(/Target ·/)).toHaveTextContent("16.0 lb above target");
  click(/Target ·/);
  click("Clear target");
  expect(button("Compare with a target")).toBeVisible();
  history.mockResolvedValueOnce(dog);
  input("Choose profile", "scooby");
  await heading("Scooby");
  expect(button(/Target ·/)).toHaveTextContent("38.0–40.0 lb");
  click("Settings");
  vi.mocked(api.logout).mockResolvedValueOnce();
  click("Sign out");
  await screen.findByLabelText("Email address");
  vi.mocked(api.sendCode).mockResolvedValueOnce("demo");
  input("Email address", "member@example.org");
  click("Email me a code");
  await screen.findByLabelText("Email code");
  vi.mocked(api.signIn).mockResolvedValueOnce();
  history.mockResolvedValueOnce(dog);
  input("Email code", "123456");
  click("Sign in");
  await screen.findByLabelText("Choose profile");
  await heading("Scooby");
  click("Insights");
  expect(button("Compare with a target")).toBeVisible();
});

it("manages names and archived pets across people and the shared weigh-in form", async () => {
  const info = {
    name: "Biscuit",
    breed: "Retriever",
    birthday: "2022-03-01",
    adopted: "2022-05-01",
    archived: false,
    version: 1,
    avatar: "aW1hZ2U=",
  };
  const dog = page("scooby", [reading()]);
  dog.petDetails = { scooby: info };
  await ready(dog);
  await heading("Biscuit");
  expect(button(/12.5 lb/)).toHaveTextContent("Age · 3 yr");
  click("Settings");
  click("Edit pet profile", dialog());
  input("Pet name", "Scout");
  vi.mocked(api.changePet).mockResolvedValueOnce({
    ...info,
    name: "Scout",
    version: 2,
  });
  click("Save profile");
  await heading("Scout");
  click("Edit pet profile");
  click("Archive pet");
  const archived = { ...info, name: "Scout", version: 3, archived: true };
  const person = page("vincent");
  person.petDetails = { scooby: archived };
  vi.mocked(api.changePet).mockResolvedValueOnce(archived);
  history.mockResolvedValueOnce(person);
  click("Archive pet");
  await heading("Vincent");
  expect(screen.getByLabelText("Choose profile")).not.toHaveTextContent(
    "Scout",
  );
  click("Log weight");
  click("Person + pet");
  expect(screen.getByLabelText("Pet")).toHaveValue("pet-1");
  click("Close");
  click("Settings");
  vi.mocked(api.changePet).mockResolvedValueOnce({
    ...archived,
    version: 4,
    archived: false,
  });
  history.mockResolvedValueOnce({
    ...dog,
    petDetails: { scooby: { ...archived, version: 4, archived: false } },
  });
  click("Restore Scout");
  await heading("Scout");
  expect(button(/12.5 lb/)).toBeVisible();
});
it("does not offer a paired weigh-in when all pets are archived", async () => {
  const person = page("vincent");
  const pet = {
    name: "A",
    version: 1,
    archived: true,
    breed: "",
    birthday: "",
    adopted: "",
  };
  person.petDetails = { scooby: pet, "pet-1": { ...pet, name: "B" } };
  history.mockResolvedValueOnce({
    ...page("scooby"),
    petDetails: person.petDetails,
  });
  await ready(person);
  click("Log weight");
  expect(button("Person + pet")).toBeDisabled();
  expect(button("Pet only")).toBeDisabled();
  expect(button("Person only")).toBeEnabled();
});
it("handles another member archiving the selected pet on refresh or during a switch", async () => {
  const archived = {
    ...page("scooby"),
    petDetails: {
      scooby: {
        name: "Scooby",
        version: 1,
        archived: true,
        breed: "",
        birthday: "",
        adopted: "",
      },
    },
  };
  await ready(page("vincent"));
  history.mockResolvedValueOnce(archived);
  input("Choose profile", "scooby");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /pet was archived/,
  );
  await heading("Vincent");
  history.mockResolvedValueOnce(page("scooby"));
  // Flush the profile switch and its window listeners before reconnecting.
  await act(async () => {
    input("Choose profile", "scooby");
  });
  await heading("Scooby");
  history.mockResolvedValueOnce(archived).mockResolvedValueOnce({
    ...page("vincent"),
    petDetails: archived.petDetails,
  });
  fireEvent(window, new Event("online"));
  await heading("Vincent");
  expect(history.mock.calls.slice(-2)).toEqual([["scooby"], ["vincent"]]);
  expect(screen.getByLabelText("Choose profile")).not.toHaveTextContent(
    "Scooby",
  );
});
it("keeps a rejected rename visible for correction", async () => {
  await ready(page("pet-1"));
  vi.mocked(api.changePet).mockRejectedValueOnce(
    new api.ApiError("Name taken", 409),
  );
  click("Edit pet profile");
  input("Pet name", "Scout");
  click("Save profile");
  expect(await screen.findByRole("alert")).toHaveTextContent("Name taken");
  expect(screen.getByLabelText("Pet name")).toHaveValue("Scout");
});

it.each(["vincent", "jackie", "fiona"])(
  "opens Scooby with %s selected for paired weighing and walking",
  async (viewer) => {
    await ready({ ...page("scooby", [reading()]), viewer });
    expect(history).toHaveBeenCalledExactlyOnceWith("scooby");
    await heading("Scooby");
    expect(screen.getByLabelText("Choose profile")).toHaveValue("scooby");
    click("Log weight");
    click("Person + pet");
    expect(screen.getByLabelText("Person")).toHaveValue(viewer);
    click("Close");
    click("Health");
    await screen.findByRole("button", { name: "Add entry" });
    click("Add entry");
    input("Type", "exercise");
    expect(screen.getByLabelText("Exercised with")).toHaveValue(viewer);
  },
);
it("opens an explicit pet reminder in Health rather than the default dashboard", async () => {
  const id = "pet-12345678-1234-1234-1234-123456789012";
  window.history.replaceState(null, "", "/#care=" + id);
  const data = page(id);
  data.pets[id] = "Pippin";
  data.profiles.push(id);
  await ready(data);
  expect(history).toHaveBeenCalledExactlyOnceWith(id);
  await heading("Pippin");
  await heading("Health");
  expect(location.hash).toBe("");
});
it("opens the viewer when Scooby is archived", async () => {
  const data = page();
  data.petDetails = {
    scooby: {
      name: "Scooby",
      archived: true,
      version: 2,
      adopted: "",
      birthday: "",
      breed: "",
    },
  };
  history
    .mockResolvedValueOnce(data)
    .mockResolvedValueOnce({ ...page("vincent"), petDetails: data.petDetails });
  render(() => <App />);
  await heading("No weigh-ins for Vincent yet");
  expect(history.mock.calls).toEqual([["scooby"], ["vincent"]]);
  expect(
    screen.queryByRole("button", { name: "View Scooby’s history" }),
  ).toBeNull();
});
it("keeps focus on the current reading as it expands and collapses", async () => {
  await ready(page("scooby", [reading()]));
  const toggle = button(/12.5 lb/);
  toggle.focus();
  for (const expanded of ["false", "true"]) {
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", expanded);
    expect(toggle).toHaveFocus();
  }
});
