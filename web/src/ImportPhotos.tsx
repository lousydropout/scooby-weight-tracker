import { useMachine } from "@xstate/react";
import { photoMachine } from "./flows/photos";
import { useEffect, useState, useRef } from "react";
import { XIcon } from "@phosphor-icons/react";
import PhotoDate, { type WeighIns } from "./PhotoDate";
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

export type Selection = { file: File; day: string; captured?: string }[];
export default function ImportPhotos({
  history,
  batch,
  profile,
  title,
  close,
  done,
  sync,
  authFailed,
}: {
  history: WeighIns;
  batch: Selection;
  profile: string;
  title: string;
  close: () => void;
  done: (total: number) => void;
  sync: () => Promise<void>;
  authFailed: (e: unknown) => boolean;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [state, send] = useMachine(photoMachine);
  const reading = state.matches("preparing");
  const busy = state.matches("writing") || state.matches("refreshing");
  const progress = state.matches("writing")
    ? "Uploading " +
      (state.context.index + 1) +
      " of " +
      state.context.batch!.jobs.length +
      "…"
    : state.matches("refreshing")
      ? "Refreshing photos…"
      : "";
  const [fallback, setFallback] = useState("");
  const [confirmation, setConfirmation] = useState(false);
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    send({
      type: "PREPARE",
      async run(signal) {
        for (const { file, day, captured } of batch) {
          const draft: Draft = {
            id: crypto.randomUUID(),
            name: file.name,
            day: "",
            caption: "",
          };
          try {
            draft.photo = await prepare(file, captured);
            draft.day = proposedDate(draft.photo.captured, day);
          } catch {
            draft.failure = "Can’t read this file. Try a smaller JPEG or PNG.";
          }
          if (signal.aborted) return;
          setDrafts((list) => [...list, draft]);
        }
      },
    });
  }, [batch, send]);
  const ready = drafts.filter((d) => d.photo);
  const undated = ready.filter((d) => !d.day);
  const nextDate = useRef<HTMLButtonElement>(null);
  const missing = undated.length;
  function patch(id: string, fields: Partial<Draft>) {
    setDrafts((list) =>
      list.map((d) => (d.id === id ? { ...d, ...fields } : d)),
    );
  }
  function upload() {
    if (missing) return;
    send({
      type: "SUBMIT",
      batch: {
        authFailed,
        sync,
        jobs: ready.map((d) => ({
          id: d.id,
          write: () =>
            api.changePhoto(profile, {
              action: "addPhoto",
              requestId: d.id,
              day: d.day,
              caption: d.caption,
              ...d.photo,
            }),
          saved() {
            setSaved((v) => v + 1);
            setDrafts((list) => list.filter((x) => x.id !== d.id));
          },
          failed(error) {
            patch(d.id, { attempted: true, failure: (error as Error).message });
          },
        })),
        complete(ids) {
          if (ids.size === drafts.length) done(saved + ids.size);
        },
      },
    });
  }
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
      {state.context.error && <p role="alert">{state.context.error}</p>}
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
            before uploading. Original files may include GPS location. Previews
            omit it.
          </p>
          {missing > 1 && !reading && (
            <div className="fallback">
              <PhotoDate
                name="Date for undated photos"
                history={history}
                day={fallback}
                onChange={setFallback}
                disabled={busy}
              />
              <button
                className="link"
                disabled={!fallback || busy}
                onClick={() => setDrafts((list) => fillMissing(list, fallback))}
              >
                Apply to {missing} undated photos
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
                <div className="draft-top">
                  {d.photo && (
                    <img
                      loading="lazy"
                      alt={"Photo " + (i + 1)}
                      src={jpegUrl(d.photo.thumb)}
                    />
                  )}
                  <div>
                    <strong>
                      {d.photo ? captureLabel(d.photo.captured) : d.name}
                    </strong>
                    {d.photo && <small>{d.name}</small>}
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
                {d.photo && (
                  <>
                    <PhotoDate
                      index={i + 1}
                      triggerRef={undated[0] === d ? nextDate : undefined}
                      history={history}
                      captured={d.photo.captured}
                      day={d.day}
                      disabled={busy || d.attempted}
                      onChange={(day) => patch(d.id, { day })}
                    />
                    <input
                      placeholder="Add caption"
                      aria-label={"Caption " + (i + 1)}
                      maxLength={500}
                      disabled={busy || d.attempted}
                      value={d.caption}
                      onChange={(e) => patch(d.id, { caption: e.target.value })}
                    />
                  </>
                )}
                {d.failure && <p role="alert">{d.failure}</p>}
              </div>
            ))}
            <div className="import-bar" aria-live="polite">
              {saved > 0 && <small>{saved} uploaded</small>}
              {ready.some((d) => d.failure) && !busy && (
                <small>
                  Check errors above. Retry keeps successful uploads.
                </small>
              )}
              {!reading && !busy && missing ? (
                <button
                  type="button"
                  className="primary"
                  onClick={() => nextDate.current?.click()}
                >
                  {missing === 1
                    ? "Choose missing date"
                    : "Choose next date · " + missing + " left"}
                </button>
              ) : reading || busy || ready.length ? (
                <button
                  className="primary"
                  disabled={reading || busy || !ready.length}
                >
                  {progress ||
                    (reading
                      ? "Preparing " +
                        drafts.length +
                        " of " +
                        batch.length +
                        "…"
                      : (ready.some((d) => d.failure) ? "Retry " : "Upload ") +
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
