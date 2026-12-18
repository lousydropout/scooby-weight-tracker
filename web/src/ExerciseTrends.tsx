import { createMemo, createSignal } from "solid-js";
import { type Activity } from "./activity";
import { type Entry, duration, miles } from "./care";
import { dayDate } from "./gallery";
import { compareWeeks, rolling, timeline } from "./exerciseInsights";
import "./exercise-insights.css";

const short = (day: string) =>
  dayDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
function range(start: string, end: string) {
  if (start === end) return short(start);
  return (
    short(start) +
    "–" +
    (start.slice(0, 7) === end.slice(0, 7) ? Number(end.slice(-2)) : short(end))
  );
}

export function DailyTimeline(props: {
  sessions: Entry[];
  metric: "meters" | "seconds";
}) {
  const [compare, setCompare] = createSignal(false);
  const layout = createMemo(() => timeline(props.sessions));
  const onClock = () => layout().available && !compare();
  const maximum = createMemo(() =>
    Math.max(1, ...props.sessions.map((e) => e[props.metric] ?? 0)),
  );
  return (
    <div class="session-bars" role="group" aria-label="Session totals">
      {layout().available && (
        <div class="activity-tabs" role="group" aria-label="Session view">
          <button
            aria-pressed={onClock() ? "true" : "false"}
            onClick={() => setCompare(false)}
          >
            Timeline
          </button>
          <button
            aria-pressed={compare() ? "true" : "false"}
            onClick={() => setCompare(true)}
          >
            Totals
          </button>
        </div>
      )}
      {onClock() && (
        <div class="clock-scale">
          <small>{layout().start}</small>
          <small>{layout().end}</small>
        </div>
      )}
      {layout().rows.map(({ entry: e, slot }, index) => {
        const time = e.startTime || "Session " + (index + 1);
        const total = () =>
          props.metric === "seconds"
            ? duration(e.seconds!)
            : e.meters == null
              ? "—"
              : miles(e.meters) + " mi";
        return (
          <button
            class="session-bar"
            aria-label={
              e.title +
              " · " +
              time +
              " · " +
              total() +
              (slot ? " · ends " + slot.end : "")
            }
            onClick={() => {
              const target = document.getElementById("exercise-" + e.id);
              target?.focus({ preventScroll: true });
              target?.scrollIntoView({ block: "start" });
            }}
          >
            <span>{time}</span>
            {onClock() && !slot ? (
              <small>Time unknown</small>
            ) : (
              <span class="session-track">
                <i
                  style={
                    onClock() && slot
                      ? {
                          "margin-left": slot.left + "%",
                          width: slot.width + "%",
                          "min-width": "3px",
                        }
                      : {
                          width:
                            (100 * (e[props.metric] ?? 0)) / maximum() + "%",
                        }
                  }
                />
              </span>
            )}
            <span>{total()}</span>
          </button>
        );
      })}
      <small>
        {props.sessions.some((e) => e.splits)
          ? "Tap a session for its 5-minute splits."
          : "Tap a session for details."}
      </small>
    </div>
  );
}
export function WeekComparison(props: {
  data: Activity;
  day: string;
  today: string;
}) {
  const weeks = createMemo(() =>
    compareWeeks(props.data, props.day, props.today),
  );
  return (
    <section class="exercise-trends" aria-label="Weekly comparison">
      <h3>Week vs. last week</h3>
      {weeks().size < 7 && (
        <small>Same weekdays through {short(weeks().current.end)}</small>
      )}
      <table>
        <thead>
          <tr>
            <th>Dates</th>
            <th>Active</th>
            <th>Time</th>
            <th>Miles</th>
          </tr>
        </thead>
        <tbody>
          {[weeks().current, weeks().previous].map((w) => (
            <tr>
              <th scope="row">{range(w.start, w.end)}</th>
              <td>
                {w.active}/{weeks().size}
              </td>
              {w.count ? (
                <>
                  <td>{duration(w.seconds)}</td>
                  <td>{w.distance}</td>
                </>
              ) : (
                <td colspan={2}>No sessions</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {[weeks().current, weeks().previous].some(
        (w) => w.partial || w.missing,
      ) && <small>Miles include measured distance only.</small>}
    </section>
  );
}
export function DailyAverages(props: { data: Activity; through: string }) {
  const [size, choose] = createSignal<7 | 30>(7);
  const stats = createMemo(() => rolling(props.data, props.through, size()));
  const window = () => stats().current;
  const change = () => stats().change;
  return (
    <section class="exercise-trends" aria-label="Daily averages">
      <div class="row spread">
        <h3>Daily averages</h3>
        <div class="activity-tabs" role="group" aria-label="Average period">
          {([7, 30] as const).map((n) => (
            <button
              aria-pressed={size() === n ? "true" : "false"}
              onClick={() => choose(n)}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      <small>{range(window().start, window().end)} · Includes days off</small>
      {window().count > 0 && (
        <div class="daily-means">
          <div>
            <small>Time</small>
            <b>{duration(window().secondsPerDay)}</b>
          </div>
          <div>
            <small>Recorded mi</small>
            <b>{window().milesPerDay}</b>
          </div>
          <div>
            <small>Active days</small>
            <b>
              {window().active}/{size()}
            </b>
          </div>
        </div>
      )}
      {!window().count && <p>No sessions in these {size()} days.</p>}
      <div
        class="active-strip"
        role="img"
        aria-label={
          "Active dates · " +
          (window()
            .days.filter((d) => d.active)
            .map((d) => short(d.day))
            .join(", ") || "None")
        }
      >
        {window().days.map((d) => (
          <i title={short(d.day)} class={d.active ? "active" : ""} />
        ))}
      </div>
      <small>
        {change() === 0
          ? "Same number of active days as"
          : Math.abs(change()) +
            (change() > 0 ? " more" : " fewer") +
            " active day" +
            (Math.abs(change()) === 1 ? "" : "s") +
            " than"}{" "}
        the previous {size()} days.
      </small>
    </section>
  );
}
