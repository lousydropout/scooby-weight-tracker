import { dayDate, type PhotoMeta } from "./gallery";
import type { Mode, Picture } from "./playback";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowCounterClockwiseIcon,
  CameraIcon,
  CaretLeftIcon,
  CaretRightIcon,
  PlayIcon,
  PauseIcon,
  PencilSimpleIcon,
  XIcon,
} from "@phosphor-icons/react";
import type { Reading } from "./data";
import { dateOf, formatDay, formatTime, weightText } from "./data";
import { dayInput, dayNumber } from "./dates";
import { samples, defaultStart, timeline, frameDelay } from "./playback";
import { Trace } from "./Trace";
import * as api from "./api";
import "./graph.css";
import "./presentation.css";

function key(profile: string, row?: Picture) {
  return row ? profile + "/" + row.id + "/" + row.version : "";
}

// Buffer only the displayed picture and its successor. Never keep private
// images in local storage or display a late response over another reading.
function usePictures(profile: string, current?: Picture, next?: Picture) {
  const requests = useRef(new Map<string, Promise<string | null>>());
  const [loaded, setLoaded] = useState<{ id: string; src: string | null }>();
  const [attempt, setAttempt] = useState(0);
  const id = key(profile, current),
    upcoming = key(profile, next);
  useEffect(() => {
    let stale = false;
    const cache = requests.current;
    for (const k of cache.keys())
      if (k !== id && k !== upcoming) cache.delete(k);
    function request(k: string, row: Picture) {
      const task =
        cache.get(k) ??
        (row.legacy
          ? api.photo(profile, row.id)
          : api.galleryPhoto(profile, row.id)
        )
          .then((image) => "data:image/jpeg;base64," + image)
          .catch(() => null);
      cache.set(k, task);
      return task;
    }
    if (current)
      request(id, current).then((src) => {
        if (!stale) setLoaded({ id, src });
      });
    else setLoaded(undefined);
    if (next) request(upcoming, next);
    return () => {
      stale = true;
    };
  }, [profile, current, next, id, upcoming, attempt]);
  return {
    src: loaded?.id === id ? loaded.src : undefined,
    retry: () => {
      requests.current.delete(id);
      setLoaded(undefined);
      setAttempt((n) => n + 1);
    },
  };
}

export default function Presentation({
  rows,
  images,
  profile,
  title,
  edit,
  close,
}: {
  rows: Reading[];
  images: PhotoMeta[];
  profile: string;
  title: string;
  edit: (row: Reading) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [start, setStart] = useState(() => defaultStart());
  const [selected, select] = useState("");
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(1);
  const all = useMemo(() => samples(rows), [rows]);

  const [mode, setMode] = useState<Mode>("shuffle");
  const [seed, setSeed] = useState(() =>
    Math.floor(Math.random() * 4294967296),
  );
  const { readings, frames, pictures, nextPhotos } = useMemo(
    () => timeline(all, start, images, mode, seed),
    [all, start, images, mode, seed],
  );
  const index = Math.max(
    0,
    frames.findIndex((p) => p.id === selected),
  );
  const step = frames[index],
    current = readings[step?.through],
    row = current?.row;
  const atEnd = index === frames.length - 1;
  const picture = pictures[index],
    anyPhotos = !!pictures.at(-1);
  const { src, retry } = usePictures(profile, picture, nextPhotos[index]);
  const loading = !!picture && src === undefined;
  const active = playing && !atEnd && !!step;
  const delay = step
    ? frameDelay(
        step.row,
        readings.length,
        speed,
        step.newPhoto,
        picture?.caption,
      )
    : 0;
  const nextId = frames[index + 1]?.id;
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    function visibility() {
      if (document.hidden) play(false);
    }
    document.addEventListener("visibilitychange", visibility);
    return () => {
      modal.close();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (!active) {
      play(false);
      return;
    }
    if (loading) return;
    const timer = window.setTimeout(() => select(nextId), delay);
    return () => window.clearTimeout(timer);
  }, [active, delay, loading, nextId]);
  function seek(i: number) {
    play(false);
    select(frames[i].id);
  }
  function toggle() {
    if (atEnd) {
      select("");
      setSeed(Math.floor(Math.random() * 4294967296));
    }
    play(!active);
  }
  function change(value: string) {
    play(false);
    select("");
    setStart(value);
  }
  const first = [
    ...(all.length ? [dayInput(all[0].day)] : []),
    ...images.filter((i) => !i.deleted).map((i) => i.day),
  ].sort()[0];
  return (
    <dialog
      className="graph-view presentation"
      aria-label={title + " presentation"}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (
          !step ||
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement
        )
          return;
        if (e.key === "ArrowRight" && !atEnd) {
          e.preventDefault();
          seek(index + 1);
        }
        if (e.key === "ArrowLeft" && index) {
          e.preventDefault();
          seek(index - 1);
        }
      }}
    >
      <div className="show-layout">
        <div className="row show-title">
          <h2>{title}</h2>
          <select
            className="show-mode"
            aria-label="Photo order"
            value={mode}
            onChange={(e) => {
              change(start);
              setMode(e.target.value as Mode);
            }}
          >
            <option value="shuffle">Shuffle</option>
            <option value="chronological">Chronological</option>
          </select>
          <button
            aria-label="Close presentation"
            className="close"
            onClick={close}
          >
            <XIcon />
          </button>
        </div>
        <div className="show-dates">
          <label>
            <span>Start date</span>
            <input
              aria-label="Start date"
              type="date"
              min="1900-01-01"
              onFocus={() => play(false)}
              max={dayInput(dayNumber(new Date()))}
              value={start}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <button className="link" onClick={() => change(defaultStart())}>
            1 year
          </button>
          <button className="link" onClick={() => change(first)}>
            All time
          </button>
        </div>
        {!step ? (
          <div className="show-empty">
            <h2>
              {start
                ? "No photos or weigh-ins in this range"
                : "Choose a start date"}
            </h2>
            <button className="link" onClick={() => change(first)}>
              Show all dates
            </button>
          </div>
        ) : (
          <>
            <div
              className={
                "show-content" +
                (!row ? " photos-only" : anyPhotos ? " has-images" : "")
              }
            >
              {row && (
                <div className="show-info">
                  <div className="row spread">
                    <div>
                      <div className="show-weight">
                        {weightText(current.y)} <span>lb</span>
                      </div>
                      <div className="show-date">
                        {current.day !== step.day && "Last weigh-in · "}
                        {formatDay(dateOf(row))} · {formatTime(dateOf(row))}
                      </div>
                    </div>
                    {step.row && (
                      <button
                        className="edit-point"
                        aria-haspopup="dialog"
                        onClick={() => {
                          play(false);
                          edit(row);
                        }}
                      >
                        <PencilSimpleIcon />
                        Edit
                      </button>
                    )}
                  </div>
                  {step.row && row.note && (
                    <div className="show-note" key={row.id}>
                      {row.note}
                    </div>
                  )}
                </div>
              )}
              {anyPhotos && (
                <figure className="show-picture">
                  {picture ? (
                    <>
                      {src ? (
                        <img
                          key={key(profile, picture)}
                          alt={title + " on " + formatDay(dayDate(picture.day))}
                          src={src}
                        />
                      ) : loading ? (
                        <small>Loading photo…</small>
                      ) : (
                        <button
                          className="link"
                          onClick={() => {
                            play(false);
                            retry();
                          }}
                        >
                          Retry photo
                        </button>
                      )}
                      <figcaption>
                        <CameraIcon />
                        {formatDay(dayDate(picture.day))}
                        {picture.day !== dayInput(step.day) && " · earlier"}
                        {picture.caption && " · " + picture.caption}
                      </figcaption>
                    </>
                  ) : (
                    <span className="row">
                      <CameraIcon />
                      First photo on{" "}
                      {formatDay(dayDate(nextPhotos[index]!.day))}
                    </span>
                  )}
                </figure>
              )}
              {row && (
                <div
                  className={
                    "graph-area show-graph" + (active ? " animating" : "")
                  }
                  aria-label={
                    row
                      ? "Weight trend through " + formatDay(dateOf(row))
                      : "Weight trend"
                  }
                >
                  <Trace
                    data={readings}
                    active={current}
                    through={step.through}
                    w={{
                      start: frames[0].day,
                      end: frames[frames.length - 1].day,
                    }}
                    animate={!!step.row && active && delay >= 250}
                  />
                </div>
              )}
            </div>
            {frames.length === 1 ? (
              <small className="single-reading">
                Only one moment in this range.
              </small>
            ) : (
              <div className="transport">
                <div className="row">
                  <input
                    type="range"
                    min={0}
                    max={frames.length - 1}
                    step={1}
                    value={index}
                    aria-label="Presentation position"
                    aria-valuetext={
                      formatDay(dayDate(dayInput(step.day))) +
                      (step.row ? ", " + weightText(current.y) + " lb" : "")
                    }
                    onChange={(e) => seek(Number(e.target.value))}
                  />
                  <span className="show-count">
                    {index + 1} / {frames.length}
                  </span>
                </div>
                <div className="transport-buttons">
                  <button
                    aria-label="Previous slide"
                    disabled={!index}
                    onClick={() => seek(index - 1)}
                  >
                    <CaretLeftIcon weight="bold" />
                  </button>
                  <button className="primary" onClick={toggle}>
                    {active ? (
                      <>
                        <PauseIcon weight="fill" />
                        Pause
                      </>
                    ) : atEnd ? (
                      <>
                        <ArrowCounterClockwiseIcon />
                        Replay
                      </>
                    ) : (
                      <>
                        <PlayIcon weight="fill" />
                        Play
                      </>
                    )}
                  </button>
                  <button
                    aria-label="Next slide"
                    disabled={atEnd}
                    onClick={() => seek(index + 1)}
                  >
                    <CaretRightIcon weight="bold" />
                  </button>
                  <select
                    aria-label="Playback speed"
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                  >
                    {[0.5, 1, 2, 4].map((n) => (
                      <option key={n} value={n}>
                        {n}×
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
