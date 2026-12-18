import { it, expect, vi } from "vitest";
import { thumbnailCache } from "../src/thumbnails";
import { image } from "./fixtures";
import * as api from "../src/api";
vi.mock("../src/api", () => ({ galleryPhoto: vi.fn() }));
const photo = vi.mocked(api.galleryPhoto);
it("coalesces requests, caps concurrency at five and drops scrolled away jobs", async () => {
  let finish!: (s: string) => void;
  photo.mockReturnValue(
    new Promise((r) => {
      finish = r;
    }),
  );
  const load = thumbnailCache("scooby");
  const receive = vi.fn();
  load(image("0"), receive);
  const cancel = Array.from({ length: 7 }, (_, i) =>
    load(image(String(i)), vi.fn()),
  );
  expect(photo).toHaveBeenCalledTimes(5);
  cancel[5]();
  finish("abc");
  await vi.waitFor(() => expect(photo).toHaveBeenCalledTimes(6));
  expect(receive).toHaveBeenCalledOnce();
  expect(photo).not.toHaveBeenCalledWith("scooby", "5", true);
});
it("separates profiles, retries errors, reloads new versions and evicts old thumbnails", async () => {
  photo.mockResolvedValue("abc").mockRejectedValueOnce(new Error("offline"));
  const load = thumbnailCache("scooby");
  const get = (n: number, v = 1) =>
    new Promise((resolve) =>
      load({ ...image(String(n)), version: v }, resolve),
    );
  expect(await get(0)).toBeNull();
  expect(await get(0)).toContain("abc");
  await get(0);
  expect(photo).toHaveBeenCalledTimes(2);
  await get(0, 2);
  for (let i = 1; i <= 96; i++) await get(i);
  await get(0, 2);
  expect(photo).toHaveBeenCalledTimes(100);
  thumbnailCache("jackie")(image("0"), vi.fn());
  expect(photo).toHaveBeenLastCalledWith("jackie", "0", true);
});
