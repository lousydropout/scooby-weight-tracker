import { RecoveryContext, QueueContext } from "./offline";
import { useContext, createMemo, createSignal, lazy, Loading } from "solid-js";
import { createMachineActor } from "./reactive";
import { careSaveMachine } from "./flows/exercise";
import {
  PlusIcon,
  PersonSimpleWalkIcon,
  FilePdfIcon,
  CheckIcon,
  PencilSimpleIcon,
  ImagesIcon,
  BellIcon,
} from "./icons";
import {
  categories,
  complete,
  exerciseSummary,
  timing,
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
import { WalkTrail, SavedTrail } from "./WalkTrail";
import { WalkComparison } from "./WalkFamily";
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
  history?: Entry[];
  requestId?: string;
  recovered?: boolean;
  mode?: "complete" | "restore" | "delete";
};
export function Editor(
  props: Pick<
    Props,
    "viewer" | "family" | "profile" | "today" | "updated" | "authFailed"
  > & {
    draft: Draft;
    close: () => void;
  },
) {
  const family = createMemo(() => props.family ?? []);

  const [fields, set] = createSignal<CareFields>(
    props.draft.entry
      ? props.draft.value
      : {
          ...props.draft.value,
          withPerson: props.viewer,
        },
  );
  const [mode, confirm] = createSignal(props.draft.mode);
  const [saveState, sendSave] = createMachineActor(
    careSaveMachine.provide({
      actions: {
        saved: (_, result) => {
          props.updated(result);
          props.close();
        },
        failed: (_, { cause }) => {
          props.authFailed(cause);
        },
      },
    }),
  );
  const queue = useContext(QueueContext);
  const [storing, store] = createSignal(false),
    [storageError, report] = createSignal("");
  const busy = createMemo(() => storing() || saveState().matches("saving")),
    error = createMemo(() => storageError() || saveState().context.error);
  const recovery = useContext(RecoveryContext);
  const requestId = props.draft.requestId ?? crypto.randomUUID();
  const patch = (changes: Partial<CareFields>) =>
    set((old) => ({
      ...old,
      ...changes,
    }));
  const exercise = createMemo(() => fields().kind === "exercise");
  const [distance, editDistance] = createSignal(
    props.draft.value.meters == null ? "" : miles(props.draft.value.meters),
  );
  const [minutes, setMinutes] = createSignal(
    props.draft.value.seconds
      ? String(Math.floor(props.draft.value.seconds / 60))
      : "",
  );
  const [seconds, setSeconds] = createSignal(
    String((props.draft.value.seconds ?? 0) % 60),
  );
  const elapsed = createMemo(() => Number(minutes()) * 60 + Number(seconds()));
  const [changed, setChanged] = createSignal(false);
  const keepSplits = createMemo(
    () =>
      !changed() &&
      elapsed() === props.draft.value.seconds &&
      props.draft.value.startTime === fields().startTime,
  );
  function submit() {
    if (busy()) return;
    const action =
      mode() === "delete"
        ? "deleteCare"
        : mode() === "restore"
          ? "restoreCare"
          : props.draft.entry
            ? "editCare"
            : "addCare";
    // Device diagnostics stay in the local review, including when queued offline.
    const { gpsReport: _local, ...data } =
      mode() === "complete"
        ? complete(props.draft.entry!, props.today)
        : mode()
          ? props.draft.entry!
          : fields();
    const activity =
      exercise() && !mode()
        ? {
            seconds: elapsed(),
            movingSeconds: keepSplits()
              ? props.draft.value.movingSeconds
              : undefined,
            saveRoute: fields().removeRoute ? undefined : fields().saveRoute,
            route: fields().removeRoute ? undefined : fields().route,
            splits: keepSplits() ? props.draft.value.splits : undefined,
            ...(changed() || (!props.draft.recorded && !props.draft.entry)
              ? {
                  meters:
                    distance() === ""
                      ? null
                      : Math.round(Number(distance()) * 1609.344),
                  distanceSource:
                    distance() === "" ? ("none" as const) : ("manual" as const),
                }
              : {}),
          }
        : {};
    const offline =
      props.draft.requestId && recovery?.owner() ? recovery.queue : queue();
    if (offline && action === "addCare" && exercise()) {
      store(true);
      report("");
      void offline(props.profile, { ...data, ...activity, action, requestId })
        .then(props.close, (e) => report(e.message))
        .finally(() => store(false));
      return;
    }
    sendSave({
      type: "SAVE",
      request: {
        profile: props.profile,
        body: {
          ...data,
          ...activity,
          action,
          requestId: props.draft.entry ? crypto.randomUUID() : requestId,
          id: props.draft.entry?.id,
          version: props.draft.entry?.version,
        },
      },
    });
  }
  const [dirty, mark] = createSignal(!!props.draft.recorded);
  return (
    <Sheet
      title={
        mode() === "complete"
          ? "Complete reminder?"
          : mode() === "delete"
            ? "Delete entry?"
            : mode() === "restore"
              ? "Restore entry?"
              : props.draft.recorded
                ? "Review exercise"
                : props.draft.entry
                  ? "Edit health entry"
                  : "Add health entry"
      }
      close={() => {
        if (props.draft.requestId && !props.draft.recovered)
          void recovery?.checkpoint(props.draft.requestId).catch(() => {});
        props.close();
      }}
      busy={busy()}
      dirty={dirty()}
    >
      {mode() ? (
        <>
          <p>
            {props.draft.value.title} · {date(props.draft.value.day)}
          </p>
          <p>
            {mode() === "complete"
              ? props.draft.value.repeatDays
                ? "Next reminder · " +
                  date(complete(props.draft.entry!, props.today).due)
                : "This clears the reminder and keeps the journal entry."
              : mode() === "delete"
                ? "You can restore this entry later. Photos stay in the gallery."
                : "This also restores any reminder on the entry."}
          </p>
          <div class="actions">
            <button
              disabled={busy()}
              onClick={
                mode() === "delete" ? () => confirm(undefined) : props.close
              }
            >
              Cancel
            </button>
            <button class="primary" onClick={submit} disabled={busy()}>
              {mode() === "complete"
                ? "Complete"
                : mode() === "delete"
                  ? "Delete"
                  : "Restore"}
            </button>
          </div>
        </>
      ) : (
        <form
          class={exercise() ? "care-form exercise-form" : "care-form"}
          onChange={() => mark(true)}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {props.draft.recorded && props.draft.value.gpsReport && (
            <>
              {distance() === "" && (
                <div role="alert" class="gps-warning">
                  <b>
                    {props.draft.value.meters == null
                      ? "No GPS distance recorded."
                      : "Distance cleared."}
                  </b>{" "}
                  Saving now will record time only. You can enter miles below.
                </div>
              )}
              <details class="gps-report">
                <summary>GPS details · this device only</summary>
                <small>
                  {props.draft.value.gpsReport.denied &&
                    "Location permission denied. "}
                  {props.draft.value.gpsReport.hidden > 0 &&
                    "GPS paused while Scooby was hidden. "}
                  {props.draft.value.gpsReport.fixes} accepted readings ·{" "}
                  {props.draft.value.gpsReport.rejected} rejected ·{" "}
                  {props.draft.value.gpsReport.interruptions} interruptions ·{" "}
                  {props.draft.value.gpsReport.retries} retries
                </small>
              </details>
            </>
          )}
          {!props.draft.recorded && (
            <label>
              Type
              <select
                disabled={!!props.draft.entry}
                value={fields().kind}
                onChange={(e) =>
                  patch({
                    kind: e.target.value as CareFields["kind"],
                    active: true,
                  })
                }
              >
                {Object.entries(categories).map(([k, name]) => (
                  <option value={k}>{name}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            {exercise() ? "Activity" : "Title"}
            <input
              required
              maxlength={80}
              value={fields().title}
              onInput={(e) =>
                patch({
                  title: e.target.value,
                })
              }
            />
          </label>
          <label>
            Date
            <input
              type="date"
              min="1900-01-01"
              max={exercise() ? props.today : "9999-12-31"}
              required
              value={fields().day}
              onInput={(e) =>
                patch({
                  day: e.target.value,
                })
              }
            />
          </label>
          {exercise() && (
            <>
              {props.draft.recorded &&
                props.draft.history &&
                /\bwalk(?:ing)?\b/i.test(fields().title) && (
                  <WalkComparison
                    entries={props.draft.history}
                    seconds={elapsed()}
                    meters={
                      changed() || fields().distanceSource === "partial"
                        ? null
                        : (fields().meters ?? null)
                    }
                  />
                )}
              {keepSplits() && timing(fields()) && (
                <small>{timing(fields())}</small>
              )}
              {(fields().hasRoute || !!props.draft.value.route?.length) && (
                <>
                  {fields().route?.length && !fields().removeRoute ? (
                    <WalkTrail route={fields().route!} />
                  ) : null}
                  <button
                    type="button"
                    class="care-toggle"
                    aria-pressed={fields().removeRoute ? "false" : "true"}
                    onClick={() =>
                      patch({ removeRoute: !fields().removeRoute })
                    }
                  >
                    Keep family route{" "}
                    <strong>{fields().removeRoute ? "Off" : "On"}</strong>
                  </button>
                  <small>
                    {fields().removeRoute
                      ? "Saving removes the route from this entry."
                      : "All three family members can open this route."}
                  </small>
                </>
              )}
              {props.draft.value.splits &&
                (keepSplits() ? (
                  <Splits entry={fields()} />
                ) : (
                  <small>
                    Changing the time or distance removes the recorded splits.
                  </small>
                ))}
              <div class="care-split">
                <label>
                  Start time
                  <input
                    type="time"
                    value={fields().startTime ?? ""}
                    onInput={(e) =>
                      patch({
                        startTime: e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Exercised with
                  <select
                    value={fields().withPerson ?? ""}
                    onChange={(e) =>
                      patch({
                        withPerson: e.target.value,
                      })
                    }
                  >
                    <option value="">Unspecified</option>
                    {family().map((person) => (
                      <option value={person}>{nameOf(person)}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div class="care-split">
                <label>
                  Minutes
                  <input
                    type="number"
                    min="0"
                    max="10080"
                    inputmode="numeric"
                    value={minutes()}
                    onInput={(e) => setMinutes(e.target.value)}
                  />
                </label>
                <label>
                  Seconds
                  <input
                    type="number"
                    min="0"
                    max="59"
                    inputmode="numeric"
                    value={seconds()}
                    onInput={(e) => setSeconds(e.target.value)}
                  />
                </label>
              </div>
              <label>
                Distance (mi)
                <input
                  type="number"
                  inputmode="decimal"
                  data-optional-distance=""
                  min="0"
                  max="621"
                  step="0.01"
                  value={distance()}
                  placeholder="Optional"
                  onInput={(e) => {
                    editDistance(e.target.value);
                    setChanged(true);
                  }}
                />
              </label>
              <small>
                {changed()
                  ? "Your distance will be marked as manual if provided."
                  : props.draft.value.distanceSource === "partial"
                    ? "Partial GPS distance. Correct it or clear it to save time only."
                    : props.draft.value.distanceSource === "gps"
                      ? "GPS estimate. You can adjust it before saving."
                      : props.draft.value.distanceSource === "none"
                        ? "Time only. Enter miles if you know the distance."
                        : "Leave distance blank to save time only."}
              </small>
            </>
          )}
          {fields().kind === "medication" && (
            <>
              <label>
                Dosage and schedule
                <input
                  maxlength={120}
                  value={fields().dosage ?? ""}
                  onInput={(e) =>
                    patch({
                      dosage: e.target.value,
                    })
                  }
                />
              </label>
              <button
                class="care-toggle"
                type="button"
                aria-pressed={(fields().active ?? true) ? "true" : "false"}
                onClick={() => {
                  mark(true);
                  patch({
                    active: !fields().active,
                    ...(fields().active
                      ? {
                          due: "",
                          repeatDays: 0,
                        }
                      : {}),
                  });
                }}
              >
                Currently taking{" "}
                <strong>{fields().active ? "Yes" : "No"}</strong>
              </button>
            </>
          )}
          <label>
            Note <small>Optional</small>
            <textarea
              maxlength={500}
              rows={2}
              value={fields().note}
              onInput={(e) =>
                patch({
                  note: e.target.value,
                })
              }
            />
          </label>
          {!props.draft.recorded &&
            !(fields().kind === "medication" && !fields().active) && (
              <>
                <label>
                  Reminder date <small>Optional</small>
                  <input
                    type="date"
                    min="1900-01-01"
                    max="9900-12-31"
                    value={fields().due}
                    onInput={(e) =>
                      patch({
                        due: e.target.value,
                        repeatDays: e.target.value ? fields().repeatDays : 0,
                      })
                    }
                  />
                </label>
                {fields().due && (
                  <label>
                    Repeat every (days)
                    <input
                      type="number"
                      inputmode="numeric"
                      min="0"
                      max="3650"
                      value={fields().repeatDays || ""}
                      placeholder="Once"
                      onInput={(e) =>
                        patch({
                          repeatDays: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                )}
              </>
            )}
          <small>Shared with all three members.</small>
          <button
            class="primary"
            disabled={
              busy() ||
              !fields().title.trim() ||
              (exercise() && (!elapsed() || elapsed() > 604800))
            }
          >
            {busy()
              ? "Saving…"
              : exercise()
                ? queue() && !props.draft.entry && !recovery?.online()
                  ? "Save exercise offline"
                  : "Save exercise"
                : "Save entry"}
          </button>
          {props.draft.entry && (
            <button
              type="button"
              class="danger"
              disabled={busy()}
              onClick={() => confirm("delete")}
            >
              Delete entry
            </button>
          )}
        </form>
      )}
      {error() && <p role="alert">{error()}</p>}
    </Sheet>
  );
}
export default function Health(props: Props) {
  const [draft, open] = createSignal<Draft>();
  const [report, show] = createSignal(false);
  const [filter, filterBy] = createSignal("");
  const [limit, more] = createSignal(16);
  const pending = createMemo(() => reminders(props.entries));
  const history = createMemo(() =>
    props.entries
      .filter((e) => !e.deleted && (!filter() || e.kind === filter()))
      .sort((a, b) => b.day.localeCompare(a.day)),
  );
  const trash = createMemo(() => props.entries.filter((e) => e.deleted));
  const photos = createMemo(() => byDay(props.images));
  const pick = (entry: Entry, mode?: Draft["mode"]) =>
    open({
      entry,
      value: entry,
      mode,
    });
  function add() {
    open({
      value: {
        kind: "vet",
        title: "",
        day: props.today,
        note: "",
        due: "",
        repeatDays: 0,
      },
    });
  }
  return (
    <div class="health">
      <div class="row spread">
        <h2>Health</h2>
        <button class="link" onClick={() => show(true)}>
          <FilePdfIcon /> Vet report
        </button>
      </div>
      <div class="care-split">
        <button class="primary" onClick={() => props.startExercise(true)}>
          <PersonSimpleWalkIcon />
          Exercise
        </button>
        <button class="care-action" onClick={add}>
          <PlusIcon />
          Add entry
        </button>
      </div>
      <section class="care-reminders">
        <h3>
          <BellIcon />
          Reminders
        </h3>
        {!pending().length && (
          <p>Set a reminder date on an entry to see it here.</p>
        )}
        {pending().map((e) => (
          <div class="row spread">
            <button
              class="care-description"
              aria-label={"Schedule " + e.title}
              onClick={() => pick(e)}
            >
              <small class={e.due < props.today ? "overdue" : ""}>
                {e.due < props.today
                  ? "Overdue · "
                  : e.due === props.today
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
              class="link"
              onClick={() => pick(e, "complete")}
              aria-label={"Mark " + e.title + " done"}
            >
              <CheckIcon />
              Done
            </button>
          </div>
        ))}
        <Push />
        <Push walk />
      </section>
      <div class="row spread">
        <h3>Journal</h3>
        <select
          aria-label="Filter journal"
          value={filter()}
          onChange={(e) => {
            filterBy(e.target.value);
            more(16);
          }}
        >
          <option value="">All entries</option>
          {Object.entries(categories).map(([k, name]) => (
            <option value={k}>{name}</option>
          ))}
        </select>
      </div>
      {!history().length && (
        <p>
          No{" "}
          {filter()
            ? categories[filter() as keyof typeof categories].toLowerCase() +
              " "
            : ""}
          entries for {props.title} yet.
        </p>
      )}
      {history()
        .slice(0, limit())
        .map((e) => (
          <article>
            <div class="row spread">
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
                <strong class="journal-exercise">{exerciseSummary(e)}</strong>
                {timing(e) && <small>{timing(e)}</small>}
                {e.hasRoute && <SavedTrail entry={e} profile={props.profile} />}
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
            <button class="link" onClick={() => props.gallery(e.day)}>
              <ImagesIcon />
              {photos().has(e.day) ? "View photos" : "Add photos"}
            </button>
          </article>
        ))}
      {history().length > limit() && (
        <button class="link" onClick={() => more(limit() + 20)}>
          Older entries
        </button>
      )}
      {!!trash().length && (
        <details>
          <summary>Deleted entries ({trash().length})</summary>
          {trash().map((e) => (
            <button class="link" onClick={() => pick(e, "restore")}>
              Restore {e.title} · {date(e.day)}
            </button>
          ))}
        </details>
      )}
      {props.exercise && (
        <Exercise
          profile={props.profile}
          title={props.title}
          close={() => props.startExercise(false)}
          finish={(value, requestId) => {
            props.startExercise(false);
            filterBy("");
            open({
              value,
              recorded: true,
              history: props.entries.filter((e) => e.day <= props.today),
              requestId,
            });
          }}
        />
      )}
      {draft() && (
        <Editor
          {...props}
          draft={draft()!}
          close={() => open(undefined)}
          updated={(item) => {
            props.updated(item);
            filterBy("");
          }}
        />
      )}
      {report() && (
        <Loading fallback={<p role="status">Opening report…</p>}>
          <Report {...props} close={() => show(false)} />
        </Loading>
      )}
    </div>
  );
}
