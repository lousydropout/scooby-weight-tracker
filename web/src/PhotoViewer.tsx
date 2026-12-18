import { onSettled, createSignal, createMemo, Show, untrack } from "solid-js";
import { cell, bindRef } from "./reactive";
import type { JSX } from "@solidjs/web";
import {
  CaretLeftIcon,
  CaretRightIcon,
  PencilSimpleIcon,
  XIcon,
  MinusIcon,
  PlusIcon,
} from "./icons";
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
function Overlay(props: {
  name: string;
  children: JSX.Element;
  close: () => void;
  step?: (delta: number) => void;
}) {
  const ref = cell<HTMLDialogElement>(null);
  onSettled(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  });
  return (
    <dialog
      ref={bindRef(ref)}
      class="lightbox"
      aria-label={props.name}
      onCancel={(e) => {
        e.preventDefault();
        props.close();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          props.step?.(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      {props.children}
    </dialog>
  );
}
type Point = {
  x: number;
  y: number;
};
const origin = {
  x: 0,
  y: 0,
  scale: 1,
};
function metrics(points: Map<number, Point>) {
  const [a, b] = points.values();
  return b
    ? {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        distance: Math.hypot(a.x - b.x, a.y - b.y),
      }
    : {
        ...a,
        distance: 0,
      };
}
function ZoomPicture(props: {
  next?: PhotoMeta;
  previous?: PhotoMeta;
  profile: string;
  image: PhotoMeta;
  step?: (d: number) => void;
}) {
  const photoView = usePictures({
    get profile() {
      return props.profile;
    },
    get current() {
      return props.image;
    },
    get next() {
      return props.next;
    },
    get previous() {
      return props.previous;
    },
  });
  const frame = cell<HTMLDivElement>(null);
  const [view, setView] = createSignal(origin);
  const pointers = cell(new Map<number, Point>());
  const anchor = cell({
    start: {
      x: 0,
      y: 0,
      distance: 0,
    },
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
  function down(
    e: PointerEvent & {
      currentTarget: HTMLDivElement;
    },
  ) {
    if (e.button !== 0 || pointers.current.size >= 2 || !photoView.src) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, coords(e));
    anchor.current = {
      start: metrics(pointers.current),
      view: view(),
      swipe: pointers.current.size === 1 && view().scale === 1,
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
      anchor.current = {
        start: metrics(pointers.current),
        view: view(),
        swipe: false,
      };
      return;
    }
    if (e.type !== "pointerup" || !anchor.current.swipe) return;
    const end = coords(e),
      { start } = anchor.current;
    const dx = end.x - start.x,
      dy = end.y - start.y;
    if (Math.abs(dx) >= 36 && Math.abs(dx) > 1.5 * Math.abs(dy))
      props.step?.(dx < 0 ? 1 : -1);
  }
  return (
    <div class="zoom-block">
      <div
        class="zoom-frame"
        ref={bindRef(frame)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onDblClick={() => zoom(view().scale === 1 ? 2 : 1)}
      >
        {photoView.src || photoView.preview ? (
          <img
            draggable="false"
            alt={
              props.image.caption ||
              "Photo from " + formatDay(dayDate(props.image.day))
            }
            src={photoView.src || photoView.preview}
            style={{
              transform:
                "translate(" +
                view().x +
                "px," +
                view().y +
                "px) scale(" +
                view().scale +
                ")",
            }}
          />
        ) : photoView.src === null ? (
          <button onClick={photoView.retry}>Retry photo</button>
        ) : (
          <span>Loading…</span>
        )}
      </div>
      {photoView.src && (
        <div class="zoom-buttons">
          <button
            aria-label="Zoom out"
            disabled={view().scale <= 1}
            onClick={() => zoom(view().scale - 1)}
          >
            <MinusIcon />
          </button>
          <button aria-label="Reset zoom" onClick={() => zoom(1)}>
            {Math.round(view().scale * 100)}%
          </button>
          <button
            aria-label="Zoom in"
            disabled={view().scale >= 5}
            onClick={() => zoom(view().scale + 1)}
          >
            <PlusIcon />
          </button>
        </div>
      )}
    </div>
  );
}
function Facts(props: {
  image: PhotoMeta;
  points: Sample[];
  birthday?: string;
}) {
  const point = createMemo(() => photoPoint(props.points, props.image));
  const age = createMemo(() => ageAt(props.birthday, props.image.day));
  const notes = createMemo(() =>
    props.points.filter(
      (p) => p.day === parseDay(props.image.day) && p.row.note,
    ),
  );
  return (
    <div class="photo-facts">
      <strong>
        {point()
          ? (point()!.row ? "" : "≈") +
            chartWeight(point()!.y) +
            " lb" +
            (point()!.row ? "" : " · Estimated")
          : "No weigh-in"}
      </strong>
      {age() && <span>Age · {age()}</span>}
      {props.image.caption && <p>{props.image.caption}</p>}
      {notes().map((p) => (
        <p>
          <b>
            {formatTime(dateOf(p.row))} · {chartWeight(p.y)} lb
          </b>{" "}
          {p.row.note}
        </p>
      ))}
    </div>
  );
}
function Original(props: { profile: string; image: PhotoMeta }) {
  const [busy, wait] = createSignal(false);
  const [error, report] = createSignal("");
  const abort = cell<AbortController | null>(null);
  onSettled(() => () => abort.current?.abort());
  const info = createMemo(() => props.image.original);
  async function download() {
    const task = new AbortController();
    abort.current = task;
    wait(true);
    report("");
    try {
      const file = await originalFile(props.profile, props.image, task.signal);
      if (task.signal.aborted) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = props.image.original!.filename;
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
    <>
      {!info() ? (
        <small>Display copy only</small>
      ) : (
        <div class="original">
          <small>
            Original saved · {info()!.filename} ·{" "}
            {Math.ceil(info()!.size / 1024).toLocaleString()} KB
          </small>
          <button disabled={busy()} onClick={download}>
            {busy() ? "Verifying…" : "Download original"}
          </button>
          {error() && <small role="alert">{error()}</small>}
        </div>
      )}
    </>
  );
}
export function Viewer(
  props: AlbumProps & {
    initial: PhotoMeta;
    edit: (image: PhotoMeta) => void;
  },
) {
  const list = createMemo(() => ordered(props.images));
  const [id, setId] = createSignal(untrack(() => props.initial.id));
  const index = createMemo(() =>
    Math.max(
      0,
      list().findIndex((p) => p.id === id()),
    ),
  );
  const image = createMemo(() => list()[index()]);
  const points = createMemo(() => samples(props.rows));
  function step(d: number) {
    setId(list()[(index() + d + list().length) % list().length].id);
  }
  return (
    <>
      {!image() ? null : (
        <Overlay name="Photo viewer" close={props.close} step={step}>
          <div class="viewer-layout">
            <div class="viewer-bar">
              <button aria-label="Close photo" onClick={props.close}>
                <XIcon />
              </button>
              <b aria-live="polite">{formatDay(dayDate(image().day))}</b>
              <button onClick={() => props.edit(image())}>
                <PencilSimpleIcon />
                Edit
              </button>
            </div>
            <Show keyed when={"key:" + image().id}>
              {(_key) => (
                <ZoomPicture
                  next={list()[(index() + 1) % list().length]}
                  previous={
                    list()[(index() - 1 + list().length) % list().length]
                  }
                  image={image()}
                  profile={props.profile}
                  step={step}
                />
              )}
            </Show>
            <div class="viewer-info" aria-live="polite">
              <Facts
                image={image()}
                points={points()}
                birthday={props.birthday}
              />
              <Show keyed when={"key:" + image().id}>
                {(_key) => <Original profile={props.profile} image={image()} />}
              </Show>
            </div>
            <div class="viewer-nav">
              <button
                aria-label="Previous photo"
                disabled={list().length < 2}
                onClick={() => step(-1)}
              >
                <CaretLeftIcon />
              </button>
              <span>
                {index() + 1} / {list().length}
              </span>
              <button
                aria-label="Next photo"
                disabled={list().length < 2}
                onClick={() => step(1)}
              >
                <CaretRightIcon />
              </button>
            </div>
          </div>
        </Overlay>
      )}
    </>
  );
}
export function ComparePhotos(props: AlbumProps) {
  const list = createMemo(() => ordered(props.images));
  const points = createMemo(() => samples(props.rows));
  const a = createMemo(() => list()[0]),
    b = createMemo(() => list().at(-1)!);
  const first = createMemo(() => photoPoint(points(), a())),
    last = createMemo(() => photoPoint(points(), b()));
  const elapsed = createMemo(() => parseDay(b().day) - parseDay(a().day));
  return (
    <Overlay name="Then & Now" close={props.close}>
      <div class="compare-layout">
        <div class="viewer-bar">
          <h2>Then &amp; Now</h2>
          <button aria-label="Close comparison" onClick={props.close}>
            <XIcon />
          </button>
        </div>
        <div class="compare-delta">
          {elapsed()
            ? elapsed().toLocaleString("en-US") +
              (elapsed() === 1 ? " day apart" : " days apart")
            : "Same day"}
          {first() && last() && (
            <b>
              {" "}
              · {signed(last()!.y - first()!.y)} lb
              {(!first()!.row || !last()!.row) && " (estimated)"}
            </b>
          )}
        </div>
        {[a(), b()].map((image, i) => (
          <div
            class="compare-side"
            role="group"
            aria-label={i ? "Now" : "Then"}
          >
            <b>{formatDay(dayDate(image.day))}</b>
            <ZoomPicture image={image} profile={props.profile} />
            <Facts image={image} points={points()} birthday={props.birthday} />
          </div>
        ))}
      </div>
    </Overlay>
  );
}
