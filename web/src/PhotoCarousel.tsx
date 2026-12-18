import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  CaretLeftIcon,
  CaretRightIcon,
  PauseIcon,
  PlayIcon,
} from "@phosphor-icons/react";
import { dayInput, type WindowDays } from "./dates";
import { formatDay, type Reading } from "./data";
import { dayDate, type PhotoMeta } from "./gallery";
import { pictureDays, type Picture } from "./playback";
import { usePictures } from "./usePictures";

export type ProfilePhotos = { profile: string; images: PhotoMeta[] };

type PhotoFocus = { day: string; id?: string };
type Navigation = {
  selected?: PhotoFocus;
  onBrowse?: (photo?: Picture) => void;
  onDisplay?: (photo?: Picture) => void;
};

export function PhotoCarousel({
  photos: { profile, images },
  rows,
  range,
  selected,
  onBrowse,
  onDisplay,
}: Navigation & {
  photos: ProfilePhotos;
  rows: Reading[];
  range?: WindowDays;
}) {
  const [wide, setWide] = useState(false);
  const leaveLandscape = useEffectEvent(() => {
    if (selected?.id) onBrowse?.();
  });
  useEffect(() => {
    const media = matchMedia("(orientation: landscape) and (min-width: 550px)");
    function update() {
      setWide(media.matches);
      if (!media.matches) leaveLandscape();
    }
    setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const start = range && dayInput(range.start),
    end = range && dayInput(range.end);
  const list = useMemo(() => {
    if (!wide) return [];
    const groups = pictureDays(rows, images);
    return [...groups.keys()]
      .filter((d) => (!start || d >= start) && (!end || d <= end))
      .sort()
      .flatMap((day) => groups.get(day)!);
  }, [wide, rows, images, start, end]);
  if (!list.length) return null;
  return (
    <Slides
      key={[profile, start, end].join("/")}
      profile={profile}
      list={list}
      selected={selected}
      onBrowse={onBrowse}
      onDisplay={onDisplay}
    />
  );
}

function Slides({
  profile,
  list,
  selected,
  onBrowse,
  onDisplay,
}: Navigation & { profile: string; list: Picture[] }) {
  // Follow the graph from left to right, but open on the newest day's
  // first photo so a favorite still gets priority.
  const [position, setPosition] = useState(() =>
    list.findIndex((p) => p.day === list[list.length - 1].day),
  );
  const [rotate, setPlaying] = useState(
    () => !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const el = useRef<HTMLElement>(null);
  const target = selected
    ? list.findIndex(
        (p) => p.day === selected.day && (!selected.id || p.id === selected.id),
      )
    : -1;
  const index = target < 0 ? position % list.length : target;
  const playing = rotate && target < 0;
  const current = list[index];
  useEffect(() => {
    onDisplay?.(current);
    return () => onDisplay?.();
  }, [current, onDisplay]);
  const date = formatDay(dayDate(current.day));
  const { src, retry } = usePictures(profile, current);
  useEffect(() => {
    if (!playing || list.length < 2 || !src) return;
    const timer = setInterval(() => {
      const node = el.current;
      if (!node || document.hidden) return;
      const rect = node.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) return;
      if (
        Array.from(document.querySelectorAll("dialog[open]")).some(
          (dialog) => !dialog.contains(node),
        )
      )
        return;
      setPosition((n) => (n + 1) % list.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [playing, list.length, src]);
  function step(delta: number) {
    setPlaying(false);
    const next = (index + list.length + delta) % list.length;
    setPosition(next);
    onBrowse?.(list[next]);
  }
  return (
    <aside ref={el} className="photo-carousel" aria-label="Weight photos">
      <div className="carousel-frame">
        {src ? (
          <img src={src} alt={current.caption || "Photo from " + date} />
        ) : src === null ? (
          <button onClick={retry} className="link">
            Retry photo
          </button>
        ) : (
          <small>Loading…</small>
        )}
        <span>Photo · {date}</span>
      </div>
      {list.length > 1 && (
        <div className="row">
          <button aria-label="Previous photo" onClick={() => step(-1)}>
            <CaretLeftIcon />
          </button>
          <button
            aria-label={
              playing ? "Pause photo rotation" : "Start photo rotation"
            }
            onClick={() => {
              if (playing) onBrowse?.(current);
              if (!playing && selected) {
                setPosition(index);
                onBrowse?.();
              }
              setPlaying(!playing);
            }}
          >
            {playing ? <PauseIcon weight="fill" /> : <PlayIcon weight="fill" />}
          </button>
          <button aria-label="Next photo" onClick={() => step(1)}>
            <CaretRightIcon />
          </button>
        </div>
      )}
    </aside>
  );
}
