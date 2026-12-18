import { useMachine } from "@xstate/react";
import { careSaveMachine } from "./flows/exercise";
import { lazy, Suspense, useState } from "react";
import {
  PlusIcon,
  PersonSimpleWalkIcon,
  FilePdfIcon,
  CheckIcon,
  PencilSimpleIcon,
  ImagesIcon,
  BellIcon,
} from "@phosphor-icons/react";
import {
  categories,
  complete,
  exerciseSummary,
  miles,
  reminders,
  type Entry,
  type CareFields,
} from "./care";
import { nameOf, formatDay, type Reading } from "./data";
import { dayDate, byDay, type PhotoMeta } from "./gallery";
import type { PetDetails } from "./pets";
import type { Milestone } from "./memoryData";
import { Sheet } from "./Sheet";
import Splits from "./Splits";
import { Exercise } from "./Exercise";
import Push from "./Push";
import "./health.css";
import { exerciseInfo } from "./timeline";

const Report = lazy(() => import("./Report"));
const date = (d: string) => formatDay(dayDate(d));
type Props = {
  profile: string;
  title: string;
  family?: string[];
  viewer?: string;
  today: string;
  pet?: PetDetails;
  visits: Milestone[];
  images: PhotoMeta[];
  rows: Reading[];
  entries: Entry[];
  exercise: boolean;
  startExercise: (v: boolean) => void;
  gallery: (day: string) => void;
  updated: (entry: Entry) => void;
  authFailed: (e: unknown) => boolean;
};
type Draft = {
  value: CareFields;
  entry?: Entry;
  recorded?: boolean;
  mode?: "complete" | "restore" | "delete";
};

function Editor({
  draft,
  viewer,
  family = [],
  close,
  profile,
  today,
  updated,
  authFailed,
}: Pick<
  Props,
  "viewer" | "family" | "profile" | "today" | "updated" | "authFailed"
> & {
  draft: Draft;
  close: () => void;
}) {
  const { value, entry, recorded } = draft;
  const [fields, set] = useState<CareFields>(() =>
    entry ? value : { ...value, withPerson: viewer },
  );
  const [mode, confirm] = useState(draft.mode);
  const [saveState, sendSave] = useMachine(
    careSaveMachine.provide({
      actions: {
        saved: (_, result) => {
          updated(result);
          close();
        },
        failed: (_, { cause }) => {
          authFailed(cause);
        },
      },
    }),
  );
  const busy = saveState.matches("saving"),
    error = saveState.context.error;
  const [requestId] = useState(() => crypto.randomUUID());
  const patch = (changes: Partial<CareFields>) =>
    set((old) => ({ ...old, ...changes }));
  const exercise = fields.kind === "exercise";
  const [distance, editDistance] = useState(
    value.meters == null ? "" : miles(value.meters),
  );
  const [minutes, setMinutes] = useState(
    value.seconds ? String(Math.floor(value.seconds / 60)) : "",
  );
  const [seconds, setSeconds] = useState(String((value.seconds ?? 0) % 60));
  const elapsed = Number(minutes) * 60 + Number(seconds);
  const [changed, setChanged] = useState(false);
  const keepSplits =
    !changed &&
    elapsed === value.seconds &&
    value.startTime === fields.startTime;
  function submit() {
    if (busy) return;
    const action =
      mode === "delete"
        ? "deleteCare"
        : mode === "restore"
          ? "restoreCare"
          : entry
            ? "editCare"
            : "addCare";
    const data =
      mode === "complete" ? complete(entry!, today) : mode ? entry! : fields;
    const activity =
      exercise && !mode
        ? {
            seconds: elapsed,
            splits: keepSplits ? value.splits : undefined,
            ...(changed || (!recorded && !entry)
              ? {
                  meters:
                    distance === ""
                      ? null
                      : Math.round(Number(distance) * 1609.344),
                  distanceSource:
                    distance === "" ? ("none" as const) : ("manual" as const),
                }
              : {}),
          }
        : {};
    sendSave({
      type: "SAVE",
      request: {
        profile,
        body: {
          ...data,
          ...activity,
          action,
          requestId: entry ? crypto.randomUUID() : requestId,
          id: entry?.id,
          version: entry?.version,
        },
      },
    });
  }
  const [dirty, mark] = useState(!!recorded);
  return (
    <Sheet
      title={
        mode === "complete"
          ? "Complete reminder?"
          : mode === "delete"
            ? "Delete entry?"
            : mode === "restore"
              ? "Restore entry?"
              : recorded
                ? "Review exercise"
                : entry
                  ? "Edit health entry"
                  : "Add health entry"
      }
      close={close}
      busy={busy}
      dirty={dirty}
    >
      {mode ? (
        <>
          <p>
            {value.title} · {date(value.day)}
          </p>
          <p>
            {mode === "complete"
              ? value.repeatDays
                ? "Next reminder · " + date(complete(entry!, today).due)
                : "This clears the reminder and keeps the journal entry."
              : mode === "delete"
                ? "You can restore this entry later. Photos stay in the gallery."
                : "This also restores any reminder on the entry."}
          </p>
          <div className="actions">
            <button
              disabled={busy}
              onClick={mode === "delete" ? () => confirm(undefined) : close}
            >
              Cancel
            </button>
            <button className="primary" onClick={submit} disabled={busy}>
              {mode === "complete"
                ? "Complete"
                : mode === "delete"
                  ? "Delete"
                  : "Restore"}
            </button>
          </div>
        </>
      ) : (
        <form
          className={exercise ? "care-form exercise-form" : "care-form"}
          onChange={() => mark(true)}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {!recorded && (
            <label>
              Type
              <select
                disabled={!!entry}
                value={fields.kind}
                onChange={(e) =>
                  patch({
                    kind: e.target.value as CareFields["kind"],
                    active: true,
                  })
                }
              >
                {Object.entries(categories).map(([k, name]) => (
                  <option value={k} key={k}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {exercise ? "Activity" : "Title"}
            <input
              required
              maxLength={80}
              value={fields.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <label>
            Date
            <input
              type="date"
              min="1900-01-01"
              max={exercise ? today : "9999-12-31"}
              required
              value={fields.day}
              onChange={(e) => patch({ day: e.target.value })}
            />
          </label>
          {exercise && (
            <>
              {value.splits &&
                (keepSplits ? (
                  <Splits entry={fields} />
                ) : (
                  <small>
                    Changing the time or distance removes the recorded splits.
                  </small>
                ))}
              <div className="care-split">
                <label>
                  Start time
                  <input
                    type="time"
                    value={fields.startTime ?? ""}
                    onChange={(e) => patch({ startTime: e.target.value })}
                  />
                </label>
                <label>
                  Exercised with
                  <select
                    value={fields.withPerson ?? ""}
                    onChange={(e) => patch({ withPerson: e.target.value })}
                  >
                    <option value="">Unspecified</option>
                    {family.map((person) => (
                      <option key={person} value={person}>
                        {nameOf(person)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="care-split">
                <label>
                  Minutes
                  <input
                    type="number"
                    min="0"
                    max="10080"
                    inputMode="numeric"
                    value={minutes}
                    onChange={(e) => setMinutes(e.target.value)}
                  />
                </label>
                <label>
                  Seconds
                  <input
                    type="number"
                    min="0"
                    max="59"
                    inputMode="numeric"
                    value={seconds}
                    onChange={(e) => setSeconds(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Distance (mi)
                <input
                  type="number"
                  inputMode="decimal"
                  data-optional-distance=""
                  min="0"
                  max="621"
                  step="0.01"
                  value={distance}
                  placeholder="Optional"
                  onChange={(e) => {
                    editDistance(e.target.value);
                    setChanged(true);
                  }}
                />
              </label>
              <small>
                {changed
                  ? "Your distance will be marked as manual if provided."
                  : value.distanceSource === "partial"
                    ? "Partial GPS distance. Correct it or clear it to save time only."
                    : value.distanceSource === "gps"
                      ? "GPS estimate. You can adjust it before saving."
                      : value.distanceSource === "none"
                        ? "Time only. Enter miles if you know the distance."
                        : "Leave distance blank to save time only."}
              </small>
            </>
          )}
          {fields.kind === "medication" && (
            <>
              <label>
                Dosage and schedule
                <input
                  maxLength={120}
                  value={fields.dosage ?? ""}
                  onChange={(e) => patch({ dosage: e.target.value })}
                />
              </label>
              <button
                className="care-toggle"
                type="button"
                aria-pressed={fields.active ?? true}
                onClick={() => {
                  mark(true);
                  patch({
                    active: !fields.active,
                    ...(fields.active ? { due: "", repeatDays: 0 } : {}),
                  });
                }}
              >
                Currently taking <strong>{fields.active ? "Yes" : "No"}</strong>
              </button>
            </>
          )}
          <label>
            Note <small>Optional</small>
            <textarea
              maxLength={500}
              rows={2}
              value={fields.note}
              onChange={(e) => patch({ note: e.target.value })}
            />
          </label>
          {!recorded && !(fields.kind === "medication" && !fields.active) && (
            <>
              <label>
                Reminder date <small>Optional</small>
                <input
                  type="date"
                  min="1900-01-01"
                  max="9900-12-31"
                  value={fields.due}
                  onChange={(e) =>
                    patch({
                      due: e.target.value,
                      repeatDays: e.target.value ? fields.repeatDays : 0,
                    })
                  }
                />
              </label>
              {fields.due && (
                <label>
                  Repeat every (days)
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max="3650"
                    value={fields.repeatDays || ""}
                    placeholder="Once"
                    onChange={(e) =>
                      patch({ repeatDays: Number(e.target.value) })
                    }
                  />
                </label>
              )}
            </>
          )}
          <small>Shared with all three members.</small>
          <button
            className="primary"
            disabled={
              busy ||
              !fields.title.trim() ||
              (exercise && (!elapsed || elapsed > 604800))
            }
          >
            {busy ? "Saving…" : exercise ? "Save exercise" : "Save entry"}
          </button>
          {entry && (
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => confirm("delete")}
            >
              Delete entry
            </button>
          )}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </Sheet>
  );
}

export default function Health(props: Props) {
  const { entries, today, title, exercise, startExercise, gallery } = props;
  const [draft, open] = useState<Draft>();
  const [report, show] = useState(false);
  const [filter, filterBy] = useState("");
  const [limit, more] = useState(16);
  const pending = reminders(entries);
  const history = entries
    .filter((e) => !e.deleted && (!filter || e.kind === filter))
    .sort((a, b) => b.day.localeCompare(a.day));
  const trash = entries.filter((e) => e.deleted);
  const photos = byDay(props.images);
  const pick = (entry: Entry, mode?: Draft["mode"]) =>
    open({ entry, value: entry, mode });
  function add() {
    open({
      value: {
        kind: "vet",
        title: "",
        day: today,
        note: "",
        due: "",
        repeatDays: 0,
      },
    });
  }
  return (
    <div className="health">
      <div className="row spread">
        <h2>Health</h2>
        <button className="link" onClick={() => show(true)}>
          <FilePdfIcon /> Vet report
        </button>
      </div>
      <div className="care-split">
        <button className="primary" onClick={() => startExercise(true)}>
          <PersonSimpleWalkIcon />
          Exercise
        </button>
        <button className="care-action" onClick={add}>
          <PlusIcon />
          Add entry
        </button>
      </div>
      <section className="care-reminders">
        <h3>
          <BellIcon />
          Reminders
        </h3>
        {!pending.length && (
          <p>Set a reminder date on an entry to see it here.</p>
        )}
        {pending.map((e) => (
          <div key={e.id} className="row spread">
            <button
              className="care-description"
              aria-label={"Schedule " + e.title}
              onClick={() => pick(e)}
            >
              <small className={e.due < today ? "overdue" : ""}>
                {e.due < today
                  ? "Overdue · "
                  : e.due === today
                    ? "Today · "
                    : "Upcoming · "}
                {date(e.due)}
              </small>
              <b>{e.title}</b>
              {e.repeatDays > 0 && (
                <small>
                  {e.repeatDays === 1
                    ? "Daily"
                    : "Every " + e.repeatDays + " days"}
                </small>
              )}
            </button>
            <button
              className="link"
              onClick={() => pick(e, "complete")}
              aria-label={"Mark " + e.title + " done"}
            >
              <CheckIcon />
              Done
            </button>
          </div>
        ))}
        <Push />
      </section>
      <div className="row spread">
        <h3>Journal</h3>
        <select
          aria-label="Filter journal"
          value={filter}
          onChange={(e) => {
            filterBy(e.target.value);
            more(16);
          }}
        >
          <option value="">All entries</option>
          {Object.entries(categories).map(([k, name]) => (
            <option key={k} value={k}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {!history.length && (
        <p>
          No{" "}
          {filter
            ? categories[filter as keyof typeof categories].toLowerCase() + " "
            : ""}
          entries for {title} yet.
        </p>
      )}
      {history.slice(0, limit).map((e) => (
        <article key={e.id}>
          <div className="row spread">
            <small>
              {date(e.day)} · {categories[e.kind]}
            </small>
            <button
              aria-label={"Edit " + e.title}
              aria-description={
                e.kind === "exercise"
                  ? [date(e.day), exerciseInfo(e), exerciseSummary(e)]
                      .filter(Boolean)
                      .join(" · ")
                  : undefined
              }
              onClick={() => pick(e)}
            >
              <PencilSimpleIcon />
            </button>
          </div>
          <h4>{e.title}</h4>
          {e.kind === "exercise" && (
            <>
              <strong className="journal-exercise">{exerciseSummary(e)}</strong>
              <Splits entry={e} />
              {exerciseInfo(e) && <small>{exerciseInfo(e)}</small>}
            </>
          )}
          {e.kind === "medication" && (
            <p>
              {e.active ? "Current" : "Stopped"}
              {e.dosage && " · " + e.dosage}
            </p>
          )}
          {e.note && <p>{e.note}</p>}
          <button className="link" onClick={() => gallery(e.day)}>
            <ImagesIcon />
            {photos.has(e.day) ? "View photos" : "Add photos"}
          </button>
        </article>
      ))}
      {history.length > limit && (
        <button className="link" onClick={() => more(limit + 20)}>
          Older entries
        </button>
      )}
      {!!trash.length && (
        <details>
          <summary>Deleted entries ({trash.length})</summary>
          {trash.map((e) => (
            <button
              key={e.id}
              className="link"
              onClick={() => pick(e, "restore")}
            >
              Restore {e.title} · {date(e.day)}
            </button>
          ))}
        </details>
      )}
      {exercise && (
        <Exercise
          title={title}
          close={() => startExercise(false)}
          finish={(value) => {
            startExercise(false);
            filterBy("");
            open({ value, recorded: true });
          }}
        />
      )}
      {draft && (
        <Editor
          {...props}
          draft={draft}
          close={() => open(undefined)}
          updated={(item) => {
            props.updated(item);
            filterBy("");
          }}
        />
      )}
      {report && (
        <Suspense fallback={<p role="status">Opening report…</p>}>
          <Report {...props} close={() => show(false)} />
        </Suspense>
      )}
    </div>
  );
}
