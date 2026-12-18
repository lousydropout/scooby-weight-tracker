import { dayDate, type PhotoMeta } from "./gallery";
import type { Mode } from "./playback";
import {
  lazy,
  Suspense,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowCounterClockwiseIcon,
  CameraIcon,
  FilmSlateIcon,
  SlidersHorizontalIcon,
  CaretLeftIcon,
  CaretRightIcon,
  PlayIcon,
  PauseIcon,
  PencilSimpleIcon,
  XIcon,
} from "@phosphor-icons/react";
import type { Reading } from "./data";
import { dateOf, formatDay, formatTime } from "./data";
import { dayInput, dayNumber, type WindowDays } from "./dates";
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
import { Sheet } from "./Sheet";
import { ageAt } from "./pets";
import { changeLabel } from "./story";
const Movie = lazy(() => import("./Movie"));

export default function Presentation({
  rows,
  images,
  profile,
  title,
  edit,
  notice,
  add,
  close,
  chartRange,
  birthday,
  events,
  isPet = false,
}: {
  events?: import("./memoryData").Moment[];
  chartRange?: WindowDays;
  birthday?: string;
  isPet?: boolean;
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
  const [end, setEnd] = useState("");
  const [settings, configure] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [movie, openMovie] = useState<React.ComponentProps<typeof Movie>>();
  const [selected, select] = useState("");
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(1);
  const all = useMemo(() => samples(rows), [rows]);

  const [mode, setMode] = useState<Mode>("shuffle");
  const [seed, setSeed] = useState(() =>
    Math.floor(Math.random() * 4294967296),
  );
  const show = useMemo(
    () => timeline(all, start, images, mode, seed, end),
    [all, start, images, mode, seed, end],
  );
  const { readings, frames, pictures, nextPhotos } = show;
  function preview(review: boolean) {
    play(false);
    openMovie({
      title,
      profile,
      isPet,
      birthday,
      all,
      images,
      show,
      speed,
      review,
      events,
      close: () => openMovie(undefined),
    });
  }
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
  const frameRef = useRef<HTMLElement>(null);
  const previousPhoto = useMemo(() => {
    for (let i = index - 1; i >= 0; i--)
      if (pictures[i]?.id !== picture?.id) return pictures[i];
  }, [pictures, index, picture]);
  const {
    src,
    preview: placeholder,
    retry,
  } = usePictures(profile, picture, nextPhotos[index], previousPhoto, frameRef);
  const loading = !!picture && src === undefined;
  const active = playing && !atEnd && !!step;
  const delay = step
    ? frameDelay(
        step.row,
        readings.length,
        speed,
        step.newPhoto,
        captions ? picture?.caption : undefined,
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
  function change(value: string, through = "") {
    setEnd(through);
    play(false);
    select("");
    setStart(value);
  }
  const firstPhoto = [
    ...images.filter((i) => !i.deleted).map((i) => i.day),
    ...all.filter((p) => p.row.hasPhoto).map((p) => dayInput(p.day)),
  ].sort()[0];
  const age = step && ageAt(birthday, dayInput(step.day));
  const delta = changeLabel(current, readings[0]);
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
          settings ||
          movie ||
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
              change(start, end);
              setMode(e.target.value as Mode);
            }}
          >
            <option value="shuffle">Shuffle</option>
            <option value="chronological">Chronological</option>
          </select>
          <button
            className="link review-link"
            onClick={() => preview(true)}
            aria-label="Year in Review"
          >
            Year in Review
          </button>
          <button
            aria-label="Export video"
            title="Export video"
            disabled={!step}
            onClick={() => preview(false)}
          >
            <FilmSlateIcon />
          </button>
          <button
            aria-label="Presentation options"
            title="Presentation options"
            onClick={() => {
              play(false);
              configure(true);
            }}
          >
            <SlidersHorizontalIcon />
          </button>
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
              max={end || dayInput(dayNumber(new Date()))}
              value={start}
              onChange={(e) => change(e.target.value, end)}
            />
          </label>
          {end ? (
            <button className="link end-date" onClick={() => configure(true)}>
              Through {formatDay(dayDate(end))}
            </button>
          ) : (
            <button className="link" onClick={() => change(defaultStart())}>
              1 year
            </button>
          )}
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
                (!current ? " photos-only" : picture ? " has-images" : "")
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
                  {(age || delta) && (
                    <div className="show-facts">
                      {[age && "Age " + age, delta].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  {step.row && row?.note && (
                    <div className="show-note" key={row.id}>
                      {row.note}
                    </div>
                  )}
                </div>
              )}
              {anyPhotos && !picture && (
                <small className="first-photo">
                  First photo on {formatDay(dayDate(nextPhotos[index]!.day))}
                </small>
              )}
              {picture && (
                <figure
                  ref={frameRef}
                  className={active ? "show-picture moving" : "show-picture"}
                >
                  {src || placeholder ? (
                    <img
                      key={pictureKey(profile, picture)}
                      alt={title + " on " + formatDay(dayDate(picture.day))}
                      src={src || placeholder}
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
                    {!current && age && " · Age " + age}
                    {captions && picture.caption && " · " + picture.caption}
                  </figcaption>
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
      {settings && (
        <Sheet
          title="Presentation options"
          close={() => configure(false)}
          busy={false}
        >
          <div className="options">
            {chartRange && (
              <button
                onClick={() => {
                  change(dayInput(chartRange.start), dayInput(chartRange.end));
                  configure(false);
                }}
              >
                Use chart dates{" "}
                <span>
                  {formatDay(dayDate(dayInput(chartRange.start)))} –{" "}
                  {formatDay(dayDate(dayInput(chartRange.end)))}
                </span>
              </button>
            )}
            {firstPhoto && (
              <button
                onClick={() => {
                  change(firstPhoto);
                  configure(false);
                }}
              >
                Start at first photo{" "}
                <span>{formatDay(dayDate(firstPhoto))}</span>
              </button>
            )}
            <button
              aria-pressed={captions}
              onClick={() => setCaptions(!captions)}
            >
              Show captions <span>{captions ? "On" : "Off"}</span>
            </button>
          </div>
          <label className="show-end">
            Through date (optional)
            <input
              type="date"
              min={start || "1900-01-01"}
              max={dayInput(dayNumber(new Date()))}
              value={end}
              onChange={(e) => change(start, e.target.value)}
            />
          </label>
          <div className="actions">
            <button onClick={() => change(defaultStart())}>Past year</button>
            <button className="primary" onClick={() => configure(false)}>
              Done
            </button>
          </div>
        </Sheet>
      )}
      {movie && (
        <Suspense fallback={<div role="status">Opening preview…</div>}>
          <Movie {...movie} />
        </Suspense>
      )}
    </dialog>
  );
}
