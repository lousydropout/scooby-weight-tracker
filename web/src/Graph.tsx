import {
  untrack,
  Show,
  createMemo,
  onSettled,
  createSignal,
  createEffect,
} from "solid-js";
import { cell, watch, bindRef } from "./reactive";
import { FlagPennantIcon } from "./icons";
import { Sheet } from "./Sheet";
import { markers, type Moment } from "./memoryData";
import { dayDate } from "./gallery";
import { PhotoCarousel, type ProfilePhotos } from "./PhotoCarousel";
import {
  CaretLeftIcon,
  CaretRightIcon,
  MinusIcon,
  PlusIcon,
  XIcon,
  PencilSimpleIcon,
  PlayIcon,
  ArrowUpRightIcon,
} from "./icons";
import { type Reading, dateOf, formatDay, formatTime } from "./data";
import {
  days,
  dayInput,
  parseDay,
  preset,
  viewport,
  zoom,
  type WindowDays,
} from "./dates";
import "./graph.css";
import {
  type Picture,
  chartWeight,
  photoPoint,
  pointOnDay,
  type ChartPoint,
  samples,
} from "./playback";
import { Trace, horizontal } from "./Trace";
const intervals = [
  [1, "1M"],
  [3, "3M"],
  [6, "6M"],
  [12, "1Y"],
  [0, "All"],
] as const;
export function Graph(props: {
  events?: Moment[];
  rows: Reading[];
  photos: ProfilePhotos;
  months: number;
  add: (day: string) => void;
  initialPhoto?: Picture;
  initialWindow?: WindowDays;
  average?: Pick<ChartPoint, "x" | "y">[];
  initialReading?: string;
  choose: (r: Reading) => void;
  edit: (r: Reading) => void;
  present: (range: WindowDays) => void;
  close: () => void;
  title: string;
}) {
  const events = createMemo(() => props.events ?? []);
  const dialog = cell<HTMLDialogElement>(null);
  onSettled(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  });
  const points = createMemo(() => samples(props.rows));
  const first = createMemo(() => points()[0].day),
    last = createMemo(() => points()[points().length - 1].day);
  const initialDay = createMemo(
    () => props.initialPhoto && parseDay(props.initialPhoto.day),
  );
  const bounds = createMemo(() => ({
    start: Math.min(first(), initialDay() ?? first()),
    end: Math.max(last(), initialDay() ?? last()),
  }));
  const [w, setW] = createSignal(
    untrack(() => {
      if (props.initialWindow) return props.initialWindow;
      const view = preset(bounds(), props.months);
      return {
        ...view,
        start: Math.min(view.start, initialDay() ?? view.start),
      };
    }),
  );
  const [showEvents, displayEvents] = createSignal(false);
  const pins = createMemo(() =>
    markers(events(), points()).filter(
      (p) => p.x >= w().start && p.x < w().end + 1,
    ),
  );
  const [selected, select] = createSignal<string | undefined>(
    untrack(() => props.initialReading),
  );
  const [photo, setPhoto] = createSignal<Picture | undefined>(
    untrack(() => props.initialPhoto),
  );
  const [displayed, setDisplayed] = createSignal<Picture>();
  function browsePhoto(next?: Picture) {
    setPhoto(next);
    select(next ? photoPoint(points(), next, selected())?.row?.id : undefined);
  }
  function inspect(id?: string) {
    setPhoto(undefined);
    select(id);
  }
  // A date correction can move the inspected reading beyond the visible range.
  createEffect(
    watch(() => [points(), selected(), bounds().start, bounds().end]),
    ([series, id, start, end]) => {
      const day = series.find((p) => p.row.id === id)?.day;
      setW((previous) => {
        const bounded = viewport(
          { start, end },
          previous.start,
          days(previous),
        );
        if (day === undefined || (day >= bounded.start && day <= bounded.end))
          return bounded;
        return viewport(
          { start, end },
          day - Math.floor(days(bounded) / 2),
          days(bounded),
        );
      });
    },
  );
  const data = createMemo(() =>
    points().filter((p) => p.day >= w().start && p.day <= w().end),
  );
  // An explicit tap takes priority. During playback follow the displayed
  // photo without changing the user's zoom window.
  const following = createMemo(
    () => photo() ?? (!selected() ? displayed() : undefined),
  );
  const active = createMemo(() => {
    const image = following();
    return image
      ? photoPoint(points(), image, selected())
      : (data().find((p) => p.row.id === selected()) ?? data().at(-1));
  });
  const recorded = createMemo(() => {
    const point = active();
    return point?.row ? point : undefined;
  });
  const stops = createMemo(() => {
    const point = active();
    return point && !point.row
      ? [...data(), point].sort((a, b) => a.x - b.x)
      : data();
  });
  const cursor = createMemo(() => {
    const point = active();
    return point ? stops().indexOf(point) : -1;
  });
  const selectionText = createMemo(() => {
    const point = active();
    if (!point) return "No weigh-in on this date";
    const label = point.row
      ? formatDay(dateOf(point.row)) + " " + formatTime(dateOf(point.row))
      : "Estimate for " + formatDay(dayDate(dayInput(point.day)));
    return label + ", " + chartWeight(point.y) + " lb";
  });
  function inspectKey(e: KeyboardEvent) {
    if (!data().length) return;
    const previous = cursor() < 0 ? data().length - 1 : cursor() - 1;
    const next = cursor() + 1;
    const positions: Record<string, number> = {
      ArrowLeft: previous,
      ArrowDown: previous,
      ArrowRight: next,
      ArrowUp: next,
      Home: stops().indexOf(data()[0]),
      End: stops().indexOf(data()[data().length - 1]),
    };
    if (!Object.hasOwn(positions, e.key)) return;
    e.preventDefault();
    const row = stops()[positions[e.key]]?.row;
    if (row) inspect(row.id);
  }
  const x = (p: ChartPoint) => horizontal(p, w());
  const width = createMemo(() => days(w()));
  function move(next: WindowDays) {
    setW(next);
    inspect();
  }
  function zoomBy(factor: number) {
    const point = active(),
      image = photo();
    const pivot = point ? x(point) / 100 : 0.5;
    const next = zoom(bounds(), w(), factor, pivot);
    if (
      image &&
      (image.day < dayInput(next.start) || image.day > dayInput(next.end))
    )
      setPhoto(undefined);
    setW(next);
  }
  function pan(sign: number) {
    move(
      viewport(
        bounds(),
        w().start + sign * Math.max(1, Math.round(width() / 2)),
        width(),
      ),
    );
  }
  const touches = cell(new Map<number, number>());
  const initial = cell<{
    view: WindowDays;
    center: number;
    spread: number;
    moved: boolean;
  } | null>(null);
  function coord(
    e: PointerEvent & {
      currentTarget: HTMLDivElement;
    },
  ) {
    const rect = e.currentTarget.getBoundingClientRect();
    return (e.clientX - rect.left) / rect.width;
  }
  function metrics() {
    const [a, b = a] = touches.current.values();
    return {
      center: (a + b) / 2,
      spread: Math.abs(b - a),
    };
  }
  function start(
    e: PointerEvent & {
      currentTarget: HTMLDivElement;
    },
  ) {
    if (e.button !== 0 || touches.current.size >= 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    touches.current.set(e.pointerId, coord(e));
    initial.current = {
      view: w(),
      ...metrics(),
      moved: touches.current.size === 2,
    };
  }
  function drag(
    e: PointerEvent & {
      currentTarget: HTMLDivElement;
    },
  ) {
    const anchor = initial.current;
    if (!anchor || !touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, coord(e));
    const { center, spread } = metrics();
    if (!anchor.moved && Math.abs(center - anchor.center) < 0.015) return;
    anchor.moved = true;
    const span = days(anchor.view);
    const count = anchor.spread
      ? Math.max(
          1,
          Math.min(
            days(bounds()),
            Math.round((span * anchor.spread) / Math.max(spread, 0.01)),
          ),
        )
      : span;
    move(
      viewport(
        bounds(),
        anchor.view.start + span * anchor.center - center * count,
        count,
      ),
    );
  }
  function finish(
    e: PointerEvent & {
      currentTarget: HTMLDivElement;
    },
  ) {
    if (!touches.current.delete(e.pointerId)) return;
    if (
      e.type === "pointerup" &&
      initial.current &&
      !initial.current.moved &&
      data().length
    ) {
      const pos = coord(e) * 100;
      inspect(
        data().reduce((best, p) =>
          Math.abs(x(p) - pos) < Math.abs(x(best) - pos) ? p : best,
        ).row.id,
      );
    }
    initial.current = touches.current.size
      ? {
          view: w(),
          ...metrics(),
          moved: true,
        }
      : null;
  }
  return (
    <dialog
      ref={bindRef(dialog)}
      class="graph-view"
      aria-label={props.title + " weight chart"}
      onCancel={(e) => {
        e.preventDefault();
        props.close();
      }}
    >
      <div class="graph-body">
        <div class="row spread">
          <h2>{props.title} · Weight</h2>
          {!!pins().length && (
            <button
              aria-label="Chart milestones"
              class="chart-events"
              onClick={() => displayEvents(true)}
            >
              <FlagPennantIcon weight="fill" />
            </button>
          )}
          <button
            class="present-button"
            onClick={() => props.present(w())}
            aria-haspopup="dialog"
          >
            <PlayIcon weight="fill" />
            Present
          </button>
          <button
            class="close"
            onClick={props.close}
            aria-label="Close full screen"
          >
            <XIcon />
          </button>
        </div>
        <div class="graph-presets">
          {intervals.map(([m, text]) => {
            const range = preset(bounds(), m);
            return (
              <button
                aria-pressed={
                  range.start === w().start &&
                  range.end === w().end &&
                  (m === 0 || range.start > bounds().start)
                    ? "true"
                    : "false"
                }
                onClick={() => move(range)}
              >
                {text}
              </button>
            );
          })}
        </div>
        <Show
          when={recorded()}
          fallback={
            <Show
              when={following()}
              fallback={<p>No readings in this range</p>}
            >
              {(image) => (
                <div class="graph-inspect row">
                  <div class="graph-reading photo-weight" role="status">
                    {active() && <b>≈{chartWeight(active()!.y)} lb</b>}
                    <span>
                      <span class="reading-date-label">
                        {active() ? "Estimated" : "No weigh-in"}
                      </span>
                      {formatDay(dayDate(image().day))}
                    </span>
                  </div>
                  <button
                    class="edit-point"
                    aria-haspopup="dialog"
                    onClick={() => {
                      setPhoto(image());
                      props.add(image().day);
                    }}
                  >
                    Add weigh-in
                  </button>
                </div>
              )}
            </Show>
          }
        >
          {(point) => (
            <div class="graph-inspect row">
              <button
                class="graph-reading"
                onClick={() => {
                  props.close();
                  props.choose(point().row);
                }}
              >
                <b>{chartWeight(point().y)} lb</b>
                <span>
                  <span class="reading-date-label">Weigh-in</span>
                  {formatDay(dateOf(point().row))} ·{" "}
                  {formatTime(dateOf(point().row))}
                </span>
                <ArrowUpRightIcon aria-label="Show in history" />
              </button>
              <button
                class="edit-point"
                onClick={() => {
                  inspect(point().row.id);
                  props.edit(point().row);
                }}
                aria-haspopup="dialog"
              >
                <PencilSimpleIcon />
                Edit
              </button>
            </div>
          )}
        </Show>
        <div
          class="graph-area"
          tabindex={data().length ? 0 : undefined}
          role={data().length ? "slider" : undefined}
          aria-label={data().length ? "Inspect weigh-ins" : undefined}
          aria-valuemin={data().length ? (cursor() < 0 ? 0 : 1) : undefined}
          aria-valuemax={data().length ? stops().length : undefined}
          aria-valuenow={data().length ? cursor() + 1 : undefined}
          aria-valuetext={data().length ? selectionText() : undefined}
          onKeyDown={inspectKey}
          onPointerDown={start}
          onPointerMove={drag}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
        >
          <Trace
            events={events()}
            points={points()}
            data={data()}
            w={w()}
            active={active()}
            baseline={
              props.initialWindow && data().length
                ? pointOnDay(points(), w().start)
                : undefined
            }
            average={props.average?.filter(
              (p) => p.x >= w().start && p.x < w().end + 1,
            )}
          />
        </div>
        <div class="graph-controls">
          <button
            aria-label="Earlier dates"
            disabled={w().start === bounds().start}
            onClick={() => pan(-1)}
          >
            <CaretLeftIcon />
          </button>
          <button
            aria-label="Zoom out"
            disabled={width() === days(bounds())}
            onClick={() => zoomBy(2)}
          >
            <MinusIcon />
          </button>
          <span aria-live="polite">
            {width()} {width() === 1 ? "day" : "days"}
          </span>
          <button
            aria-label="Zoom in"
            disabled={width() === 1}
            onClick={() => zoomBy(0.5)}
          >
            <PlusIcon />
          </button>
          <button
            aria-label="Later dates"
            disabled={w().end === bounds().end}
            onClick={() => pan(1)}
          >
            <CaretRightIcon />
          </button>
        </div>
        <div class="graph-dates">
          <label>
            From
            <input
              type="date"
              min={dayInput(bounds().start)}
              max={dayInput(w().end)}
              value={dayInput(w().start)}
              onInput={(e) => {
                const start = parseDay(e.target.value);
                if (start >= bounds().start && start <= w().end)
                  move({
                    ...w(),
                    start,
                  });
              }}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              min={dayInput(w().start)}
              max={dayInput(bounds().end)}
              value={dayInput(w().end)}
              onInput={(e) => {
                const end = parseDay(e.target.value);
                if (end >= w().start && end <= bounds().end)
                  move({
                    ...w(),
                    end,
                  });
              }}
            />
          </label>
        </div>
        <PhotoCarousel
          rows={props.rows}
          photos={props.photos}
          range={w()}
          selected={
            photo() ??
            (selected() && active()
              ? {
                  day: dayInput(active()!.day),
                }
              : undefined)
          }
          onBrowse={browsePhoto}
          onDisplay={setDisplayed}
          addPhoto={
            recorded()
              ? () => {
                  const point = recorded();
                  if (point) props.edit(point.row);
                }
              : undefined
          }
        />
        <small>
          Tap a point or use arrow keys to inspect readings. Pinch to zoom or
          drag to move.
        </small>
      </div>
      {showEvents() && (
        <Sheet
          title="Chart milestones"
          close={() => displayEvents(false)}
          busy={false}
        >
          {pins()
            .slice()
            .reverse()
            .map((p) => (
              <p class="chart-event">
                <small>{formatDay(dayDate(p.day))}</small>
                <br />
                {p.titles.join(" · ")}
              </p>
            ))}
        </Sheet>
      )}
    </dialog>
  );
}
