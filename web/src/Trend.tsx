import { createMemo, createSignal, createEffect } from "solid-js";
import { watch } from "./reactive";
import type { Moment } from "./memoryData";
import { PhotoCarousel, type ProfilePhotos } from "./PhotoCarousel";
import { samples, type ChartPoint, type Picture } from "./playback";
import { Trace } from "./Trace";
import { preset, dayNumber, type WindowDays } from "./dates";
import { Graph } from "./Graph";
import { CaretDownIcon, ArrowsOutSimpleIcon } from "./icons";
import { type Reading, trendData } from "./data";
const windows = [
  [1, "Last month"],
  [3, "Last 3 months"],
  [6, "Last 6 months"],
  [12, "Last year"],
  [0, "All time"],
] as const;
export default function Trend(props: {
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
  reportRange?: {
    current: WindowDays | undefined;
  };
}) {
  const events = createMemo(() => props.events ?? []);
  const [expanded, setExpanded] = createSignal(false);
  const [requestedRange, setRange] = createSignal(6);
  const [filterPhotos, setFilterPhotos] = createSignal(false);
  const photoRange = createMemo(() =>
    filterPhotos() && requestedRange()
      ? preset(
          {
            start: -Infinity,
            end: dayNumber(new Date()),
          },
          requestedRange(),
        )
      : undefined,
  );
  // Temporarily show an older photo's reading without losing the chosen range.
  const recent = createMemo(() => trendData(props.rows, requestedRange()));
  const range = createMemo(() =>
    !filterPhotos() &&
    props.highlight &&
    (props.highlight.row
      ? !recent().includes(props.highlight.row)
      : !recent().includes(props.highlight.before.row))
      ? 0
      : requestedRange(),
  );
  const visible = createMemo(() =>
    samples(range() === requestedRange() ? recent() : props.rows),
  );
  // A photo can fall just inside the filter, before the first reading.
  const first = createMemo(() => visible()[0]);
  const last = createMemo(() => visible().at(-1));
  createEffect(
    watch(() => [range(), props.reportRange, visible()]),
    ([months, ref, rows]) => {
      if (ref)
        ref.current = months
          ? preset(
              {
                start: -Infinity,
                end: dayNumber(new Date()),
              },
              months,
            )
          : rows.length
            ? {
                start: rows[0].day,
                end: rows.at(-1)!.day,
              }
            : undefined;
    },
  );
  return (
    <>
      <section class="trend" aria-label="Weight trend">
        <div class="select range">
          <span>{windows.find((w) => w[0] === range())?.[1]}</span>
          <CaretDownIcon weight="bold" />
          <select
            aria-label="Trend range"
            value={range()}
            onChange={(e) => {
              props.onBrowse();
              setFilterPhotos(true);
              setRange(Number(e.target.value));
            }}
          >
            {windows.map(([v, t]) => (
              <option value={v}>{t}</option>
            ))}
          </select>
        </div>
        <div class="graph-preview">
          {first() && last() ? (
            <div class="plot" aria-hidden="true">
              <div class="graph-area">
                <Trace
                  compact
                  data={visible()}
                  events={events()}
                  active={props.highlight}
                  w={{
                    start: Math.min(
                      first().day,
                      props.highlight?.day ?? first().day,
                    ),
                    end: last()!.day,
                  }}
                />
              </div>
            </div>
          ) : (
            <small>No entries in this range</small>
          )}
          <button
            class="expand-graph"
            aria-label="Open full screen graph"
            aria-haspopup="dialog"
            onClick={() => setExpanded(true)}
          >
            <ArrowsOutSimpleIcon />
          </button>
        </div>
        {expanded() && props.rows.length > 0 && (
          <Graph
            events={events()}
            rows={props.rows}
            months={range()}
            initialPhoto={props.preview ?? props.displayed}
            initialReading={props.highlight?.row?.id}
            add={props.add}
            photos={props.photos}
            choose={props.choose}
            edit={props.edit}
            present={props.present}
            close={() => setExpanded(false)}
            title={props.title}
          />
        )}
      </section>
      <PhotoCarousel
        rows={props.rows}
        photos={props.photos}
        range={photoRange()}
        selected={props.preview}
        onDisplay={props.onDisplay}
        onBrowse={props.onBrowse}
      />
    </>
  );
}
