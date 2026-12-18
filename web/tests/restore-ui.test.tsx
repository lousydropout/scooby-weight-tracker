// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "./render";
import { button, click, input } from "./ui";
import { image, prepared, reading } from "./fixtures";
import RestoreOriginals from "../src/RestoreOriginals";
import { Viewer, ComparePhotos } from "../src/PhotoViewer";
import { prepare } from "../src/prepare";
import * as api from "../src/api";

vi.mock("../src/prepare", () => ({ prepare: vi.fn() }));
const original = { filename: "wave.jpg", size: 2048, sha256: "abc" };
const saved = { ...image("saved"), original };
const a = image("a"),
  b = { ...image("b", "2025-02-28"), caption: "" };
const file = (name: string) => new File(["jpeg"], name, { type: "image/jpeg" });

beforeEach(() => {
  vi.spyOn(api, "galleryPhoto").mockResolvedValue("preview");
  vi.spyOn(api, "changePhoto").mockResolvedValue(saved);
  vi.mocked(prepare).mockReset().mockResolvedValue(prepared);
  // Supply small deterministic pixel buffers while exercising real match ranking.
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      async decode() {
        if (this.src.endsWith("corrupt")) throw Error("bad pixels");
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
    let intensity = 0;
    return {
      drawImage(img: HTMLImageElement) {
        intensity = img.src.endsWith("distant") ? 255 : 0;
      },
      getImageData() {
        return { data: new Uint8ClampedArray(12 * 12 * 4).fill(intensity) };
      },
    } as unknown as CanvasRenderingContext2D;
  });
});
function open(images = [a, b]) {
  const actions = {
    sync: vi.fn(async () => {}),
    close: vi.fn(),
    authFailed: vi.fn(() => false),
  };
  const view = render(() => (
    <RestoreOriginals profile="scooby" images={images} {...actions} />
  ));
  function choose(...names: string[]) {
    fireEvent.change(screen.getByLabelText("Choose originals"), {
      target: { files: names.map(file) },
    });
  }
  return { ...actions, ...view, choose };
}
it("excludes deleted and backed-up pictures, handles an empty picker and skips unmatched files", async () => {
  const { choose, close } = open([a, saved, { ...b, deleted: true }]);
  expect(screen.getByText(/with 1 gallery photos/)).toBeVisible();
  const picker = vi.spyOn(screen.getByLabelText("Choose originals"), "click");
  click("Choose originals");
  expect(picker).toHaveBeenCalledOnce();
  choose();
  await screen.findByRole("button", { name: "Choose originals" });
  vi.mocked(prepare).mockResolvedValueOnce({
    ...prepared,
    captured: "",
    thumb: "distant",
  });
  choose("far.jpg");
  expect(await screen.findByText("No close match")).toBeVisible();
  expect(button("Confirm match")).toBeDisabled();
  expect(api.galleryPhoto).toHaveBeenCalledTimes(1);
  input("Match for far.jpg", "0");
  expect(button("Confirm match")).toBeEnabled();
  click("Confirm match");
  click(/Confirmed/);
  expect(button("Restore 0 originals")).toBeDisabled();
  click("Skip");
  click("Done");
  expect(close).toHaveBeenCalledOnce();
  expect(api.changePhoto).not.toHaveBeenCalled();
});
it("prevents duplicate targets and only retries failed pairs with the same request ID", async () => {
  const { choose, sync } = open();
  choose("first.jpg", "second.jpg");
  await screen.findByLabelText("Match for first.jpg");
  click(
    "Confirm match",
    screen
      .getAllByText("Selected file")[0]
      .closest(".restore-pair") as HTMLElement,
  );
  click("Confirm match");
  expect(screen.getByRole("alert")).toHaveTextContent(
    /different gallery photo/,
  );
  expect(button("Restore 2 originals")).toBeDisabled();
  input("Match for second.jpg", "1");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(button("Restore 1 original")).toBeEnabled();
  click("Confirm match");
  vi.mocked(api.changePhoto)
    .mockResolvedValueOnce(saved)
    .mockRejectedValueOnce(Error("Retry upload"));
  click("Restore 2 originals");
  expect(await screen.findByText("1 original restored")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Retry upload");
  expect(screen.queryByLabelText("Match for first.jpg")).toBeNull();
  expect(screen.getAllByRole("option")).toHaveLength(2);
  const writes = vi.mocked(api.changePhoto).mock.calls;
  expect(writes[0]).toEqual([
    "scooby",
    expect.objectContaining({
      action: "attachOriginal",
      id: "a",
      version: 1,
      file: expect.objectContaining({ name: "first.jpg" }),
    }),
  ]);
  expect(writes[1][1]).toMatchObject({
    id: "b",
    requestId: expect.any(String),
  });
  click("Restore 1 original");
  await screen.findByText("2 originals restored");
  expect(writes).toHaveLength(3);
  expect(writes[2]).toEqual(writes[1]);
  expect(sync).toHaveBeenCalledTimes(2);
});
it("recovers from missing and corrupt previews and surfaces unreadable files", async () => {
  vi.mocked(api.galleryPhoto)
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce("corrupt");
  const { choose } = open();
  choose("try.jpg");
  await screen.findByText(/Couldn’t load gallery/);
  expect(prepare).not.toHaveBeenCalled();
  vi.mocked(prepare).mockRejectedValueOnce(Error("invalid"));
  choose("bad.jpg");
  expect(
    await screen.findByText(
      /1 unreadable files.*Some previews were unavailable.*Choose another file/,
    ),
  ).toBeVisible();
  expect(api.changePhoto).not.toHaveBeenCalled();
});
it("blocks writes and repeated confirmation while uploading, then reports a failed refresh separately", async () => {
  const { choose, sync } = open([a]);
  sync.mockRejectedValueOnce(Error("offline"));
  let finish!: (v: typeof saved) => void;
  vi.mocked(api.changePhoto).mockReturnValueOnce(
    new Promise<typeof saved>((done) => (finish = done)),
  );
  choose("keep.jpg");
  await screen.findByText("Confirm match");
  click("Confirm match");
  click("Restore 1 original");
  expect(await screen.findByText(/Restoring · 1 of 1/)).toBeVisible();
  expect(button(/Confirmed/)).toBeDisabled();
  expect(button("Close")).toBeDisabled();
  expect(button("Skip")).toBeDisabled();
  finish(saved);
  expect(await screen.findByRole("alert")).toHaveTextContent(/Refresh to see/);
  expect(screen.getByText("1 original restored")).toBeVisible();
  expect(api.changePhoto).toHaveBeenCalledOnce();
});
it("stops comparing when the sheet unmounts during a thumbnail fetch", async () => {
  let finish!: (v: string) => void;
  vi.mocked(api.galleryPhoto).mockReturnValueOnce(
    new Promise<string>((done) => (finish = done)),
  );
  const { choose, unmount } = open([a]);
  choose("slow.jpg");
  await screen.findByText(/Checking gallery/);
  unmount();
  await act(async () => finish("preview"));
  expect(prepare).not.toHaveBeenCalled();
  expect(api.changePhoto).not.toHaveBeenCalled();
});
function viewer() {
  return render(() => (
    <Viewer
      initial={saved}
      images={[saved, b]}
      profile="scooby"
      rows={[{ ...reading(), note: "Bath day" }]}
      birthday="2024-01-01"
      edit={vi.fn()}
      close={vi.fn()}
    />
  ));
}
it("shows an original's size, retries a failed download and uses the verified filename", async () => {
  const download = vi
    .spyOn(api, "originalFile")
    .mockRejectedValueOnce(Error("bad checksum"))
    .mockResolvedValueOnce(new Blob(["ok"]));
  let name = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    name = this.download;
  });
  const url = vi.fn(() => "blob:verified");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = url;
      static revokeObjectURL = vi.fn();
    },
  );
  viewer();
  expect(screen.getByText(/Original saved/)).toHaveTextContent(
    "wave.jpg · 2 KB",
  );
  expect(screen.getByText(/Bath day/)).toBeVisible();
  click("Download original");
  await screen.findByText(/Download failed/);
  expect(url).not.toHaveBeenCalled();
  click("Download original");
  await waitFor(() => expect(name).toBe("wave.jpg"));
  expect(download).toHaveBeenCalledTimes(2);
  expect(url).toHaveBeenCalledOnce();
  expect(screen.queryByRole("alert")).toBeNull();
});
it("cancels an in-flight original when changing photos", async () => {
  let finish!: (blob: Blob) => void;
  const download = vi
    .spyOn(api, "originalFile")
    .mockReturnValue(new Promise<Blob>((resolve) => (finish = resolve)));
  const clickLink = vi.spyOn(HTMLAnchorElement.prototype, "click");
  viewer();
  click("Download original");
  expect(button("Verifying…")).toBeDisabled();
  const signal = download.mock.calls[0][2]!;
  expect(signal.aborted).toBe(false);
  click("Previous photo");
  expect(signal.aborted).toBe(true);
  expect(screen.getByText("Display copy only")).toBeVisible();
  await act(async () => finish(new Blob()));
  expect(clickLink).not.toHaveBeenCalled();
});

it("ignores untracked pointers, short drags and vertical gestures and accepts horizontal swipes", async () => {
  viewer();
  const dialog = screen.getByRole("dialog");
  const pointer = (type: string, x: number, y = 100) =>
    fireEvent(
      dialog.querySelector(".zoom-frame")!,
      new PointerEvent(type, {
        bubbles: true,
        button: 0,
        pointerId: 1,
        clientX: x,
        clientY: y,
      }),
    );
  async function ready() {
    await screen.findByRole("button", { name: "Zoom in" });
    const frame = dialog.querySelector(".zoom-frame") as HTMLElement;
    frame.setPointerCapture = vi.fn();
  }
  await ready();
  pointer("pointermove", 75);
  pointer("pointerup", 75);
  pointer("pointerdown", 20);
  pointer("pointermove", 25);
  pointer("pointerup", 30);
  pointer("pointerdown", 10);
  pointer("pointerup", 90, 240);
  expect(dialog).toHaveTextContent("2 / 2");
  pointer("pointerdown", 100);
  pointer("pointerup", 20);
  expect(dialog).toHaveTextContent("1 / 2");
  await ready();
  pointer("pointerdown", 20);
  pointer("pointerup", 100);
  expect(dialog).toHaveTextContent("2 / 2");
  fireEvent.keyDown(dialog, { key: "ArrowLeft" });
  expect(dialog).toHaveTextContent("1 / 2");
});
it.each([
  ["01", "01", "Same day", false],
  ["01", "02", "1 day apart", true],
  ["02", "03", "1 day apart", true],
  ["01", "03", "2 days apart", false],
] as const)(
  "labels real and estimated comparisons on March %s and %s",
  (first, last, label, estimated) => {
    const rows = [
      reading("early", "30", "2025-03-01"),
      reading("late", "32", "2025-03-03"),
    ];
    const images = [
      image("one", "2025-03-" + first),
      image("two", "2025-03-" + last),
    ];
    const close = vi.fn();
    render(() => (
      <ComparePhotos
        profile="scooby"
        rows={rows}
        images={images}
        close={close}
      />
    ));
    const summary = screen.getByText(label, { exact: false });
    expect(summary.textContent?.includes("(estimated)")).toBe(estimated);
    expect(screen.queryAllByText(/· Estimated/).length).toBe(estimated ? 1 : 0);
    click("Close comparison");
    expect(close).toHaveBeenCalledOnce();
  },
);
