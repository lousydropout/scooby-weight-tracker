import { useId } from "react";
import { weightText } from "./data";
import { days, type WindowDays } from "./dates";
import type { Sample } from "./playback";
function label(day: number) {
  return new Date(day * 86400000).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "2-digit",
  });
}

export const horizontal = (p: Sample, w: WindowDays) =>
  ((p.x - w.start) / days(w)) * 100;

// Both modes use the same scale. Keep all points in the domain during playback,
// but only draw the prefix through the currently visible reading.
export function Trace({
  data,
  w,
  active,
  through = data.length - 1,
  animate = false,
}: {
  data: Sample[];
  w: WindowDays;
  active?: Sample;
  through?: number;
  animate?: boolean;
}) {
  const fill = useId();
  const shown = data.slice(0, through + 1);
  const values = data.map((p) => p.y);
  const low = Math.min(...values),
    high = Math.max(...values);
  const step = Math.max(0.1, Math.ceil(((high - low) * 10) / 4) / 10);
  const mid = (low + high) / 2;
  const y = (p: Sample) => 50 - ((p.y - mid) / (step * 4.6)) * 100;
  const x = (p: Sample) => horizontal(p, w);
  const line = shown.map((p) => x(p) + "," + y(p));
  const last = shown[shown.length - 1];
  const drawing = animate && line.length > 1;
  return (
    <>
      {active && last && (
        <>
          {[2, 1, 0, -1, -2].map((i) => (
            <div
              key={i}
              className="gridline"
              style={{ top: 50 - (i / 4.6) * 100 + "%" }}
            >
              <span>{weightText(mid + step * i)}</span>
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
                x(shown[0]) + ",100 " + line.join(" ") + " " + x(last) + ",100"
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
                  key={last.row.id}
                  pathLength="1"
                  vectorEffect="non-scaling-stroke"
                  points={line.slice(-2).join(" ")}
                />
              )}
            </g>
          </svg>
          {data.length < 55 &&
            shown.map((p) => (
              <span
                key={p.row.id}
                className="graph-dot"
                style={{ left: x(p) + "%", top: y(p) + "%" }}
              />
            ))}
          <div className="graph-focus" style={{ left: x(active) + "%" }}>
            <span className="graph-dot" style={{ top: y(active) + "%" }} />
          </div>
        </>
      )}
      <div className="row spread graph-labels">
        <span>{label(w.start)}</span>
        {w.end !== w.start && <span>{label(w.end)}</span>}
      </div>
    </>
  );
}
