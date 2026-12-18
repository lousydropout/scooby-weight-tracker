import { createMemo, createSignal, Show, untrack } from "solid-js";
import { duration, miles, type CareFields } from "./care";
import "./splits.css";

import {
  splitRows,
  splitAmount,
  splitLabel,
  type SplitMetric,
} from "./exerciseInsights";
export { splitRows } from "./exerciseInsights";
type Metric = "seconds" | "meters";
type Row = ReturnType<typeof splitRows>[number];

const units = {
  seconds: "elapsed",
  meters: "mi",
  pace: "min/mi",
  speed: "mph",
};
const names = {
  seconds: "Duration per 5-minute split in minutes and seconds",
  meters: "Distance per 5-minute split in miles",
  pace: "Pace per 5-minute split in minutes per mile",
  speed: "Speed per 5-minute split in miles per hour",
};
const buttons = {
  seconds: "Duration (min:sec)",
  meters: "Distance (mi)",
  pace: "Pace",
  speed: "Speed",
};

function Bars(props: {
  rows: Row[];
  base?: Metric;
  peak?: number;
  partial: boolean;
}) {
  const [metric, select] = createSignal<SplitMetric>(
    untrack(() => props.base) ?? "seconds",
  );
  const measured = createMemo(() => props.rows.some((r) => r.meters !== null));
  const choices = createMemo<SplitMetric[]>(() => [
    "seconds",
    "meters",
    ...(measured() ? (["pace", "speed"] as const) : []),
  ]);
  const values = createMemo(() =>
    props.rows.map((row) => splitAmount(row, metric())),
  );
  const peak = createMemo(() => {
    if (metric() === "seconds") return 300;
    if (metric() === "meters" && props.peak) return props.peak;
    return Math.max(...values().map((n) => n ?? 0)) || 1;
  });
  return (
    <>
      {
        <div
          class={
            props.base ? "split-controls day-split-controls" : "split-controls"
          }
          role="group"
          aria-label="Split chart metric"
        >
          {choices().map((m) => (
            <button
              type="button"
              aria-pressed={metric() === m ? "true" : "false"}
              onClick={() => select(m)}
            >
              {props.base && (m === "seconds" || m === "meters")
                ? m === "seconds"
                  ? "Time"
                  : "Miles"
                : buttons[m]}
            </button>
          ))}
        </div>
      }
      {metric() === "pace" && <small>Minutes per mile · Lower is faster</small>}
      {metric() === "speed" && <small>Average speed · mph</small>}
      {metric() !== "seconds" && !measured() ? (
        <small class="split-empty">
          No distance recorded for this session.
        </small>
      ) : (
        <div
          class="split-plot"
          role="group"
          tabindex="0"
          aria-label={names[metric()]}
        >
          {props.rows.map((row, i) => {
            const amount = () => values()[i];
            const value = () => splitLabel(amount(), metric());
            const label = () =>
              row.from +
              "–" +
              row.to +
              " · " +
              (amount() === null
                ? row.meters === 0
                  ? "No pace at zero distance"
                  : "No measured distance"
                : value() + " " + units[metric()]);
            return (
              <div
                class="split-column"
                role="img"
                aria-label={label()}
                title={label()}
              >
                <div>{value()}</div>
                <div
                  class={
                    amount() === null ? "split-track split-gap" : "split-track"
                  }
                >
                  <i
                    style={{ height: (100 * (amount() ?? 0)) / peak() + "%" }}
                  />
                </div>
                <time>{row.from.slice(0, 5)}</time>
              </div>
            );
          })}
        </div>
      )}
      {metric() !== "seconds" &&
        measured() &&
        values().some((n) => n === null) && (
          <small>
            {metric() === "pace"
              ? "Pace needs a positive measured distance."
              : "Striped intervals have no measured distance."}
          </small>
        )}
      {(metric() === "speed" || metric() === "pace") && props.partial && (
        <small>GPS gaps may affect these estimates.</small>
      )}
    </>
  );
}

export default function Splits(props: {
  entry: Pick<
    CareFields,
    "splits" | "startTime" | "seconds" | "distanceSource"
  >;
  dayMetric?: Metric;
  dayPeak?: number;
}) {
  const [expanded, expand] = createSignal(false);
  const rows = createMemo(() => {
    const { startTime, seconds, splits } = props.entry;
    return startTime && seconds && splits
      ? splitRows(startTime, seconds, splits)
      : [];
  });
  return (
    <>
      {rows().length > 0 && (
        <div class="walk-splits">
          <Show keyed when={props.dayMetric}>
            {(base) => (
              <>
                <div class="split-caption">5-minute splits</div>
                <Bars
                  rows={rows()}
                  base={base}
                  peak={props.dayPeak}
                  partial={props.entry.distanceSource === "partial"}
                />
              </>
            )}
          </Show>
          <details onToggle={(e) => expand(e.currentTarget.open)}>
            <summary>
              {props.dayMetric
                ? "Exact times and distances"
                : "5-minute splits · " + rows().length}
            </summary>
            {expanded() && (
              <>
                {!props.dayMetric && (
                  <Bars
                    rows={rows()}
                    partial={props.entry.distanceSource === "partial"}
                  />
                )}
                <table>
                  <thead>
                    <tr>
                      <th>Local time</th>
                      <th>Elapsed</th>
                      <th>Miles</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows().map((row) => (
                      <tr>
                        <td>
                          {row.from}–{row.to}
                        </td>
                        <td>{duration(row.seconds).slice(3)}</td>
                        <td>{row.meters === null ? "—" : miles(row.meters)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <small>
                  {props.entry.distanceSource === "partial"
                    ? "GPS was interrupted. "
                    : ""}
                  A dash means no measured distance.
                </small>
              </>
            )}
          </details>
        </div>
      )}
    </>
  );
}
