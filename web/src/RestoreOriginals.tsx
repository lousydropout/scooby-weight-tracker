import { createSignal, createMemo } from "solid-js";
import { cell, createMachineActor, bindRef } from "./reactive";
import { photoMachine } from "./flows/photos";
import { Sheet } from "./Sheet";
import { jpegUrl, captureLabel, type PhotoMeta } from "./gallery";
import { prepare } from "./prepare";
import { thumbnailCache } from "./thumbnails";
import * as api from "./api";
type Candidate = {
  image: PhotoMeta;
  url: string;
  pixels: Uint8ClampedArray;
};
type Review = {
  requestId: string;
  file: File;
  url: string;
  captured: string;
  choices: Candidate[];
  index: number;
  checked: boolean;
  failure?: string;
};
async function pixels(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 12;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, 12, 12);
  return context.getImageData(0, 0, 12, 12).data;
}

// Rank by mean RGB difference. A matching camera clock helps separate
// similar pictures, but can never confirm a pairing by itself.
export function rankMatches(
  source: Uint8ClampedArray,
  captured: string,
  album: Candidate[],
) {
  return album
    .map((item) => {
      let delta = 0;
      for (let i = 0; i < source.length; i++)
        if (i % 4 !== 3) delta += Math.abs(source[i] - item.pixels[i]);
      const difference = delta / (source.length * 0.75);
      const exact =
        !!captured &&
        item.image.captured.slice(0, 19) === captured.slice(0, 19);
      return {
        item,
        score: difference - (exact ? 8 : 0),
        possible: difference <= 24 || exact,
      };
    })
    .sort((a, b) => a.score - b.score);
}
export default function RestoreOriginals(props: {
  profile: string;
  images: PhotoMeta[];
  close: () => void;
  sync: () => Promise<void>;
  authFailed: (e: unknown) => boolean;
}) {
  const input = cell<HTMLInputElement>(null);
  const [reviews, set] = createSignal<Review[]>([]);
  const [comparison, report] = createSignal("");
  const [message, tell] = createSignal("");
  const [state, send] = createMachineActor(photoMachine);
  const saving = createMemo(
    () => state().matches("writing") || state().matches("refreshing"),
  );
  const status = createMemo(() =>
    state().matches("writing")
      ? "Restoring · " +
        (state().context.index + 1) +
        " of " +
        state().context.batch!.jobs.length
      : state().matches("refreshing")
        ? "Refreshing photos…"
        : state().matches("preparing")
          ? comparison()
          : "",
  );
  const [count, restored] = createSignal(0);
  const eligible = createMemo(() =>
    props.images.filter((p) => !p.deleted && !p.original),
  );
  async function compare(files: File[], signal: AbortSignal) {
    if (!files.length) return;
    report("Checking gallery…");
    tell("");
    const album: Candidate[] = [];
    const load = thumbnailCache(props.profile);
    let skipped = 0;
    for (let i = 0; i < eligible().length; i += 5) {
      if (signal.aborted) return;
      report("Checking gallery · " + (i + 1) + " of " + eligible().length);
      await Promise.all(
        eligible()
          .slice(i, i + 5)
          .map(async (image) => {
            try {
              const url = await new Promise<string | null>((done) =>
                load(image, done),
              );
              if (url)
                album.push({
                  image,
                  url,
                  pixels: await pixels(url),
                });
            } catch {
              /* Other matches can still be reviewed. */
            }
          }),
      );
    }
    if (signal.aborted) return;
    if (!album.length) {
      tell("Couldn’t load gallery photos. Please retry.");
      report("");
      return;
    }
    const batch: Review[] = [];
    for (const [i, file] of files.entries()) {
      if (signal.aborted) return;
      report("Comparing · " + (i + 1) + " of " + files.length);
      try {
        const { thumb, captured } = await prepare(file);
        const url = jpegUrl(thumb);
        const ranked = rankMatches(await pixels(url), captured, album);
        batch.push({
          requestId: crypto.randomUUID(),
          file,
          url,
          captured,
          choices: ranked.map((x) => x.item),
          index: ranked[0].possible ? 0 : -1,
          checked: false,
        });
      } catch {
        skipped++;
      }
    }
    if (signal.aborted) return;
    set(batch);
    report("");
    tell(
      [
        skipped ? skipped + " unreadable files." : "",
        album.length < eligible().length
          ? "Some previews were unavailable."
          : "",
        !batch.length ? "Choose another file." : "",
      ]
        .join(" ")
        .trim(),
    );
  }
  const chosen = createMemo(() => reviews().filter((r) => r.checked));
  const targets = createMemo(() =>
    chosen().map((r) => r.choices[r.index].image.id),
  );
  const duplicate = createMemo(
    () => new Set(targets()).size !== targets().length,
  );
  function patch(r: Review, fields: Partial<Review>) {
    set((list) =>
      list.map((v) =>
        v === r
          ? {
              ...r,
              ...fields,
            }
          : v,
      ),
    );
  }
  function attach() {
    send({
      type: "SUBMIT",
      batch: {
        authFailed: props.authFailed,
        sync: props.sync,
        jobs: chosen().map((r) => {
          const { id, version } = r.choices[r.index].image;
          return {
            id,
            write: () =>
              api.changePhoto(props.profile, {
                action: "attachOriginal",
                file: r.file,
                id,
                version,
                requestId: r.requestId,
              }),
            failed(error) {
              patch(r, {
                failure: (error as Error).message,
              });
            },
          };
        }),
        complete(saved) {
          restored((n) => n + saved.size);
          set((list) =>
            list
              .filter(
                (r) => !r.checked || !saved.has(r.choices[r.index].image.id),
              )
              .map((r) => {
                const choices = r.choices.filter((c) => !saved.has(c.image.id));
                return {
                  ...r,
                  choices,
                  index: choices.indexOf(r.choices[r.index]),
                };
              }),
          );
        },
      },
    });
  }
  return (
    <Sheet
      title="Restore originals"
      close={props.close}
      busy={saving()}
      dirty={chosen().length > 0}
    >
      <p>
        Compare files on this device with {eligible().length} gallery photos
        missing originals. Confirm each pair before uploading. Dates, favorites
        and captions stay unchanged.
      </p>
      <small>
        All three members can download original files, including any GPS
        location.
      </small>
      {count() > 0 && (
        <p role="status">
          {count()} {count() === 1 ? "original" : "originals"} restored
        </p>
      )}
      {status() && <p role="status">{status()}</p>}
      {state().context.error && <p role="alert">{state().context.error}</p>}
      {message() && <p>{message()}</p>}
      {!status() && !reviews().length && eligible().length > 0 && (
        <>
          <input
            hidden
            ref={bindRef(input)}
            multiple
            type="file"
            accept="image/*"
            aria-label="Choose originals"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              send({
                type: "PREPARE",
                run: (signal) => compare(files, signal),
              });
              e.target.value = "";
            }}
          />
          <button class="primary" onClick={() => input.current?.click()}>
            Choose originals
          </button>
        </>
      )}
      {reviews().map((r, i) => {
        const candidate = r.choices[r.index];
        return (
          <div class="restore-pair">
            <div class="restore-images">
              <div>
                <strong>Selected file</strong>
                <img src={r.url} alt={r.file.name} />
                <small>
                  {r.file.name} · {captureLabel(r.captured)}
                </small>
              </div>
              <div>
                <strong>In Scooby</strong>
                {candidate ? (
                  <>
                    <img src={candidate.url} alt={"Gallery photo " + (i + 1)} />
                    <small>
                      {candidate.image.day} ·{" "}
                      {candidate.image.caption ||
                        captureLabel(candidate.image.captured)}
                    </small>
                  </>
                ) : (
                  <p>No close match</p>
                )}
              </div>
            </div>
            <select
              aria-label={"Match for " + r.file.name}
              disabled={saving()}
              value={r.index}
              onChange={(e) =>
                patch(r, {
                  index: Number(e.target.value),
                  requestId: crypto.randomUUID(),
                  checked: false,
                  failure: "",
                })
              }
            >
              <option value={-1}>Choose a gallery photo</option>
              {r.choices.map(({ image }, idx) => (
                <option value={idx}>
                  {idx + 1} · {image.day}{" "}
                  {image.caption || image.captured.slice(11, 16)}
                </option>
              ))}
            </select>
            <div class="row spread">
              <button
                disabled={saving() || !candidate}
                class={r.checked ? "primary" : "link"}
                aria-pressed={r.checked ? "true" : "false"}
                onClick={() =>
                  patch(r, {
                    checked: !r.checked,
                  })
                }
              >
                {r.checked ? "✓ Confirmed" : "Confirm match"}
              </button>
              <button
                disabled={saving()}
                onClick={() => set((list) => list.filter((x) => x !== r))}
              >
                Skip
              </button>
            </div>
            {r.failure && <small role="alert">{r.failure}</small>}
          </div>
        );
      })}
      {duplicate() && (
        <p role="alert">Choose a different gallery photo for each file.</p>
      )}
      {reviews().length > 0 && !saving() && (
        <button
          class="primary"
          disabled={duplicate() || !chosen().length}
          onClick={attach}
        >
          Restore {chosen().length}{" "}
          {chosen().length === 1 ? "original" : "originals"}
        </button>
      )}
      {!reviews().length && !status() && (
        <button class="link" onClick={props.close}>
          Done
        </button>
      )}
    </Sheet>
  );
}
