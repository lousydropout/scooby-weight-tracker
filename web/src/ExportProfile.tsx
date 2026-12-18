import { createSignal, createEffect, createMemo } from "solid-js";
import { watch } from "./reactive";
import { useDownload } from "./flows/job";
import { DownloadSimpleIcon, FileCsvIcon, ImagesIcon } from "./icons";
import type { Reading } from "./data";
import { dayDate, type PhotoMeta } from "./gallery";
import { formatDay } from "./data";
import {
  weightsCsv,
  archive,
  exportPhotos,
  partSize,
  originalParts,
} from "./exportData";
function Download(props: { blob: Blob; name: string; children: string }) {
  const [url, setUrl] = createSignal("");
  createEffect(
    watch(() => [props.blob]),
    ([blob]) => {
      const link = URL.createObjectURL(blob);
      setUrl(link);
      return () => URL.revokeObjectURL(link);
    },
  );
  return (
    <>
      {url() ? (
        <a class="primary" href={url()} download={props.name}>
          <DownloadSimpleIcon />
          {props.children}
        </a>
      ) : null}
    </>
  );
}
export default function ExportProfile(props: {
  profile: string;
  title: string;
  rows: Reading[];
  images: PhotoMeta[];
  authFailed: (e: unknown) => boolean;
}) {
  const [part, setPart] = createSignal(0);
  const download = useDownload(props.authFailed);
  const done = createMemo(() =>
    download.busy ? download.progress : undefined,
  );
  const csv = createMemo(
    () =>
      new Blob([weightsCsv(props.title, props.rows)], {
        type: "text/csv;charset=utf-8",
      }),
  );
  const photos = createMemo(() => exportPhotos(props.rows, props.images));
  const [originals, choose] = createSignal(false);
  const available = createMemo(() => photos().filter((p) => p.original).length);
  const parts = createMemo(() =>
    originals()
      ? originalParts(photos())
      : Array.from(
          {
            length: Math.ceil(photos().length / partSize),
          },
          (_, i) => photos().slice(i * partSize, (i + 1) * partSize),
        ),
  );
  const batch = createMemo(() => parts()[part()]);
  const fileName = createMemo(() =>
    props.title.replace(/[^\p{L}\p{N}_-]+/gu, "_"),
  );
  function prepare() {
    if (!batch()) return;
    download.send({
      type: "START",
      async run(signal, progress) {
        const bytes = await archive(
          props.profile,
          props.title,
          batch(),
          signal,
          progress,
          part(),
          originals(),
        );
        signal.throwIfAborted();
        return new Blob([bytes], {
          type: "application/zip",
        });
      },
    });
  }
  return (
    <div class="exports">
      <p>
        Only {props.title}’s saved history is included. Deleted items and
        estimated weights are excluded. Keep downloaded files private.
      </p>
      <h3>
        <FileCsvIcon />
        Weights · {props.rows.length}
      </h3>
      {props.rows.length > 0 ? (
        <Download blob={csv()} name={fileName() + "-weights.csv"}>
          Download CSV
        </Download>
      ) : (
        <small>No recorded weights yet.</small>
      )}
      <h3>
        <ImagesIcon />
        Photos · {photos().length}
      </h3>
      {!!available() && (
        <label>
          Photo files
          <select
            aria-label="Photo files"
            value={originals() ? "original" : "jpeg"}
            disabled={done() !== undefined}
            onChange={(e) => {
              choose(e.target.value === "original");
              setPart(0);
              download.send({
                type: "RESET",
              });
            }}
          >
            <option value="jpeg">Display JPEGs · {photos().length}</option>
            <option value="original">Originals · {available()}</option>
          </select>
        </label>
      )}
      {batch() ? (
        <>
          <small>
            {originals()
              ? "Only verified originals. These can contain GPS location. Includes a CSV with dates and captions."
              : "Includes the saved JPEGs and a CSV with dates and captions."}{" "}
            {parts().length > 1 &&
              "Download each part separately to limit memory use."}
          </small>
          {parts().length > 1 && (
            <label>
              ZIP part
              <select
                value={part()}
                disabled={done() !== undefined}
                onChange={(e) => {
                  download.send({
                    type: "RESET",
                  });
                  setPart(Number(e.target.value));
                }}
              >
                {parts().map((items, i) => (
                  <option value={i}>
                    {i + 1} of {parts().length} ·{" "}
                    {formatDay(dayDate(items[0].day))} –{" "}
                    {formatDay(dayDate(items.at(-1)!.day))}
                  </option>
                ))}
              </select>
            </label>
          )}
          {download.result ? (
            <Download
              blob={download.result}
              name={
                fileName() +
                (originals() ? "-originals-" : "-photos-") +
                (part() + 1) +
                ".zip"
              }
            >
              Download ZIP
            </Download>
          ) : done() !== undefined ? (
            <div class="row spread">
              <span role="status">
                {done() === batch().length
                  ? "Verifying photos…"
                  : done() + " / " + batch().length + " photos"}
              </span>
              <button
                onClick={() => {
                  download.send({
                    type: "CANCEL",
                  });
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button class="primary" onClick={prepare}>
              Prepare photo ZIP
            </button>
          )}
          {download.error && <p role="alert">{download.error}</p>}
        </>
      ) : (
        <small>No saved photos yet.</small>
      )}
    </div>
  );
}
