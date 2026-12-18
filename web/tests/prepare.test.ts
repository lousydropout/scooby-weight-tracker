// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { prepare } from "../src/prepare";
import { photoFile } from "./ui";
const parse = vi.hoisted(() => vi.fn());
vi.mock("exifr", () => ({ parse }));
const jpeg = "data:image/jpeg;base64,";
const release = vi.fn(),
  decode = vi.fn(),
  draw = vi.fn(),
  encode = vi.fn();
beforeEach(() => {
  parse.mockResolvedValue({});
  decode.mockResolvedValue(undefined);
  encode.mockReturnValue(jpeg + "YWJj");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = () => "blob:temporary";
      static revokeObjectURL = release;
    },
  );
  vi.stubGlobal(
    "Image",
    class {
      removeAttribute = vi.fn();
      get naturalWidth() {
        return 4000;
      }
      get naturalHeight() {
        return 3000;
      }
      decode = decode;
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect: vi.fn(),
    drawImage: draw,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(encode);
});
it("keeps capture time, strips unrelated metadata and bounds both JPEGs", async () => {
  parse.mockResolvedValueOnce({
    DateTimeOriginal: "2025:01:01 23:30:00",
    OffsetTimeOriginal: "-08:00",
    latitude: 48,
    longitude: 9,
  });
  const file = photoFile();
  expect(await prepare(file)).toEqual({
    captured: "2025-01-01T23:30:00-08:00",
    file,
    medium: "YWJj",
    jpeg: "YWJj",
    thumb: "YWJj",
  });
  expect(parse).toHaveBeenCalledWith(
    file,
    expect.objectContaining({ gps: false }),
  );
  expect(draw.mock.calls.map((c) => c.slice(3))).toEqual([
    [240, 180],
    [1440, 1080],
    [800, 600],
  ]);
  expect(encode.mock.calls.every(([type]) => type === "image/jpeg")).toBe(true);
  expect(release).toHaveBeenCalledWith("blob:temporary");
});
it("uses creation time as a fallback and reduces large previews and photos", async () => {
  parse.mockResolvedValueOnce({ CreateDate: "2025:07:02 12:00:00" });
  encode
    .mockReturnValueOnce(jpeg + "a".repeat(22000))
    .mockReturnValueOnce(jpeg + "dGh1bWI=")
    .mockReturnValueOnce(jpeg + "a".repeat(327681))
    .mockReturnValueOnce(jpeg + "c21hbGw=");
  expect(await prepare(photoFile())).toEqual({
    thumb: "dGh1bWI=",
    file: expect.any(File),
    medium: "YWJj",
    jpeg: "c21hbGw=",
    captured: "2025-07-02T12:00:00",
  });
  expect(draw.mock.calls.map((c) => c[3])).toEqual([240, 184, 1440, 1200, 800]);
});
it("keeps a readable photo if metadata is corrupt", async () => {
  parse.mockRejectedValueOnce(new Error("no metadata"));
  expect((await prepare(photoFile())).captured).toBe("");
});
it("rejects very large files before parsing or decoding", async () => {
  const file = photoFile();
  Object.defineProperty(file, "size", { value: 32 * 1024 ** 2 + 1 });
  await expect(prepare(file)).rejects.toThrow(/32 MB/);
  expect(parse).not.toHaveBeenCalled();
  expect(decode).not.toHaveBeenCalled();
});
it.each(["decode", "dimension", "canvas", "preview", "photo"])(
  "frees image resources after %s failure",
  async (kind) => {
    if (kind === "decode") decode.mockRejectedValueOnce(new Error("decode"));
    if (kind === "dimension")
      vi.stubGlobal(
        "Image",
        class extends Image {
          get naturalWidth() {
            return 0;
          }
        },
      );
    if (kind === "canvas")
      vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValueOnce(
        null,
      );
    if (kind === "preview") encode.mockReturnValue("data:,");
    if (kind === "photo")
      encode
        .mockReturnValueOnce(jpeg + "b2s=")
        .mockReturnValue(jpeg + "a".repeat(327681));
    await expect(prepare(photoFile())).rejects.toThrow(
      {
        decode: /decode/,
        dimension: /unavailable/,
        canvas: /prepare/,
        preview: /preview/,
        photo: /smaller/,
      }[kind]!,
    );
    expect(release).toHaveBeenCalledWith("blob:temporary");
  },
);
