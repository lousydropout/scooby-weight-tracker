import { createSignal, createMemo, createEffect } from "solid-js";
import { watch } from "./reactive";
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
} from "./icons";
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
  timing,
  reminders,
  type Entry,
} from "./care";
import { dayInput, parseDay } from "./dates";
import { formatDay, type Reading } from "./data";
import { dayDate, type PhotoMeta } from "./gallery";
import { thumbnailCache } from "./thumbnails";
import { bests, sessionRates } from "./exerciseInsights";
import { DailyTimeline, WeekComparison, DailyAverages } from "./ExerciseTrends";
import { WalkFamily, WalkComparison, isWalk } from "./WalkFamily";
import { SavedTrail } from "./WalkTrail";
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
  dayDate(day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");
function GoalsButton(props: Shared) {
  const [edit, open] = createSignal(false);
  return (
    <>
      <button
        class="link goal-edit"
        aria-haspopup="dialog"
        onClick={() => open(true)}
      >
        <TargetIcon />
        {props.goals.minutes || props.goals.hundredths || props.goals.walks
          ? "Edit goals"
          : "Set goals"}
      </button>
      {edit() && (
        <GoalForm
          {...{
            goals: props.goals,
            profile: props.profile,
            title: props.title,
            authFailed: props.authFailed,
            onGoals: props.onGoals,
          }}
          close={() => open(false)}
        />
      )}
    </>
  );
}
function GoalForm(
  props: Pick<
    Shared,
    "goals" | "profile" | "title" | "authFailed" | "onGoals"
  > & {
    close: () => void;
  },
) {
  const original = props.goals;
  const [walks, setWalks] = createSignal(
    original.walks ? String(original.walks) : "",
  );
  const [distance, setDistance] = createSignal(
    original.hundredths ? String(original.hundredths / 100) : "",
  );
  const [time, setTime] = createSignal(
    original.minutes ? String(original.minutes) : "",
  );
  const [busy, wait] = createSignal(false),
    [error, report] = createSignal("");
  const id = crypto.randomUUID();
  const hundredths = createMemo(() => Math.round(Number(distance()) * 100));
  const changed = createMemo(
    () =>
      original.hundredths !== hundredths() ||
      Number(time()) !== original.minutes ||
      Number(walks()) !== (original.walks ?? 0),
  );
  async function save() {
    if (!changed() || busy()) return;
    wait(true);
    try {
      props.onGoals(
        await api.setGoals(
          props.profile,
          {
            version: original.version,
            hundredths: hundredths(),
            minutes: Number(time()),
            ...(original.walks || walks() ? { walks: Number(walks()) } : {}),
          },
          id,
        ),
      );
      props.close();
    } catch (e) {
      if (!props.authFailed(e)) report((e as Error).message);
      wait(false);
    }
  }
  return (
    <Sheet
      title="Daily activity goals"
      busy={busy()}
      dirty={changed()}
      close={props.close}
    >
      <p>
        Everyone sees the same goals for {props.title}. Set any combination.
        Leave a field blank to turn it off.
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
            inputmode="decimal"
            value={distance()}
            onInput={(e) => setDistance(e.target.value)}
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
            inputmode="numeric"
            value={time()}
            onInput={(e) => setTime(e.target.value)}
          />
        </label>
        <label>
          Walks per day
          <input
            type="number"
            min="1"
            max="99"
            step="1"
            placeholder="Optional"
            inputmode="numeric"
            value={walks()}
            onInput={(e) => setWalks(e.target.value)}
          />
        </label>
        {error() && <p role="alert">{error()}</p>}
        <button class="primary" disabled={!changed() || busy()}>
          {busy() ? "Saving…" : "Save goals"}
        </button>
        {(original.hundredths > 0 ||
          original.minutes > 0 ||
          !!original.walks) && (
          <button
            type="button"
            class="link"
            disabled={busy()}
            onClick={() => {
              setDistance("");
              setTime("");
              setWalks("");
            }}
          >
            {original.walks || walks()
              ? "Clear all goals"
              : "Clear both fields"}
          </button>
        )}
      </form>
    </Sheet>
  );
}
function Ring(props: {
  value: string;
  label: string;
  target: number;
  ratio?: number;
  second?: boolean;
}) {
  const second = createMemo(() => props.second ?? false);

  return (
    <div class={"goal-stat" + (second() ? " time-goal" : "")}>
      <span
        class="goal-ring"
        role="img"
        aria-label={
          props.ratio === undefined
            ? props.label + " goal off"
            : props.label + " goal " + Math.floor(props.ratio * 100) + "%"
        }
      >
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="20" stroke="var(--line)" />
          {!!props.ratio && (
            <circle
              cx="24"
              cy="24"
              r="20"
              pathLength="100"
              transform="rotate(-90 24 24)"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-dasharray={props.ratio * 100 + " 100"}
            />
          )}
        </svg>
        {props.ratio === 1 ? (
          <CheckIcon weight="bold" />
        ) : (
          <>
            {second() ? (
              <TimerIcon weight="duotone" />
            ) : (
              <FootprintsIcon weight="duotone" />
            )}
          </>
        )}
      </span>
      <span>
        <strong>{props.value}</strong>
        <small>
          {props.target ? "of " + props.target + " " : ""}
          {props.label}
        </small>
      </span>
    </div>
  );
}
function Photos(props: {
  images: PhotoMeta[];
  profile: string;
  rows: Reading[];
  birthday?: string;
  edit: (p: PhotoMeta) => void;
}) {
  const [view, show] = createSignal<PhotoMeta>();
  const load = createMemo(() => thumbnailCache(props.profile));
  const latest = createMemo(() => ordered(props.images).slice(-4));
  const [urls, set] = createSignal<Record<string, string | null>>({});
  createEffect(
    watch(() => [latest(), load()]),
    ([images, fetchThumb]) => {
      const off = images.map((i) =>
        fetchThumb(i, (src) =>
          set((prev) => ({
            ...prev,
            [i.id + "/" + i.version]: src,
          })),
        ),
      );
      return () => off.forEach((fn) => fn());
    },
  );
  return (
    <>
      {!latest().length ? null : (
        <div class="recent-shots">
          <h3>Recent photos</h3>
          <div>
            {latest().map((i) => {
              const src = () => urls()[i.id + "/" + i.version];
              return (
                <button
                  onClick={() => show(i)}
                  aria-label={
                    "View photo · " +
                    date(i.day) +
                    (i.caption ? " · " + i.caption : "")
                  }
                >
                  {src() ? (
                    <img alt="" src={src()!} />
                  ) : (
                    <small>{src() === null ? "Retry" : "…"}</small>
                  )}
                  <span>{short(i.day)}</span>
                </button>
              );
            })}
          </div>
          {view() && (
            <Viewer
              {...{
                profile: props.profile,
                images: props.images,
                rows: props.rows,
                birthday: props.birthday,
                edit: props.edit,
              }}
              initial={view()!}
              close={() => show(undefined)}
            />
          )}
        </div>
      )}
    </>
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
    refresh?: () => void;
  },
) {
  const day = createMemo(() => periodData(props.data, props.today, "Day")),
    week = createMemo(() => periodData(props.data, props.today, "Week"));
  const ring = createMemo(() =>
    progress(props.goals, day().meters, day().seconds),
  );
  const due = createMemo(() => reminders(props.entries));
  return (
    <section class="pet-overview" aria-label="Pet dashboard">
      <div class="daily-card">
        <div class="row spread">
          <h2>Today’s activity</h2>
          <GoalsButton {...props} />
        </div>
        <div class="rings">
          <Ring
            value={day().distance}
            label="miles"
            target={props.goals.hundredths / 100}
            ratio={ring().distance}
          />
          <Ring
            value={minutes(day().seconds)}
            label="min"
            target={props.goals.minutes}
            ratio={ring().time}
            second
          />
        </div>
        <WalkFamily
          profile={props.profile}
          entries={day().sessions}
          goal={props.goals.walks}
          refresh={props.refresh}
        />
        {day().partial + day().missing > 0 && (
          <small>
            {day().missing === day().count
              ? "No distance recorded today"
              : "Some distances are missing or partial"}
          </small>
        )}
        <button
          class="activity-more"
          onClick={props.analytics}
          aria-label="View exercise analytics"
        >
          <span>
            <FireIcon weight="fill" />
            {props.data.streak
              ? props.data.streak + "-day streak"
              : plural(week().count, "session")}
          </span>
          <span>
            {week().distance === "—"
              ? minutes(week().seconds) + " min"
              : week().distance + " mi"}{" "}
            this week <CaretRightIcon />
          </span>
        </button>
      </div>
      {props.timeline && (
        <button
          class="family-open"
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
      {!!due().length && (
        <div class="dash-due">
          <div class="row spread">
            <h3>Reminders</h3>
            <button class="link" onClick={props.health}>
              See all ({due().length})
            </button>
          </div>
          {due()
            .slice(0, 2)
            .map((e) => (
              <button onClick={props.health}>
                <b>{e.title}</b>
                <span class={e.due < props.today ? "late" : ""}>
                  {e.due < props.today ? "Overdue · " : ""}
                  {e.due === props.today ? "Today" : short(e.due)}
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
  const [period, setPeriod] = createSignal<Period>("Week");
  const [chosen, select] = createSignal("");
  const [metric, measure] = createSignal<"seconds" | "meters">("seconds");
  const day = createMemo(() => chosen() || props.today);
  const result = createMemo(() => periodData(props.data, day(), period()));

  // Use a common distance scale so walks on the same day are comparable.
  const sessions = createMemo(() =>
    period() === "Day"
      ? result()
          .sessions.slice()
          .sort(
            (a, b) =>
              (a.startTime ?? "24:00").localeCompare(b.startTime ?? "24:00") ||
              (a.splits?.second ?? 0) - (b.splits?.second ?? 0),
          )
      : result().sessions,
  );
  const dayPeak = createMemo(() =>
    sessions().reduce(
      (peak, e) =>
        Math.max(peak, ...(e.splits?.meters ?? []).map((n) => n ?? 0)),
      1,
    ),
  );
  const records = createMemo(() => bests(props.data));
  const maximum = createMemo(() =>
    Math.max(1, ...result().daily.map((d) => d[metric()])),
  );
  const first = createMemo(
    () => props.data.sessions.at(-1)?.day ?? props.today,
  );
  const caption = createMemo(() =>
    period() === "Day"
      ? date(day())
      : period() === "Week"
        ? short(result().start) + " – " + date(result().end)
        : dayDate(day()).toLocaleDateString("en-US", {
            month: "long",
            year: "numeric",
          }),
  );
  function inspect(d: string) {
    select(d);
    setPeriod("Day");
    document.querySelector(".activity-panel")?.scrollIntoView({
      block: "start",
    });
  }

  return (
    <section class="activity-panel" aria-label="Exercise analytics">
      <div class="row spread">
        <h2>Exercise</h2>
        <GoalsButton {...props} />
      </div>
      <div class="activity-tabs" role="group" aria-label="Exercise period">
        {(["Day", "Week", "Month"] as const).map((p) => (
          <button
            aria-pressed={period() === p ? "true" : "false"}
            onClick={() => setPeriod(p)}
          >
            {p}
          </button>
        ))}
      </div>
      <div class="activity-dates">
        <button
          aria-label="Previous period"
          disabled={result().start <= first()}
          onClick={() => select(dayInput(parseDay(result().start) - 1))}
        >
          <CaretLeftIcon />
        </button>
        <label>
          <CalendarDotsIcon />
          {caption()}
          <input
            type="date"
            aria-label="Exercise date"
            value={day()}
            min="1900-01-01"
            max={props.today}
            onInput={(e) => {
              if (e.target.value && e.target.validity.valid)
                select(e.target.value);
            }}
          />
        </label>
        <button
          aria-label="Next period"
          disabled={result().end >= props.today}
          onClick={() =>
            select(
              dayInput(
                Math.min(parseDay(props.today), parseDay(result().end) + 1),
              ),
            )
          }
        >
          <CaretRightIcon />
        </button>
      </div>
      {day() !== props.today && (
        <button class="link" onClick={() => select("")}>
          Back to today
        </button>
      )}
      <div class="activity-chart">
        <div class="activity-numbers" role="group" aria-label="Activity metric">
          <button
            aria-pressed={metric() === "meters" ? "true" : "false"}
            onClick={() => measure("meters")}
          >
            <small>Distance</small>
            <strong>{result().distance} mi</strong>
          </button>
          <button
            aria-pressed={metric() === "seconds" ? "true" : "false"}
            onClick={() => measure("seconds")}
          >
            <small>Duration</small>
            <strong>{duration(result().seconds)}</strong>
          </button>
        </div>
        {period() !== "Day" && (
          <div class="activity-days">
            {["M", "T", "W", "T", "F", "S", "S"].map((letter) => (
              <small>{letter}</small>
            ))}
            {result().daily.map((d, i) => {
              const amount = d[metric()] / maximum();
              const label =
                date(d.day) +
                " · " +
                plural(d.count, "session") +
                " · " +
                (metric() === "seconds"
                  ? duration(d.seconds)
                  : d.distance === "—"
                    ? "No distance"
                    : d.distance + " mi");
              return (
                <button
                  aria-label={label}
                  title={label}
                  onClick={() => inspect(d.day)}
                  disabled={d.day > props.today}
                  class={
                    (d.day === props.today ? "is-today " : "") +
                    (period() === "Week" ? "week-bar" : "month-cell")
                  }
                  style={{
                    "grid-column":
                      i === 0
                        ? ((dayDate(d.day).getDay() + 6) % 7) + 1
                        : undefined,
                  }}
                >
                  {period() === "Week" ? (
                    <>
                      <span>
                        <i
                          style={{
                            height: 100 * amount + "%",
                          }}
                        />
                      </span>
                      {Number(d.day.slice(-2))}
                    </>
                  ) : (
                    <>
                      <i
                        style={{
                          width: amount * 100 + "%",
                        }}
                      />
                      {Number(d.day.slice(-2))}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {period() === "Day" && sessions().length > 0 && (
          <DailyTimeline sessions={sessions()} metric={metric()} />
        )}
        <div class="activity-counts">
          {plural(result().count, "session")} ·{" "}
          {plural(result().active, "active day")}
        </div>
        {!!(result().partial + result().missing) && (
          <small>
            Recorded distance only ·{" "}
            {[
              result().partial && result().partial + " partial GPS",
              result().missing && result().missing + " time only",
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        )}
        {period() !== "Day" && (
          <small>
            {period() === "Month"
              ? "Longer bars show more "
              : "Bar height shows "}
            {metric() === "meters" ? "distance" : "time"}. Tap a day for
            details.
          </small>
        )}
      </div>
      {period() === "Week" && (
        <WeekComparison data={props.data} day={day()} today={props.today} />
      )}
      {period() !== "Day" && (
        <DailyAverages
          data={props.data}
          through={result().end > props.today ? props.today : result().end}
        />
      )}
      <div class="row spread">
        <h3>Sessions</h3>
        <button class="link" onClick={props.health}>
          Open journal
        </button>
      </div>
      {sessions().length ? (
        sessions().map((e) => (
          <div class="session" id={"exercise-" + e.id} tabindex="-1">
            <b>{e.title}</b>
            <span>{short(e.day)}</span>
            <small>{exerciseSummary(e)}</small>
            {timing(e) && <small>{timing(e)}</small>}
            {period() === "Day" && isWalk(e) && (
              <WalkComparison
                entries={props.data.sessions.filter(
                  (p) =>
                    p.day < e.day ||
                    (p.day === e.day &&
                      !!p.startTime &&
                      !!e.startTime &&
                      p.startTime < e.startTime),
                )}
                seconds={e.seconds!}
                meters={
                  e.distanceSource === "partial" ? null : (e.meters ?? null)
                }
              />
            )}
            {e.hasRoute && <SavedTrail entry={e} profile={props.profile} />}
            {sessionRates(e) && <small>Average · {sessionRates(e)}</small>}
            {exerciseInfo(e) && <small>{exerciseInfo(e)}</small>}
            <Splits
              entry={e}
              dayMetric={period() === "Day" ? metric() : undefined}
              dayPeak={dayPeak()}
            />
            {period() === "Day" && !e.splits && (
              <small>
                Session total only. No 5-minute splits were recorded.
              </small>
            )}
          </div>
        ))
      ) : (
        <p>No exercise recorded for this period.</p>
      )}
      {period() === "Day" && (
        <DailyAverages data={props.data} through={day()} />
      )}
      <h3>
        <TrophyIcon />
        All-time records
      </h3>
      <div class="records">
        {props.data.longest && (
          <button onClick={() => inspect(props.data.longest!.day)}>
            <span>
              Longest session<small>{date(props.data.longest.day)}</small>
            </span>
            <b>{duration(props.data.longest.seconds!)}</b>
          </button>
        )}
        {props.data.furthest && (
          <button onClick={() => inspect(props.data.furthest!.day)}>
            <span>
              Farthest session<small>{date(props.data.furthest.day)}</small>
            </span>
            <b>{miles(props.data.furthest.meters!)} mi</b>
          </button>
        )}
        {records().busiest && (
          <button onClick={() => inspect(records().busiest!.day)}>
            <span>
              Most time in a day<small>{date(records().busiest!.day)}</small>
            </span>
            <b>{duration(records().busiest!.seconds)}</b>
          </button>
        )}
        {records().most && (
          <button onClick={() => inspect(records().most!.day)}>
            <span>
              Most sessions in a day<small>{date(records().most!.day)}</small>
            </span>
            <b>{records().most!.count}</b>
          </button>
        )}
        {records().fastest && (
          <button onClick={() => inspect(records().fastest!.day)}>
            <span>
              Fastest 5-minute split
              <small>
                {date(records().fastest!.day)} · {records().fastest!.from}
              </small>
            </span>
            <b>{records().fastest!.mph} mph</b>
          </button>
        )}
        <div>
          <span>Current streak</span>
          <b>{plural(props.data.streak, "day")}</b>
        </div>
        <div>
          <span>Best streak</span>
          <b>{plural(props.data.best, "day")}</b>
        </div>
      </div>
      <small>
        Any recorded session counts toward a streak. Yesterday’s streak stays
        active through today. Partial GPS sessions don’t count toward farthest
        distance or fastest full GPS split.
      </small>
    </section>
  );
}
