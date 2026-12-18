import { dayDate, type PhotoMeta } from "./gallery";
import type { Mode } from "./playback";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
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
import { dateOf, formatDay, formatTime } from "./data";
import { dayInput, dayNumber } from "./dates";
import {
  pointOnDay,
  chartWeight,
  samples,
  defaultStart,
  timeline,
  frameDelay,
} from "./playback";
import { Trace } from "./Trace";
import { pictureKey, usePictures } from "./usePictures";
import "./graph.css";
import "./presentation.css";

export default function Presentation({
  rows,
  images,
  profile,
  title,
  edit,
  notice,
  add,
  close,
}: {
  rows: Reading[];
  images: PhotoMeta[];
  profile: string;
  title: string;
  edit: (row: Reading) => void;
  notice?: string;
  add: (day: string) => void;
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
    // A new reading can take over the frame previously keyed by this photo.
    frames.findIndex(
      (p, i) =>
        p.id === selected || (p.newPhoto && "p" + pictures[i]?.id === selected),
    ),
  );
  const step = frames[index],
    current = step?.row
      ? readings[step.through]
      : step
        ? pointOnDay(readings, step.day)
        : undefined,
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
  useLayoutEffect(() => {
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
      {notice && (
        <div className="presentation-notice" role="status">
          {notice}
        </div>
      )}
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
                (!current ? " photos-only" : anyPhotos ? " has-images" : "")
              }
            >
              {current && (
                <div className="show-info">
                  <div className="row spread">
                    <div>
                      <div className="show-weight">
                        {!row && "≈"}
                        {chartWeight(current.y)} <span>lb</span>
                      </div>
                      <div className="show-date">
                        {row
                          ? formatDay(dateOf(row)) +
                            " · " +
                            formatTime(dateOf(row))
                          : "Estimated · " +
                            formatDay(dayDate(dayInput(step.day)))}
                      </div>
                    </div>
                    {row && (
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
                    {!row && (
                      <button
                        className="edit-point"
                        aria-haspopup="dialog"
                        onClick={() => {
                          play(false);
                          add(dayInput(step.day));
                        }}
                      >
                        Add weigh-in
                      </button>
                    )}
                  </div>
                  {step.row && row?.note && (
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
                          key={pictureKey(profile, picture)}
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
              {current && (
                <div
                  className={
                    "graph-area show-graph" + (active ? " animating" : "")
                  }
                  aria-label={
                    "Weight trend through " +
                    formatDay(dayDate(dayInput(step.day)))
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
                      (current
                        ? (row ? ", " : ", estimated ") +
                          chartWeight(current.y) +
                          " lb"
                        : "")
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
