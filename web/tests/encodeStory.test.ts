// @vitest-environment jsdom
import { expect, it, vi, beforeEach } from "vitest";
import { samples, timeline } from "../src/playback";
import { makeStory } from "../src/story";
import { encodeStory } from "../src/encodeStory";
import { image, reading } from "./fixtures";
import * as api from "../src/api";
const { supported, add, stop, finalize, write } = vi.hoisted(() => ({
  supported: vi.fn(),
  add: vi.fn(),
  stop: vi.fn(),
  finalize: vi.fn(),
  write: vi.fn(),
}));
vi.mock("mediabunny", () => ({
  canEncodeVideo: supported,
  BufferTarget: class {
    buffer = new ArrayBuffer(5);
    on = write;
  },
  CanvasSource: class {
    add = add;
  },
  Output: class {
    state = "started";
    addVideoTrack() {}
    async start() {}
    cancel = stop;
    finalize = finalize;
  },
  Mp4OutputFormat: class {},
  WebMOutputFormat: class {},
}));
vi.mock("../src/storyCanvas", () => ({
  width: 720,
  height: 960,
  paint: vi.fn(),
}));
vi.mock("../src/api", () => ({ galleryPhoto: vi.fn(), photo: vi.fn() }));
const show = timeline(
  samples([
    { ...reading("r", "11", "2024-01-05"), hasPhoto: true },
    reading("b", "12", "2024-01-08"),
  ]),
  "2024-01-01",
  [image("more", "2024-01-12")],
);
const story = makeStory(show, {
  title: "Scout",
  speed: 1,
  weights: true,
  captions: false,
});
const run = (reduced = false, controller = new AbortController()) =>
  encodeStory(story, "scooby", controller.signal, vi.fn(), reduced);
beforeEach(() => {
  vi.resetAllMocks();
  supported.mockResolvedValue(true);
  stop.mockResolvedValue(undefined);
  vi.mocked(api.photo).mockResolvedValue("AA==");
  vi.mocked(api.galleryPhoto).mockResolvedValue("AA==");
  vi.stubGlobal(
    "Image",
    class {
      async decode() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
});
it("uses monotonically increasing sample times and respects the exact holds and dissolves", async () => {
  const file = await run();
  expect(file.type).toBe("video/mp4");
  expect(add.mock.calls.length).toBeGreaterThan(story.cards.length);
  let elapsed = 0;
  for (const [stamp, duration] of add.mock.calls) {
    expect(stamp).toBeCloseTo(elapsed);
    expect(duration).toBeGreaterThan(0);
    elapsed += duration;
  }
  expect(elapsed).toBeCloseTo(
    story.cards.reduce((sum, c) => sum + c.duration, 0) / 1000,
  );
  expect(api.photo).toHaveBeenCalledOnce();
  expect(api.galleryPhoto).toHaveBeenCalledOnce();
  expect(finalize).toHaveBeenCalledOnce();
});
it("falls back to WebM and honors reduced motion with one sample per card", async () => {
  supported.mockResolvedValueOnce(false);
  expect((await run(true)).type).toBe("video/webm");
  expect(add).toHaveBeenCalledTimes(story.cards.length);
});
it("rejects unsupported browsers before accessing pictures", async () => {
  supported.mockResolvedValue(false);
  await expect(run()).rejects.toThrow(/browser/);
  expect(api.photo).not.toHaveBeenCalled();
});
it("cancels before preparing more slides", async () => {
  const ctl = new AbortController();
  add.mockImplementationOnce(() => ctl.abort());
  await expect(run(false, ctl)).rejects.toThrow();
  expect(stop).toHaveBeenCalledOnce();
  expect(add).toHaveBeenCalledOnce();
  expect(finalize).not.toHaveBeenCalled();
});
it("releases resources on failed photos and oversized output", async () => {
  vi.mocked(api.photo).mockRejectedValueOnce(new Error("offline"));
  await expect(run()).rejects.toThrow("offline");
  write.mockImplementationOnce((_, callback) =>
    callback({ end: 100 * 1024 * 1024 }),
  );
  await expect(run()).rejects.toThrow("too large");
  expect(stop).toHaveBeenCalledTimes(2);
});
