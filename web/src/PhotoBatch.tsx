import { createSignal, createMemo } from "solid-js";
import { createMachineActor } from "./reactive";
import { photoMachine } from "./flows/photos";
import * as api from "./api";
import { Sheet } from "./Sheet";
import PhotoDate, { type WeighIns } from "./PhotoDate";
import { dayDate, type PhotoMeta } from "./gallery";
import { formatDay } from "./data";
export default function PhotoBatch(props: {
  mode: "move" | "delete";
  images: PhotoMeta[];
  profile: string;
  history: WeighIns;
  close: () => void;
  authFailed: (e: unknown) => boolean;
  sync: () => Promise<void>;
  done: (failed: string[]) => void;
}) {
  const [day, setDay] = createSignal("");
  const [state, send] = createMachineActor(photoMachine);
  const progress = createMemo(() =>
    state().matches("writing")
      ? state().context.index + 1 + " / " + state().context.batch!.jobs.length
      : state().matches("refreshing")
        ? "Refreshing photos…"
        : "",
  );
  const moving = createMemo(() => props.mode === "move");
  const affected = createMemo(() =>
    props.images.filter((i) => !moving() || i.day !== day()),
  );
  const label = createMemo(
    () => affected().length + (affected().length === 1 ? " photo" : " photos"),
  );
  function apply() {
    if (moving() && !day()) return;
    send({
      type: "SUBMIT",
      batch: {
        sync: props.sync,
        authFailed: props.authFailed,
        jobs: affected().map((image) => ({
          id: image.id,
          write: () =>
            api.changePhoto(props.profile, {
              id: image.id,
              version: image.version,
              requestId: crypto.randomUUID(),
              ...(moving()
                ? {
                    action: "editPhoto",
                    day: day(),
                    caption: image.caption,
                  }
                : {
                    action: "deletePhoto",
                  }),
            }),
        })),
        complete: (saved) =>
          props.done(
            affected()
              .map((image) => image.id)
              .filter((id) => !saved.has(id)),
          ),
      },
    });
  }
  return (
    <Sheet
      title={moving() ? "Change photo dates" : "Delete selected photos?"}
      busy={!!progress()}
      close={props.close}
    >
      {moving() ? (
        <>
          <p>
            Change the gallery date for the selected photos. Captions and
            capture dates stay the same. Moved photos lose their favorite
            status.
          </p>
          <PhotoDate
            name="New gallery date"
            history={props.history}
            day={day()}
            onChange={setDay}
            disabled={!!progress()}
          />
          {day() && (
            <p>
              {affected().length
                ? "Move " + label() + " to " + formatDay(dayDate(day())) + "?"
                : "All selected photos already have this date."}
            </p>
          )}
        </>
      ) : (
        <p>
          You can restore these photos from Deleted photos. Weights and notes
          stay in history.
        </p>
      )}
      <div class="actions">
        <button onClick={props.close} disabled={!!progress()}>
          Cancel
        </button>
        <button
          class={moving() ? "link" : "danger"}
          disabled={!!progress() || !affected().length || (moving() && !day())}
          onClick={apply}
        >
          {progress() || (moving() ? "Move " : "Delete ") + label()}
        </button>
      </div>
    </Sheet>
  );
}
