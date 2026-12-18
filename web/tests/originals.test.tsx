// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { renderHook, waitFor, act } from "./render";
import { rankMatches } from "../src/RestoreOriginals";
import { originalParts, exportPhotos } from "../src/exportData";
import { image } from "./fixtures";
import { cachedThumb, rememberThumb, buffered } from "../src/pictureCache";
import { usePictures } from "../src/usePictures";
import * as api from "../src/api";

it("favors nearby pixels, uses capture time for similar candidates and flags poor matches", () => {
  const candidate = (id: string, value: number, captured = "") => ({
    image: { ...image(id), captured },
    url: "",
    pixels: Uint8ClampedArray.of(value, value, value, 255),
  });
  const stamp = "2026-02-01T11:12:13";
  const results = rankMatches(candidate("file", 100).pixels, stamp, [
    candidate("diff", 180),
    candidate("close", 102),
    candidate("exact", 103, stamp + "-08:00"),
  ]);
  expect(results.map((r) => r.item.image.id)).toEqual([
    "exact",
    "close",
    "diff",
  ]);
  expect(results.map((r) => r.possible)).toEqual([true, true, false]);
});
it("limits original export parts by bytes and excludes missing and deleted originals", () => {
  const items = [10, 12, 15, 17, 1].map((mb, i) => ({
    ...image(String(i)),
    original: { filename: "a.png", size: mb * 1024 * 1024, sha256: "abc" },
  }));
  expect(
    originalParts(
      exportPhotos(
        [],
        [...items, image("missing"), { ...items[0], deleted: true }],
      ),
    ).map((p) => p.length),
  ).toEqual([2, 2, 1]);
});
it("coalesces active requests and purges both buffers on sign-out", async () => {
  const load = vi.fn(async () => "ok");
  rememberThumb("1", "preview");
  await Promise.all([buffered("1", load), buffered("1", load)]);
  expect(load).toHaveBeenCalledOnce();
  api.clearAccess();
  expect(cachedThumb("1")).toBeUndefined();
  await buffered("1", load);
  expect(load).toHaveBeenCalledTimes(2);
});
it("requests medium once in a small frame, buffers both neighbors, then upgrades on resize", async () => {
  const fetch = vi.spyOn(api, "galleryPhoto").mockResolvedValue("YWJj");
  const frame = { current: document.createElement("div") };
  let width = 320;
  frame.current.getBoundingClientRect = () =>
    ({ width, height: 210 }) as DOMRect;
  const [a, b, c] = [image("a"), image("b"), image("c")];
  const { result, rerender } = renderHook(
    (props) =>
      usePictures({
        profile: "scooby",
        get current() {
          return props.row;
        },
        next: c,
        previous: a,
        frame,
      }),
    { initialProps: { row: b } },
  );
  await waitFor(() => expect(result.current.src).toBeTruthy());
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch.mock.calls[0]).toEqual(["scooby", "b", false, b.version]);
  rerender({ row: c });
  await waitFor(() => expect(result.current.src).toBeTruthy());
  expect(fetch).toHaveBeenCalledTimes(3);
  width = 1200;
  act(() => window.dispatchEvent(new Event("resize")));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith("scooby", "c"));
});
it("uses an existing thumbnail while a slow image is in flight", async () => {
  const row = image("slow");
  rememberThumb("scooby/slow/" + row.version, "preview");
  let finish!: (s: string) => void;
  vi.spyOn(api, "galleryPhoto").mockReturnValue(
    new Promise((r) => (finish = r)),
  );
  const { result } = renderHook(() =>
    usePictures({ profile: "scooby", current: row }),
  );
  expect(result.current.preview).toBe("preview");
  await act(async () => finish("abc"));
  await waitFor(() => expect(result.current.src).toContain("abc"));
  expect(result.current.preview).toBeUndefined();
});

it("ignores a late image from another profile even when the photo IDs match", async () => {
  const row = image("same");
  let finish!: (data: string) => void;
  const late = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const fetch = vi
    .spyOn(api, "galleryPhoto")
    .mockReturnValueOnce(late)
    .mockResolvedValueOnce("bmV3");
  const { result, rerender } = renderHook((props) => usePictures(props), {
    initialProps: { profile: "scooby", current: row },
  });
  expect(fetch).toHaveBeenCalledWith("scooby", "same");
  rerender({ profile: "pet-1", current: row });
  await waitFor(() =>
    expect(result.current.src).toBe("data:image/jpeg;base64,bmV3"),
  );
  await act(async () => {
    finish("b2xk");
    await late;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(result.current.src).toBe("data:image/jpeg;base64,bmV3");
  expect(fetch).toHaveBeenCalledTimes(2);
});
