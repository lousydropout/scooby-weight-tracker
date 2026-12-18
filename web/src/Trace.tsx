import { createUniqueId } from "solid-js";
import { markers, type Moment } from "./memoryData";
import { chartWeight, type ChartPoint, type Sample } from "./playback";
import { days, type WindowDays } from "./dates";
function label(day: number) {
  return new Date(day * 86400000).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "2-digit",
  });
}
export const horizontal = (p: Pick<Sample, "x">, w: WindowDays) =>
  ((p.x - w.start) / days(w)) * 100;

// Both modes use the same scale. Keep all points in the domain during playback,
// but only draw the prefix through the currently visible reading.
function draw(
  propsFill: string,
  {
    data,
    events = [],
    points = data,
    w,
    active,
    through,
    average = [],
    baseline,
    animate = false,
    compact = false,
  }: {
    data: Sample[];
    events?: Moment[];
    points?: Sample[];
    w: WindowDays;
    active?: ChartPoint;
    through?: number;
    average?: Pick<Sample, "x" | "y">[];
    baseline?: ChartPoint;
    animate?: boolean;
    compact?: boolean;
  },
) {
  const fill = propsFill;
  const shown = through === undefined ? data : data.slice(0, through + 1);
  const estimate = active && !active.row ? active : undefined;
  const path: Pick<Sample, "x" | "y">[] = [...shown];
  if (estimate) {
    const { before, after } = estimate;
    // Clip the interpolated segment at the viewport edges. Synthetic
    // endpoints are only used to draw the line, never as tappable readings.
    const edge = (x: number) => ({
      x,
      y:
        before.y +
        ((after.y - before.y) * (x - before.x)) / (after.x - before.x),
    });
    if (before.day < w.start) path.unshift(compact ? estimate : edge(w.start));
    if (through !== undefined) path.push(estimate);
    else if (after.day > w.end) path.push(edge(w.end + 1));
  }
  const start = baseline && !baseline.row && !estimate ? baseline : undefined;
  if (start) path.unshift(start);
  const values = [...(through === undefined ? path : data), ...average].map(
    (p) => p.y,
  );
  const low = Math.min(...values),
    high = Math.max(...values);
  const step = Math.max(0.1, Math.ceil(((high - low) * 10) / 4) / 10);
  const mid = (low + high) / 2;
  const y = (p: Pick<Sample, "y">) => 50 - ((p.y - mid) / (step * 4.6)) * 100;
  const x = (p: Pick<Sample, "x">) => horizontal(p, w);
  const line = path.map((p) => x(p) + "," + y(p));
  const last = path[path.length - 1];
  const drawing = animate && line.length > 1;
  const eventsInRange = markers(events, points).filter(
    (p) => p.x >= w.start && p.x < w.end + 1,
  );
  return (
    <>
      {!compact &&
        eventsInRange.map((p) => (
          <span
            class="event-pin"
            aria-hidden="true"
            style={{
              left: x(p) + "%",
            }}
          />
        ))}
      {last && (
        <>
          {[2, 1, 0, -1, -2].map((i) => (
            <div
              class="gridline"
              style={{
                top: 50 - (i / 4.6) * 100 + "%",
              }}
            >
              <span>{chartWeight(mid + step * i)}</span>
            </div>
          ))}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={fill} x2="0%" y2="100%">
                <stop stop-color="var(--mint)" stop-opacity=".24" />
                <stop
                  offset="100%"
                  stop-color="var(--mint)"
                  stop-opacity=".01"
                />
              </linearGradient>
            </defs>
            <polygon
              fill={"url(#" + fill + ")"}
              points={
                x(path[0]) + ",100 " + line.join(" ") + " " + x(last) + ",100"
              }
            />
            <g
              stroke="var(--mint)"
              stroke-width="2"
              stroke-linejoin="round"
              stroke-linecap="round"
              fill="none"
            >
              <polyline
                vector-effect="non-scaling-stroke"
                points={(drawing ? line.slice(0, -1) : line).join(" ")}
              />
              {drawing && (
                <polyline
                  class="new-segment"
                  pathLength="1"
                  vector-effect="non-scaling-stroke"
                  points={line.slice(-2).join(" ")}
                />
              )}
            </g>
            {average.length > 1 && (
              <polyline
                class="moving-average"
                vector-effect="non-scaling-stroke"
                fill="none"
                stroke="var(--pale)"
                stroke-width="2.5"
                stroke-dasharray="6 4"
                points={average.map((p) => x(p) + "," + y(p)).join(" ")}
              />
            )}
            {compact &&
              eventsInRange.map((p) => (
                <g class="event-line">
                  <line
                    x1={x(p)}
                    x2={x(p)}
                    y1="0"
                    y2="100"
                    stroke="var(--pale)"
                    stroke-dasharray="4 3"
                    vector-effect="non-scaling-stroke"
                  />
                </g>
              ))}
          </svg>
          {start && (
            <span
              class="graph-dot baseline-estimate"
              style={{
                left: x(start) + "%",
                top: y(start) + "%",
              }}
            />
          )}
          {data.length < (compact ? 34 : 55) &&
            shown.map((p) => (
              <span
                class="graph-dot"
                style={{
                  left: x(p) + "%",
                  top: y(p) + "%",
                }}
              />
            ))}
          {active && (
            <div
              class={estimate ? "graph-focus estimated" : "graph-focus"}
              style={{
                left: x(active) + "%",
              }}
            >
              <span
                class={compact ? "graph-dot photo-point" : "graph-dot"}
                style={{
                  top: y(active) + "%",
                }}
              />
            </div>
          )}
        </>
      )}
      {!compact && (
        <div class="row spread graph-labels">
          <span>{label(w.start)}</span>
          {w.end !== w.start && <span>{label(w.end)}</span>}
        </div>
      )}
    </>
  );
}
export function Trace(props: Parameters<typeof draw>[1]) {
  const fill = createUniqueId();
  return <>{draw(fill, props)}</>;
}
