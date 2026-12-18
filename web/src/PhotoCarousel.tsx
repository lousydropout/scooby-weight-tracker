import { useEffect, useMemo, useRef, useState } from "react";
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

export function PhotoCarousel({
  photos: { profile, images },
  rows,
  range,
  selected,
}: {
  photos: ProfilePhotos;
  rows: Reading[];
  range?: WindowDays;
  selected?: string;
}) {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = matchMedia("(orientation: landscape) and (min-width: 550px)");
    function update() {
      setWide(media.matches);
    }
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const start = range && dayInput(range.start),
    end = range && dayInput(range.end);
  const list = useMemo(() => {
    if (!wide) return [];
    const groups = pictureDays(rows, images);
    if (selected && groups.has(selected)) return groups.get(selected)!;
    return [...groups.keys()]
      .filter((d) => (!start || d >= start) && (!end || d <= end))
      .sort()
      .reverse()
      .flatMap((day) => groups.get(day)!);
  }, [wide, rows, images, start, end, selected]);
  if (!list.length) return null;
  return (
    <Slides
      key={[profile, start, end, selected].join("/")}
      profile={profile}
      list={list}
    />
  );
}

function Slides({ profile, list }: { profile: string; list: Picture[] }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(
    () => !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const el = useRef<HTMLElement>(null);
  const current = list[index % list.length];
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
      setIndex((n) => (n + 1) % list.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [playing, list.length, src]);
  function step(delta: number) {
    setPlaying(false);
    setIndex((n) => (n + list.length + delta) % list.length);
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
        <span>{date}</span>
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
            onClick={() => setPlaying(!playing)}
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
