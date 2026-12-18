import { markers, type Moment } from "./memoryData";
import { PhotoCarousel, type ProfilePhotos } from "./PhotoCarousel";
import { samples, type ChartPoint, type Picture } from "./playback";
import {
  Area,
  ReferenceDot,
  ReferenceLine,
  AreaChart,
  XAxis,
  YAxis,
  ResponsiveContainer,
} from "recharts";
import { useMemo, useState, useEffect } from "react";
import { preset, dayNumber, type WindowDays } from "./dates";
import { Graph } from "./Graph";
import { CaretDownIcon, ArrowsOutSimpleIcon } from "@phosphor-icons/react";
import { type Reading, trendData } from "./data";
const windows = [
  [1, "Last month"],
  [3, "Last 3 months"],
  [6, "Last 6 months"],
  [12, "Last year"],
  [0, "All time"],
] as const;
export default function Trend({
  events = [],
  rows,
  photos,
  reportRange,
  add,
  preview,
  displayed,
  onDisplay,
  highlight,
  onBrowse,
  choose,
  edit,
  present,
  title,
}: {
  events?: Moment[];
  rows: Reading[];
  photos: ProfilePhotos;
  preview?: Picture;
  displayed?: Picture;
  onDisplay?: (photo?: Picture) => void;
  highlight?: ChartPoint;
  add: (day: string) => void;
  onBrowse: (photo?: Picture) => void;
  title: string;
  choose: (r: Reading) => void;
  edit: (r: Reading) => void;
  present: (range: WindowDays) => void;
  reportRange?: { current: WindowDays | undefined };
}) {
  const [expanded, setExpanded] = useState(false);
  const [requestedRange, setRange] = useState(6);
  const [filterPhotos, setFilterPhotos] = useState(false);
  const photoRange =
    filterPhotos && requestedRange
      ? preset({ start: -Infinity, end: dayNumber(new Date()) }, requestedRange)
      : undefined;
  // Temporarily show an older photo's reading without losing the chosen range.
  const recent = useMemo(
    () => trendData(rows, requestedRange),
    [rows, requestedRange],
  );
  const range =
    !filterPhotos &&
    highlight &&
    (highlight.row
      ? !recent.includes(highlight.row)
      : !recent.includes(highlight.before.row))
      ? 0
      : requestedRange;
  const visible = useMemo(
    () => samples(range === requestedRange ? recent : rows),
    [rows, range, recent, requestedRange],
  );
  // A photo just inside the chosen window can precede its first real reading.
  const data =
    filterPhotos &&
    highlight &&
    !highlight.row &&
    !recent.includes(highlight.before.row)
      ? [highlight, ...visible]
      : visible;
  useEffect(() => {
    if (reportRange)
      reportRange.current = range
        ? preset({ start: -Infinity, end: dayNumber(new Date()) }, range)
        : visible.length
          ? { start: visible[0].day, end: visible.at(-1)!.day }
          : undefined;
  }, [range, reportRange, visible]);
  const vals = data.map((p) => p.y);
  const min = Math.floor(Math.min(...vals)),
    max = Math.ceil(Math.max(...vals));
  const lo = min === max ? min - 1 : min,
    hi = min === max ? max + 1 : max;
  return (
    <>
      <section className="trend" aria-label="Weight trend">
        <div className="select range">
          <span>{windows.find((w) => w[0] === range)?.[1]}</span>
          <CaretDownIcon weight="bold" />
          <select
            aria-label="Trend range"
            value={range}
            onChange={(e) => {
              onBrowse();
              setFilterPhotos(true);
              setRange(Number(e.target.value));
            }}
          >
            {windows.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="graph-preview">
          {data.length ? (
            <div className="plot">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={data}
                  margin={{ top: 9, right: 8, bottom: 8, left: 0 }}
                  accessibilityLayer={false}
                >
                  <XAxis
                    hide
                    dataKey="x"
                    type="number"
                    domain={["dataMin", "dataMax"]}
                  />
                  <YAxis
                    width={27}
                    domain={[lo, hi]}
                    interval={0}
                    tickCount={4}
                    tickLine={false}
                    axisLine={{ stroke: "var(--line)" }}
                    tick={{ fill: "var(--muted)", fontSize: 13 }}
                    allowDecimals={false}
                  />
                  <Area
                    type="linear"
                    dataKey="y"
                    stroke="var(--mint)"
                    strokeWidth={2}
                    fill="var(--mint)"
                    fillOpacity={0.025}
                    dot={
                      data.length < 34
                        ? { r: 2.8, fill: "var(--mint)", strokeWidth: 0 }
                        : false
                    }
                    activeDot={{
                      r: 5,
                      fill: "var(--mint)",
                      stroke: "var(--bg)",
                    }}
                    isAnimationActive={false}
                  />
                  {markers(events, visible).map(({ day, x }) => (
                    <ReferenceLine
                      key={day}
                      x={x}
                      className="event-line"
                      stroke="var(--pale)"
                      strokeDasharray="4 3"
                    />
                  ))}
                  {highlight && (
                    <ReferenceDot
                      className="photo-point"
                      x={highlight.x}
                      y={highlight.y}
                      r={6}
                      fill={highlight.row ? "var(--mint)" : "var(--bg)"}
                      stroke={highlight.row ? "var(--bg)" : "var(--mint)"}
                      strokeWidth={2}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <small>No entries in this range</small>
          )}
          <button
            className="expand-graph"
            aria-label="Open full screen graph"
            aria-haspopup="dialog"
            onClick={() => setExpanded(true)}
          >
            <ArrowsOutSimpleIcon />
          </button>
        </div>
        {expanded && rows.length > 0 && (
          <Graph
            events={events}
            rows={rows}
            months={range}
            initialPhoto={preview ?? displayed}
            initialReading={highlight?.row?.id}
            add={add}
            photos={photos}
            choose={choose}
            edit={edit}
            present={present}
            close={() => setExpanded(false)}
            title={title}
          />
        )}
      </section>
      <PhotoCarousel
        rows={rows}
        photos={photos}
        range={photoRange}
        selected={preview}
        onDisplay={onDisplay}
        onBrowse={onBrowse}
      />
    </>
  );
}
