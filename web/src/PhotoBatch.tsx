import { useRef, useState } from "react";
import * as api from "./api";
import { Sheet } from "./Sheet";
import PhotoDate, { type WeighIns } from "./PhotoDate";
import { dayDate, type PhotoMeta } from "./gallery";
import { formatDay } from "./data";

export default function PhotoBatch({
  mode,
  images,
  profile,
  history,
  close,
  authFailed,
  done,
}: {
  mode: "move" | "delete";
  images: PhotoMeta[];
  profile: string;
  history: WeighIns;
  close: () => void;
  authFailed: (e: unknown) => boolean;
  done: (failed: string[]) => Promise<void>;
}) {
  const [day, setDay] = useState("");
  const [progress, setProgress] = useState("");
  const lock = useRef(false);
  const moving = mode === "move";
  const affected = images.filter((i) => !moving || i.day !== day);
  const label =
    affected.length + (affected.length === 1 ? " photo" : " photos");
  async function apply() {
    if (lock.current || !affected.length || (moving && !day)) return;
    lock.current = true;
    const failed: string[] = [];
    try {
      for (const [index, image] of affected.entries()) {
        setProgress(index + 1 + " / " + affected.length);
        try {
          await api.changePhoto(profile, {
            id: image.id,
            version: image.version,
            requestId: crypto.randomUUID(),
            ...(moving
              ? { action: "editPhoto", day, caption: image.caption }
              : { action: "deletePhoto" }),
          });
        } catch (e) {
          if (authFailed(e)) return;
          failed.push(image.id);
          if (e instanceof api.ApiError && !e.status) {
            failed.push(...affected.slice(index + 1).map((p) => p.id));
            break;
          }
        }
      }
      await done(failed);
    } finally {
      setProgress("");
      lock.current = false;
    }
  }
  return (
    <Sheet
      title={moving ? "Change photo dates" : "Delete selected photos?"}
      busy={!!progress}
      close={close}
    >
      {moving ? (
        <>
          <p>
            Change the gallery date for the selected photos. Captions and
            capture dates stay the same. Moved photos lose their favorite
            status.
          </p>
          <PhotoDate
            name="New gallery date"
            history={history}
            day={day}
            onChange={setDay}
            disabled={!!progress}
          />
          {day && (
            <p>
              {affected.length
                ? "Move " + label + " to " + formatDay(dayDate(day)) + "?"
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
      <div className="actions">
        <button onClick={close} disabled={!!progress}>
          Cancel
        </button>
        <button
          className={moving ? "link" : "danger"}
          disabled={!!progress || !affected.length || (moving && !day)}
          onClick={apply}
        >
          {progress || (moving ? "Move " : "Delete ") + label}
        </button>
      </div>
    </Sheet>
  );
}
