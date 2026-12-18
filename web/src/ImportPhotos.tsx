import { QueueContext } from "./offline";
import {
  useContext,
  For,
  createSignal,
  createMemo,
  createEffect,
} from "solid-js";
import { createMachineActor, watch, cell } from "./reactive";
import { photoMachine } from "./flows/photos";
import { XIcon } from "./icons";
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
export type Selection = {
  file: File;
  day: string;
  captured?: string;
}[];
export default function ImportPhotos(props: {
  history: WeighIns;
  batch: Selection;
  profile: string;
  title: string;
  close: () => void;
  done: (total: number) => void;
  sync: () => Promise<void>;
  authFailed: (e: unknown) => boolean;
}) {
  const queue = useContext(QueueContext);
  const [drafts, setDrafts] = createSignal<Draft[]>([]);
  const [state, send] = createMachineActor(photoMachine);
  const reading = createMemo(() => state().matches("preparing"));
  const busy = createMemo(
    () => state().matches("writing") || state().matches("refreshing"),
  );
  const progress = createMemo(() =>
    state().matches("writing")
      ? (queue() ? "Saving " : "Uploading ") +
        (state().context.index + 1) +
        " of " +
        state().context.batch!.jobs.length +
        "…"
      : state().matches("refreshing")
        ? "Refreshing photos…"
        : "",
  );
  const [fallback, setFallback] = createSignal("");
  const [confirmation, setConfirmation] = createSignal(false);
  const [saved, setSaved] = createSignal(0);
  createEffect(
    watch(() => [props.batch, send]),
    ([batch]) => {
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
              draft.failure =
                "Can’t read this file. Try a smaller JPEG or PNG.";
            }
            if (signal.aborted) return;
            setDrafts((list) => [...list, draft]);
          }
        },
      });
    },
  );
  const ready = createMemo(() => drafts().filter((d) => d.photo));
  const undated = createMemo(() => ready().filter((d) => !d.day));
  const nextDate = cell<HTMLButtonElement>(null);
  const missing = createMemo(() => undated().length);
  function patch(id: string, fields: Partial<Draft>) {
    setDrafts((list) =>
      list.map((d) =>
        d.id === id
          ? {
              ...d,
              ...fields,
            }
          : d,
      ),
    );
  }
  function upload() {
    const saveLocal = queue();
    if (missing()) return;
    const count = drafts().length,
      prior = saved();
    send({
      type: "SUBMIT",
      batch: {
        authFailed: props.authFailed,
        sync: saveLocal ? async () => {} : props.sync,
        jobs: ready().map((d) => ({
          id: d.id,
          write: () => {
            const body = {
              ...d.photo!,
              action: "addPhoto" as const,
              requestId: d.id,
              day: d.day,
              caption: d.caption,
            };
            return saveLocal
              ? saveLocal(props.profile, body)
              : api.changePhoto(props.profile, body);
          },
          saved() {
            setSaved((v) => v + 1);
            setDrafts((list) => list.filter((x) => x.id !== d.id));
          },
          failed(error) {
            patch(d.id, {
              attempted: true,
              failure: (error as Error).message,
            });
          },
        })),
        complete(ids) {
          if (ids.size === count) {
            if (saveLocal) props.close();
            else props.done(prior + ids.size);
          }
        },
      },
    });
  }
  return (
    <Sheet
      title={confirmation() ? "Discard selection?" : "Review photos"}
      close={() =>
        confirmation()
          ? setConfirmation(false)
          : drafts().length || reading()
            ? setConfirmation(true)
            : props.close()
      }
      busy={busy()}
    >
      {state().context.error && <p role="alert">{state().context.error}</p>}
      {confirmation() ? (
        <>
          <p>
            {queue()
              ? "Photos already queued will stay on this phone until synced. Discard the rest?"
              : "Photos already uploaded will stay in the gallery. Close without uploading the rest?"}
          </p>
          <div class="row spread">
            <button class="link" onClick={() => setConfirmation(false)}>
              Keep reviewing
            </button>
            <button class="danger" onClick={props.close}>
              Discard
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            {props.title}’s gallery · Shared with all three members. Check each
            date before {queue() ? "saving" : "uploading"}. Original files may
            include GPS location. Previews omit it.
          </p>
          {missing() > 1 && !reading() && (
            <div class="fallback">
              <PhotoDate
                name="Date for undated photos"
                history={props.history}
                day={fallback()}
                onChange={setFallback}
                disabled={busy()}
              />
              <button
                class="link"
                disabled={!fallback() || busy()}
                onClick={() =>
                  setDrafts((list) => fillMissing(list, fallback()))
                }
              >
                Apply to {missing()} undated photos
              </button>
            </div>
          )}
          <form
            class="review"
            onSubmit={(e) => {
              e.preventDefault();
              upload();
            }}
          >
            <For each={drafts()} keyed={(draft) => draft.id}>
              {(d, i) => (
                <div class="draft">
                  <div class="draft-top">
                    {d().photo && (
                      <img
                        loading="lazy"
                        alt={"Photo " + (i() + 1)}
                        src={jpegUrl(d().photo!.thumb)}
                      />
                    )}
                    <div>
                      <strong>
                        {d().photo
                          ? captureLabel(d().photo!.captured)
                          : d().name}
                      </strong>
                      {d().photo && <small>{d().name}</small>}
                    </div>
                    <button
                      type="button"
                      aria-label={"Remove selection " + (i() + 1)}
                      disabled={busy()}
                      onClick={() =>
                        drafts().length === 1 && !reading()
                          ? props.close()
                          : setDrafts((list) =>
                              list.filter((x) => x.id !== d().id),
                            )
                      }
                    >
                      <XIcon size={20} />
                    </button>
                  </div>
                  {d().photo && (
                    <>
                      <PhotoDate
                        index={i() + 1}
                        triggerRef={undated()[0] === d() ? nextDate : undefined}
                        history={props.history}
                        captured={d().photo!.captured}
                        day={d().day}
                        disabled={busy() || d().attempted}
                        onChange={(day) =>
                          patch(d().id, {
                            day,
                          })
                        }
                      />
                      <input
                        placeholder="Add caption"
                        aria-label={"Caption " + (i() + 1)}
                        maxlength={500}
                        disabled={busy() || d().attempted}
                        value={d().caption}
                        onInput={(e) =>
                          patch(d().id, {
                            caption: e.target.value,
                          })
                        }
                      />
                    </>
                  )}
                  {d().failure && <p role="alert">{d().failure}</p>}
                </div>
              )}
            </For>
            <div class="import-bar" aria-live="polite">
              {saved() > 0 && (
                <small>
                  {saved()} {queue() ? "queued" : "uploaded"}
                </small>
              )}
              {ready().some((d) => d.failure) && !busy() && (
                <small>
                  Check errors above. Retry keeps successful uploads.
                </small>
              )}
              {!reading() && !busy() && missing() ? (
                <button
                  type="button"
                  class="primary"
                  onClick={() => nextDate.current?.click()}
                >
                  {missing() === 1
                    ? "Choose missing date"
                    : "Choose next date · " + missing() + " left"}
                </button>
              ) : reading() || busy() || ready().length ? (
                <button
                  class="primary"
                  disabled={reading() || busy() || !ready().length}
                >
                  {progress() ||
                    (reading()
                      ? "Preparing " +
                        drafts().length +
                        " of " +
                        props.batch.length +
                        "…"
                      : (ready().some((d) => d.failure)
                          ? "Retry "
                          : queue()
                            ? "Queue "
                            : "Upload ") +
                        ready().length +
                        (ready().length === 1 ? " photo" : " photos"))}
                </button>
              ) : (
                <button type="button" class="primary" onClick={props.close}>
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
