import { markers, type Moment } from "./memoryData";
import { useId } from "react";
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
export function Trace({
  data,
  events = [],
  points = data,
  w,
  active,
  through,
  average = [],
  baseline,
  animate = false,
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
}) {
  const fill = useId();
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
    if (before.day < w.start) path.unshift(edge(w.start));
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
  return (
    <>
      {markers(events, points)
        .filter((p) => p.x >= w.start && p.x < w.end + 1)
        .map((p) => (
          <span
            key={p.day}
            className="event-pin"
            aria-hidden="true"
            style={{ left: x(p) + "%" }}
          />
        ))}
      {last && (
        <>
          {[2, 1, 0, -1, -2].map((i) => (
            <div
              key={i}
              className="gridline"
              style={{ top: 50 - (i / 4.6) * 100 + "%" }}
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
                <stop stopColor="var(--mint)" stopOpacity=".24" />
                <stop offset="100%" stopColor="var(--mint)" stopOpacity=".01" />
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
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
            >
              <polyline
                vectorEffect="non-scaling-stroke"
                points={(drawing ? line.slice(0, -1) : line).join(" ")}
              />
              {drawing && (
                <polyline
                  className="new-segment"
                  key={active?.row?.id}
                  pathLength="1"
                  vectorEffect="non-scaling-stroke"
                  points={line.slice(-2).join(" ")}
                />
              )}
            </g>
            {average.length > 1 && (
              <polyline
                className="moving-average"
                vectorEffect="non-scaling-stroke"
                fill="none"
                stroke="var(--pale)"
                strokeWidth="2.5"
                strokeDasharray="6 4"
                points={average.map((p) => x(p) + "," + y(p)).join(" ")}
              />
            )}
          </svg>
          {start && (
            <span
              className="graph-dot baseline-estimate"
              style={{ left: x(start) + "%", top: y(start) + "%" }}
            />
          )}
          {data.length < 55 &&
            shown.map((p) => (
              <span
                key={p.row.id}
                className="graph-dot"
                style={{ left: x(p) + "%", top: y(p) + "%" }}
              />
            ))}
          {active && (
            <div
              className={estimate ? "graph-focus estimated" : "graph-focus"}
              style={{ left: x(active) + "%" }}
            >
              <span className="graph-dot" style={{ top: y(active) + "%" }} />
            </div>
          )}
        </>
      )}
      <div className="row spread graph-labels">
        <span>{label(w.start)}</span>
        {w.end !== w.start && <span>{label(w.end)}</span>}
      </div>
    </>
  );
}
