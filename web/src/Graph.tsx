import { PhotoCarousel, type ProfilePhotos } from "./PhotoCarousel";
import { useEffect, useRef, useState, useMemo } from "react";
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
import {
  type Reading,
  dateOf,
  formatDay,
  formatTime,
  weightText,
} from "./data";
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

import { samples, type Sample } from "./playback";
import { Trace, horizontal } from "./Trace";
const intervals = [
  [1, "1M"],
  [3, "3M"],
  [6, "6M"],
  [12, "1Y"],
  [0, "All"],
] as const;
export function Graph({
  rows,
  photos,
  months,
  choose,
  edit,
  present,
  close,
  title,
}: {
  rows: Reading[];
  photos: ProfilePhotos;
  months: number;
  choose: (r: Reading) => void;
  edit: (r: Reading) => void;
  present: () => void;
  close: () => void;
  title: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const points = useMemo(() => samples(rows), [rows]);
  const last = points[points.length - 1].day;
  const bounds = { start: points[0].day, end: last };
  const [w, setW] = useState(() => preset(bounds, months));
  const [selected, select] = useState<string>();
  // A date correction can move the inspected reading beyond the visible range.
  useEffect(() => {
    const day = points.find((p) => p.row.id === selected)?.day;
    setW((previous) => {
      const bounded = viewport(
        { start: points[0].day, end: points[points.length - 1].day },
        previous.start,
        days(previous),
      );
      if (day === undefined || (day >= bounded.start && day <= bounded.end))
        return bounded;
      return viewport(
        { start: points[0].day, end: points[points.length - 1].day },
        day - Math.floor(days(bounded) / 2),
        days(bounded),
      );
    });
  }, [points, selected]);
  const data = points.filter((p) => p.day >= w.start && p.day <= w.end);
  const active =
    data.find((p) => p.row.id === selected) ?? data[data.length - 1];
  const x = (p: Sample) => horizontal(p, w);
  const width = days(w);
  function move(next: WindowDays) {
    setW(next);
    select(undefined);
  }
  function zoomBy(factor: number) {
    const pivot = active ? x(active) / 100 : 0.5;
    setW(zoom(bounds, w, factor, pivot));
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
      select(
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
          <button
            className="present-button"
            onClick={present}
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
        {active ? (
          <div className="graph-inspect row">
            <button
              className="graph-reading"
              onClick={() => {
                close();
                choose(active.row);
              }}
            >
              <b>{weightText(active.y)} lb</b>
              <span>
                {formatDay(dateOf(active.row))} ·{" "}
                {formatTime(dateOf(active.row))}
              </span>
              <ArrowUpRightIcon aria-label="Show in history" />
            </button>
            <button
              className="edit-point"
              onClick={() => {
                select(active.row.id);
                edit(active.row);
              }}
              aria-haspopup="dialog"
            >
              <PencilSimpleIcon />
              Edit
            </button>
          </div>
        ) : (
          <p>No readings in this range</p>
        )}
        <div
          className="graph-area"
          onPointerDown={start}
          onPointerMove={drag}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
        >
          <Trace data={data} w={w} active={active} />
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
          selected={selected && active ? dayInput(active.day) : undefined}
        />
        <small>Tap a point to inspect it. Pinch to zoom or drag to move.</small>
      </div>
    </dialog>
  );
}
