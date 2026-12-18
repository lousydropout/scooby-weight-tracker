// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { expect, it, beforeEach, vi } from "vitest";
import { samples, timeline } from "../src/playback";
import * as api from "../src/api";
import { encodeStory } from "../src/encodeStory";
import Movie from "../src/Movie";
import { button, click, input, dialog } from "./ui";
import { image, page, reading } from "./fixtures";
vi.mock("../src/encodeStory", () => ({ encodeStory: vi.fn() }));
vi.mock("../src/api", () => ({
  history: vi.fn(),
  galleryPhoto: vi.fn(),
  photo: vi.fn(),
}));
const encode = vi.mocked(encodeStory);
const photo = vi.mocked(api.galleryPhoto);
const data = [
  { ...reading("early", "15", "2024-01-02"), note: "do not share" },
  reading("recent", "18", "2024-08-27"),
];
const all = samples(data);
const pictures = [
  {
    ...image("star", "2024-03-16"),
    caption: "A very long caption ".repeat(25),
  },
  image("snow", "2023-12-25"),
];
const text = vi.fn(),
  revoke = vi.fn(),
  share = vi.fn();
const file = new File(["abc"], "Film.mp4", { type: "video/mp4" });
beforeEach(() => {
  vi.resetAllMocks();
  const ctx = new Proxy(
    {
      fillText: text,
      measureText: (str: string) => ({ width: str.length * 13 }),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
    },
    {
      get(obj, k) {
        return Reflect.get(obj, k) ?? vi.fn();
      },
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth = 420;
      naturalHeight = 300;
      async decode() {}
    },
  );
  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => "blob:preview"),
    revokeObjectURL: revoke,
  });
  Object.defineProperty(navigator, "canShare", {
    configurable: true,
    value: () => true,
  });
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: share,
  });
  photo.mockResolvedValue("abc");
  encode.mockResolvedValue(file);
  vi.mocked(api.history).mockResolvedValue({
    ...page("scooby", data),
    images: pictures,
  });
});
function open(isPet = true, review = true, images = pictures) {
  const close = vi.fn();
  const show = timeline(all, "2024-01-01", images);
  const view = render(
    <Movie
      {...{
        isPet,
        profile: "scooby",
        all,
        images,
        title: "Scout",
        speed: 1,
        show,
        review,
        close,
      }}
    />,
  );
  return { ...view, close };
}
it("includes exact dates, excludes notes, and clears previous frames on privacy changes", async () => {
  const { close } = open();
  expect(dialog()).toHaveAccessibleName("Year in Review");
  await screen.findByRole("img", { name: /2 weigh-ins/ });
  click("Next card");
  await screen.findByRole("img", { name: /15.0 lb/ });
  click("Next card");
  await screen.findByRole("img", { name: /Estimated/ });
  expect(text.mock.calls.flat().join(" ")).not.toMatch(
    /do not share|long caption/,
  );
  click("Captions");
  input("Video position", "2");
  await screen.findByRole("img", { name: /long caption/ });
  expect(text.mock.calls.some(([s]) => s.endsWith("…"))).toBe(true);
  click("Weights");
  await screen.findByRole("img", { name: /1 photo/ });
  expect(screen.getByLabelText("Video position")).toHaveAttribute("max", "2");
  input("Review year", "2023");
  await screen.findByRole("img", { name: /2023/ });
  click("Back to presentation");
  expect(close).toHaveBeenCalled();
});
it("removes chart data until a person opts in and handles a weight-only timeline", async () => {
  open(false, false, []);
  expect(screen.getByText(/Turn on Weights/)).toBeVisible();
  click("Weights");
  await screen.findByRole("img", { name: /2 weigh-ins/ });
  input("Video position", "3");
  await screen.findByRole("img", { name: /\+3.0 lb/ });
  click("Previous card");
  expect(button("Next card")).toBeEnabled();
  input("Video speed", "2");
  expect(screen.getByLabelText("Video position")).toHaveValue("0");
});
it("stops export on cancellation, prevents stale photo downloads and retries", async () => {
  let finish!: (f: File) => void;
  encode.mockImplementationOnce(
    () => new Promise((resolve) => (finish = resolve)),
  );
  open();
  click(/Create video/);
  await waitFor(() => expect(encode).toHaveBeenCalledOnce());
  click("Cancel");
  expect(encode.mock.calls[0][2].aborted).toBe(true);
  await act(async () => finish(file));
  expect(screen.queryByRole("link")).toBeNull();
  vi.mocked(api.history).mockResolvedValueOnce(page());
  click(/Create video/);
  expect(await screen.findByRole("alert")).toHaveTextContent("Photos changed");
  click(/Create video/);
  await screen.findByRole("link", { name: "Save MP4" });
  expect(share).not.toHaveBeenCalled();
  click("Share");
  expect(share).toHaveBeenCalledWith({ files: [file] });
  click("Captions");
  expect(revoke).toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});
it("offers retry after a photo failure and reports unsupported encoding", async () => {
  photo.mockRejectedValueOnce(new Error("network"));
  encode.mockRejectedValueOnce(new Error("Unsupported browser"));
  open();
  await screen.findByText("Retry photo");
  click("Retry photo");
  await screen.findByRole("img");
  click(/Create video/);
  expect(await screen.findByRole("alert")).toHaveTextContent("Unsupported");
});
it("pauses playback in the background and replays from the beginning", async () => {
  open(true, false, []);
  await screen.findByRole("img");
  vi.useFakeTimers();
  click("Play preview");
  act(() => vi.advanceTimersByTime(2200));
  expect(screen.getByLabelText("Video position")).toHaveValue("1");
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  expect(button("Play preview")).toBeVisible();
  input("Video position", "3");
  click("Play preview");
  expect(screen.getByLabelText("Video position")).toHaveValue("0");
  click("Pause preview");
});

it("resets milestone consent each year and blocks an export after an event changes", async () => {
  const event = {
    id: "evt",
    version: 1,
    title: "First swim",
    day: "2024-01-01",
    kind: "other" as const,
  };
  render(
    <Movie
      profile="scooby"
      title="Scout"
      isPet
      review
      images={pictures}
      all={all}
      events={[event, { ...event, id: "old", day: "2023-05-05" }]}
      speed={1}
      close={vi.fn()}
    />,
  );
  expect(button("Milestones")).toHaveAttribute("aria-pressed", "false");
  click("Milestones");
  click("Next card");
  await screen.findByRole("img", { name: /First swim/ });
  input("Review year", "2023");
  expect(button("Milestones")).toHaveAttribute("aria-pressed", "false");
  click("Milestones");
  click(/Create video/);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Milestones changed",
  );
  expect(screen.queryByRole("link")).toBeNull();
});
