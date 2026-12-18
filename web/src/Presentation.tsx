import {
  createMemo,
  createSignal,
  onSettled,
  lazy,
  Loading,
  ComponentProps,
} from "solid-js";
import { cell, bindRef } from "./reactive";
import { useTransport, useFrame } from "./flows/playback";
import { dayDate, type PhotoMeta } from "./gallery";
import type { Mode } from "./playback";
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
} from "./icons";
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
import { usePictures } from "./usePictures";
import "./graph.css";
import "./presentation.css";
import { Sheet } from "./Sheet";
import { ageAt } from "./pets";
import { changeLabel } from "./story";
const Movie = lazy(() => import("./Movie"));
export default function Presentation(props: {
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
  const isPet = createMemo(() => props.isPet ?? false);
  const dialog = cell<HTMLDialogElement>(null);
  const [start, setStart] = createSignal(defaultStart());
  const [end, setEnd] = createSignal("");
  const [settings, configure] = createSignal(false);
  const [captions, setCaptions] = createSignal(true);
  const [movie, openMovie] = createSignal<ComponentProps<typeof Movie>>();
  const transport = useTransport();
  function pause() {
    transport.send({
      type: "PAUSE",
    });
  }
  function select(position: string) {
    transport.send({
      type: "SEEK",
      position,
    });
  }
  const [speed, setSpeed] = createSignal(1);
  const all = createMemo(() => samples(props.rows));
  const [mode, setMode] = createSignal<Mode>("shuffle");
  const [seed, setSeed] = createSignal(Math.floor(Math.random() * 4294967296));
  const show = createMemo(() =>
    timeline(all(), start(), props.images, mode(), seed(), end()),
  );

  function preview(review: boolean) {
    pause();
    openMovie({
      title: props.title,
      profile: props.profile,
      isPet: isPet(),
      birthday: props.birthday,
      all: all(),
      images: props.images,
      show: show(),
      speed: speed(),
      review,
      events: props.events,
      close: () => openMovie(undefined),
    });
  }
  const index = createMemo(() =>
    Math.max(
      0,
      // A new reading can take over the frame previously keyed by this photo.
      show().frames.findIndex(
        (p, i) =>
          p.id === transport.position ||
          (p.newPhoto && "p" + show().pictures[i]?.id === transport.position),
      ),
    ),
  );
  const step = createMemo(() => show().frames[index()]),
    current = createMemo(() =>
      step()?.row
        ? show().readings[step().through]
        : step()
          ? pointOnDay(show().readings, step().day)
          : undefined,
    ),
    row = createMemo(() => current()?.row);
  const atEnd = createMemo(() => index() === show().frames.length - 1);
  const picture = createMemo(() => show().pictures[index()]),
    anyPhotos = createMemo(() => !!show().pictures.at(-1));
  const frameRef = cell<HTMLElement>(null);
  const previousPhoto = createMemo(() => {
    for (let i = index() - 1; i >= 0; i--)
      if (show().pictures[i]?.id !== picture()?.id) return show().pictures[i];
  });
  const photoView = usePictures({
    get profile() {
      return props.profile;
    },
    get current() {
      return picture();
    },
    get next() {
      return show().nextPhotos[index()];
    },
    get previous() {
      return previousPhoto();
    },
    get frame() {
      return frameRef;
    },
  });
  const loading = createMemo(() => !!picture() && photoView.src === undefined);
  const active = createMemo(() => transport.playing && !atEnd() && !!step());
  const delay = createMemo(() =>
    step()
      ? frameDelay(
          step().row,
          show().readings.length,
          speed(),
          step().newPhoto,
          captions() ? picture()?.caption : undefined,
        )
      : 0,
  );
  const nextId = createMemo(() => show().frames[index() + 1]?.id);
  onSettled(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  });
  useFrame(transport, () => [nextId(), delay(), loading()]);
  function seek(i: number) {
    select(show().frames[i].id);
  }
  function toggle() {
    if (atEnd()) {
      setSeed(Math.floor(Math.random() * 4294967296));
      transport.send({
        type: "REPLAY",
      });
    } else
      transport.send({
        type: active() ? "PAUSE" : "PLAY",
      });
  }
  function change(value: string, through = "") {
    setEnd(through);
    select("");
    setStart(value);
  }
  const firstPhoto = createMemo(
    () =>
      [
        ...props.images.filter((i) => !i.deleted).map((i) => i.day),
        ...all()
          .filter((p) => p.row.hasPhoto)
          .map((p) => dayInput(p.day)),
      ].sort()[0],
  );
  const age = createMemo(
    () => step() && ageAt(props.birthday, dayInput(step().day)),
  );
  const delta = createMemo(() => changeLabel(current(), show().readings[0]));
  const first = createMemo(
    () =>
      [
        ...(all().length ? [dayInput(all()[0].day)] : []),
        ...props.images.filter((i) => !i.deleted).map((i) => i.day),
      ].sort()[0],
  );
  return (
    <dialog
      class="graph-view presentation"
      aria-label={props.title + " presentation"}
      ref={bindRef(dialog)}
      onCancel={(e) => {
        e.preventDefault();
        props.close();
      }}
      onKeyDown={(e) => {
        if (
          settings() ||
          movie() ||
          !step() ||
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement
        )
          return;
        if (e.key === "ArrowRight" && !atEnd()) {
          e.preventDefault();
          seek(index() + 1);
        }
        if (e.key === "ArrowLeft" && index()) {
          e.preventDefault();
          seek(index() - 1);
        }
      }}
    >
      {props.notice && (
        <div class="presentation-notice" role="status">
          {props.notice}
        </div>
      )}
      <div class="show-layout">
        <div class="row show-title">
          <h2>{props.title}</h2>
          <select
            class="show-mode"
            aria-label="Photo order"
            value={mode()}
            onChange={(e) => {
              change(start(), end());
              setMode(e.target.value as Mode);
            }}
          >
            <option value="shuffle">Shuffle</option>
            <option value="chronological">Chronological</option>
          </select>
          <button
            class="link review-link"
            onClick={() => preview(true)}
            aria-label="Year in Review"
          >
            Year in Review
          </button>
          <button
            aria-label="Export video"
            title="Export video"
            disabled={!step()}
            onClick={() => preview(false)}
          >
            <FilmSlateIcon />
          </button>
          <button
            aria-label="Presentation options"
            title="Presentation options"
            onClick={() => {
              pause();
              configure(true);
            }}
          >
            <SlidersHorizontalIcon />
          </button>
          <button
            aria-label="Close presentation"
            class="close"
            onClick={props.close}
          >
            <XIcon />
          </button>
        </div>
        <div class="show-dates">
          <label>
            <span>Start date</span>
            <input
              aria-label="Start date"
              type="date"
              min="1900-01-01"
              onFocus={() => pause()}
              max={end() || dayInput(dayNumber(new Date()))}
              value={start()}
              onInput={(e) => change(e.target.value, end())}
            />
          </label>
          {end() ? (
            <button class="link end-date" onClick={() => configure(true)}>
              Through {formatDay(dayDate(end()))}
            </button>
          ) : (
            <button class="link" onClick={() => change(defaultStart())}>
              1 year
            </button>
          )}
          <button class="link" onClick={() => change(first())}>
            All time
          </button>
        </div>
        {!step() ? (
          <div class="show-empty">
            <h2>
              {start()
                ? "No photos or weigh-ins in this range"
                : "Choose a start date"}
            </h2>
            <button class="link" onClick={() => change(first())}>
              Show all dates
            </button>
          </div>
        ) : (
          <>
            <div
              class={
                "show-content" +
                (!current() ? " photos-only" : picture() ? " has-images" : "")
              }
            >
              {current() && (
                <div class="show-info">
                  <div class="row spread">
                    <div>
                      <div class="show-weight">
                        {!row() && "≈"}
                        {chartWeight(current()!.y)} <span>lb</span>
                      </div>
                      <div class="show-date">
                        {row()
                          ? formatDay(dateOf(row()!)) +
                            " · " +
                            formatTime(dateOf(row()!))
                          : "Estimated · " +
                            formatDay(dayDate(dayInput(step().day)))}
                      </div>
                    </div>
                    {row() && (
                      <button
                        class="edit-point"
                        aria-haspopup="dialog"
                        onClick={() => {
                          pause();
                          props.edit(row()!);
                        }}
                      >
                        <PencilSimpleIcon />
                        Edit
                      </button>
                    )}
                    {!row() && (
                      <button
                        class="edit-point"
                        aria-haspopup="dialog"
                        onClick={() => {
                          pause();
                          props.add(dayInput(step().day));
                        }}
                      >
                        Add weigh-in
                      </button>
                    )}
                  </div>
                  {(age() || delta()) && (
                    <div class="show-facts">
                      {[age() && "Age " + age(), delta()]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  )}
                  {step().row && row()?.note && (
                    <div class="show-note">{row()!.note}</div>
                  )}
                </div>
              )}
              {anyPhotos() && !picture() && (
                <small class="first-photo">
                  First photo on{" "}
                  {formatDay(dayDate(show().nextPhotos[index()]!.day))}
                </small>
              )}
              {picture() && (
                <figure
                  ref={bindRef(frameRef)}
                  class={active() ? "show-picture moving" : "show-picture"}
                >
                  {photoView.src || photoView.preview ? (
                    <img
                      alt={
                        props.title +
                        " on " +
                        formatDay(dayDate(picture()!.day))
                      }
                      src={photoView.src || photoView.preview}
                    />
                  ) : loading() ? (
                    <small>Loading photo…</small>
                  ) : (
                    <button
                      class="link"
                      onClick={() => {
                        pause();
                        photoView.retry();
                      }}
                    >
                      Retry photo
                    </button>
                  )}
                  <figcaption>
                    <CameraIcon />
                    {formatDay(dayDate(picture()!.day))}
                    {picture()!.day !== dayInput(step()!.day) && " · earlier"}
                    {!current() && age() && " · Age " + age()}
                    {captions() &&
                      picture()!.caption &&
                      " · " + picture()!.caption}
                  </figcaption>
                </figure>
              )}
              {current() && (
                <div
                  class={
                    "graph-area show-graph" + (active() ? " animating" : "")
                  }
                  aria-label={
                    "Weight trend through " +
                    formatDay(dayDate(dayInput(step().day)))
                  }
                >
                  <Trace
                    data={show().readings}
                    active={current()}
                    through={step().through}
                    w={{
                      start: show().frames[0].day,
                      end: show().frames[show().frames.length - 1].day,
                    }}
                    animate={!!step().row && active() && delay() >= 250}
                  />
                </div>
              )}
            </div>
            {show().frames.length === 1 ? (
              <small class="single-reading">
                Only one moment in this range.
              </small>
            ) : (
              <div class="transport">
                <div class="row">
                  <input
                    type="range"
                    min={0}
                    max={show().frames.length - 1}
                    step={1}
                    value={index()}
                    aria-label="Presentation position"
                    aria-valuetext={
                      formatDay(dayDate(dayInput(step().day))) +
                      (current()
                        ? (row() ? ", " : ", estimated ") +
                          chartWeight(current()!.y) +
                          " lb"
                        : "")
                    }
                    onInput={(e) => seek(Number(e.target.value))}
                  />
                  <span class="show-count">
                    {index() + 1} / {show().frames.length}
                  </span>
                </div>
                <div class="transport-buttons">
                  <button
                    aria-label="Previous slide"
                    disabled={!index()}
                    onClick={() => seek(index() - 1)}
                  >
                    <CaretLeftIcon weight="bold" />
                  </button>
                  <button class="primary" onClick={toggle}>
                    {active() ? (
                      <>
                        <PauseIcon weight="fill" />
                        Pause
                      </>
                    ) : atEnd() ? (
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
                    disabled={atEnd()}
                    onClick={() => seek(index() + 1)}
                  >
                    <CaretRightIcon weight="bold" />
                  </button>
                  <select
                    aria-label="Playback speed"
                    value={speed()}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                  >
                    {[0.5, 1, 2, 4].map((n) => (
                      <option value={n}>{n}×</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      {settings() && (
        <Sheet
          title="Presentation options"
          close={() => configure(false)}
          busy={false}
        >
          <div class="options">
            {props.chartRange && (
              <button
                onClick={() => {
                  change(
                    dayInput(props.chartRange!.start),
                    dayInput(props.chartRange!.end),
                  );
                  configure(false);
                }}
              >
                Use chart dates{" "}
                <span>
                  {formatDay(dayDate(dayInput(props.chartRange.start)))} –{" "}
                  {formatDay(dayDate(dayInput(props.chartRange.end)))}
                </span>
              </button>
            )}
            {firstPhoto() && (
              <button
                onClick={() => {
                  change(firstPhoto());
                  configure(false);
                }}
              >
                Start at first photo{" "}
                <span>{formatDay(dayDate(firstPhoto()))}</span>
              </button>
            )}
            <button
              aria-pressed={captions() ? "true" : "false"}
              onClick={() => setCaptions(!captions())}
            >
              Show captions <span>{captions() ? "On" : "Off"}</span>
            </button>
          </div>
          <label class="show-end">
            Through date (optional)
            <input
              type="date"
              min={start() || "1900-01-01"}
              max={dayInput(dayNumber(new Date()))}
              value={end()}
              onInput={(e) => change(start(), e.target.value)}
            />
          </label>
          <div class="actions">
            <button onClick={() => change(defaultStart())}>Past year</button>
            <button class="primary" onClick={() => configure(false)}>
              Done
            </button>
          </div>
        </Sheet>
      )}
      {movie() && (
        <Loading fallback={<div role="status">Opening preview…</div>}>
          <Movie {...movie()!} />
        </Loading>
      )}
    </dialog>
  );
}
