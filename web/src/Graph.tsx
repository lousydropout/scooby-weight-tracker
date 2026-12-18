import { FlagPennantIcon } from "@phosphor-icons/react";
import { Sheet } from "./Sheet";
import { markers, type Moment } from "./memoryData";
import { dayDate } from "./gallery";
import { PhotoCarousel, type ProfilePhotos } from "./PhotoCarousel";
import { useLayoutEffect, useEffect, useRef, useState, useMemo } from "react";
import type { PointerEvent } from "react";
import {
  CaretLeftIcon,
  CaretRightIcon,
  MinusIcon,
  PlusIcon,
  XIcon,
  PencilSimpleIcon,
  PlayIcon,
  ArrowUpRightIcon,
} from "@phosphor-icons/react";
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
export function Graph({
  events = [],
  rows,
  photos,
  months,
  add,
  initialPhoto,
  initialWindow,
  average,
  initialReading,
  choose,
  edit,
  present,
  close,
  title,
}: {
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
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const points = useMemo(() => samples(rows), [rows]);
  const first = points[0].day,
    last = points[points.length - 1].day;
  const initialDay = initialPhoto && parseDay(initialPhoto.day);
  const bounds = {
    start: Math.min(first, initialDay ?? first),
    end: Math.max(last, initialDay ?? last),
  };
  const [w, setW] = useState(() => {
    if (initialWindow) return initialWindow;
    const view = preset(bounds, months);
    return { ...view, start: Math.min(view.start, initialDay ?? view.start) };
  });
  const [showEvents, displayEvents] = useState(false);
  const pins = markers(events, points).filter(
    (p) => p.x >= w.start && p.x < w.end + 1,
  );
  const [selected, select] = useState<string | undefined>(initialReading);
  const [photo, setPhoto] = useState<Picture | undefined>(initialPhoto);
  const [displayed, setDisplayed] = useState<Picture>();
  function browsePhoto(next?: Picture) {
    setPhoto(next);
    select(next ? photoPoint(points, next, selected)?.row?.id : undefined);
  }
  function inspect(id?: string) {
    setPhoto(undefined);
    select(id);
  }
  // A date correction can move the inspected reading beyond the visible range.
  useEffect(() => {
    const day = points.find((p) => p.row.id === selected)?.day;
    setW((previous) => {
      const bounded = viewport(bounds, previous.start, days(previous));
      if (day === undefined || (day >= bounded.start && day <= bounded.end))
        return bounded;
      return viewport(
        bounds,
        day - Math.floor(days(bounded) / 2),
        days(bounded),
      );
    });
  }, [points, selected, bounds.start, bounds.end]);
  const data = points.filter((p) => p.day >= w.start && p.day <= w.end);
  // An explicit tap takes priority. During playback follow the displayed
  // photo without changing the user's zoom window.
  const following = photo ?? (!selected ? displayed : undefined);
  const active = following
    ? photoPoint(points, following, selected)
    : (data.find((p) => p.row.id === selected) ?? data.at(-1));
  const stops =
    active && !active.row ? [...data, active].sort((a, b) => a.x - b.x) : data;
  const cursor = active ? stops.indexOf(active) : -1;
  const selectionText = active
    ? (active.row
        ? formatDay(dateOf(active.row)) + " " + formatTime(dateOf(active.row))
        : "Estimate for " + formatDay(dayDate(dayInput(active.day)))) +
      ", " +
      chartWeight(active.y) +
      " lb"
    : "No weigh-in on this date";
  function inspectKey(e: React.KeyboardEvent) {
    if (!data.length) return;
    const previous = cursor < 0 ? data.length - 1 : cursor - 1;
    const next = cursor + 1;
    const positions: Record<string, number> = {
      ArrowLeft: previous,
      ArrowDown: previous,
      ArrowRight: next,
      ArrowUp: next,
      Home: stops.indexOf(data[0]),
      End: stops.indexOf(data[data.length - 1]),
    };
    if (!Object.hasOwn(positions, e.key)) return;
    e.preventDefault();
    const row = stops[positions[e.key]]?.row;
    if (row) inspect(row.id);
  }
  const x = (p: ChartPoint) => horizontal(p, w);
  const width = days(w);
  function move(next: WindowDays) {
    setW(next);
    inspect();
  }
  function zoomBy(factor: number) {
    const pivot = active ? x(active) / 100 : 0.5;
    const next = zoom(bounds, w, factor, pivot);
    if (
      photo &&
      (photo.day < dayInput(next.start) || photo.day > dayInput(next.end))
    )
      setPhoto(undefined);
    setW(next);
  }
  function pan(sign: number) {
    move(
      viewport(
        bounds,
        w.start + sign * Math.max(1, Math.round(width / 2)),
        width,
      ),
    );
  }
  const touches = useRef(new Map<number, number>());
  const initial = useRef<{
    view: WindowDays;
    center: number;
    spread: number;
    moved: boolean;
  } | null>(null);
  function coord(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return (e.clientX - rect.left) / rect.width;
  }
  function metrics() {
    const [a, b = a] = touches.current.values();
    return { center: (a + b) / 2, spread: Math.abs(b - a) };
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || touches.current.size >= 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    touches.current.set(e.pointerId, coord(e));
    initial.current = {
      view: w,
      ...metrics(),
      moved: touches.current.size === 2,
    };
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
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
            days(bounds),
            Math.round((span * anchor.spread) / Math.max(spread, 0.01)),
          ),
        )
      : span;
    move(
      viewport(
        bounds,
        anchor.view.start + span * anchor.center - center * count,
        count,
      ),
    );
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    if (!touches.current.delete(e.pointerId)) return;
    if (
      e.type === "pointerup" &&
      initial.current &&
      !initial.current.moved &&
      data.length
    ) {
      const pos = coord(e) * 100;
      inspect(
        data.reduce((best, p) =>
          Math.abs(x(p) - pos) < Math.abs(x(best) - pos) ? p : best,
        ).row.id,
      );
    }
    initial.current = touches.current.size
      ? { view: w, ...metrics(), moved: true }
      : null;
  }
  return (
    <dialog
      ref={dialog}
      className="graph-view"
      aria-label={title + " weight chart"}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="graph-body">
        <div className="row spread">
          <h2>{title} · Weight</h2>
          {!!pins.length && (
            <button
              aria-label="Chart milestones"
              className="chart-events"
              onClick={() => displayEvents(true)}
            >
              <FlagPennantIcon weight="fill" />
            </button>
          )}
          <button
            className="present-button"
            onClick={() => present(w)}
            aria-haspopup="dialog"
          >
            <PlayIcon weight="fill" />
            Present
          </button>
          <button
            className="close"
            onClick={close}
            aria-label="Close full screen"
          >
            <XIcon />
          </button>
        </div>
        <div className="graph-presets">
          {intervals.map(([m, text]) => {
            const range = preset(bounds, m);
            return (
              <button
                key={m}
                aria-pressed={
                  range.start === w.start &&
                  range.end === w.end &&
                  (m === 0 || range.start > bounds.start)
                }
                onClick={() => move(range)}
              >
                {text}
              </button>
            );
          })}
        </div>
        {active?.row ? (
          <div className="graph-inspect row">
            <button
              className="graph-reading"
              onClick={() => {
                close();
                choose(active.row);
              }}
            >
              <b>{chartWeight(active.y)} lb</b>
              <span>
                <span className="reading-date-label">Weigh-in</span>
                {formatDay(dateOf(active.row))} ·{" "}
                {formatTime(dateOf(active.row))}
              </span>
              <ArrowUpRightIcon aria-label="Show in history" />
            </button>
            <button
              className="edit-point"
              onClick={() => {
                inspect(active.row.id);
                edit(active.row);
              }}
              aria-haspopup="dialog"
            >
              <PencilSimpleIcon />
              Edit
            </button>
          </div>
        ) : following ? (
          <div className="graph-inspect row">
            <div className="graph-reading photo-weight" role="status">
              {active && <b>≈{chartWeight(active.y)} lb</b>}
              <span>
                <span className="reading-date-label">
                  {active ? "Estimated" : "No weigh-in"}
                </span>
                {formatDay(dayDate(following.day))}
              </span>
            </div>
            <button
              className="edit-point"
              aria-haspopup="dialog"
              onClick={() => {
                setPhoto(following);
                add(following.day);
              }}
            >
              Add weigh-in
            </button>
          </div>
        ) : (
          <p>No readings in this range</p>
        )}
        <div
          className="graph-area"
          tabIndex={data.length ? 0 : undefined}
          role={data.length ? "slider" : undefined}
          aria-label={data.length ? "Inspect weigh-ins" : undefined}
          aria-valuemin={data.length ? (cursor < 0 ? 0 : 1) : undefined}
          aria-valuemax={data.length ? stops.length : undefined}
          aria-valuenow={data.length ? cursor + 1 : undefined}
          aria-valuetext={data.length ? selectionText : undefined}
          onKeyDown={inspectKey}
          onPointerDown={start}
          onPointerMove={drag}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
        >
          <Trace
            events={events}
            points={points}
            data={data}
            w={w}
            active={active}
            baseline={
              initialWindow && data.length
                ? pointOnDay(points, w.start)
                : undefined
            }
            average={average?.filter((p) => p.x >= w.start && p.x < w.end + 1)}
          />
        </div>
        <div className="graph-controls">
          <button
            aria-label="Earlier dates"
            disabled={w.start === bounds.start}
            onClick={() => pan(-1)}
          >
            <CaretLeftIcon />
          </button>
          <button
            aria-label="Zoom out"
            disabled={width === days(bounds)}
            onClick={() => zoomBy(2)}
          >
            <MinusIcon />
          </button>
          <span aria-live="polite">
            {width} {width === 1 ? "day" : "days"}
          </span>
          <button
            aria-label="Zoom in"
            disabled={width === 1}
            onClick={() => zoomBy(0.5)}
          >
            <PlusIcon />
          </button>
          <button
            aria-label="Later dates"
            disabled={w.end === bounds.end}
            onClick={() => pan(1)}
          >
            <CaretRightIcon />
          </button>
        </div>
        <div className="graph-dates">
          <label>
            From
            <input
              type="date"
              min={dayInput(bounds.start)}
              max={dayInput(w.end)}
              value={dayInput(w.start)}
              onChange={(e) => {
                const start = parseDay(e.target.value);
                if (start >= bounds.start && start <= w.end)
                  move({ ...w, start });
              }}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              min={dayInput(w.start)}
              max={dayInput(bounds.end)}
              value={dayInput(w.end)}
              onChange={(e) => {
                const end = parseDay(e.target.value);
                if (end >= w.start && end <= bounds.end) move({ ...w, end });
              }}
            />
          </label>
        </div>
        <PhotoCarousel
          rows={rows}
          photos={photos}
          range={w}
          selected={
            photo ??
            (selected && active ? { day: dayInput(active.day) } : undefined)
          }
          onBrowse={browsePhoto}
          onDisplay={setDisplayed}
          addPhoto={active?.row ? () => edit(active.row) : undefined}
        />
        <small>
          Tap a point or use arrow keys to inspect readings. Pinch to zoom or
          drag to move.
        </small>
      </div>
      {showEvents && (
        <Sheet
          title="Chart milestones"
          close={() => displayEvents(false)}
          busy={false}
        >
          {pins
            .slice()
            .reverse()
            .map((p) => (
              <p key={p.day} className="chart-event">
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
