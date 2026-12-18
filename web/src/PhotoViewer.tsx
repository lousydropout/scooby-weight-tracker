import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  CaretLeftIcon,
  CaretRightIcon,
  PencilSimpleIcon,
  XIcon,
  MinusIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { formatDay, formatTime, dateOf, type Reading } from "./data";
import { dayDate, chronological, type PhotoMeta } from "./gallery";
import { ageAt } from "./pets";
import { parseDay } from "./dates";
import { photoPoint, samples, chartWeight, type Sample } from "./playback";
import { signed } from "./insightData";
import { originalFile } from "./api";
import { usePictures } from "./usePictures";

type AlbumProps = {
  profile: string;
  images: PhotoMeta[];
  rows: Reading[];
  birthday?: string;
  close: () => void;
};
export function ordered(images: PhotoMeta[]) {
  return images
    .filter((image) => !image.deleted)
    .sort((a, b) => a.day.localeCompare(b.day) || chronological(a, b));
}
function Overlay({
  name,
  children,
  close,
  step,
}: {
  name: string;
  children: ReactNode;
  close: () => void;
  step?: (delta: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="lightbox"
      aria-label={name}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          step?.(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      {children}
    </dialog>
  );
}

type Point = { x: number; y: number };
const origin = { x: 0, y: 0, scale: 1 };
function metrics(points: Map<number, Point>) {
  const [a, b] = points.values();
  return b
    ? {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        distance: Math.hypot(a.x - b.x, a.y - b.y),
      }
    : { ...a, distance: 0 };
}

function ZoomPicture({
  profile,
  image,
  step,
  next,
  previous,
}: {
  next?: PhotoMeta;
  previous?: PhotoMeta;
  profile: string;
  image: PhotoMeta;
  step?: (d: number) => void;
}) {
  const { src, preview, retry } = usePictures(profile, image, next, previous);
  const frame = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(origin);
  const pointers = useRef(new Map<number, Point>());
  const anchor = useRef({
    start: { x: 0, y: 0, distance: 0 },
    view: origin,
    swipe: false,
  });
  function zoom(amount: number, x = 0, y = 0) {
    const scale = Math.max(1, Math.min(5, amount));
    const rect = frame.current!.getBoundingClientRect();
    // Use the fitted image dimensions so letterboxing doesn't let a pan hide the photo.
    const img = frame.current!.querySelector("img");
    const fit =
      img?.naturalWidth && img.naturalHeight
        ? Math.min(
            rect.width / img.naturalWidth,
            rect.height / img.naturalHeight,
          )
        : 0;
    const limit = (n: number, size: number, rendered: number) => {
      const edge = Math.max(0, ((rendered || size) * scale - size) / 2);
      return Math.max(-edge, Math.min(edge, n));
    };
    setView({
      scale,
      x: limit(x, rect.width, (img?.naturalWidth ?? 0) * fit),
      y: limit(y, rect.height, (img?.naturalHeight ?? 0) * fit),
    });
  }
  function coords(e: PointerEvent) {
    const rect = frame.current!.getBoundingClientRect();
    return {
      x: e.clientX - rect.left - rect.width / 2,
      y: e.clientY - rect.top - rect.height / 2,
    };
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || pointers.current.size >= 2 || !src) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, coords(e));
    anchor.current = {
      start: metrics(pointers.current),
      view,
      swipe: pointers.current.size === 1 && view.scale === 1,
    };
  }
  function move(e: PointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, coords(e));
    const current = metrics(pointers.current);
    const { start, view: v } = anchor.current;
    if (!start.distance && v.scale === 1) return;
    const scale = start.distance
      ? Math.max(1, Math.min(5, (v.scale * current.distance) / start.distance))
      : v.scale;
    zoom(
      scale,
      current.x + ((v.x - start.x) * scale) / v.scale,
      current.y + ((v.y - start.y) * scale) / v.scale,
    );
  }
  function finish(e: PointerEvent) {
    if (!pointers.current.delete(e.pointerId)) return;
    if (pointers.current.size) {
      anchor.current = { start: metrics(pointers.current), view, swipe: false };
      return;
    }
    if (e.type !== "pointerup" || !anchor.current.swipe) return;
    const end = coords(e),
      { start } = anchor.current;
    const dx = end.x - start.x,
      dy = end.y - start.y;
    if (Math.abs(dx) >= 36 && Math.abs(dx) > 1.5 * Math.abs(dy))
      step?.(dx < 0 ? 1 : -1);
  }
  return (
    <div className="zoom-block">
      <div
        className="zoom-frame"
        ref={frame}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onDoubleClick={() => zoom(view.scale === 1 ? 2 : 1)}
      >
        {src || preview ? (
          <img
            draggable={false}
            alt={image.caption || "Photo from " + formatDay(dayDate(image.day))}
            src={src || preview}
            style={{
              transform:
                "translate(" +
                view.x +
                "px," +
                view.y +
                "px) scale(" +
                view.scale +
                ")",
            }}
          />
        ) : src === null ? (
          <button onClick={retry}>Retry photo</button>
        ) : (
          <span>Loading…</span>
        )}
      </div>
      {src && (
        <div className="zoom-buttons">
          <button
            aria-label="Zoom out"
            disabled={view.scale <= 1}
            onClick={() => zoom(view.scale - 1)}
          >
            <MinusIcon />
          </button>
          <button aria-label="Reset zoom" onClick={() => zoom(1)}>
            {Math.round(view.scale * 100)}%
          </button>
          <button
            aria-label="Zoom in"
            disabled={view.scale >= 5}
            onClick={() => zoom(view.scale + 1)}
          >
            <PlusIcon />
          </button>
        </div>
      )}
    </div>
  );
}

function Facts({
  image,
  points,
  birthday,
}: {
  image: PhotoMeta;
  points: Sample[];
  birthday?: string;
}) {
  const point = photoPoint(points, image);
  const age = ageAt(birthday, image.day);
  const notes = points.filter(
    (p) => p.day === parseDay(image.day) && p.row.note,
  );
  return (
    <div className="photo-facts">
      <strong>
        {point
          ? (point.row ? "" : "≈") +
            chartWeight(point.y) +
            " lb" +
            (point.row ? "" : " · Estimated")
          : "No weigh-in"}
      </strong>
      {age && <span>Age · {age}</span>}
      {image.caption && <p>{image.caption}</p>}
      {notes.map((p) => (
        <p key={p.row.id}>
          <b>
            {formatTime(dateOf(p.row))} · {chartWeight(p.y)} lb
          </b>{" "}
          {p.row.note}
        </p>
      ))}
    </div>
  );
}

function Original({ profile, image }: { profile: string; image: PhotoMeta }) {
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const abort = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => abort.current?.abort(), []);
  const info = image.original;
  if (!info) return <small>Display copy only</small>;
  async function download() {
    const task = new AbortController();
    abort.current = task;
    wait(true);
    report("");
    try {
      const file = await originalFile(profile, image, task.signal);
      if (task.signal.aborted) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = image.original!.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch {
      if (!task.signal.aborted) report("Download failed. Try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="original">
      <small>
        Original saved · {info.filename} ·{" "}
        {Math.ceil(info.size / 1024).toLocaleString()} KB
      </small>
      <button disabled={busy} onClick={download}>
        {busy ? "Verifying…" : "Download original"}
      </button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}

export function Viewer({
  images,
  profile,
  rows,
  birthday,
  close,
  initial,
  edit,
}: AlbumProps & { initial: PhotoMeta; edit: (image: PhotoMeta) => void }) {
  const list = useMemo(() => ordered(images), [images]);
  const [id, setId] = useState(initial.id);
  const index = Math.max(
    0,
    list.findIndex((p) => p.id === id),
  );
  const image = list[index];
  const points = useMemo(() => samples(rows), [rows]);
  function step(d: number) {
    setId(list[(index + d + list.length) % list.length].id);
  }
  if (!image) return null;
  return (
    <Overlay name="Photo viewer" close={close} step={step}>
      <div className="viewer-layout">
        <div className="viewer-bar">
          <button aria-label="Close photo" onClick={close}>
            <XIcon />
          </button>
          <b aria-live="polite">{formatDay(dayDate(image.day))}</b>
          <button onClick={() => edit(image)}>
            <PencilSimpleIcon />
            Edit
          </button>
        </div>
        <ZoomPicture
          key={image.id}
          next={list[(index + 1) % list.length]}
          previous={list[(index - 1 + list.length) % list.length]}
          image={image}
          profile={profile}
          step={step}
        />
        <div className="viewer-info" aria-live="polite">
          <Facts image={image} points={points} birthday={birthday} />
          <Original key={image.id} profile={profile} image={image} />
        </div>
        <div className="viewer-nav">
          <button
            aria-label="Previous photo"
            disabled={list.length < 2}
            onClick={() => step(-1)}
          >
            <CaretLeftIcon />
          </button>
          <span>
            {index + 1} / {list.length}
          </span>
          <button
            aria-label="Next photo"
            disabled={list.length < 2}
            onClick={() => step(1)}
          >
            <CaretRightIcon />
          </button>
        </div>
      </div>
    </Overlay>
  );
}

export function ComparePhotos({
  images,
  profile,
  rows,
  birthday,
  close,
}: AlbumProps) {
  const list = ordered(images);
  const points = samples(rows);
  const [a, b] = [list[0], list.at(-1)!];
  const first = photoPoint(points, a),
    last = photoPoint(points, b);
  const elapsed = parseDay(b.day) - parseDay(a.day);
  return (
    <Overlay name="Then & Now" close={close}>
      <div className="compare-layout">
        <div className="viewer-bar">
          <h2>Then &amp; Now</h2>
          <button aria-label="Close comparison" onClick={close}>
            <XIcon />
          </button>
        </div>
        <div className="compare-delta">
          {elapsed
            ? elapsed.toLocaleString("en-US") +
              (elapsed === 1 ? " day apart" : " days apart")
            : "Same day"}
          {first && last && (
            <b>
              {" "}
              · {signed(last.y - first.y)} lb
              {(!first.row || !last.row) && " (estimated)"}
            </b>
          )}
        </div>
        {[a, b].map((image, i) => (
          <div
            key={image.id}
            className="compare-side"
            role="group"
            aria-label={i ? "Now" : "Then"}
          >
            <b>{formatDay(dayDate(image.day))}</b>
            <ZoomPicture image={image} profile={profile} />
            <Facts image={image} points={points} birthday={birthday} />
          </div>
        ))}
      </div>
    </Overlay>
  );
}
