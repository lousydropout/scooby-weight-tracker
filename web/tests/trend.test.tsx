// @vitest-environment jsdom
import { render, screen } from "./render";
import { expect, it, vi } from "vitest";
import Trend from "../src/Trend";
import { pointOnDay, samples } from "../src/playback";
import { parseDay } from "../src/dates";
import { reading } from "./fixtures";
import { input } from "./ui";

const props = {
  title: "Mochi",
  photos: { profile: "pet-1", images: [] },
  add: vi.fn(),
  onBrowse: vi.fn(),
  choose: vi.fn(),
  edit: vi.fn(),
  present: vi.fn(),
};

it("renders a lone reading at a finite height, without full-screen controls or labels", () => {
  const { container } = render(Trend, {
    ...props,
    rows: [reading()],
  });
  input("Trend range", "0");
  expect(container.querySelector(".plot .graph-dot")).toHaveStyle({
    top: "50%",
  });
  expect(
    container.querySelector(".plot polyline")?.getAttribute("points"),
  ).toMatch(/^\d+(\.\d+)?,50$/);
  expect(container.querySelector(".graph-labels")).toBeNull();
  expect(screen.queryByRole("slider")).toBeNull();
});
it("leaves an empty chart window blank and restores older points when widening the range", () => {
  const { container } = render(Trend, {
    ...props,
    rows: [reading("old", "32", "2010-01-01")],
  });
  expect(screen.getByText("No entries in this range")).toBeVisible();
  expect(container.querySelector(".plot")).toBeNull();
  input("Trend range", "0");
  expect(container.querySelector(".plot polyline")).toBeInTheDocument();
});
it("keeps a photo estimate on the line when the preceding weight is outside the filter", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2025-03-01T12:00:00"));
    const rows = [
      reading("before", "30", "2025-01-15"),
      reading("after", "34", "2025-02-15"),
    ];
    const highlight = pointOnDay(samples(rows), parseDay("2025-02-05"));
    const { container, rerender } = render(Trend, {
      ...props,
      rows: rows,
    });
    input("Trend range", "1");
    rerender({
      ...props,
      rows: rows,
      highlight: highlight,
    });
    const path = container
      .querySelector(".plot polyline")!
      .getAttribute("points")!
      .split(" ");
    expect(path).toHaveLength(2);
    const [x, y] = path[0].split(",").map(Number);
    const mark = container.querySelector<HTMLElement>(
      ".estimated .photo-point",
    )!;
    expect(parseFloat(mark.style.top)).toBeCloseTo(y);
    expect(parseFloat(mark.parentElement!.style.left)).toBeCloseTo(x);
    expect(
      container.querySelectorAll(".plot .graph-area > .graph-dot"),
    ).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});
it("uses a single dashed line for multiple milestones on one day and no markers outside history", () => {
  const rows = [
    reading("start", "35", "2025-01-01"),
    reading("end", "34", "2025-01-11"),
  ];
  const events = ["2025-01-06", "2025-01-06", "2025-01-12"].map((day, i) => ({
    day,
    id: String(i),
    version: 1,
    kind: "other" as const,
    title: "Visit " + i,
  }));
  const { container } = render(Trend, {
    ...props,
    rows: rows,
    events: events,
  });
  input("Trend range", "0");
  const lines = container.querySelectorAll(".event-line line");
  expect(lines).toHaveLength(1);
  expect(lines[0]).toHaveAttribute("stroke-dasharray", "4 3");
  expect(lines[0].getAttribute("x1")).toBe(lines[0].getAttribute("x2"));
  expect(container.querySelectorAll(".plot .graph-dot")).toHaveLength(2);
});
it("keeps every reading in dense lines and marks the selected photo only", () => {
  const rows = Array.from({ length: 400 }, (_, i) => ({
    ...reading(String(i), String(35 + (i % 4))),
    at: new Date(Date.UTC(2025, 0, 1 + i, 18)).toISOString(),
  }));
  const highlight = samples(rows)[200];
  const { container } = render(Trend, {
    ...props,
    rows: rows,
    highlight: highlight,
  });
  expect(
    container
      .querySelector(".plot polyline")
      ?.getAttribute("points")
      ?.split(" "),
  ).toHaveLength(400);
  expect(container.querySelectorAll(".plot .graph-dot")).toHaveLength(1);
  expect(container.querySelector(".plot .photo-point")).toBeInTheDocument();
});
