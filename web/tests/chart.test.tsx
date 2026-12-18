// @vitest-environment jsdom
import { render, screen, fireEvent, act } from "./render";
import { expect, it, vi } from "vitest";
import { Graph } from "../src/Graph";
import Presentation from "../src/Presentation";
import Trend from "../src/Trend";
import * as api from "../src/api";
import { reading, image } from "./fixtures";
import { button, click, dialog, input } from "./ui";

const rows = [
  reading("first", "12.2", "2025-01-01"),
  reading("mid", "12.7", "2025-04-01"),
  reading("last", "13.2", "2025-12-31"),
];
function props() {
  return {
    title: "Mochi",
    onBrowse: vi.fn(),
    photos: { profile: "pet-1", images: [] },
    rows,
    add: vi.fn(),
    edit: vi.fn(),
    present: vi.fn(),
    choose: vi.fn(),
    close: vi.fn(),
  };
}
function chart() {
  const callbacks = props();
  const view = render(Graph, {
    ...callbacks,
    months: 0,
  });
  const area = view.container.querySelector(".graph-area") as HTMLElement;
  area.setPointerCapture = vi.fn();
  vi.spyOn(area, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 365, 130),
  );
  return { area, callbacks, ...view };
}
it("opens a full chart from the dashboard with the chosen date range", async () => {
  render(Trend, {
    ...props(),
  });
  input("Trend range", "0");
  click("Open full screen graph");
  expect(dialog()).toHaveAccessibleName("Mochi weight chart");
  expect(screen.getByLabelText("From")).toHaveValue("2025-01-01");
  click("Close full screen");
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("zooms, pans, restores all dates and allows an empty interval", () => {
  chart();
  expect(button("Zoom out")).toBeDisabled();
  click("1M");
  expect(screen.getByLabelText("From")).toHaveValue("2025-11-30");
  click("Zoom in");
  expect(screen.getByText("16 days")).toBeVisible();
  click("Earlier dates");
  expect(button("Later dates")).toBeEnabled();
  click("Later dates");
  click("Zoom out");
  click("All");
  input("From", "2025-02-01");
  input("Through", "2025-02-02");
  expect(screen.getByText(/No readings/)).toBeVisible();
  input("From", "2025-02-02");
  expect(button("Zoom in")).toBeDisabled();
  click("All");
  expect(screen.getByText("365 days")).toBeVisible();
});
it("selects the nearest reading and invokes editing, history, presentation and close callbacks", () => {
  const { area, callbacks } = chart();
  const touch = { pointerId: 1, clientX: 89, button: 0 };
  fireEvent.pointerDown(area, touch);
  fireEvent.pointerMove(area, { ...touch, clientX: 90 });
  fireEvent.pointerUp(area, touch);
  expect(button(/12.7 lb/)).toBeVisible();
  click("Edit");
  expect(callbacks.edit).toHaveBeenCalledWith(rows[1]);
  click("Present");
  expect(callbacks.present).toHaveBeenCalledOnce();
  click(/12.7 lb/);
  expect(callbacks.choose).toHaveBeenCalledWith(rows[1]);
  fireEvent(dialog(), new Event("cancel", { cancelable: true }));
  expect(callbacks.close).toHaveBeenCalledTimes(2);
});
it("pinches, drags and cancels pointers without selecting a stale point", () => {
  const { area } = chart();
  const p = (pointerId: number, clientX: number) => ({
    button: 0,
    pointerId,
    clientX,
  });
  fireEvent.pointerMove(area, p(1, 0));
  fireEvent.pointerDown(area, p(1, 100));
  fireEvent.pointerDown(area, p(2, 200));
  fireEvent.pointerDown(area, p(3, 220));
  fireEvent.pointerMove(area, p(2, 300));
  expect(screen.getByText("183 days")).toBeVisible();
  const from = screen.getByLabelText<HTMLInputElement>("From").value;
  fireEvent.pointerCancel(area, p(2, 300));
  fireEvent.pointerMove(area, p(1, 40));
  expect(screen.getByLabelText<HTMLInputElement>("From").value).not.toBe(from);
  fireEvent.pointerUp(area, p(1, 40));
  fireEvent.pointerCancel(area, p(2, 300));
  expect(area.setPointerCapture).toHaveBeenCalledTimes(2);
});
it("re-centers a selected reading when its date is corrected", () => {
  const { callbacks, rerender } = chart();
  click("1M");
  click("Edit");
  rerender({
    ...callbacks,
    rows: [rows[0], rows[1], reading("last", "13.2", "2025-02-12")],
    months: 0,
  });
  expect(button(/13.2 lb/)).toBeVisible();
  expect(
    screen.getByLabelText<HTMLInputElement>("From").value <= "2025-02-12",
  ).toBe(true);
});
function show(images: ReturnType<typeof image>[] = [], data = rows) {
  const callbacks = props();
  render(Presentation, {
    ...callbacks,
    profile: "pet-1",
    rows: data,
    images: images,
  });
  click("All time");
  return callbacks;
}
it("handles empty ranges, date shortcuts, keyboard seeking, and editing the selected slide", () => {
  const cb = show();
  input("Start date", "2026-01-01");
  expect(screen.getByText(/No photos or weigh-ins/)).toBeVisible();
  click("Show all dates");
  expect(button("Previous slide")).toBeDisabled();
  fireEvent.keyDown(dialog(), { key: "ArrowRight" });
  expect(screen.getByText("2 / 3")).toBeVisible();
  fireEvent.keyDown(dialog(), { key: "ArrowLeft" });
  expect(screen.getByText("1 / 3")).toBeVisible();
  input("Presentation position", "2");
  expect(button("Replay")).toBeEnabled();
  click("Previous slide");
  click("Edit");
  expect(cb.edit).toHaveBeenCalledWith(rows[1]);
  click("1 year");
  click("Close presentation");
  expect(cb.close).toHaveBeenCalledOnce();
});
it("advances with the chosen speed, pauses in the background and replays", () => {
  vi.useFakeTimers();
  show();
  input("Playback speed", "2");
  click("Play");
  act(() => vi.advanceTimersByTime(750));
  expect(screen.getByText("2 / 3")).toBeVisible();
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.getByText("2 / 3")).toBeVisible();
  click("Play");
  act(() => vi.advanceTimersByTime(750));
  click("Replay");
  expect(screen.getByText("1 / 3")).toBeVisible();
  click("Pause");
  expect(button("Play")).toBeEnabled();
});
it("ignores late image responses when seeking and keeps the source day on carried photos", async () => {
  let resolve!: (value: string) => void;
  vi.spyOn(api, "galleryPhoto").mockImplementation(async (_, id) =>
    id === "first"
      ? new Promise<string>((r) => {
          resolve = r;
        })
      : "c2Vjb25k",
  );
  show([image("first", "2025-01-01"), image("second", "2025-04-01")]);
  click("Next slide");
  const photo = await screen.findByRole("img", { name: /Mochi on Apr/ });
  await act(async () => resolve("Zmlyc3Q="));
  expect(photo).toHaveAttribute("src", "data:image/jpeg;base64,c2Vjb25k");
  click("Next slide");
  expect(screen.getByText(/earlier/)).toHaveTextContent("Apr 1, 2025");
});
it("supports photo-only dates, favorite-first ordering and retrying a failed image", async () => {
  vi.spyOn(api, "galleryPhoto")
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue("ZGF0YQ==");
  show(
    [
      { ...image("fav"), favorite: true },
      { ...image("two"), caption: "Lunch" },
    ],
    [],
  );
  await screen.findByText("Retry photo");
  click("Retry photo");
  await screen.findByRole("img", { name: /Mochi on/ });
  input("Photo order", "chronological");
  expect(screen.getByText(/Sunrise/)).toBeVisible();
  click("Next slide");
  expect(await screen.findByText(/Lunch/)).toBeVisible();
  expect(screen.queryByText(/ lb/)).toBeNull();
});
it("fetches legacy attachments through the old photo route", async () => {
  const photo = vi.spyOn(api, "photo").mockResolvedValue("b2xk");
  show([], [{ ...rows[0], hasPhoto: true }]);
  await screen.findByRole("img", { name: /Mochi on/ });
  expect(photo).toHaveBeenCalledWith("pet-1", "first");
  expect(screen.getByText(/Only one moment/)).toBeVisible();
});

it("can browse beyond a tapped point, zoom, and edit the photo's matching reading", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
  const callbacks = props();
  const images = rows.map((r) => ({
    ...image(r.id, r.at.slice(0, 10)),
    caption: r.id,
  }));
  const { container } = render(Graph, {
    ...callbacks,
    photos: {
      profile: "pet-1",
      images,
    },
    months: 0,
  });
  const area = container.querySelector(".graph-area") as HTMLElement;
  area.setPointerCapture = vi.fn();
  vi.spyOn(area, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 365, 130),
  );
  const tap = { pointerId: 1, clientX: 89, button: 0 };
  fireEvent.pointerDown(area, tap);
  fireEvent.pointerUp(area, tap);
  await screen.findByAltText("mid");
  click("Previous photo");
  await screen.findByAltText("first");
  expect(button(/12.2 lb/)).toBeVisible();
  click("Zoom in");
  await screen.findByAltText("first");
  click("Edit");
  expect(callbacks.edit).toHaveBeenCalledWith(rows[0]);
});

it("marks a Nov 20 estimate with one decimal inside a zoom window ending before the next measurement", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
  const callbacks = props();
  const october = reading("oct", "36", "2026-10-14"),
    december = reading("dec", "36.2", "2026-12-03");
  const images = [image("oct", "2026-10-14"), image("nov", "2026-11-20")];
  const { container } = render(Graph, {
    ...callbacks,
    rows: [october, december],
    months: 0,
    photos: {
      profile: "pet-1",
      images,
    },
  });
  input("Through", "2026-11-21");
  const caption = () => screen.getByRole("complementary");
  await screen.findByRole("complementary");
  click("Previous photo");
  expect(caption()).toHaveTextContent("Photo · Oct 14, 2026");
  expect(button(/36.0 lb/)).toHaveTextContent("Oct 14, 2026");
  const cursor = () =>
    container.querySelector<HTMLElement>(".graph-focus")!.style.left;
  const old = parseFloat(cursor());
  click("Next photo");
  expect(caption()).toHaveTextContent("Photo · Nov 20, 2026");
  const info = screen.getByRole("status");
  expect(info).toHaveTextContent("≈36.1 lb");
  expect(info).toHaveTextContent("Estimated");
  expect(info).toHaveTextContent("Nov 20, 2026");
  expect(screen.getByLabelText("Through")).toHaveValue("2026-11-21");
  expect(parseFloat(cursor())).toBeGreaterThan(old);
  expect(container.querySelector(".graph-focus.estimated")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  click("Add weigh-in");
  expect(callbacks.add).toHaveBeenCalledWith("2026-11-20");
  expect(callbacks.edit).not.toHaveBeenCalled();
  await screen.findByAltText("Sunrise");
});

it("keeps the interpolated value in sync when full-screen photo rotation resumes", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("orientation"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
  vi.useFakeTimers();
  const photos = {
    profile: "pet-1",
    images: [image("mid", "2025-04-02"), image("first", "2025-01-01")],
  };
  await act(async () => {
    render(Graph, {
      ...props(),
      photos: photos,
      months: 0,
    });
  });
  const panel = screen.getByRole("complementary");
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 200, 150),
  );
  expect(screen.getByRole("status")).toHaveTextContent("≈12.7 lb");
  click("Pause photo rotation");
  click("Start photo rotation");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(8000);
  });
  expect(panel).toHaveTextContent("Photo · Jan 1, 2025");
  expect(button(/12.2 lb/)).toHaveTextContent("Jan 1, 2025");
});

it.each(["chronological", "shuffle"])(
  "shows one-decimal estimates in %s playback and keeps them out of recorded history",
  async (mode) => {
    vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
    const cb = show(
      [image("mid", "2026-11-20"), image("after", "2026-12-05")],
      [
        reading("oct", "36.012", "2026-10-14"),
        reading("dec", "36.201", "2026-12-03"),
      ],
    );
    input("Photo order", mode);
    expect(document.querySelector(".show-weight")).toHaveTextContent("36.0 lb");
    click("Next slide");
    await screen.findByRole("img", { name: /Nov 20/ });
    expect(document.querySelector(".show-weight")).toHaveTextContent(
      "≈36.2 lb",
    );
    expect(document.querySelector(".show-date")).toHaveTextContent(
      "Estimated · Nov 20",
    );
    expect(document.querySelector(".graph-focus.estimated")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    click("Add weigh-in");
    expect(cb.add).toHaveBeenCalledWith("2026-11-20");
    click("Next slide");
    expect(button("Edit")).toBeVisible();
    expect(document.querySelector(".graph-focus.estimated")).toBeNull();
    click("Next slide");
    await screen.findByRole("img", { name: /Dec 5/ });
    expect(document.querySelector(".show-weight")).toBeNull();
  },
);
it("inspects real readings with the keyboard and clears unrelated photos", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
  const cb = props();
  render(Graph, {
    ...cb,
    photos: {
      profile: "pet-1",
      images: [image("first", "2025-01-01"), image("last", "2025-12-31")],
    },
    months: 0,
  });
  const graph = screen.getByRole("slider", { name: "Inspect weigh-ins" });
  fireEvent.keyDown(graph, { key: "Home" });
  expect(graph).toHaveAttribute(
    "aria-valuetext",
    expect.stringContaining("12.2 lb"),
  );
  fireEvent.keyDown(graph, { key: "ArrowRight" });
  expect(screen.getByText(/No photo on Apr 1/)).toBeVisible();
  expect(screen.queryByRole("img")).toBeNull();
  click("Add photo");
  expect(cb.edit).toHaveBeenCalledWith(rows[1]);
  click("Previous photo");
  expect(graph).toHaveAttribute(
    "aria-valuetext",
    expect.stringContaining("12.2 lb"),
  );
  fireEvent.keyDown(graph, { key: "End" });
  expect(graph).toHaveAttribute(
    "aria-valuetext",
    expect.stringContaining("13.2 lb"),
  );
  fireEvent.keyDown(graph, { key: "ArrowLeft" });
  click("Next photo");
  expect(graph).toHaveAttribute(
    "aria-valuetext",
    expect.stringContaining("13.2 lb"),
  );
});
it.each(["chronological", "shuffle"])(
  "keeps the same photo when saving an estimated slide in %s",
  async (mode) => {
    vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
    const args = {
      ...props(),
      profile: "pet-1",
      images: [
        { ...image("a", "2025-02-01"), caption: "A" },
        { ...image("b", "2025-02-01"), caption: "B" },
      ],
    };
    const view = render(Presentation, {
      ...args,
    });
    click("All time");
    input("Photo order", mode);
    click("Next slide");
    const alt = (await screen.findByRole("img")).getAttribute("alt");
    click("Add weigh-in");
    view.rerender({
      ...args,
      rows: [...rows, reading("added", "12.5", "2025-02-01")],
      notice: "Weight saved",
    });
    expect(screen.getByRole("img")).toHaveAttribute("alt", alt);
    expect(document.querySelector(".show-weight")).toHaveTextContent("12.5 lb");
    expect(button("Edit")).toBeVisible();
    expect(button("Play")).toBeVisible();
    expect(screen.getByText("Weight saved")).toBeVisible();
    expect(screen.getByLabelText("Presentation position")).toHaveValue("1");
    expect(screen.getByText("2 / 5")).toBeVisible();
  },
);

it("changes presentation captions, bounds the end date and jumps to the first photo", async () => {
  vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
  show([image("first-shot", "2025-04-01")]);
  click("Presentation options");
  click(/Show captions/);
  expect(button(/Show captions/)).toHaveAttribute("aria-pressed", "false");
  input(/Through date/, "2025-04-02");
  click("Done");
  expect(screen.getByText("1 / 2")).toBeVisible();
  click("Presentation options");
  click(/Start at first photo/);
  expect(screen.getByLabelText("Start date")).toHaveValue("2025-04-01");
  click("Presentation options");
  click("Past year");
  expect(screen.getByLabelText(/Through date/)).toHaveValue("");
  click("Done");
});
