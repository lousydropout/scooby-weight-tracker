// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi, beforeEach } from "vitest";
import ExportProfile from "../src/ExportProfile";
import * as api from "../src/api";
import { image, reading, page } from "./fixtures";
import { click, input } from "./ui";

vi.mock("../src/api", () => ({ galleryPhoto: vi.fn(), history: vi.fn() }));
const get = vi.mocked(api.galleryPhoto);
const revoke = vi.fn();
const authFailed = vi.fn(() => false);
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("URL", {
    createObjectURL: vi.fn(() => "blob:private"),
    revokeObjectURL: revoke,
  });
});
function show(n: number) {
  const images = Array.from({ length: n }, (_, i) => image("i" + i));
  const rows = n ? [reading()] : [];
  vi.mocked(api.history).mockResolvedValue({ ...page("scooby", rows), images });
  get.mockResolvedValue("YWJj");
  return render(
    <ExportProfile
      rows={rows}
      images={images}
      title="A/B"
      profile="scooby"
      authFailed={authFailed}
    />,
  );
}
it("does not offer empty downloads", () => {
  show(0);
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});
it("downloads only the requested part, resets the link, and releases both URLs", async () => {
  const { unmount } = show(101);
  expect(screen.getByRole("link")).toHaveAttribute(
    "download",
    "A_B-weights.csv",
  );
  input("ZIP part", "1");
  click("Prepare photo ZIP");
  const link = await screen.findByRole("link", { name: "Download ZIP" });
  expect(link).toHaveAttribute("download", "A_B-photos-2.zip");
  expect(get).toHaveBeenCalledTimes(1);
  input("ZIP part", "0");
  expect(screen.queryByRole("link", { name: "Download ZIP" })).toBeNull();
  expect(revoke).toHaveBeenCalledOnce();
  unmount();
  expect(revoke).toHaveBeenCalledTimes(2);
});
it("can cancel, retry an interrupted part, and route expired sessions to sign-in", async () => {
  show(4);
  get.mockReturnValueOnce(new Promise(() => {}));
  click("Prepare photo ZIP");
  click("Cancel");
  get.mockRejectedValueOnce(new Error("offline"));
  click("Prepare photo ZIP");
  expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  authFailed.mockReturnValueOnce(true);
  get.mockRejectedValueOnce(new Error("expired"));
  click("Prepare photo ZIP");
  await waitFor(() => expect(authFailed).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("link", { name: "Download ZIP" })).toBeNull();
});
