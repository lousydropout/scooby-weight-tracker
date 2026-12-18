import { createMemo, createSignal } from "solid-js";
import { duration, miles, type CareFields } from "./care";
import "./splits.css";

export function splitRows(
  time: string,
  seconds: number,
  splits: NonNullable<CareFields["splits"]>,
) {
  const [hour, minute] = time.split(":").map(Number);
  let clock = hour * 3600 + minute * 60 + splits.second;
  const end = clock + seconds;
  return splits.meters.map((meters) => {
    const from = clock;
    clock = Math.min(end, from + 300 - (from % 300));
    return {
      from: duration(from % 86400),
      to: duration(clock % 86400),
      seconds: clock - from,
      meters,
    };
  });
}
type Metric = "seconds" | "meters";
type Row = ReturnType<typeof splitRows>[number];

function Bars(props: { rows: Row[]; metric: Metric; peak?: number }) {
  const distance = createMemo(() => props.metric === "meters");
  const peak = createMemo(() =>
    distance()
      ? (props.peak ?? Math.max(1, ...props.rows.map((r) => r.meters ?? 0)))
      : 300,
  );
  const missing = createMemo(
    () => distance() && props.rows.every((r) => r.meters === null),
  );
  return (
    <>
      {missing() ? (
        <small class="split-empty">
          No distance recorded for this session.
        </small>
      ) : (
        <div
          class="split-plot"
          role="group"
          tabindex="0"
          aria-label={
            distance()
              ? "Distance per 5-minute split in miles"
              : "Duration per 5-minute split in minutes and seconds"
          }
        >
          {props.rows.map((row) => {
            const amount = () => row[props.metric];
            const value = () =>
              distance()
                ? row.meters === null
                  ? "—"
                  : miles(row.meters)
                : duration(row.seconds).slice(3);
            const label = () =>
              row.from +
              "–" +
              row.to +
              " · " +
              (amount() === null
                ? "No measured distance"
                : value() + (distance() ? " mi" : " elapsed"));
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
      {distance() &&
        !missing() &&
        props.rows.some((r) => r.meters === null) && (
          <small>Striped intervals have no measured distance.</small>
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
  const [metric, select] = createSignal<Metric>("seconds");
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
          {props.dayMetric && (
            <>
              <div class="split-caption">
                5-minute splits ·{" "}
                {props.dayMetric === "meters" ? "Miles" : "Minutes & seconds"}
              </div>
              <Bars
                rows={rows()}
                metric={props.dayMetric}
                peak={props.dayPeak}
              />
            </>
          )}
          <details onToggle={(e) => expand(e.currentTarget.open)}>
            <summary>
              {props.dayMetric
                ? "Exact times and distances"
                : "5-minute splits · " + rows().length}
            </summary>
            {expanded() && (
              <>
                {!props.dayMetric && (
                  <>
                    <div
                      class="split-controls"
                      role="group"
                      aria-label="Split chart metric"
                    >
                      <button
                        type="button"
                        aria-pressed={metric() === "meters" ? "true" : "false"}
                        onClick={() => select("meters")}
                      >
                        Distance (mi)
                      </button>
                      <button
                        type="button"
                        aria-pressed={metric() === "seconds" ? "true" : "false"}
                        onClick={() => select("seconds")}
                      >
                        Duration (min:sec)
                      </button>
                    </div>
                    <Bars rows={rows()} metric={metric()} />
                  </>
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
