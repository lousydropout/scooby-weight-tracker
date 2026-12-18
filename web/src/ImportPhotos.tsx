import { useEffect, useState } from "react";
import { XIcon } from "@phosphor-icons/react";
import { Sheet } from "./Sheet";
import { prepare } from "./prepare";
import {
  proposedDate,
  fillMissing,
  jpegUrl,
  captureLabel,
  type Draft,
} from "./gallery";
import * as api from "./api";

export type Selection = { files: File[]; day: string };
export default function ImportPhotos({
  batch,
  profile,
  title,
  close,
  done,
  sync,
  authFailed,
}: {
  batch: Selection;
  profile: string;
  title: string;
  close: () => void;
  done: (total: number) => void;
  sync: () => Promise<void>;
  authFailed: (e: unknown) => boolean;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [reading, setReading] = useState(true);
  const [progress, setProgress] = useState("");
  const [fallback, setFallback] = useState("");
  const [confirmation, setConfirmation] = useState(false);
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    let stale = false;
    async function read() {
      for (const file of batch.files) {
        const draft: Draft = {
          id: crypto.randomUUID(),
          name: file.name,
          day: "",
          caption: "",
        };
        try {
          draft.photo = await prepare(file);
          draft.day = proposedDate(draft.photo.captured, batch.day);
        } catch {
          draft.failure = "Can’t read this file. Try a smaller JPEG or PNG.";
        }
        if (stale) return;
        setDrafts((list) => [...list, draft]);
      }
      setReading(false);
    }
    read();
    return () => {
      stale = true;
    };
  }, [batch]);
  const ready = drafts.filter((d) => d.photo);
  const missing = ready.filter((d) => !d.day).length;
  function patch(id: string, fields: Partial<Draft>) {
    setDrafts((list) =>
      list.map((d) => (d.id === id ? { ...d, ...fields } : d)),
    );
  }
  async function upload() {
    if (progress || reading || missing || !ready.length) return;
    let completed = 0;
    for (const [i, d] of ready.entries()) {
      setProgress("Uploading " + (i + 1) + " of " + ready.length + "…");
      try {
        await api.changePhoto(profile, {
          action: "addPhoto",
          requestId: d.id,
          day: d.day,
          caption: d.caption,
          ...d.photo,
        });
        completed++;
        setSaved((v) => v + 1);
        setDrafts((list) => list.filter((x) => x.id !== d.id));
      } catch (e) {
        if (authFailed(e)) return;
        patch(d.id, { attempted: true, failure: (e as Error).message });
        if (e instanceof api.ApiError && !e.status) break;
      }
    }
    setProgress("Refreshing photos…");
    await sync();
    setProgress("");
    if (completed === drafts.length) done(saved + completed);
  }
  const busy = !!progress;
  return (
    <Sheet
      title={confirmation ? "Discard selection?" : "Review photos"}
      close={() =>
        confirmation
          ? setConfirmation(false)
          : drafts.length || reading
            ? setConfirmation(true)
            : close()
      }
      busy={busy}
    >
      {confirmation ? (
        <>
          <p>
            Photos already uploaded will stay in the gallery. Close without
            uploading the rest?
          </p>
          <div className="row spread">
            <button className="link" onClick={() => setConfirmation(false)}>
              Keep reviewing
            </button>
            <button className="danger" onClick={close}>
              Discard
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            {title}’s gallery · Shared with all three members. Check each date
            before uploading. Location data is removed.
          </p>
          {missing > 0 && !reading && (
            <div className="fallback">
              <label>
                {missing} {missing === 1 ? "photo needs" : "photos need"} a date
                <input
                  type="date"
                  min="1900-01-01"
                  value={fallback}
                  aria-label="Date for undated photos"
                  onChange={(e) => setFallback(e.target.value)}
                />
              </label>
              <button
                className="link"
                disabled={!fallback || fallback < "1900-01-01" || busy}
                onClick={() => setDrafts((list) => fillMissing(list, fallback))}
              >
                Apply to undated
              </button>
            </div>
          )}
          <form
            className="review"
            onSubmit={(e) => {
              e.preventDefault();
              upload();
            }}
          >
            {drafts.map((d, i) => (
              <div className="draft" key={d.id}>
                {d.photo ? (
                  <img
                    loading="lazy"
                    alt={"Photo " + (i + 1)}
                    src={jpegUrl(d.photo.thumb)}
                  />
                ) : (
                  <small>{d.name}</small>
                )}
                <div>
                  {d.photo && (
                    <>
                      <small>{captureLabel(d.photo.captured)}</small>
                      <input
                        type="date"
                        aria-label={"Gallery date " + (i + 1)}
                        required
                        min="1900-01-01"
                        disabled={busy || d.attempted}
                        value={d.day}
                        onChange={(e) => patch(d.id, { day: e.target.value })}
                      />
                      <input
                        placeholder="Add caption"
                        aria-label={"Caption " + (i + 1)}
                        maxLength={500}
                        disabled={busy || d.attempted}
                        value={d.caption}
                        onChange={(e) =>
                          patch(d.id, { caption: e.target.value })
                        }
                      />
                    </>
                  )}
                  {d.failure && <p role="alert">{d.failure}</p>}
                </div>
                <button
                  type="button"
                  aria-label={"Remove selection " + (i + 1)}
                  disabled={busy}
                  onClick={() =>
                    drafts.length === 1 && !reading
                      ? close()
                      : setDrafts((list) => list.filter((x) => x.id !== d.id))
                  }
                >
                  <XIcon size={20} />
                </button>
              </div>
            ))}
            <div className="import-bar" aria-live="polite">
              {saved > 0 && <small>{saved} uploaded</small>}
              {ready.some((d) => d.failure) && !busy && (
                <small>
                  Check errors above. Retry keeps successful uploads.
                </small>
              )}
              {reading || busy || ready.length ? (
                <button
                  className="primary"
                  disabled={reading || busy || !!missing || !ready.length}
                >
                  {progress ||
                    (reading
                      ? "Preparing " +
                        drafts.length +
                        " of " +
                        batch.files.length +
                        "…"
                      : missing
                        ? "Choose " +
                          missing +
                          " missing " +
                          (missing === 1 ? "date" : "dates")
                        : (ready.some((d) => d.failure)
                            ? "Retry "
                            : "Upload ") +
                          ready.length +
                          (ready.length === 1 ? " photo" : " photos"))}
                </button>
              ) : (
                <button type="button" className="primary" onClick={close}>
                  Done
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </Sheet>
  );
}
