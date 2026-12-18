import { useEffect, useRef, useState } from "react";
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
} from "@phosphor-icons/react";
import * as api from "./api";
import { prepare } from "./prepare";
import {
  dayOf,
  byDay,
  dayDate,
  jpegUrl,
  captureLabel,
  type Prepared,
  type PhotoMeta,
} from "./gallery";
import { type Reading, dateOf, formatDay, month } from "./data";
import { Sheet } from "./Sheet";
import FindPhotos from "./FindPhotos";
import PhotoDate, { weighInLabel, type WeighIns } from "./PhotoDate";
import ImportPhotos, { type Selection } from "./ImportPhotos";
import { Viewer, ComparePhotos, ordered } from "./PhotoViewer";
import PhotoBatch from "./PhotoBatch";
import "./gallery.css";

type Context = {
  profile: string;
  authFailed: (e: unknown) => boolean;
  sync: () => Promise<void>;
  close: () => void;
};
function Picture({
  profile,
  image,
  small = false,
}: {
  profile: string;
  image: PhotoMeta;
  small?: boolean;
}) {
  const el = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stale = false;
    setFailed(false);
    setSrc("");
    async function fetchPhoto() {
      try {
        const data = await api.galleryPhoto(profile, image.id, small);
        if (!stale) setSrc(jpegUrl(data));
      } catch {
        if (!stale) setFailed(true);
      }
    }
    if (!small || !window.IntersectionObserver) {
      fetchPhoto();
      return () => {
        stale = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((x) => x.isIntersecting)) {
          observer.disconnect();
          fetchPhoto();
        }
      },
      { rootMargin: "180px" },
    );
    observer.observe(el.current!);
    return () => {
      stale = true;
      observer.disconnect();
    };
  }, [profile, image.id, image.version, small, attempt]);
  return (
    <span ref={el} className={small ? "photo-tile" : "photo-detail"}>
      {src ? (
        <img
          alt={image.caption || "Photo from " + formatDay(dayDate(image.day))}
          src={src}
        />
      ) : failed ? (
        small ? (
          <ImagesIcon size={27} />
        ) : (
          <button className="link" onClick={() => setAttempt((x) => x + 1)}>
            Retry photo
          </button>
        )
      ) : (
        <small>Loading…</small>
      )}
      {small && image.favorite && (
        <StarIcon weight="fill" className="photo-star" aria-label="Favorite" />
      )}
    </span>
  );
}

function EditPhoto({
  history,
  profile,
  image,
  close,
  authFailed,
  sync,
}: Context & { image: PhotoMeta; history: WeighIns }) {
  const [day, setDay] = useState(image.day);
  const [caption, setCaption] = useState(image.caption);
  const [replacement, replace] = useState<Prepared>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const changed =
    !!replacement || day !== image.day || caption !== image.caption;
  async function pick(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      replace(await prepare(file));
    } catch {
      setError("Can’t open this photo. Try a JPEG or PNG.");
    } finally {
      setBusy(false);
    }
  }
  async function save(action: string, extra: object = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.changePhoto(profile, {
        id: image.id,
        version: image.version,
        requestId: crypto.randomUUID(),
        action,
        ...extra,
      });
      await sync();
      close();
    } catch (e) {
      if (!authFailed(e)) {
        setError((e as Error).message);
        if (e instanceof api.ApiError && e.status === 409) await sync();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet
      title={
        confirm
          ? "Delete photo?"
          : image.deleted
            ? "Deleted photo"
            : "Photo details"
      }
      busy={busy}
      dirty={changed}
      close={close}
    >
      {replacement ? (
        <span className="photo-detail">
          <img src={jpegUrl(replacement.jpeg)} alt="New photo" />
        </span>
      ) : (
        <Picture profile={profile} image={image} />
      )}
      {confirm ? (
        <>
          <p>
            You can restore it from Deleted photos. Weigh-ins stay in history.
          </p>
          <div className="row spread">
            <button disabled={busy} onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              disabled={busy}
              className="danger"
              onClick={() => save("deletePhoto")}
            >
              Delete photo
            </button>
          </div>
        </>
      ) : image.deleted ? (
        <>
          <p>
            {formatDay(dayDate(day))} {caption}
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={() => save("restorePhoto")}
          >
            <ArrowCounterClockwiseIcon /> Restore photo
          </button>
        </>
      ) : (
        <>
          <div className="row spread photo-tools">
            <button
              className="link"
              disabled={busy || changed}
              aria-pressed={image.favorite}
              onClick={() =>
                save("favoritePhoto", { favorite: !image.favorite })
              }
            >
              <StarIcon weight={image.favorite ? "fill" : "regular"} />
              {image.favorite ? "Unfavorite" : "Favorite"}
            </button>
            <button
              disabled={busy}
              onClick={() =>
                replacement ? replace(undefined) : input.current?.click()
              }
            >
              {replacement ? "Undo replace" : "Replace"}
            </button>
            <input
              type="file"
              hidden
              ref={input}
              accept="image/*"
              aria-label="Replacement photo"
              onChange={(e) => {
                pick(e.currentTarget.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
            <button
              disabled={busy || changed}
              className="danger"
              aria-label="Delete photo"
              onClick={() => setConfirm(true)}
            >
              <TrashIcon size={21} />
            </button>
          </div>
          <small>{captureLabel(replacement?.captured ?? image.captured)}</small>
          <form
            className="photo-form"
            onSubmit={(e) => {
              e.preventDefault();
              save("editPhoto", { day, caption, ...replacement });
            }}
          >
            <PhotoDate
              history={history}
              day={day}
              onChange={setDay}
              disabled={busy}
              captured={replacement?.captured ?? image.captured}
            />
            <label>
              Caption
              <textarea
                rows={2}
                maxLength={500}
                value={caption}
                disabled={busy}
                placeholder="Add a memory"
                onChange={(e) => setCaption(e.target.value)}
              />
            </label>
            {changed && (
              <div className="import-bar">
                <button className="primary" disabled={busy}>
                  {replacement ? "Save replacement" : "Save changes"}
                </button>
              </div>
            )}
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Sheet>
  );
}

export default function Gallery({
  profile,
  title,
  images,
  rows,
  initialDay,
  birthday,
  updated,
  present,
  authFailed,
}: {
  profile: string;
  title: string;
  images: PhotoMeta[];
  rows: Reading[];
  initialDay: string;
  birthday?: string;
  updated: (images: PhotoMeta[]) => void;
  present: () => void;
  authFailed: Context["authFailed"];
}) {
  const [grid, setGrid] = useState(false);
  const [viewer, setViewer] = useState<PhotoMeta>();
  const [comparison, setComparison] = useState<PhotoMeta[]>();
  const [selection, setSelection] = useState<Set<string>>();
  const [operation, setOperation] = useState<{
    mode: "move" | "delete";
    images: PhotoMeta[];
  }>();
  const [notice, setNotice] = useState("");
  const [trash, setTrash] = useState(false);
  const [filter, setFilter] = useState(initialDay);
  const [limit, setLimit] = useState(36);
  const [uploaded, setUploaded] = useState(0);
  useEffect(() => {
    if (!uploaded) return;
    const timer = setTimeout(() => setUploaded(0), 4500);
    return () => clearTimeout(timer);
  }, [uploaded]);
  const [finding, setFinding] = useState(false);
  const [batch, setBatch] = useState<Selection>();
  const [detail, setDetail] = useState<PhotoMeta>();
  const [error, setError] = useState("");
  const library = useRef<HTMLInputElement>(null),
    camera = useRef<HTMLInputElement>(null);
  const chosen = useRef("");
  const albums = byDay(images, trash);
  const dates = [...albums.keys()].sort().reverse();
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))];
  const counts = new Map<string, number>();
  for (const row of rows) {
    const date = dayOf(dateOf(row));
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  const history = { counts, dates: [...counts.keys()].sort() };
  const filtered = dates
    .filter((d) => d.startsWith(filter))
    .flatMap((day) => albums.get(day)!);
  const selected = filtered.filter((i) => selection?.has(i.id));
  function compare() {
    const sorted = ordered(filtered);
    setComparison(
      selection ? selected : [sorted[0], sorted[sorted.length - 1]],
    );
  }
  function selectPhotos() {
    setNotice("");
    setSelection(selection ? undefined : new Set());
  }
  function tile(image: PhotoMeta, i: number) {
    const label = formatDay(dayDate(image.day));
    const checked = selection?.has(image.id);
    return (
      <button
        className="album-tile"
        key={image.id}
        aria-pressed={checked}
        aria-label={
          (selection ? "Select " : "Open ") +
          label +
          " photo " +
          (i + 1) +
          (image.favorite ? ", favorite" : "") +
          (image.caption ? ", " + image.caption : "")
        }
        onClick={() => {
          if (selection) {
            const next = new Set(selection);
            if (checked) next.delete(image.id);
            else next.add(image.id);
            setSelection(next);
          } else if (trash) setDetail(image);
          else setViewer(image);
        }}
      >
        <Picture image={image} profile={profile} small />
        {grid && !trash && (
          <span className="tile-date">
            {dayDate(image.day).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "2-digit",
            })}
          </span>
        )}
        {selection && (
          <CheckCircleIcon
            className="tile-check"
            size={26}
            weight={checked ? "fill" : "regular"}
          />
        )}
      </button>
    );
  }
  const visible = byDay(filtered.slice(0, limit), trash);
  const deleted = images.filter((i) => i.deleted).length;
  function reset() {
    setSelection(undefined);
    setNotice("");
    setFilter("");
    setLimit(36);
  }
  async function sync() {
    try {
      updated(await api.gallery(profile));
      setError("");
      reset();
    } catch (e) {
      if (!authFailed(e)) setError("Refresh to see your latest photos.");
    }
  }
  function select(el: HTMLInputElement) {
    const files = Array.from(el.files ?? []);
    el.value = "";
    if (files.length)
      setBatch(files.map((file) => ({ file, day: chosen.current })));
  }
  function choose(day = "", take = false) {
    chosen.current = day;
    (take ? camera : library).current?.click();
  }
  return (
    <div className="album">
      {selection ? (
        <div className="row spread album-tools">
          <b role="status">{selected.length} selected</b>
          <button className="link" onClick={selectPhotos}>
            Cancel
          </button>
        </div>
      ) : (
        <>
          <div className="row spread album-tools">
            {trash ? (
              <h2>Deleted photos</h2>
            ) : filter.length === 10 ? (
              <button className="link" onClick={reset}>
                All dates
              </button>
            ) : (
              <select
                aria-label="Filter photos by month"
                value={filter}
                onChange={(e) => {
                  setNotice("");
                  setLimit(36);
                  setFilter(e.target.value);
                }}
              >
                <option value="">All months</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {month(dayDate(m + "-01"))}
                  </option>
                ))}
              </select>
            )}
            {!trash && (dates.length > 0 || rows.length > 0) && (
              <button className="link" onClick={present}>
                <PlayIcon weight="fill" />
                Present
              </button>
            )}
          </div>
          {!trash && filtered.length > 0 && (
            <div className="album-mode row">
              <button
                aria-label="Date groups"
                aria-pressed={!grid}
                onClick={() => setGrid(false)}
              >
                <CalendarBlankIcon />
              </button>
              <button
                aria-label="Compact grid"
                aria-pressed={grid}
                onClick={() => setGrid(true)}
              >
                <SquaresFourIcon />
              </button>
              {filtered.length > 1 && (
                <button className="link" onClick={compare}>
                  <SwapIcon />
                  Then &amp; Now
                </button>
              )}
              <button className="link" onClick={selectPhotos}>
                Select
              </button>
            </div>
          )}
          {!trash && history.dates.length > 0 && (
            <button className="link" onClick={() => setFinding(true)}>
              <MagnifyingGlassIcon size={20} /> Find matching photos
            </button>
          )}
        </>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {error && (
        <div role="alert" className="row spread notice">
          {error}
          <button className="link" onClick={sync}>
            Refresh
          </button>
        </div>
      )}
      {visible.size === 0 && (
        <div className="album-empty">
          <ImagesIcon size={44} />
          <h2>
            {trash
              ? "No deleted photos"
              : filter
                ? "No photos here yet"
                : title + "’s photos"}
          </h2>
          <p>
            {trash
              ? "Restored photos return to their original dates."
              : "Add photos from any date, with or without a weigh-in. Only the three members can see them."}
          </p>
        </div>
      )}
      {grid && !trash ? (
        <div className="photo-grid all-grid">
          {[...visible.values()].flatMap((group) => group.map(tile))}
        </div>
      ) : (
        [...visible].map(([day, group]) => {
          const n = counts.get(day) ?? 0;
          const label = formatDay(dayDate(day));
          return (
            <div
              key={day}
              className={
                group.length === 1 ? "photo-day single-photo-day" : "photo-day"
              }
            >
              <div className="row spread">
                <div>
                  <h2>{label}</h2>
                  {!trash && <small>{weighInLabel(n)}</small>}
                </div>
                {!selection && !trash && (
                  <button
                    className="link"
                    aria-label={"Add photos for " + label}
                    onClick={() => choose(day)}
                  >
                    <PlusIcon size={22} />
                  </button>
                )}
              </div>
              <div className="photo-grid">{group.map(tile)}</div>
            </div>
          );
        })
      )}
      {filtered.length > limit && (
        <button className="link more" onClick={() => setLimit((v) => v + 36)}>
          Show more photos
        </button>
      )}
      {!selection && !trash && deleted > 0 && (
        <button
          className="more"
          onClick={() => {
            reset();
            setTrash(true);
            window.scrollTo(0, 0);
          }}
        >
          <TrashIcon />
          Deleted photos ({deleted})
        </button>
      )}
      <input
        type="file"
        hidden
        multiple
        ref={library}
        accept="image/*"
        aria-label="Choose photos"
        onChange={(e) => select(e.currentTarget)}
      />
      <input
        type="file"
        hidden
        ref={camera}
        capture="environment"
        accept="image/*"
        aria-label="Capture photo"
        onChange={(e) => select(e.currentTarget)}
      />
      <footer>
        {!!uploaded && (
          <div className="toast" role="status">
            {uploaded} {uploaded === 1 ? "photo" : "photos"} added to {title}’s
            gallery
          </div>
        )}
        <div className="row">
          {selection ? (
            <div className="batch-actions">
              <button disabled={selected.length !== 2} onClick={compare}>
                Then &amp; Now
              </button>
              <button
                disabled={!selected.length}
                onClick={() => setOperation({ mode: "move", images: selected })}
              >
                Change date
              </button>
              <button
                className="danger"
                disabled={!selected.length}
                onClick={() =>
                  setOperation({ mode: "delete", images: selected })
                }
              >
                Delete
              </button>
            </div>
          ) : trash ? (
            <button
              className="primary"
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
                className="primary"
                onClick={() => choose(filter.length === 10 ? filter : "")}
              >
                <ImagesIcon />
                Add photos
              </button>
              <button
                className="album-camera"
                aria-label="Take photo"
                onClick={() =>
                  choose(
                    filter.length === 10 ? filter : dayOf(new Date()),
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
      {viewer && filtered.length > 0 && (
        <Viewer
          images={filtered}
          rows={rows}
          birthday={birthday}
          initial={viewer}
          profile={profile}
          close={() => setViewer(undefined)}
          edit={(image) => {
            setViewer(undefined);
            setDetail(image);
          }}
        />
      )}
      {comparison && (
        <ComparePhotos
          images={comparison}
          rows={rows}
          birthday={birthday}
          profile={profile}
          close={() => setComparison(undefined)}
        />
      )}
      {operation && (
        <PhotoBatch
          {...operation}
          profile={profile}
          history={history}
          authFailed={authFailed}
          close={() => setOperation(undefined)}
          done={async (failed) => {
            await sync();
            setOperation(undefined);
            setSelection(failed.length ? new Set(failed) : undefined);
            setNotice(
              failed.length
                ? failed.length +
                    " unconfirmed. Review the remaining selection before retrying."
                : operation.mode === "move"
                  ? "Photo dates updated"
                  : "Photos moved to Deleted photos",
            );
          }}
        />
      )}
      {finding && (
        <FindPhotos
          title={title}
          dates={history.dates}
          close={() => setFinding(false)}
          review={(items) => {
            setFinding(false);
            setBatch(items);
          }}
        />
      )}
      {batch && (
        <ImportPhotos
          history={history}
          title={title}
          profile={profile}
          authFailed={authFailed}
          batch={batch}
          done={(n) => {
            setUploaded(n);
            setBatch(undefined);
          }}
          sync={sync}
          close={() => setBatch(undefined)}
        />
      )}
      {detail && (
        <EditPhoto
          history={history}
          profile={profile}
          authFailed={authFailed}
          image={detail}
          sync={sync}
          close={() => setDetail(undefined)}
        />
      )}
    </div>
  );
}
