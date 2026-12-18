import { Show, createSignal, createMemo } from "solid-js";
import {
  ArrowsOutSimpleIcon,
  ChartLineIcon,
  CaretRightIcon,
  FlagIcon,
  TargetIcon,
  ArrowUpRightIcon,
  ArrowDownRightIcon,
} from "./icons";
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
function Goal(
  props: GoalProps & {
    value: number;
  },
) {
  const [open, setOpen] = createSignal(false);
  const initialMin = createMemo(() =>
    props.target ? String(props.target.min) : "",
  );
  const initialMax = createMemo(() =>
    props.target && props.target.max !== props.target.min
      ? String(props.target.max)
      : "",
  );
  const [min, setMin] = createSignal("");
  const [max, setMax] = createSignal("");
  const draft = createMemo(() => targetFrom(min(), max()));
  const distance = createMemo(() =>
    props.target
      ? props.value -
        Math.max(props.target.min, Math.min(props.value, props.target.max))
      : 0,
  );
  return (
    <>
      <button
        class="goal-row"
        aria-haspopup="dialog"
        onClick={() => {
          setMin(initialMin());
          setMax(initialMax());
          setOpen(true);
        }}
      >
        <TargetIcon size={23} />
        <span>
          {props.target ? (
            <>
              Target · {weightText(props.target.min)}
              {props.target.min !== props.target.max
                ? "–" + weightText(props.target.max)
                : ""}{" "}
              lb
              <small>
                {distance()
                  ? weightText(Math.abs(distance())) +
                    " lb " +
                    (distance() < 0 ? "below" : "above") +
                    " target"
                  : props.target.min === props.target.max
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
      {open() && (
        <Sheet
          title="Compare with a target"
          close={() => setOpen(false)}
          busy={false}
          dirty={min() !== initialMin() || max() !== initialMax()}
        >
          <form
            class="goal-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft()) {
                props.setTarget(draft());
                setOpen(false);
              }
            }}
          >
            <p>
              Compare {props.title}’s latest weight with a number or range. This
              stays in this tab and clears on reload or sign-out.
            </p>
            <label>
              Target or lower limit (lb)
              <input
                required
                inputmode="decimal"
                value={min()}
                onInput={(e) => setMin(e.target.value)}
              />
            </label>
            <label>
              Upper limit (lb, optional)
              <input
                inputmode="decimal"
                value={max()}
                onInput={(e) => setMax(e.target.value)}
              />
            </label>
            {(min() || max()) && !draft() && (
              <small role="alert">
                Use positive weights below 1,000 lb with up to three decimal
                places. The upper limit must be at least the lower limit.
              </small>
            )}
            <button class="primary" disabled={!draft()}>
              Apply target
            </button>
            {props.target && (
              <button
                class="link"
                type="button"
                onClick={() => {
                  props.setTarget();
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
export default function Insights(props: Props) {
  const [period, setPeriod] = createSignal<Period>(30);
  const [expanded, setExpanded] = createSignal(false);
  const [smooth, setSmooth] = createSignal(true);
  const comparison = createMemo(() => compare(props.points, period()));
  const averages = createMemo(() => movingAverage(props.points));

  const day = (s: Sample) => formatDay(dateOf(s.row));
  return (
    <Show
      when={comparison()}
      fallback={
        <section class="first-reading">
          <ChartLineIcon weight="duotone" size={48} />
          <h2>No weigh-ins for {props.title} yet</h2>
          <p>
            Log {props.title}’s first weight to start tracking. A second reading
            will show the change.
          </p>
        </section>
      }
    >
      {(summary) => {
        const start = createMemo(() =>
          formatDay(dayDate(dayInput(summary().baseline.day))),
        );
        const avg = createMemo(() =>
          averages().filter((p) => p.x >= summary().window.start),
        );
        const sameDay = createMemo(
          () => summary().window.start === summary().window.end,
        );
        const estimated = createMemo(() => {
          const baseline = summary()?.baseline;
          return baseline && !baseline.row ? baseline : undefined;
        });
        const milestones = createMemo(() => [
          {
            label: "First weigh-in",
            point: summary().first,
            Icon: FlagIcon,
          },
          {
            label: "Lowest",
            point: summary().lowest,
            Icon: ArrowDownRightIcon,
          },
          {
            label: "Highest",
            point: summary().highest,
            Icon: ArrowUpRightIcon,
          },
        ]);
        return (
          <section class="insights" aria-label={props.title + "’s insights"}>
            <div class="insight-trend">
              <div class="insight-summary" aria-live="polite">
                <button
                  onClick={() => props.choose(summary().latest.row)}
                  aria-label={
                    "Show latest weigh-in in history, " +
                    day(summary().latest) +
                    ", " +
                    weightText(summary().latest.y) +
                    " lb"
                  }
                >
                  <span>Latest weight</span>
                  <strong>
                    {chartWeight(summary().latest.y)} <span>lb</span>
                  </strong>
                  <span>{day(summary().latest)}</span>
                </button>
                {props.points.length > 1 && (
                  <div>
                    <span>
                      {!period() || summary().partial
                        ? "All-time change"
                        : period() + "-day change"}
                    </span>
                    <strong>
                      {signed(summary().change)} <span>lb</span>
                    </strong>
                    <span>
                      {estimated() ? "Estimated · " : ""}
                      {signed(summary().percent)}%
                    </span>
                  </div>
                )}
              </div>
              {props.points.length === 1 ? (
                <p class="insight-single">
                  Log another weight to see the change since this weigh-in.
                </p>
              ) : (
                <>
                  <div
                    class="periods"
                    role="group"
                    aria-label="Comparison period"
                  >
                    {periods.map((p) => (
                      <button
                        onClick={() => setPeriod(p)}
                        aria-pressed={p === period() ? "true" : "false"}
                      >
                        {p ? p + " days" : "All time"}
                      </button>
                    ))}
                  </div>
                  <div class="insight-plot">
                    <div class="graph-area" aria-hidden="true">
                      <Trace
                        events={props.events}
                        points={props.points}
                        data={summary().measurements}
                        w={summary().window}
                        baseline={summary().baseline}
                        average={
                          smooth() && avg().length > 1 ? avg() : undefined
                        }
                      />
                    </div>
                    <button
                      class="expand-graph"
                      aria-label="Open full screen graph"
                      aria-haspopup="dialog"
                      onClick={() => setExpanded(true)}
                    >
                      <ArrowsOutSimpleIcon />
                    </button>
                  </div>
                  <div class="insight-legend">
                    <span>Weight</span>
                    {avg().length === 1 && <small>3-reading average</small>}
                    {avg().length > 1 && (
                      <button
                        aria-pressed={smooth() ? "true" : "false"}
                        onClick={() => setSmooth(!smooth())}
                      >
                        3-reading average
                      </button>
                    )}
                    {avg().length > 0 && (smooth() || avg().length === 1) && (
                      <b>{chartWeight(avg()[avg().length - 1].y)} lb</b>
                    )}
                  </div>
                  <div class="comparison-note" aria-live="polite">
                    {summary().partial && (
                      <>Less than {period()} days logged. </>
                    )}
                    {estimated() ? (
                      <>
                        Compared with an estimated{" "}
                        <b>{chartWeight(summary().baseline.y)} lb</b> on{" "}
                        {start()}, between the {day(estimated()!.before)} and{" "}
                        {day(estimated()!.after)} weigh-ins.
                      </>
                    ) : (
                      <>
                        Compared with{" "}
                        <b>{chartWeight(summary().baseline.y)} lb</b> on{" "}
                        {start()}
                        {sameDay() &&
                          " at " + formatTime(dateOf(summary().baseline.row!))}
                        .
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
            <div class="insight-detail">
              <div class="row spread">
                <h2>All-time milestones</h2>
                <small>
                  {props.points.length}{" "}
                  {props.points.length === 1 ? "weigh-in" : "weigh-ins"}
                </small>
              </div>
              {milestones()
                .slice(0, props.points.length === 1 ? 1 : 3)
                .map(({ label, point, Icon }) => (
                  <button
                    class="milestone"
                    onClick={() => props.choose(point.row)}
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
                title={props.title}
                target={props.target}
                setTarget={props.setTarget}
                value={summary().latest.y}
              />
              {props.points.length > 1 && (
                <details>
                  <summary>How comparisons work</summary>
                  <p>
                    Each period ends on the latest weigh-in. The starting weight
                    is the last reading on the comparison date. Between recorded
                    dates, Scooby estimates it along the straight line between
                    the two readings. For shorter histories and All time, the
                    first reading is the starting weight.
                  </p>
                  <p>
                    Changes use unrounded weights. The dashed line averages each
                    reading with the two before it, including earlier dates
                    outside the view. It appears when two averages fit in the
                    chart. Only recorded weights count toward milestones. Ties
                    show the first occurrence.
                  </p>
                </details>
              )}
            </div>
            {expanded() && (
              <Graph
                events={props.events}
                rows={props.rows}
                photos={props.photos}
                months={0}
                initialWindow={summary().window}
                initialReading={summary().latest.row.id}
                average={smooth() ? averages() : undefined}
                choose={props.choose}
                edit={props.edit}
                add={props.add}
                present={props.present}
                title={props.title}
                close={() => setExpanded(false)}
              />
            )}
          </section>
        );
      }}
    </Show>
  );
}
