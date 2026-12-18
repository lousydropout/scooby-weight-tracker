import {
  createSignal,
  createEffect,
  createMemo,
  lazy,
  Loading,
} from "solid-js";
import { watch } from "./reactive";
import {
  PlusIcon,
  ImagesIcon,
  FilmSlateIcon,
  FlagPennantIcon,
  PencilSimpleIcon,
} from "./icons";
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
function Photo(props: {
  photo: PhotoMeta;
  load: ReturnType<typeof thumbnailCache>;
}) {
  const [src, set] = createSignal<string | null>();
  createEffect(
    watch(() => [props.photo, props.load]),
    ([photo, load]) => load(photo, set),
  );
  return (
    <>
      {src() ? (
        <img src={src()!} alt="" />
      ) : (
        <span class="memory-placeholder">
          {src() === null ? "Unavailable" : "…"}
        </span>
      )}
    </>
  );
}
function Editor(
  props: Pick<
    Props,
    "profile" | "today" | "updated" | "isPet" | "authFailed"
  > & {
    event?: Milestone;
    close: () => void;
  },
) {
  const original = {
    kind: props.event?.kind ?? "other",
    day: props.event?.day ?? props.today,
    title: props.event?.title ?? "",
    note: props.event?.note ?? "",
  };
  const [draft, change] = createSignal(original);
  const [busy, setBusy] = createSignal(false);
  const [error, report] = createSignal("");
  const [deleting, confirm] = createSignal(false);
  const id = crypto.randomUUID();
  const link = createMemo(
    () =>
      props.event && {
        id: props.event.id,
        version: props.event.version,
      },
  );
  async function save(body: Mutation) {
    setBusy(true);
    report("");
    try {
      const result = await api.changeMilestone(props.profile, body);
      props.updated(result);
      props.close();
    } catch (e) {
      if (!props.authFailed(e)) report((e as Error).message);
      setBusy(false);
    }
  }
  const heading = createMemo(() =>
    deleting()
      ? "Delete milestone?"
      : props.event?.deleted
        ? "Restore milestone?"
        : props.event
          ? "Edit milestone"
          : "Add milestone",
  );
  return (
    <Sheet
      title={heading()}
      close={props.close}
      busy={busy()}
      dirty={JSON.stringify(original) !== JSON.stringify(draft())}
    >
      {props.event && link() && (deleting() || props.event.deleted) ? (
        <>
          <p>
            {props.event.title} · {date(props.event.day)}
          </p>
          <p>Photos and weigh-ins stay on their original dates.</p>
          <div class="actions row">
            <button
              disabled={busy()}
              onClick={deleting() ? () => confirm(false) : props.close}
            >
              Cancel
            </button>
            <button
              class="primary"
              disabled={busy()}
              onClick={() =>
                save({
                  ...link()!,
                  action: deleting() ? "deleteMilestone" : "restoreMilestone",
                  requestId: crypto.randomUUID(),
                })
              }
            >
              {deleting() ? "Delete" : "Restore"}
            </button>
          </div>
        </>
      ) : (
        <form
          class="milestone-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy())
              void save(
                link()
                  ? {
                      ...link()!,
                      ...draft(),
                      action: "editMilestone",
                      requestId: crypto.randomUUID(),
                    }
                  : {
                      ...draft(),
                      action: "addMilestone",
                      requestId: id,
                    },
              );
          }}
        >
          <label>
            Milestone title
            <input
              required
              maxlength={80}
              value={draft().title}
              placeholder={props.isPet ? "First trip to the beach" : "First 5K"}
              onInput={(e) =>
                change({
                  ...draft(),
                  title: e.target.value,
                })
              }
            />
          </label>
          <label>
            Event date
            <input
              type="date"
              min="1900-01-01"
              max="9999-12-31"
              required
              value={draft().day}
              onInput={(e) =>
                change({
                  ...draft(),
                  day: e.target.value,
                })
              }
            />
          </label>
          <label>
            Category
            <select
              value={draft().kind}
              onChange={(e) =>
                change({
                  ...draft(),
                  kind: e.target.value as Fields["kind"],
                })
              }
            >
              {Object.entries(kinds)
                .filter(
                  ([key]) =>
                    props.isPet || key === "other" || key === "birthday",
                )
                .map(([key, label]) => (
                  <option value={key}>{label}</option>
                ))}
            </select>
          </label>
          <label>
            Note <small>Optional</small>
            <textarea
              maxlength={500}
              rows={2}
              value={draft().note}
              onInput={(e) =>
                change({
                  ...draft(),
                  note: e.target.value,
                })
              }
            />
          </label>
          <small>
            Shared with the family. Photos on this date appear automatically.
            You can add photos after saving.
            {props.isPet
              ? " Annual reminders use the dates in the pet profile."
              : ""}
          </small>
          <button class="primary" disabled={busy() || !draft().title.trim()}>
            {busy() ? "Saving…" : "Save milestone"}
          </button>
          {props.event && (
            <button
              class="remove-event"
              type="button"
              disabled={busy()}
              onClick={() => confirm(true)}
            >
              Delete milestone
            </button>
          )}
        </form>
      )}
      {error() && <p role="alert">{error()}</p>}
    </Sheet>
  );
}
export default function Memories(props: Props) {
  const [editor, edit] = createSignal<{
    event?: Milestone;
  }>();
  const [view, show] = createSignal<PhotoMeta>();
  const [compare, setCompare] = createSignal(false);
  const [review, setReview] = createSignal(false);
  const [limit, more] = createSignal(6);
  const [months, expand] = createSignal(6);
  const load = createMemo(() => thumbnailCache(props.profile));
  const daysData = createMemo(() => photoMemories(props.images, props.today));
  const records = createMemo(() => new Map(props.saved.map((e) => [e.id, e])));
  const deleted = createMemo(() => props.saved.filter((e) => e.deleted));
  const album = createMemo(() => ({
    profile: props.profile,
    rows: props.rows,
    birthday: props.birthday,
  }));
  const pictures = (list: PhotoMeta[], month = false) => (
    <div class="memory-grid">
      {list.map((p) => (
        <button
          onClick={() => show(p)}
          aria-label={"View photo from " + date(p.day)}
        >
          <Photo photo={p} load={load()} />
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
    <section class="memories" aria-label={props.title + " memories"}>
      <div class="row spread">
        <h2>Memories</h2>
        <button class="primary" onClick={() => edit({})}>
          <PlusIcon /> Add milestone
        </button>
      </div>
      {daysData().onThisDay.length > 0 && (
        <div>
          <h3>
            On this day ·{" "}
            {dayDate(props.today).toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
            })}
          </h3>
          {pictures(daysData().onThisDay)}
        </div>
      )}
      {!!props.upcoming.length && (
        <div class="anniversaries">
          {props.upcoming.map((e) => (
            <div class="row">
              <FlagPennantIcon weight="fill" />
              <strong>{e.title}</strong>
              <span>{e.day === props.today ? "Today" : date(e.day)}</span>
            </div>
          ))}
        </div>
      )}
      {daysData().thenNow.length === 2 && (
        <div>
          <h3>Then &amp; Now</h3>
          <button
            class="memory-pair"
            onClick={() => setCompare(true)}
            aria-label="Compare then and now"
          >
            {daysData().thenNow.map((p) => (
              <span>
                <Photo photo={p} load={load()} />
                <strong>{date(p.day)}</strong>
              </span>
            ))}
          </button>
        </div>
      )}
      {(props.events.length > 0 ||
        daysData().monthly.length > 0 ||
        props.rows.length > 0) && (
        <button class="review-memory" onClick={() => setReview(true)}>
          <FilmSlateIcon size={22} />
          Year in Review
        </button>
      )}
      <div>
        <h3>Milestones</h3>
        {!props.events.length && (
          <p>
            Save a date, a story or a first for {props.title}. No weigh-in
            needed.
          </p>
        )}
        {props.events.slice(0, limit()).map((e) => {
          const saved = records().get(e.id);
          const list = daysData().days.get(e.day);
          return (
            <article>
              <div>
                <small>
                  {date(e.day)} · {kinds[e.kind]}
                </small>
                <h4>{e.title}</h4>
                {saved?.note && <p>{saved.note}</p>}
                <div class="row">
                  <button class="link" onClick={() => props.gallery(e.day)}>
                    <ImagesIcon />
                    {list
                      ? list.length + (list.length === 1 ? " photo" : " photos")
                      : "Add photos"}
                  </button>
                  {saved && (
                    <button
                      class="link"
                      aria-label={"Edit " + e.title}
                      onClick={() =>
                        edit({
                          event: saved,
                        })
                      }
                    >
                      <PencilSimpleIcon />
                      Edit
                    </button>
                  )}
                </div>
              </div>
              {list && (
                <button
                  class="event-photo"
                  aria-label={"Open photo for " + e.title}
                  onClick={() => show(list[0])}
                >
                  <Photo photo={list[0]} load={load()} />
                </button>
              )}
            </article>
          );
        })}
        {props.events.length > limit() && (
          <button class="link" onClick={() => more(limit() + 12)}>
            More milestones
          </button>
        )}
        {!!deleted().length && (
          <details>
            <summary>Deleted milestones ({deleted().length})</summary>
            {deleted().map((e) => (
              <button
                class="link"
                onClick={() =>
                  edit({
                    event: e,
                  })
                }
              >
                Restore {e.title} · {date(e.day)}
              </button>
            ))}
          </details>
        )}
      </div>
      <div>
        <h3>Monthly highlights</h3>
        {daysData().monthly.length ? (
          pictures(daysData().monthly.slice(0, months()), true)
        ) : (
          <p>Add photos on any date to see highlights here.</p>
        )}
        {daysData().monthly.length > months() && (
          <button class="link" onClick={() => expand(months() + 12)}>
            More months
          </button>
        )}
        <button class="link" onClick={() => props.gallery("")}>
          Open photos
        </button>
      </div>
      {editor() && (
        <Editor {...props} {...editor()} close={() => edit(undefined)} />
      )}
      {view() && daysData().days.size > 0 && (
        <Viewer
          {...album()}
          images={Array.from(daysData().days.values()).flat()}
          initial={view()!}
          close={() => show(undefined)}
          edit={(p) => props.gallery(p.day, p.id)}
        />
      )}
      {compare() && daysData().thenNow.length === 2 && (
        <ComparePhotos
          {...album()}
          images={daysData().thenNow}
          close={() => setCompare(false)}
        />
      )}
      {review() && (
        <Loading fallback={<div role="status">Opening review…</div>}>
          <Movie
            {...{
              profile: props.profile,
              title: props.title,
              birthday: props.birthday,
              isPet: props.isPet,
              images: props.images,
              events: props.events,
            }}
            all={samples(props.rows)}
            speed={1}
            review
            back="Back to memories"
            close={() => setReview(false)}
          />
        </Loading>
      )}
    </section>
  );
}
