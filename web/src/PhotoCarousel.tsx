import {
  createSignal,
  onSettled,
  createMemo,
  createEffect,
  Show,
  untrack,
} from "solid-js";
import { cell, watch, bindRef } from "./reactive";
import { CaretLeftIcon, CaretRightIcon, PauseIcon, PlayIcon } from "./icons";
import { dayInput, type WindowDays } from "./dates";
import { formatDay, type Reading } from "./data";
import { dayDate, type PhotoMeta } from "./gallery";
import { pictureDays, type Picture } from "./playback";
import { usePictures } from "./usePictures";
export type ProfilePhotos = {
  profile: string;
  images: PhotoMeta[];
};
type PhotoFocus = {
  day: string;
  id?: string;
};
type Navigation = {
  selected?: PhotoFocus;
  onBrowse?: (photo?: Picture) => void;
  onDisplay?: (photo?: Picture) => void;
  addPhoto?: () => void;
};
export function PhotoCarousel(
  props: Navigation & {
    photos: ProfilePhotos;
    rows: Reading[];
    range?: WindowDays;
  },
) {
  const [wide, setWide] = createSignal(false);
  const leaveLandscape = () => {
    if (props.selected?.id) props.onBrowse?.();
  };
  onSettled(() => {
    const media = matchMedia("(orientation: landscape) and (min-width: 550px)");
    function update() {
      setWide(media.matches);
      if (!media.matches) leaveLandscape();
    }
    setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  });
  const start = createMemo(() => props.range && dayInput(props.range.start)),
    end = createMemo(() => props.range && dayInput(props.range.end));
  const list = createMemo(() => {
    if (!wide()) return null;
    const groups = pictureDays(props.rows, props.photos.images);
    if (!groups.size) return null;
    const from = start(),
      through = end();
    return [...groups.keys()]
      .filter((d) => (!from || d >= from) && (!through || d <= through))
      .sort()
      .flatMap((day) => groups.get(day)!);
  });
  const next = createMemo(
    () => list()?.findIndex((p) => p.day > (props.selected?.day ?? "")) ?? -1,
  );
  return (
    <>
      <Show when={list()}>
        {(photos) => (
          <>
            {props.selected &&
            !photos().some((p) => p.day === props.selected?.day) ? (
              <aside class="photo-carousel" aria-label="Weight photos">
                <div class="no-photo">
                  <span>
                    No photo on {formatDay(dayDate(props.selected.day))}
                  </span>
                  {props.addPhoto && (
                    <button class="link" onClick={props.addPhoto}>
                      Add photo
                    </button>
                  )}
                </div>
                {!!photos().length && (
                  <div class="row">
                    <button
                      aria-label="Previous photo"
                      onClick={() =>
                        props.onBrowse?.(
                          photos()[
                            next() <= 0 ? photos().length - 1 : next() - 1
                          ],
                        )
                      }
                    >
                      <CaretLeftIcon />
                    </button>
                    <button
                      aria-label="Next photo"
                      onClick={() =>
                        props.onBrowse?.(photos()[next() < 0 ? 0 : next()])
                      }
                    >
                      <CaretRightIcon />
                    </button>
                  </div>
                )}
              </aside>
            ) : !photos().length ? (
              <aside class="photo-carousel" aria-label="Weight photos">
                <div class="no-photo">No photos in this range</div>
              </aside>
            ) : (
              <Show
                keyed
                when={"key:" + [props.photos.profile, start(), end()].join("/")}
              >
                {(_key) => (
                  <Slides
                    profile={props.photos.profile}
                    list={photos()}
                    selected={props.selected}
                    onBrowse={props.onBrowse}
                    onDisplay={props.onDisplay}
                  />
                )}
              </Show>
            )}
          </>
        )}
      </Show>
    </>
  );
}
function Slides(
  props: Navigation & {
    profile: string;
    list: Picture[];
  },
) {
  // Follow the graph from left to right, but open on the newest day's
  // first photo so a favorite still gets priority.
  const [position, setPosition] = createSignal(
    untrack(() => {
      const list = props.list;
      return list.findIndex((p) => p.day === list[list.length - 1].day);
    }),
  );
  const [rotate, setPlaying] = createSignal(
    !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const el = cell<HTMLElement>(null);
  const swipe = cell<{
    id: number;
    x: number;
    y: number;
  } | null>(null);
  const target = createMemo(() => {
    const selected = props.selected;
    return selected
      ? props.list.findIndex(
          (p) =>
            p.day === selected.day && (!selected.id || p.id === selected.id),
        )
      : -1;
  });
  const index = createMemo(() =>
    target() < 0 ? position() % props.list.length : target(),
  );
  const playing = createMemo(() => rotate() && target() < 0);
  const current = createMemo(() => props.list[index()]);
  createEffect(
    watch(() => [current(), props.onDisplay]),
    ([photo, display]) => {
      display?.(photo);
      return () => display?.();
    },
  );
  const date = createMemo(() => formatDay(dayDate(current().day)));
  const frame = cell<HTMLDivElement>(null);
  const photoView = usePictures({
    get profile() {
      return props.profile;
    },
    get current() {
      return current();
    },
    get next() {
      return props.list[(index() + 1) % props.list.length];
    },
    get previous() {
      return props.list[(index() - 1 + props.list.length) % props.list.length];
    },
    get frame() {
      return frame;
    },
  });
  createEffect(
    watch(() => [playing(), props.list.length, photoView.src]),
    ([running, length, src]) => {
      if (!running || length < 2 || !src) return;
      const timer = setInterval(() => {
        const node = el.current;
        if (!node || document.hidden || swipe.current) return;
        const rect = node.getBoundingClientRect();
        if (rect.bottom <= 0 || rect.top >= window.innerHeight) return;
        if (
          Array.from(document.querySelectorAll("dialog[open]")).some(
            (dialog) => !dialog.contains(node),
          )
        )
          return;
        setPosition((n) => (n + 1) % length);
      }, 8000);
      return () => clearInterval(timer);
    },
  );
  function step(delta: number) {
    setPlaying(false);
    const next = (index() + props.list.length + delta) % props.list.length;
    setPosition(next);
    props.onBrowse?.(props.list[next]);
  }
  function startSwipe(
    e: PointerEvent & {
      currentTarget: HTMLDivElement;
    },
  ) {
    if (!e.isPrimary || swipe.current) {
      swipe.current = null;
      return;
    }
    if (
      props.list.length < 2 ||
      e.button !== 0 ||
      (e.target as Element).closest("button")
    )
      return;
    e.currentTarget.setPointerCapture(e.pointerId);
    swipe.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
    };
  }
  function finishSwipe(
    e: PointerEvent & {
      currentTarget: HTMLDivElement;
    },
  ) {
    const start = swipe.current;
    if (!start || e.pointerId !== start.id) return;
    swipe.current = null;
    if (e.type !== "pointerup") return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    // Require a deliberate horizontal gesture. Let the browser scroll vertically.
    if (Math.abs(dx) >= 36 && Math.abs(dx) > 1.5 * Math.abs(dy))
      step(dx < 0 ? 1 : -1);
  }
  return (
    <aside ref={bindRef(el)} class="photo-carousel" aria-label="Weight photos">
      <div
        ref={bindRef(frame)}
        class="carousel-frame"
        onPointerDown={startSwipe}
        onPointerUp={finishSwipe}
        onPointerCancel={finishSwipe}
        onLostPointerCapture={finishSwipe}
      >
        {photoView.src || photoView.preview ? (
          <img
            src={photoView.src || photoView.preview}
            draggable="false"
            alt={current().caption || "Photo from " + date()}
          />
        ) : photoView.src === null ? (
          <button onClick={photoView.retry} class="link">
            Retry photo
          </button>
        ) : (
          <small>Loading…</small>
        )}
        <span>Photo · {date()}</span>
      </div>
      {props.list.length > 1 && (
        <div class="row">
          <button aria-label="Previous photo" onClick={() => step(-1)}>
            <CaretLeftIcon />
          </button>
          <button
            aria-label={
              playing() ? "Pause photo rotation" : "Start photo rotation"
            }
            onClick={() => {
              if (playing()) props.onBrowse?.(current());
              if (!playing() && props.selected) {
                setPosition(index());
                props.onBrowse?.();
              }
              setPlaying(!playing());
            }}
          >
            {playing() ? (
              <PauseIcon weight="fill" />
            ) : (
              <PlayIcon weight="fill" />
            )}
          </button>
          <button aria-label="Next photo" onClick={() => step(1)}>
            <CaretRightIcon />
          </button>
        </div>
      )}
    </aside>
  );
}
