import { useEffect, useMemo, useRef, useState } from "react";
import {
  DownloadSimpleIcon,
  FileCsvIcon,
  ImagesIcon,
} from "@phosphor-icons/react";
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

function Download({
  blob,
  name,
  children,
}: {
  blob: Blob;
  name: string;
  children: string;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const link = URL.createObjectURL(blob);
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [blob]);
  return url ? (
    <a className="primary" href={url} download={name}>
      <DownloadSimpleIcon />
      {children}
    </a>
  ) : null;
}

export default function ExportProfile({
  profile,
  title,
  rows,
  images,
  authFailed,
}: {
  profile: string;
  title: string;
  rows: Reading[];
  images: PhotoMeta[];
  authFailed: (e: unknown) => boolean;
}) {
  const [part, setPart] = useState(0);
  const [done, setDone] = useState<number>();
  const [error, setError] = useState("");
  const [zip, setZip] = useState<Blob>();
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  const csv = useMemo(
    () =>
      new Blob([weightsCsv(title, rows)], { type: "text/csv;charset=utf-8" }),
    [title, rows],
  );
  const photos = useMemo(() => exportPhotos(rows, images), [rows, images]);
  const [originals, choose] = useState(false);
  const available = photos.filter((p) => p.original).length;
  const parts = originals
    ? originalParts(photos)
    : Array.from({ length: Math.ceil(photos.length / partSize) }, (_, i) =>
        photos.slice(i * partSize, (i + 1) * partSize),
      );
  const batch = parts[part];
  const fileName = title.replace(/[^\p{L}\p{N}_-]+/gu, "_");
  async function prepare() {
    if (active.current) return;
    const task = new AbortController();
    active.current = task;
    setDone(0);
    setError("");
    try {
      const bytes = await archive(
        profile,
        title,
        batch,
        task.signal,
        setDone,
        part,
        originals,
      );
      if (!task.signal.aborted)
        setZip(new Blob([bytes], { type: "application/zip" }));
    } catch (e) {
      if (!task.signal.aborted && !authFailed(e))
        setError((e as Error).message);
    } finally {
      if (active.current === task) {
        active.current = undefined;
        setDone(undefined);
      }
    }
  }
  return (
    <div className="exports">
      <p>
        Only {title}’s saved history is included. Deleted items and estimated
        weights are excluded. Keep downloaded files private.
      </p>
      <h3>
        <FileCsvIcon />
        Weights · {rows.length}
      </h3>
      {rows.length > 0 ? (
        <Download blob={csv} name={fileName + "-weights.csv"}>
          Download CSV
        </Download>
      ) : (
        <small>No recorded weights yet.</small>
      )}
      <h3>
        <ImagesIcon />
        Photos · {photos.length}
      </h3>
      {!!available && (
        <label>
          Photo files
          <select
            aria-label="Photo files"
            value={originals ? "original" : "jpeg"}
            disabled={done !== undefined}
            onChange={(e) => {
              choose(e.target.value === "original");
              setPart(0);
              setZip(undefined);
              setError("");
            }}
          >
            <option value="jpeg">Display JPEGs · {photos.length}</option>
            <option value="original">Originals · {available}</option>
          </select>
        </label>
      )}
      {batch ? (
        <>
          <small>
            {originals
              ? "Only verified originals. These can contain GPS location. Includes a CSV with dates and captions."
              : "Includes the saved JPEGs and a CSV with dates and captions."}{" "}
            {parts.length > 1 &&
              "Download each part separately to limit memory use."}
          </small>
          {parts.length > 1 && (
            <label>
              ZIP part
              <select
                value={part}
                disabled={done !== undefined}
                onChange={(e) => {
                  setZip(undefined);
                  setError("");
                  setPart(Number(e.target.value));
                }}
              >
                {parts.map((items, i) => (
                  <option key={i} value={i}>
                    {i + 1} of {parts.length} ·{" "}
                    {formatDay(dayDate(items[0].day))} –{" "}
                    {formatDay(dayDate(items.at(-1)!.day))}
                  </option>
                ))}
              </select>
            </label>
          )}
          {zip ? (
            <Download
              blob={zip}
              name={
                fileName +
                (originals ? "-originals-" : "-photos-") +
                (part + 1) +
                ".zip"
              }
            >
              Download ZIP
            </Download>
          ) : done !== undefined ? (
            <div className="row spread">
              <span role="status">
                {done === batch.length
                  ? "Verifying photos…"
                  : done + " / " + batch.length + " photos"}
              </span>
              <button
                onClick={() => {
                  active.current?.abort();
                  active.current = undefined;
                  setDone(undefined);
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button className="primary" onClick={prepare}>
              Prepare photo ZIP
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <small>No saved photos yet.</small>
      )}
    </div>
  );
}
