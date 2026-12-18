import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  PlusIcon,
  ImagesIcon,
  FilmSlateIcon,
  FlagPennantIcon,
  PencilSimpleIcon,
} from "@phosphor-icons/react";
import { type Reading, formatDay } from "./data";
import { dayDate, type PhotoMeta } from "./gallery";
import {
  kinds,
  type Fields,
  type Milestone,
  type Moment,
  type Mutation,
  photoMemories,
} from "./memoryData";
import { thumbnailCache } from "./thumbnails";
import { ComparePhotos, Viewer } from "./PhotoViewer";
import { Sheet } from "./Sheet";
import * as api from "./api";
import { samples } from "./playback";
import "./gallery.css";
import "./memories.css";

const Movie = lazy(() => import("./Movie"));
type Props = {
  profile: string;
  title: string;
  isPet: boolean;
  birthday?: string;
  today: string;
  rows: Reading[];
  images: PhotoMeta[];
  saved: Milestone[];
  events: Moment[];
  upcoming: Moment[];
  updated: (event: Milestone) => void;
  gallery: (day: string, editId?: string) => void;
  authFailed: (error: unknown) => boolean;
};
const date = (day: string) => formatDay(dayDate(day));

function Photo({
  photo,
  load,
}: {
  photo: PhotoMeta;
  load: ReturnType<typeof thumbnailCache>;
}) {
  const [src, set] = useState<string | null>();
  useEffect(() => load(photo, set), [photo, load]);
  return src ? (
    <img src={src} alt="" />
  ) : (
    <span className="memory-placeholder">
      {src === null ? "Unavailable" : "…"}
    </span>
  );
}

function Editor({
  event,
  close,
  profile,
  today,
  updated,
  isPet,
  authFailed,
}: Pick<Props, "profile" | "today" | "updated" | "isPet" | "authFailed"> & {
  event?: Milestone;
  close: () => void;
}) {
  const [original] = useState<Fields>({
    kind: event?.kind ?? "other",
    day: event?.day ?? today,
    title: event?.title ?? "",
    note: event?.note ?? "",
  });
  const [draft, change] = useState(original);
  const [busy, setBusy] = useState(false);
  const [error, report] = useState("");
  const [deleting, confirm] = useState(false);
  const [id] = useState(() => crypto.randomUUID());
  const link = event && { id: event.id, version: event.version };
  async function save(body: Mutation) {
    setBusy(true);
    report("");
    try {
      const result = await api.changeMilestone(profile, body);
      updated(result);
      close();
    } catch (e) {
      if (!authFailed(e)) report((e as Error).message);
      setBusy(false);
    }
  }
  const heading = deleting
    ? "Delete milestone?"
    : event?.deleted
      ? "Restore milestone?"
      : event
        ? "Edit milestone"
        : "Add milestone";
  return (
    <Sheet
      title={heading}
      close={close}
      busy={busy}
      dirty={JSON.stringify(original) !== JSON.stringify(draft)}
    >
      {event && link && (deleting || event.deleted) ? (
        <>
          <p>
            {event.title} · {date(event.day)}
          </p>
          <p>Photos and weigh-ins stay on their original dates.</p>
          <div className="actions row">
            <button
              disabled={busy}
              onClick={deleting ? () => confirm(false) : close}
            >
              Cancel
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                save({
                  ...link,
                  action: deleting ? "deleteMilestone" : "restoreMilestone",
                  requestId: crypto.randomUUID(),
                })
              }
            >
              {deleting ? "Delete" : "Restore"}
            </button>
          </div>
        </>
      ) : (
        <form
          className="milestone-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy)
              void save(
                link
                  ? {
                      ...link,
                      ...draft,
                      action: "editMilestone",
                      requestId: crypto.randomUUID(),
                    }
                  : { ...draft, action: "addMilestone", requestId: id },
              );
          }}
        >
          <label>
            Milestone title
            <input
              required
              maxLength={80}
              value={draft.title}
              placeholder={isPet ? "First trip to the beach" : "First 5K"}
              onChange={(e) => change({ ...draft, title: e.target.value })}
            />
          </label>
          <label>
            Event date
            <input
              type="date"
              min="1900-01-01"
              max="9999-12-31"
              required
              value={draft.day}
              onChange={(e) => change({ ...draft, day: e.target.value })}
            />
          </label>
          <label>
            Category
            <select
              value={draft.kind}
              onChange={(e) =>
                change({ ...draft, kind: e.target.value as Fields["kind"] })
              }
            >
              {Object.entries(kinds)
                .filter(
                  ([key]) => isPet || key === "other" || key === "birthday",
                )
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Note <small>Optional</small>
            <textarea
              maxLength={500}
              rows={2}
              value={draft.note}
              onChange={(e) => change({ ...draft, note: e.target.value })}
            />
          </label>
          <small>
            Shared with the family. Photos on this date appear automatically.
            You can add photos after saving.
            {isPet ? " Annual reminders use the dates in the pet profile." : ""}
          </small>
          <button className="primary" disabled={busy || !draft.title.trim()}>
            {busy ? "Saving…" : "Save milestone"}
          </button>
          {event && (
            <button
              className="remove-event"
              type="button"
              disabled={busy}
              onClick={() => confirm(true)}
            >
              Delete milestone
            </button>
          )}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </Sheet>
  );
}

export default function Memories(props: Props) {
  const {
    title,
    profile,
    birthday,
    today,
    rows,
    images,
    isPet,
    events,
    saved,
    upcoming,
    gallery,
  } = props;
  const [editor, edit] = useState<{ event?: Milestone }>();
  const [view, show] = useState<PhotoMeta>();
  const [compare, setCompare] = useState(false);
  const [review, setReview] = useState(false);
  const [limit, more] = useState(6);
  const [months, expand] = useState(6);
  const load = useMemo(() => thumbnailCache(profile), [profile]);
  const { days, monthly, thenNow, onThisDay } = useMemo(
    () => photoMemories(images, today),
    [images, today],
  );
  const records = new Map(saved.map((e) => [e.id, e]));
  const deleted = saved.filter((e) => e.deleted);
  const album = { profile, rows, birthday };
  const pictures = (list: PhotoMeta[], month = false) => (
    <div className="memory-grid">
      {list.map((p) => (
        <button
          key={p.id}
          onClick={() => show(p)}
          aria-label={"View photo from " + date(p.day)}
        >
          <Photo photo={p} load={load} />
          <strong>
            {month
              ? dayDate(p.day).toLocaleDateString("en-US", {
                  month: "short",
                  year: "numeric",
                })
              : p.day.slice(0, 4)}
          </strong>
        </button>
      ))}
    </div>
  );
  return (
    <section className="memories" aria-label={title + " memories"}>
      <div className="row spread">
        <h2>Memories</h2>
        <button className="primary" onClick={() => edit({})}>
          <PlusIcon /> Add milestone
        </button>
      </div>
      {onThisDay.length > 0 && (
        <div>
          <h3>
            On this day ·{" "}
            {dayDate(today).toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
            })}
          </h3>
          {pictures(onThisDay)}
        </div>
      )}
      {!!upcoming.length && (
        <div className="anniversaries">
          {upcoming.map((e) => (
            <div className="row" key={e.id}>
              <FlagPennantIcon weight="fill" />
              <strong>{e.title}</strong>
              <span>{e.day === today ? "Today" : date(e.day)}</span>
            </div>
          ))}
        </div>
      )}
      {thenNow.length === 2 && (
        <div>
          <h3>Then &amp; Now</h3>
          <button
            className="memory-pair"
            onClick={() => setCompare(true)}
            aria-label="Compare then and now"
          >
            {thenNow.map((p) => (
              <span key={p.id}>
                <Photo photo={p} load={load} />
                <strong>{date(p.day)}</strong>
              </span>
            ))}
          </button>
        </div>
      )}
      {(events.length > 0 || monthly.length > 0 || rows.length > 0) && (
        <button className="review-memory" onClick={() => setReview(true)}>
          <FilmSlateIcon size={22} />
          Year in Review
        </button>
      )}
      <div>
        <h3>Milestones</h3>
        {!events.length && (
          <p>
            Save a date, a story or a first for {title}. No weigh-in needed.
          </p>
        )}
        {events.slice(0, limit).map((e) => {
          const saved = records.get(e.id);
          const list = days.get(e.day);
          return (
            <article key={e.id}>
              <div>
                <small>
                  {date(e.day)} · {kinds[e.kind]}
                </small>
                <h4>{e.title}</h4>
                {saved?.note && <p>{saved.note}</p>}
                <div className="row">
                  <button className="link" onClick={() => gallery(e.day)}>
                    <ImagesIcon />
                    {list
                      ? list.length + (list.length === 1 ? " photo" : " photos")
                      : "Add photos"}
                  </button>
                  {saved && (
                    <button
                      className="link"
                      aria-label={"Edit " + e.title}
                      onClick={() => edit({ event: saved })}
                    >
                      <PencilSimpleIcon />
                      Edit
                    </button>
                  )}
                </div>
              </div>
              {list && (
                <button
                  className="event-photo"
                  aria-label={"Open photo for " + e.title}
                  onClick={() => show(list[0])}
                >
                  <Photo photo={list[0]} load={load} />
                </button>
              )}
            </article>
          );
        })}
        {events.length > limit && (
          <button className="link" onClick={() => more(limit + 12)}>
            More milestones
          </button>
        )}
        {!!deleted.length && (
          <details>
            <summary>Deleted milestones ({deleted.length})</summary>
            {deleted.map((e) => (
              <button
                className="link"
                key={e.id}
                onClick={() => edit({ event: e })}
              >
                Restore {e.title} · {date(e.day)}
              </button>
            ))}
          </details>
        )}
      </div>
      <div>
        <h3>Monthly highlights</h3>
        {monthly.length ? (
          pictures(monthly.slice(0, months), true)
        ) : (
          <p>Add photos on any date to see highlights here.</p>
        )}
        {monthly.length > months && (
          <button className="link" onClick={() => expand(months + 12)}>
            More months
          </button>
        )}
        <button className="link" onClick={() => gallery("")}>
          Open photos
        </button>
      </div>
      {editor && (
        <Editor {...props} {...editor} close={() => edit(undefined)} />
      )}
      {view && days.size > 0 && (
        <Viewer
          {...album}
          images={Array.from(days.values()).flat()}
          initial={view}
          close={() => show(undefined)}
          edit={(p) => gallery(p.day, p.id)}
        />
      )}
      {compare && thenNow.length === 2 && (
        <ComparePhotos
          {...album}
          images={thenNow}
          close={() => setCompare(false)}
        />
      )}
      {review && (
        <Suspense fallback={<div role="status">Opening review…</div>}>
          <Movie
            {...{ profile, title, birthday, isPet, images, events }}
            all={samples(rows)}
            speed={1}
            review
            back="Back to memories"
            close={() => setReview(false)}
          />
        </Suspense>
      )}
    </section>
  );
}
