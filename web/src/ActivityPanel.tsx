import { useEffect, useMemo, useState } from "react";
import {
  CaretLeftIcon,
  CaretRightIcon,
  FireIcon,
  FootprintsIcon,
  TimerIcon,
  TargetIcon,
  CheckIcon,
  CalendarDotsIcon,
  TrophyIcon,
} from "@phosphor-icons/react";
import {
  type Activity,
  type Goals,
  type Period,
  periodData,
  progress,
  minutes,
} from "./activity";
import {
  duration,
  miles,
  exerciseSummary,
  reminders,
  type Entry,
} from "./care";
import { dayInput, parseDay } from "./dates";
import { formatDay, type Reading } from "./data";
import { dayDate, type PhotoMeta } from "./gallery";
import { thumbnailCache } from "./thumbnails";
import Splits from "./Splits";
import { Viewer, ordered } from "./PhotoViewer";
import { Sheet } from "./Sheet";
import * as api from "./api";
import "./gallery.css";
import "./activity.css";
import { exerciseInfo } from "./timeline";

type Shared = {
  data: Activity;
  today: string;
  goals: Goals;
  profile: string;
  title: string;
  authFailed: (e: unknown) => boolean;
  onGoals: (goals: Goals) => void;
  health: () => void;
};
const date = (day: string) => formatDay(dayDate(day));
const short = (day: string) =>
  dayDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");

function GoalsButton({ goals, profile, title, authFailed, onGoals }: Shared) {
  const [edit, open] = useState(false);
  return (
    <>
      <button
        className="link goal-edit"
        aria-haspopup="dialog"
        onClick={() => open(true)}
      >
        <TargetIcon />
        {goals.minutes || goals.hundredths ? "Edit goals" : "Set goals"}
      </button>
      {edit && (
        <GoalForm
          {...{ goals, profile, title, authFailed, onGoals }}
          close={() => open(false)}
        />
      )}
    </>
  );
}
function GoalForm({
  goals,
  profile,
  title,
  authFailed,
  onGoals,
  close,
}: Pick<Shared, "goals" | "profile" | "title" | "authFailed" | "onGoals"> & {
  close: () => void;
}) {
  const [original] = useState(goals);
  const [distance, setDistance] = useState(
    original.hundredths ? String(original.hundredths / 100) : "",
  );
  const [time, setTime] = useState(
    original.minutes ? String(original.minutes) : "",
  );
  const [busy, wait] = useState(false),
    [error, report] = useState("");
  const [id] = useState(() => crypto.randomUUID());
  const hundredths = Math.round(Number(distance) * 100);
  const changed =
    original.hundredths !== hundredths || Number(time) !== original.minutes;
  async function save() {
    if (!changed || busy) return;
    wait(true);
    try {
      onGoals(
        await api.setGoals(
          profile,
          { version: original.version, hundredths, minutes: Number(time) },
          id,
        ),
      );
      close();
    } catch (e) {
      if (!authFailed(e)) report((e as Error).message);
      wait(false);
    }
  }
  return (
    <Sheet
      title="Daily activity goals"
      busy={busy}
      dirty={changed}
      close={close}
    >
      <p>
        Everyone sees the same goals for {title}. Set either or both. Leave a
        field blank to turn it off.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label>
          Distance (miles)
          <input
            type="number"
            min="0.01"
            max="621"
            step="0.01"
            placeholder="Optional"
            inputMode="decimal"
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
          />
        </label>
        <label>
          Time (minutes)
          <input
            type="number"
            min="1"
            max="1440"
            step="1"
            placeholder="Optional"
            inputMode="numeric"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={!changed || busy}>
          {busy ? "Saving…" : "Save goals"}
        </button>
        {(original.hundredths > 0 || original.minutes > 0) && (
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => {
              setDistance("");
              setTime("");
            }}
          >
            Clear both fields
          </button>
        )}
      </form>
    </Sheet>
  );
}
function Ring({
  value,
  label,
  target,
  ratio,
  second = false,
}: {
  value: string;
  label: string;
  target: number;
  ratio?: number;
  second?: boolean;
}) {
  const Icon = second ? TimerIcon : FootprintsIcon;
  return (
    <div className={"goal-stat" + (second ? " time-goal" : "")}>
      <span
        className="goal-ring"
        role="img"
        aria-label={
          ratio === undefined
            ? label + " goal off"
            : label + " goal " + Math.floor(ratio * 100) + "%"
        }
      >
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="20" stroke="var(--line)" />
          {!!ratio && (
            <circle
              cx="24"
              cy="24"
              r="20"
              pathLength="100"
              transform="rotate(-90 24 24)"
              stroke="currentColor"
              strokeLinecap="round"
              strokeDasharray={ratio * 100 + " 100"}
            />
          )}
        </svg>
        {ratio === 1 ? <CheckIcon weight="bold" /> : <Icon weight="duotone" />}
      </span>
      <span>
        <strong>{value}</strong>
        <small>
          {target ? "of " + target + " " : ""}
          {label}
        </small>
      </span>
    </div>
  );
}
function Photos({
  images,
  profile,
  rows,
  birthday,
  edit,
}: {
  images: PhotoMeta[];
  profile: string;
  rows: Reading[];
  birthday?: string;
  edit: (p: PhotoMeta) => void;
}) {
  const [view, show] = useState<PhotoMeta>();
  const load = useMemo(() => thumbnailCache(profile), [profile]);
  const list = useMemo(() => ordered(images).reverse(), [images]);
  const latest = useMemo(() => list.slice(0, 4), [list]);
  const [urls, set] = useState<Record<string, string | null>>({});
  useEffect(() => {
    const off = latest.map((i) =>
      load(i, (src) =>
        set((prev) => ({ ...prev, [i.id + "/" + i.version]: src })),
      ),
    );
    return () => off.forEach((fn) => fn());
  }, [latest, load]);
  if (!list.length) return null;
  return (
    <div className="recent-shots">
      <h3>Recent photos</h3>
      <div>
        {latest.map((i) => {
          const src = urls[i.id + "/" + i.version];
          return (
            <button
              key={i.id}
              onClick={() => show(i)}
              aria-label={
                "View photo · " +
                date(i.day) +
                (i.caption ? " · " + i.caption : "")
              }
            >
              {src ? (
                <img alt="" src={src} />
              ) : (
                <small>{src === null ? "Retry" : "…"}</small>
              )}
              <span>{short(i.day)}</span>
            </button>
          );
        })}
      </div>
      {view && (
        <Viewer
          {...{ profile, images, rows, birthday, edit }}
          initial={view}
          close={() => show(undefined)}
        />
      )}
    </div>
  );
}
export function Dashboard(
  props: Shared & {
    entries: Entry[];
    images: PhotoMeta[];
    birthday?: string;
    rows: Reading[];
    edit: (p: PhotoMeta) => void;
    analytics: () => void;
    timeline?: () => void;
    walk?: string;
  },
) {
  const { data, today, goals, entries, health, analytics } = props;
  const day = periodData(data, today, "Day"),
    week = periodData(data, today, "Week");
  const ring = progress(goals, day.meters, day.seconds);
  const due = reminders(entries);
  return (
    <section className="pet-overview" aria-label="Pet dashboard">
      <div className="daily-card">
        <div className="row spread">
          <h2>Today’s activity</h2>
          <GoalsButton {...props} />
        </div>
        <div className="rings">
          <Ring
            value={day.distance}
            label="miles"
            target={goals.hundredths / 100}
            ratio={ring.distance}
          />
          <Ring
            value={minutes(day.seconds)}
            label="min"
            target={goals.minutes}
            ratio={ring.time}
            second
          />
        </div>
        {day.partial + day.missing > 0 && (
          <small>
            {day.missing === day.count
              ? "No distance recorded today"
              : "Some distances are missing or partial"}
          </small>
        )}
        <button
          className="activity-more"
          onClick={analytics}
          aria-label="View exercise analytics"
        >
          <span>
            <FireIcon weight="fill" />
            {data.streak
              ? data.streak + "-day streak"
              : plural(week.count, "session")}
          </span>
          <span>
            {week.distance === "—"
              ? minutes(week.seconds) + " min"
              : week.distance + " mi"}{" "}
            this week <CaretRightIcon />
          </span>
        </button>
      </div>
      {props.timeline && (
        <button
          className="family-open"
          onClick={props.timeline}
          aria-label="Family timeline"
          aria-description={
            props.walk ? "Last walk · " + props.walk : undefined
          }
        >
          <span>
            Family timeline
            {props.walk && <small>Last walk · {props.walk}</small>}
          </span>
          <CaretRightIcon />
        </button>
      )}
      {!!due.length && (
        <div className="dash-due">
          <div className="row spread">
            <h3>Reminders</h3>
            <button className="link" onClick={health}>
              See all ({due.length})
            </button>
          </div>
          {due.slice(0, 2).map((e) => (
            <button key={e.id} onClick={health}>
              <b>{e.title}</b>
              <span className={e.due < today ? "late" : ""}>
                {e.due < today ? "Overdue · " : ""}
                {e.due === today ? "Today" : short(e.due)}
              </span>
            </button>
          ))}
        </div>
      )}
      <Photos {...props} />
    </section>
  );
}
export function ActivityPanel(props: Shared) {
  const { today, data, health } = props;
  const [period, setPeriod] = useState<Period>("Week");
  const [chosen, select] = useState("");
  const [metric, measure] = useState<"seconds" | "meters">("seconds");
  const day = chosen || today;
  const result = periodData(data, day, period);
  const { start, end, daily } = result;
  const maximum = Math.max(1, ...daily.map((d) => d[metric]));
  const first = data.sessions.at(-1)?.day ?? today;
  const caption =
    period === "Day"
      ? date(day)
      : period === "Week"
        ? short(start) + " – " + date(end)
        : dayDate(day).toLocaleDateString("en-US", {
            month: "long",
            year: "numeric",
          });
  function inspect(d: string) {
    select(d);
    setPeriod("Day");
    document
      .querySelector(".activity-panel")
      ?.scrollIntoView({ block: "start" });
  }
  const { longest, furthest } = data;
  return (
    <section className="activity-panel" aria-label="Exercise analytics">
      <div className="row spread">
        <h2>Exercise</h2>
        <GoalsButton {...props} />
      </div>
      <div className="activity-tabs" role="group" aria-label="Exercise period">
        {(["Day", "Week", "Month"] as const).map((p) => (
          <button
            key={p}
            aria-pressed={period === p}
            onClick={() => setPeriod(p)}
          >
            {p}
          </button>
        ))}
      </div>
      <div className="activity-dates">
        <button
          aria-label="Previous period"
          disabled={start <= first}
          onClick={() => select(dayInput(parseDay(start) - 1))}
        >
          <CaretLeftIcon />
        </button>
        <label>
          <CalendarDotsIcon />
          {caption}
          <input
            type="date"
            aria-label="Exercise date"
            value={day}
            min="1900-01-01"
            max={today}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                select(e.target.value);
            }}
          />
        </label>
        <button
          aria-label="Next period"
          disabled={end >= today}
          onClick={() =>
            select(dayInput(Math.min(parseDay(today), parseDay(end) + 1)))
          }
        >
          <CaretRightIcon />
        </button>
      </div>
      {day !== today && (
        <button className="link" onClick={() => select("")}>
          Back to today
        </button>
      )}
      <div className="activity-chart">
        <div
          className="activity-numbers"
          role="group"
          aria-label="Activity metric"
        >
          <button
            aria-pressed={metric === "meters"}
            onClick={() => measure("meters")}
          >
            <small>Distance</small>
            <strong>{result.distance} mi</strong>
          </button>
          <button
            aria-pressed={metric === "seconds"}
            onClick={() => measure("seconds")}
          >
            <small>Duration</small>
            <strong>{duration(result.seconds)}</strong>
          </button>
        </div>
        {period !== "Day" && (
          <div className="activity-days">
            {["M", "T", "W", "T", "F", "S", "S"].map((letter, i) => (
              <small key={i}>{letter}</small>
            ))}
            {daily.map((d, i) => {
              const amount = d[metric] / maximum;
              const label =
                date(d.day) +
                " · " +
                plural(d.count, "session") +
                " · " +
                (metric === "seconds"
                  ? duration(d.seconds)
                  : d.distance === "—"
                    ? "No distance"
                    : d.distance + " mi");
              return (
                <button
                  key={d.day}
                  aria-label={label}
                  title={label}
                  onClick={() => inspect(d.day)}
                  disabled={d.day > today}
                  className={
                    (d.day === today ? "is-today " : "") +
                    (period === "Week" ? "week-bar" : "month-cell")
                  }
                  style={{
                    gridColumn:
                      i === 0
                        ? ((dayDate(d.day).getDay() + 6) % 7) + 1
                        : undefined,
                  }}
                >
                  {period === "Week" ? (
                    <>
                      <span>
                        <i style={{ height: 100 * amount + "%" }} />
                      </span>
                      {Number(d.day.slice(-2))}
                    </>
                  ) : (
                    <>
                      <i style={{ width: amount * 100 + "%" }} />
                      {Number(d.day.slice(-2))}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <div className="activity-counts">
          {plural(result.count, "session")} ·{" "}
          {plural(result.active, "active day")}
        </div>
        {!!(result.partial + result.missing) && (
          <small>
            Recorded distance only ·{" "}
            {[
              result.partial && result.partial + " partial GPS",
              result.missing && result.missing + " time only",
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        )}
        {period !== "Day" && (
          <small>
            {period === "Month"
              ? "Longer bars show more "
              : "Bar height shows "}
            {metric === "meters" ? "distance" : "time"}. Tap a day for details.
          </small>
        )}
      </div>
      <div className="row spread">
        <h3>Sessions</h3>
        <button className="link" onClick={health}>
          Open journal
        </button>
      </div>
      {result.sessions.length ? (
        result.sessions.map((e) => (
          <div key={e.id} className="session">
            <b>{e.title}</b>
            <span>{short(e.day)}</span>
            <small>{exerciseSummary(e)}</small>
            <Splits entry={e} />
            {exerciseInfo(e) && <small>{exerciseInfo(e)}</small>}
          </div>
        ))
      ) : (
        <p>No exercise recorded for this period.</p>
      )}
      <h3>
        <TrophyIcon />
        All-time records
      </h3>
      <div className="records">
        {longest && (
          <button onClick={() => inspect(longest.day)}>
            <span>
              Longest session<small>{date(longest.day)}</small>
            </span>
            <b>{duration(longest.seconds!)}</b>
          </button>
        )}
        {furthest && (
          <button onClick={() => inspect(furthest.day)}>
            <span>
              Farthest session<small>{date(furthest.day)}</small>
            </span>
            <b>{miles(furthest.meters!)} mi</b>
          </button>
        )}
        <div>
          <span>Current streak</span>
          <b>{plural(data.streak, "day")}</b>
        </div>
        <div>
          <span>Best streak</span>
          <b>{plural(data.best, "day")}</b>
        </div>
      </div>
      <small>
        Any recorded session counts toward a streak. Yesterday’s streak stays
        active through today. Partial GPS sessions don’t count toward farthest
        distance.
      </small>
    </section>
  );
}
