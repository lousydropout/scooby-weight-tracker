import { untrack, For, createMemo, createSignal, createEffect } from "solid-js";
import { cell, watch, createMachineActor, bindRef } from "./reactive";
import { galleryEditMachine } from "./flows/galleryEdit";
import {
  CameraIcon,
  SquaresFourIcon,
  CalendarBlankIcon,
  CheckCircleIcon,
  SwapIcon,
  ImagesIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  PlayIcon,
  StarIcon,
  TrashIcon,
  ArrowCounterClockwiseIcon,
} from "./icons";
import * as api from "./api";
import RestoreOriginals from "./RestoreOriginals";
import {
  dayOf,
  byDay,
  dayDate,
  jpegUrl,
  captureLabel,
  type PhotoMeta,
} from "./gallery";
import { type Reading, dateOf, formatDay } from "./data";
import { Sheet } from "./Sheet";
import FindPhotos from "./FindPhotos";
import PhotoDate, { weighInLabel, type WeighIns } from "./PhotoDate";
import ImportPhotos, { type Selection } from "./ImportPhotos";
import { Viewer, ComparePhotos, ordered } from "./PhotoViewer";
import PhotoBatch from "./PhotoBatch";
import "./gallery.css";
import { watchTile } from "./watchTile";
import { thumbnailCache } from "./thumbnails";
const labelMonth = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});
const labelDate = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
});
const tileDate = new Intl.DateTimeFormat("en-US", {
  year: "2-digit",
  month: "short",
  day: "numeric",
});
type Context = {
  profile: string;
  authFailed: (e: unknown) => boolean;
  sync: () => Promise<void>;
  close: () => void;
};
function Picture(props: {
  profile: string;
  image: PhotoMeta;
  thumbnails?: ReturnType<typeof thumbnailCache>;
}) {
  const small = createMemo(() => !!props.thumbnails);
  const el = cell<HTMLSpanElement>(null);
  const [src, setSrc] = createSignal<string | null>();
  const [attempt, setAttempt] = createSignal(0);
  const failed = createMemo(() => src() === null);
  createEffect(
    watch(() => [props.profile, props.image, props.thumbnails, attempt()]),
    ([profile, image, thumbnails]) => {
      setSrc(undefined);
      if (!thumbnails) {
        let stale = false;
        api
          .galleryPhoto(profile, image.id, false)
          .then(jpegUrl)
          .catch(() => null)
          .then((url) => {
            if (!stale) setSrc(url);
          });
        return () => {
          stale = true;
        };
      }
      let unsubscribe: (() => void) | undefined;
      const stop = watchTile(el.current!, (visible) => {
        if (visible) unsubscribe ??= thumbnails(image, setSrc);
        else {
          unsubscribe?.();
          unsubscribe = undefined;
          setSrc(undefined);
        }
      });
      return () => {
        stop();
        unsubscribe?.();
      };
    },
  );
  return (
    <span ref={bindRef(el)} class={small() ? "photo-tile" : "photo-detail"}>
      {src() ? (
        <img
          alt={
            props.image.caption ||
            "Photo from " + formatDay(dayDate(props.image.day))
          }
          src={src()!}
        />
      ) : failed() ? (
        small() ? (
          <ImagesIcon size={27} />
        ) : (
          <button class="link" onClick={() => setAttempt((x) => x + 1)}>
            Retry photo
          </button>
        )
      ) : (
        <small>Loading…</small>
      )}
      {small() && props.image.favorite && (
        <StarIcon weight="fill" class="photo-star" aria-label="Favorite" />
      )}
    </span>
  );
}
function Tile(props: {
  image: PhotoMeta;
  i: number;
  profile: string;
  thumbnails: ReturnType<typeof thumbnailCache>;
  grid: boolean;
  checked?: boolean;
  onPick: (image: PhotoMeta) => void;
}) {
  const label = createMemo(() => labelDate.format(dayDate(props.image.day)));
  const selection = createMemo(() => props.checked !== undefined);
  return (
    <button
      class="album-tile"
      aria-pressed={
        selection() ? (props.checked ? "true" : "false") : undefined
      }
      aria-label={
        (selection() ? "Select " : "Open ") +
        label() +
        " photo " +
        (props.i + 1) +
        (props.image.favorite ? ", favorite" : "") +
        (props.image.caption ? ", " + props.image.caption : "")
      }
      onClick={() => props.onPick(props.image)}
    >
      <Picture
        image={props.image}
        profile={props.profile}
        thumbnails={props.thumbnails}
      />
      {props.grid && (
        <span class="tile-date">
          {tileDate.format(dayDate(props.image.day))}
        </span>
      )}
      {selection() && (
        <CheckCircleIcon
          class="tile-check"
          size={26}
          weight={props.checked ? "fill" : "regular"}
        />
      )}
    </button>
  );
}
function EditPhoto(
  props: Context & {
    image: PhotoMeta;
    history: WeighIns;
  },
) {
  const [day, setDay] = createSignal(props.image.day);
  const [caption, setCaption] = createSignal(props.image.caption);
  const [state, send] = createMachineActor(
    galleryEditMachine.provide({
      actions: {
        close: props.close,
        failed: (_, { cause }) => {
          props.authFailed(cause);
        },
      },
    }),
    {
      input: {
        profile: props.profile,
        id: props.image.id,
        version: props.image.version,
        sync: props.sync,
      },
    },
  );

  const confirm = createMemo(() => state().matches("confirming"));
  const busy = createMemo(() => !confirm() && !state().matches("editing"));
  const input = cell<HTMLInputElement>(null);
  const changed = createMemo(
    () =>
      !!state().context.replacement ||
      day() !== props.image.day ||
      caption() !== props.image.caption,
  );
  function pick(file?: File) {
    if (file)
      send({
        type: "PICK",
        file,
      });
  }
  function save(
    action: "editPhoto" | "favoritePhoto" | "restorePhoto" | "deletePhoto",
  ) {
    send({
      type: "SAVE",
      requestId: crypto.randomUUID(),
      update:
        action === "editPhoto"
          ? {
              action,
              day: day(),
              caption: caption(),
            }
          : action === "favoritePhoto"
            ? {
                action,
                favorite: !props.image.favorite,
              }
            : {
                action,
              },
    });
  }
  return (
    <Sheet
      title={
        confirm()
          ? "Delete photo?"
          : props.image.deleted
            ? "Deleted photo"
            : "Photo details"
      }
      busy={busy()}
      dirty={changed()}
      close={props.close}
    >
      {state().context.replacement ? (
        <span class="photo-detail">
          <img
            src={jpegUrl(state().context.replacement!.jpeg)}
            alt="New photo"
          />
          <small>
            All three members can download the replacement original, including
            any GPS location.
          </small>
        </span>
      ) : (
        <Picture profile={props.profile} image={props.image} />
      )}
      {confirm() ? (
        <>
          <p>
            You can restore it from Deleted photos. Weigh-ins stay in history.
          </p>
          <div class="row spread">
            <button
              disabled={busy()}
              onClick={() =>
                send({
                  type: "KEEP",
                })
              }
            >
              Cancel
            </button>
            <button
              disabled={busy()}
              class="danger"
              onClick={() => save("deletePhoto")}
            >
              Delete photo
            </button>
          </div>
        </>
      ) : props.image.deleted ? (
        <>
          <p>
            {formatDay(dayDate(day()))} {caption()}
          </p>
          <button
            class="primary"
            disabled={busy()}
            onClick={() => save("restorePhoto")}
          >
            <ArrowCounterClockwiseIcon /> Restore photo
          </button>
        </>
      ) : (
        <>
          <div class="row spread photo-tools">
            <button
              class="link"
              disabled={busy() || changed()}
              aria-pressed={props.image.favorite ? "true" : "false"}
              onClick={() => save("favoritePhoto")}
            >
              <StarIcon weight={props.image.favorite ? "fill" : "regular"} />
              {props.image.favorite ? "Unfavorite" : "Favorite"}
            </button>
            <button
              disabled={busy()}
              onClick={() =>
                state().context.replacement
                  ? send({
                      type: "UNDO",
                    })
                  : input.current?.click()
              }
            >
              {state().context.replacement ? "Undo replace" : "Replace"}
            </button>
            <input
              type="file"
              hidden
              ref={bindRef(input)}
              accept="image/*"
              aria-label="Replacement photo"
              onChange={(e) => {
                pick(e.currentTarget.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
            <button
              disabled={busy() || changed()}
              class="danger"
              aria-label="Delete photo"
              onClick={() =>
                send({
                  type: "ASK_DELETE",
                })
              }
            >
              <TrashIcon size={21} />
            </button>
          </div>
          <small>
            {captureLabel(
              state().context.replacement?.captured ?? props.image.captured,
            )}
          </small>
          <form
            class="photo-form"
            onSubmit={(e) => {
              e.preventDefault();
              save("editPhoto");
            }}
          >
            <PhotoDate
              history={props.history}
              day={day()}
              onChange={setDay}
              disabled={busy()}
              captured={
                state().context.replacement?.captured ?? props.image.captured
              }
            />
            <label>
              Caption
              <textarea
                rows={2}
                maxlength={500}
                value={caption()}
                disabled={busy()}
                placeholder="Add a memory"
                onInput={(e) => setCaption(e.target.value)}
              />
            </label>
            {changed() && (
              <div class="import-bar">
                <button class="primary" disabled={busy()}>
                  {state().context.replacement
                    ? "Save replacement"
                    : "Save changes"}
                </button>
              </div>
            )}
          </form>
        </>
      )}
      {state().context.error && <p role="alert">{state().context.error}</p>}
    </Sheet>
  );
}
export default function Gallery(props: {
  profile: string;
  title: string;
  images: PhotoMeta[];
  rows: Reading[];
  initialDay: string;
  editId?: string;
  birthday?: string;
  updated: (images: PhotoMeta[]) => void;
  present: () => void;
  authFailed: Context["authFailed"];
}) {
  const [restoring, restore] = createSignal(false);
  const [grid, setGrid] = createSignal(false);
  const [viewer, setViewer] = createSignal<PhotoMeta>();
  const [comparison, setComparison] = createSignal<PhotoMeta[]>();
  const [selection, setSelection] = createSignal<Set<string>>();
  const [operation, setOperation] = createSignal<{
    mode: "move" | "delete";
    images: PhotoMeta[];
  }>();
  const [notice, setNotice] = createSignal("");
  const [trash, setTrash] = createSignal(false);
  const [filter, setFilter] = createSignal(untrack(() => props.initialDay));
  const [limit, setLimit] = createSignal(36);
  const [uploaded, setUploaded] = createSignal(0);
  createEffect(
    watch(() => [uploaded()]),
    ([count]) => {
      if (!count) return;
      const timer = setTimeout(() => setUploaded(0), 4500);
      return () => clearTimeout(timer);
    },
  );
  const [finding, setFinding] = createSignal(false);
  const [batch, setBatch] = createSignal<Selection>();
  const [detail, setDetail] = createSignal(
    untrack(() =>
      props.images.find((i) => i.id === props.editId && !i.deleted),
    ),
  );
  const [error, setError] = createSignal("");
  const library = cell<HTMLInputElement>(null),
    camera = cell<HTMLInputElement>(null);
  const chosen = cell("");
  const thumbnails = createMemo(() => thumbnailCache(props.profile));
  const [favorites, setFavorites] = createSignal(false);
  const [unmatched, setUnmatched] = createSignal(false);
  const albums = createMemo(() => byDay(props.images, trash()));
  const dates = createMemo(() => [...albums().keys()].sort().reverse());
  const months = createMemo(() => [
    ...new Set(dates().map((d) => d.slice(0, 7))),
  ]);
  const years = createMemo(() => [
    ...new Set(months().map((m) => m.slice(0, 4))),
  ]);
  const history = createMemo(() => {
    const counts = new Map<string, number>();
    for (const row of props.rows) {
      if (row.deleted) continue;
      const date = dayOf(dateOf(row));
      counts.set(date, (counts.get(date) ?? 0) + 1);
    }
    return {
      counts,
      dates: [...counts.keys()].sort(),
    };
  });

  const filtered = createMemo(() =>
    dates()
      .filter(
        (d) =>
          d.startsWith(filter()) && (!unmatched() || !history().counts.has(d)),
      )
      .flatMap((d) => albums().get(d)!)
      .filter((i) => !favorites() || i.favorite),
  );
  const selected = createMemo(() => {
    const chosen = selection();
    return chosen ? filtered().filter((i) => chosen.has(i.id)) : [];
  });
  const more = cell<HTMLButtonElement>(null);
  createEffect(
    watch(() => [limit(), filtered()]),
    ([pageSize]) => {
      if (!more.current || !window.IntersectionObserver) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting))
            setLimit((v) => (v === pageSize ? v + 36 : v));
        },
        {
          rootMargin: "480px",
        },
      );
      observer.observe(more.current);
      return () => observer.disconnect();
    },
  );
  function compare() {
    const sorted = ordered(filtered());
    setComparison(
      selection() ? selected() : [sorted[0], sorted[sorted.length - 1]],
    );
  }
  function selectPhotos() {
    setNotice("");
    setSelection(selection() ? undefined : new Set<string>());
  }
  const toggle = (image: PhotoMeta) => {
    setSelection((current) => {
      if (!current) return current;
      const next = new Set(current);
      if (!next.delete(image.id)) next.add(image.id);
      return next;
    });
  };
  function tile(image: PhotoMeta, i: () => number) {
    return (
      <Tile
        image={image}
        i={i()}
        profile={props.profile}
        thumbnails={thumbnails()}
        grid={grid() && !trash()}
        checked={selection()?.has(image.id)}
        onPick={selection() ? toggle : trash() ? setDetail : setViewer}
      />
    );
  }
  const visible = createMemo(() =>
    byDay(filtered().slice(0, limit()), trash()),
  );
  const deleted = createMemo(
    () => props.images.filter((i) => i.deleted).length,
  );
  function reset() {
    setSelection(undefined);
    setNotice("");
    setFilter("");
    setFavorites(false);
    setUnmatched(false);
    setLimit(36);
  }
  async function sync() {
    try {
      props.updated(await api.gallery(props.profile));
      setError("");
      reset();
    } catch (e) {
      if (!props.authFailed(e)) setError("Refresh to see your latest photos.");
    }
  }
  function select(el: HTMLInputElement) {
    const files = Array.from(el.files ?? []);
    el.value = "";
    if (files.length)
      setBatch(
        files.map((file) => ({
          file,
          day: chosen.current,
        })),
      );
  }
  function choose(day = "", take = false) {
    chosen.current = day;
    (take ? camera : library).current?.click();
  }
  return (
    <div class="album">
      {selection() ? (
        <div class="row spread album-tools">
          <b role="status">{selected().length} selected</b>
          <button class="link" onClick={selectPhotos}>
            Cancel
          </button>
        </div>
      ) : (
        <>
          <div class="row spread album-tools">
            {trash() ? (
              <h2>Deleted photos</h2>
            ) : filter().length === 10 ? (
              <button class="link" onClick={reset}>
                All dates
              </button>
            ) : (
              <select
                aria-label="Filter photos by year or month"
                value={filter()}
                onChange={(e) => {
                  setNotice("");
                  setLimit(36);
                  setFilter(e.target.value);
                }}
              >
                <option value="">All dates</option>
                <optgroup label="Years">
                  {years().map((year) => (
                    <option value={year}>{year}</option>
                  ))}
                </optgroup>
                <optgroup label="Months">
                  {months().map((m) => (
                    <option value={m}>
                      {labelMonth.format(dayDate(m + "-01"))}
                    </option>
                  ))}
                </optgroup>
              </select>
            )}
            {!trash() && (dates().length > 0 || props.rows.length > 0) && (
              <button class="link" onClick={() => props.present()}>
                <PlayIcon weight="fill" />
                Present
              </button>
            )}
          </div>
          {!trash() && dates().length > 0 && (
            <div class="photo-filters row">
              <button
                aria-pressed={favorites() ? "true" : "false"}
                onClick={() => {
                  setFavorites(!favorites());
                  setLimit(36);
                  setNotice("");
                }}
              >
                <StarIcon weight={favorites() ? "fill" : "regular"} /> Favorites
              </button>
              <button
                aria-pressed={unmatched() ? "true" : "false"}
                onClick={() => {
                  setUnmatched(!unmatched());
                  setLimit(36);
                  setNotice("");
                }}
              >
                Without weigh-ins
              </button>
              <small aria-live="polite">
                {filtered().length}{" "}
                {filtered().length === 1 ? "photo" : "photos"}
              </small>
            </div>
          )}
          {!trash() && filtered().length > 0 && (
            <div class="album-mode row">
              <button
                aria-label="Date groups"
                aria-pressed={!grid() ? "true" : "false"}
                onClick={() => setGrid(false)}
              >
                <CalendarBlankIcon />
              </button>
              <button
                aria-label="Compact grid"
                aria-pressed={grid() ? "true" : "false"}
                onClick={() => setGrid(true)}
              >
                <SquaresFourIcon />
              </button>
              {filtered().length > 1 && (
                <button class="link" onClick={compare}>
                  <SwapIcon />
                  Then &amp; Now
                </button>
              )}
              <button class="link" onClick={selectPhotos}>
                Select
              </button>
            </div>
          )}
          {!trash() && props.images.some((p) => !p.deleted && !p.original) && (
            <button class="link" onClick={() => restore(true)}>
              <ArrowCounterClockwiseIcon size={20} />
              Restore originals
            </button>
          )}
          {!trash() && history().dates.length > 0 && (
            <button class="link" onClick={() => setFinding(true)}>
              <MagnifyingGlassIcon size={20} /> Find matching photos
            </button>
          )}
        </>
      )}
      {notice() && (
        <p role="status" class="notice">
          {notice()}
        </p>
      )}
      {error() && (
        <div role="alert" class="row spread notice">
          {error()}
          <button class="link" onClick={sync}>
            Refresh
          </button>
        </div>
      )}
      {visible().size === 0 && (
        <div class="album-empty">
          <ImagesIcon size={44} />
          <h2>
            {trash()
              ? "No deleted photos"
              : filter().length === 10 && !favorites() && !unmatched()
                ? "No photos for " + formatDay(dayDate(filter()))
                : filter() || favorites() || unmatched()
                  ? "No photos here yet"
                  : props.title + "’s photos"}
          </h2>
          {!trash() && (favorites() || unmatched() || filter()) && (
            <button class="link" onClick={reset}>
              Clear filters
            </button>
          )}
          <p>
            {trash()
              ? "Restored photos return to their original dates."
              : filter().length === 10
                ? "Add photos to use this date. You can adjust each date before uploading."
                : "Add photos from any date, with or without a weigh-in. Only the three members can see them."}
          </p>
        </div>
      )}
      {grid() && !trash() ? (
        <div class="photo-grid all-grid">
          <For each={[...visible().values()].flat()}>{tile}</For>
        </div>
      ) : (
        <For each={[...visible().keys()]}>
          {(day) => {
            const group = () => visible().get(day) ?? [];
            const n = () => history().counts.get(day) ?? 0;
            const label = labelDate.format(dayDate(day));
            return (
              <div
                class={
                  group().length === 1
                    ? "photo-day single-photo-day"
                    : "photo-day"
                }
              >
                <div class="row spread">
                  <div>
                    <h2>{label}</h2>
                    {!trash() && <small>{weighInLabel(n())}</small>}
                  </div>
                  {!selection() && !trash() && (
                    <button
                      class="link"
                      aria-label={"Add photos for " + label}
                      onClick={() => choose(day)}
                    >
                      <PlusIcon size={22} />
                    </button>
                  )}
                </div>
                <div class="photo-grid">
                  <For each={group()}>{tile}</For>
                </div>
              </div>
            );
          }}
        </For>
      )}
      {filtered().length > limit() && (
        <button
          ref={bindRef(more)}
          class="link more"
          onClick={() => setLimit((v) => v + 36)}
        >
          Show more photos
        </button>
      )}
      {!selection() && !trash() && deleted() > 0 && (
        <button
          class="more"
          onClick={() => {
            reset();
            setTrash(true);
            window.scrollTo(0, 0);
          }}
        >
          <TrashIcon />
          Deleted photos ({deleted()})
        </button>
      )}
      <input
        type="file"
        hidden
        multiple
        ref={bindRef(library)}
        accept="image/*"
        aria-label="Choose photos"
        onChange={(e) => select(e.currentTarget)}
      />
      <input
        type="file"
        hidden
        ref={bindRef(camera)}
        capture="environment"
        accept="image/*"
        aria-label="Capture photo"
        onChange={(e) => select(e.currentTarget)}
      />
      <footer>
        {!!uploaded() && (
          <div class="toast" role="status">
            {uploaded()} {uploaded() === 1 ? "photo" : "photos"} added to{" "}
            {props.title}’s gallery
          </div>
        )}
        <div class="row">
          {selection() ? (
            <div class="batch-actions">
              <button disabled={selected().length !== 2} onClick={compare}>
                Then &amp; Now
              </button>
              <button
                disabled={!selected().length}
                onClick={() =>
                  setOperation({
                    mode: "move",
                    images: selected(),
                  })
                }
              >
                Change date
              </button>
              <button
                class="danger"
                disabled={!selected().length}
                onClick={() =>
                  setOperation({
                    mode: "delete",
                    images: selected(),
                  })
                }
              >
                Delete
              </button>
            </div>
          ) : trash() ? (
            <button
              class="primary"
              onClick={() => {
                reset();
                setTrash(false);
              }}
            >
              Return to photos
            </button>
          ) : (
            <>
              <button
                class="primary"
                onClick={() => choose(filter().length === 10 ? filter() : "")}
              >
                <ImagesIcon />
                Add photos
              </button>
              <button
                class="album-camera"
                aria-label="Take photo"
                onClick={() =>
                  choose(
                    filter().length === 10 ? filter() : dayOf(new Date()),
                    true,
                  )
                }
              >
                <CameraIcon size={25} />
              </button>
            </>
          )}
        </div>
      </footer>
      {restoring() && (
        <RestoreOriginals
          profile={props.profile}
          images={props.images}
          authFailed={props.authFailed}
          close={() => restore(false)}
          sync={sync}
        />
      )}
      {viewer() && filtered().length > 0 && (
        <Viewer
          images={filtered()}
          rows={props.rows}
          birthday={props.birthday}
          initial={viewer()!}
          profile={props.profile}
          close={() => setViewer(undefined)}
          edit={(image) => {
            setViewer(undefined);
            setDetail(image);
          }}
        />
      )}
      {comparison() && (
        <ComparePhotos
          images={comparison()!}
          rows={props.rows}
          birthday={props.birthday}
          profile={props.profile}
          close={() => setComparison(undefined)}
        />
      )}
      {operation() && (
        <PhotoBatch
          {...operation()!}
          profile={props.profile}
          history={history()}
          authFailed={props.authFailed}
          close={() => setOperation(undefined)}
          sync={sync}
          done={(failed) => {
            const mode = operation()?.mode;
            setOperation(undefined);
            setSelection(failed.length ? new Set(failed) : undefined);
            setNotice(
              failed.length
                ? failed.length +
                    " unconfirmed. Review the remaining selection before retrying."
                : mode === "move"
                  ? "Photo dates updated"
                  : "Photos moved to Deleted photos",
            );
          }}
        />
      )}
      {finding() && (
        <FindPhotos
          title={props.title}
          dates={history().dates}
          close={() => setFinding(false)}
          review={(items) => {
            setFinding(false);
            setBatch(items);
          }}
        />
      )}
      {batch() && (
        <ImportPhotos
          history={history()}
          title={props.title}
          profile={props.profile}
          authFailed={props.authFailed}
          batch={batch()!}
          done={(n) => {
            setUploaded(n);
            setBatch(undefined);
          }}
          sync={sync}
          close={() => setBatch(undefined)}
        />
      )}
      {detail() && (
        <EditPhoto
          history={history()}
          profile={props.profile}
          authFailed={props.authFailed}
          image={detail()!}
          sync={sync}
          close={() => setDetail(undefined)}
        />
      )}
    </div>
  );
}
