import { useMemo, useState } from "react";
import {
  ArrowsOutSimpleIcon,
  ChartLineIcon,
  CaretRightIcon,
  FlagIcon,
  TargetIcon,
  ArrowUpRightIcon,
  ArrowDownRightIcon,
} from "@phosphor-icons/react";
import { Graph } from "./Graph";
import { Sheet } from "./Sheet";
import { Trace } from "./Trace";
import {
  compare,
  movingAverage,
  periods,
  signed,
  targetFrom,
  type Period,
  type Target,
} from "./insightData";
import {
  dateOf,
  formatDay,
  formatTime,
  weightText,
  type Reading,
} from "./data";
import { dayInput } from "./dates";
import { dayDate } from "./gallery";
import { chartWeight, type Sample } from "./playback";
import type { ProfilePhotos } from "./PhotoCarousel";
import "./insights.css";

type GoalProps = {
  title: string;
  target?: Target;
  setTarget: (value?: Target) => void;
};

function Goal({
  title,
  target,
  setTarget,
  value,
}: GoalProps & { value: number }) {
  const [open, setOpen] = useState(false);
  const initialMin = target ? String(target.min) : "";
  const initialMax =
    target && target.max !== target.min ? String(target.max) : "";
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const draft = targetFrom(min, max);
  const distance = target
    ? value - Math.max(target.min, Math.min(value, target.max))
    : 0;
  return (
    <>
      <button
        className="goal-row"
        aria-haspopup="dialog"
        onClick={() => {
          setMin(initialMin);
          setMax(initialMax);
          setOpen(true);
        }}
      >
        <TargetIcon size={23} />
        <span>
          {target ? (
            <>
              Target · {weightText(target.min)}
              {target.min !== target.max ? "–" + weightText(target.max) : ""} lb
              <small>
                {distance
                  ? weightText(Math.abs(distance)) +
                    " lb " +
                    (distance < 0 ? "below" : "above") +
                    " target"
                  : target.min === target.max
                    ? "At target"
                    : "Within range"}{" "}
                · This session
              </small>
            </>
          ) : (
            "Compare with a target"
          )}
        </span>
        <CaretRightIcon />
      </button>
      {open && (
        <Sheet
          title="Compare with a target"
          close={() => setOpen(false)}
          busy={false}
          dirty={min !== initialMin || max !== initialMax}
        >
          <form
            className="goal-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft) {
                setTarget(draft);
                setOpen(false);
              }
            }}
          >
            <p>
              Compare {title}’s latest weight with a number or range. This stays
              in this tab and clears on reload or sign-out.
            </p>
            <label>
              Target or lower limit (lb)
              <input
                required
                inputMode="decimal"
                value={min}
                onChange={(e) => setMin(e.target.value)}
              />
            </label>
            <label>
              Upper limit (lb, optional)
              <input
                inputMode="decimal"
                value={max}
                onChange={(e) => setMax(e.target.value)}
              />
            </label>
            {(min || max) && !draft && (
              <small role="alert">
                Use positive weights below 1,000 lb with up to three decimal
                places. The upper limit must be at least the lower limit.
              </small>
            )}
            <button className="primary" disabled={!draft}>
              Apply target
            </button>
            {target && (
              <button
                className="link"
                type="button"
                onClick={() => {
                  setTarget();
                  setOpen(false);
                }}
              >
                Clear target
              </button>
            )}
          </form>
        </Sheet>
      )}
    </>
  );
}

type Props = GoalProps & {
  events?: import("./memoryData").Moment[];
  points: Sample[];
  rows: Reading[];
  photos: ProfilePhotos;
  choose: (r: Reading) => void;
  edit: (r: Reading) => void;
  add: (day: string) => void;
  present: (range: import("./dates").WindowDays) => void;
};
export default function Insights({
  events,
  points,
  rows,
  photos,
  title,
  choose,
  edit,
  add,
  present,
  target,
  setTarget,
}: Props) {
  const [period, setPeriod] = useState<Period>(30);
  const [expanded, setExpanded] = useState(false);
  const [smooth, setSmooth] = useState(true);
  const summary = useMemo(() => compare(points, period), [points, period]);
  const averages = useMemo(() => movingAverage(points), [points]);
  if (!summary)
    return (
      <section className="first-reading">
        <ChartLineIcon weight="duotone" size={48} />
        <h2>No weigh-ins for {title} yet</h2>
        <p>
          Log {title}’s first weight to start tracking. A second reading will
          show the change.
        </p>
      </section>
    );
  const {
    first,
    latest,
    baseline,
    lowest,
    highest,
    partial,
    window: w,
    change,
    percent,
  } = summary;
  const day = (s: Sample) => formatDay(dateOf(s.row));
  const start = formatDay(dayDate(dayInput(baseline.day)));
  const avg = averages.filter((p) => p.x >= w.start);
  const sameDay = w.start === w.end;
  const estimated = !baseline.row;
  const milestones = [
    { label: "First weigh-in", point: first, Icon: FlagIcon },
    { label: "Lowest", point: lowest, Icon: ArrowDownRightIcon },
    { label: "Highest", point: highest, Icon: ArrowUpRightIcon },
  ];
  return (
    <section className="insights" aria-label={title + "’s insights"}>
      <div className="insight-trend">
        <div className="insight-summary" aria-live="polite">
          <button
            onClick={() => choose(latest.row)}
            aria-label={
              "Show latest weigh-in in history, " +
              day(latest) +
              ", " +
              weightText(latest.y) +
              " lb"
            }
          >
            <span>Latest weight</span>
            <strong>
              {chartWeight(latest.y)} <span>lb</span>
            </strong>
            <span>{day(latest)}</span>
          </button>
          {points.length > 1 && (
            <div>
              <span>
                {!period || partial
                  ? "All-time change"
                  : period + "-day change"}
              </span>
              <strong>
                {signed(change)} <span>lb</span>
              </strong>
              <span>
                {estimated ? "Estimated · " : ""}
                {signed(percent)}%
              </span>
            </div>
          )}
        </div>
        {points.length === 1 ? (
          <p className="insight-single">
            Log another weight to see the change since this weigh-in.
          </p>
        ) : (
          <>
            <div
              className="periods"
              role="group"
              aria-label="Comparison period"
            >
              {periods.map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  aria-pressed={p === period}
                >
                  {p ? p + " days" : "All time"}
                </button>
              ))}
            </div>
            <div className="insight-plot">
              <div className="graph-area" aria-hidden="true">
                <Trace
                  events={events}
                  points={points}
                  data={summary.measurements}
                  w={w}
                  baseline={baseline}
                  average={smooth && avg.length > 1 ? avg : undefined}
                />
              </div>
              <button
                className="expand-graph"
                aria-label="Open full screen graph"
                aria-haspopup="dialog"
                onClick={() => setExpanded(true)}
              >
                <ArrowsOutSimpleIcon />
              </button>
            </div>
            <div className="insight-legend">
              <span>Weight</span>
              {avg.length === 1 && <small>3-reading average</small>}
              {avg.length > 1 && (
                <button
                  aria-pressed={smooth}
                  onClick={() => setSmooth(!smooth)}
                >
                  3-reading average
                </button>
              )}
              {avg.length > 0 && (smooth || avg.length === 1) && (
                <b>{chartWeight(avg[avg.length - 1].y)} lb</b>
              )}
            </div>
            <div className="comparison-note" aria-live="polite">
              {partial && <>Less than {period} days logged. </>}
              {estimated ? (
                <>
                  Compared with an estimated <b>{chartWeight(baseline.y)} lb</b>{" "}
                  on {start}, between the {day(baseline.before)} and{" "}
                  {day(baseline.after)} weigh-ins.
                </>
              ) : (
                <>
                  Compared with <b>{chartWeight(baseline.y)} lb</b> on {start}
                  {sameDay && " at " + formatTime(dateOf(baseline.row))}.
                </>
              )}
            </div>
          </>
        )}
      </div>
      <div className="insight-detail">
        <div className="row spread">
          <h2>All-time milestones</h2>
          <small>
            {points.length} {points.length === 1 ? "weigh-in" : "weigh-ins"}
          </small>
        </div>
        {milestones
          .slice(0, points.length === 1 ? 1 : 3)
          .map(({ label, point, Icon }) => (
            <button
              className="milestone"
              key={label}
              onClick={() => choose(point.row)}
            >
              <Icon size={21} />
              <span>
                {label}
                <small>
                  {day(point)} · {formatTime(dateOf(point.row))}
                </small>
              </span>
              <strong>{weightText(point.y)} lb</strong>
              <CaretRightIcon />
            </button>
          ))}
        <Goal
          title={title}
          target={target}
          setTarget={setTarget}
          value={latest.y}
        />
        {points.length > 1 && (
          <details>
            <summary>How comparisons work</summary>
            <p>
              Each period ends on the latest weigh-in. The starting weight is
              the last reading on the comparison date. Between recorded dates,
              Scooby estimates it along the straight line between the two
              readings. For shorter histories and All time, the first reading is
              the starting weight.
            </p>
            <p>
              Changes use unrounded weights. The dashed line averages each
              reading with the two before it, including earlier dates outside
              the view. It appears when two averages fit in the chart. Only
              recorded weights count toward milestones. Ties show the first
              occurrence.
            </p>
          </details>
        )}
      </div>
      {expanded && (
        <Graph
          events={events}
          rows={rows}
          photos={photos}
          months={0}
          initialWindow={w}
          initialReading={latest.row.id}
          average={smooth ? averages : undefined}
          choose={choose}
          edit={edit}
          add={add}
          present={present}
          title={title}
          close={() => setExpanded(false)}
        />
      )}
    </section>
  );
}
