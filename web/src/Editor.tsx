import { QueueContext } from "./offline";
import { useContext, untrack, createSignal, createMemo } from "solid-js";
import { cell, createMachineActor } from "./reactive";
import { draftMachine } from "./flows/weights";
import {
  type Reading,
  type Change,
  type HistoryPage,
  dateOf,
  localInput,
  nameOf,
  weightText,
  pairedWeights,
  fields,
} from "./data";
import { type Prepared } from "./gallery";
import { useUnsavedChanges } from "./Sheet";
import { PhotoInput } from "./Photo";
import {
  destination,
  measurement,
  people,
  startingSelection,
  type Method,
} from "./weigh";
export function AddPet(props: {
  busy: boolean;
  error: string;
  create: (name: string, token: string) => void;
}) {
  const [name, setName] = createSignal("");
  useUnsavedChanges(() => !!name().trim());
  const request = cell<{
    name: string;
    token: string;
  } | null>(null);
  function submit(event: SubmitEvent) {
    event.preventDefault();
    const trimmed = name().trim();
    if (!trimmed || props.busy) return;
    if (request.current?.name !== trimmed)
      request.current = {
        name: trimmed,
        token: crypto.randomUUID(),
      };
    props.create(trimmed, request.current.token);
  }
  return (
    <form onSubmit={submit}>
      <label>
        Pet name
        <input
          required
          placeholder="Enter a name"
          value={name()}
          onInput={(e) => setName(e.target.value)}
          data-pet-name
          disabled={props.busy}
          autocomplete="off"
          maxlength={32}
        />
      </label>
      <small>
        Each pet has its own history, chart and photos. All three members can
        view and manage them.
      </small>
      {props.error && <p role="alert">{props.error}</p>}
      <button class="primary" disabled={!name().trim() || props.busy}>
        {props.busy ? "Adding…" : "Add pet"}
      </button>
    </form>
  );
}
export function Editor(props: {
  page: HistoryPage;
  initialDay?: string;
  row?: Reading;
  commit: (v: Change, target: string) => void;
  busy: boolean;
  error: string;
}) {
  // Seed the draft once per opened editor. Background refreshes must not overwrite edits.
  const { page, row, initialDay } = untrack(() => ({
    page: props.page,
    row: props.row,
    initialDay: props.initialDay,
  }));
  const queue = useContext(QueueContext);
  const [selection, select] = createSignal(
    startingSelection(page, page.profile, page.viewer),
  );
  const paired = createMemo(() => selection().method === "together");
  const target = createMemo(() => destination(selection()));
  const label = (id: string) => nameOf(id, props.page.pets);
  const [human, setHuman] = createSignal("");
  const [combined, setCombined] = createSignal("");
  const [photo, setPhoto] = createSignal<Prepared | null>();
  const [draft, send] = createMachineActor(
    draftMachine.provide({
      actions: {
        commit: (_, { change, target }) => props.commit(change, target),
      },
    }),
  );
  const processing = createMemo(() => draft().matches("preparing"));
  function setProcessing(value: boolean) {
    send({
      type: value ? "PREPARE" : "PREPARED",
    });
  }
  const validation = createMemo(() => draft().context.validation);
  function setValidation(message: string) {
    send({
      type: "VALIDATION",
      message,
    });
  }
  const [weights, setWeights] = createSignal<Record<string, string>>(
    row
      ? {
          [page.profile]: weightText(Number(row.weight)),
        }
      : {},
  );
  const weight = createMemo(() => weights()[target()] ?? "");
  const opened = new Date();
  const initialTime = initialDay
    ? initialDay + localInput(opened).slice(10)
    : localInput(row ? dateOf(row) : opened);
  const [at, setAt] = createSignal(initialTime);
  const [note, setNote] = createSignal(row?.note ?? "");
  useUnsavedChanges(
    () =>
      note() !== (props.row?.note ?? "") ||
      at() !== initialTime ||
      processing() ||
      !!photo() ||
      (photo() === null && !!props.row?.hasPhoto) ||
      !!combined() ||
      !!human() ||
      (props.row
        ? weight() !== weightText(Number(props.row.weight))
        : Object.values(weights()).some(Boolean)),
  );
  const resultData = createMemo(() => {
    let result = "",
      problem = "";
    if (paired() && combined() && human()) {
      try {
        result = pairedWeights(combined(), human()).pet;
      } catch (e) {
        problem = (e as Error).message;
      }
    }
    return {
      result,
      problem,
    };
  });
  function choose(method: Method) {
    setValidation("");
    select({
      ...selection(),
      method,
    });
  }
  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (processing() || props.busy) return;
    try {
      const entry = measurement(selection(), weight(), combined(), human());
      const v = fields(entry.weight, at(), note(), props.row);
      // Keep second precision for quick successive weigh-ins, but preserve the
      // displayed minute and the same timestamp if a save has to be retried.
      if (!props.row && at() === localInput(opened))
        v.at = opened.toISOString();
      const payload = {
        ...v,
        galleryPhoto: photo()
          ? {
              ...photo()!,
              day: at().slice(0, 10),
              caption: "",
            }
          : undefined,
        photo: props.row?.hasPhoto && photo() === null ? null : undefined,
        pair: entry.pair,
      };
      send({
        type: "VALID",
        submission: {
          target: target(),
          change: {
            ...payload,
            requestId: crypto.randomUUID(),
            action: props.row ? "edit" : "add",
            id: props.row?.id,
            version: props.row?.version,
          },
        },
      });
    } catch (e) {
      setValidation((e as Error).message);
    }
  }
  return (
    <form class="weight-form" onSubmit={submit}>
      {!props.row && (
        <>
          <div class="mode-switch" role="group" aria-label="Weighing method">
            {(
              [
                ["pet", "Pet only"],
                ["together", "Person + pet"],
                ["person", "Person only"],
              ] as const
            ).map(([key, text]) => (
              <button
                type="button"
                disabled={
                  props.busy ||
                  (key !== "person" && !Object.keys(props.page.pets).length)
                }
                aria-pressed={selection().method === key ? "true" : "false"}
                onClick={() => choose(key)}
              >
                {text}
              </button>
            ))}
          </div>
          <div class={paired() ? "pair-inputs" : "single-profile"}>
            {selection().method !== "person" && (
              <label>
                Pet
                <select
                  aria-label="Pet"
                  value={selection().pet}
                  disabled={props.busy}
                  onChange={(e) => {
                    select({
                      ...selection(),
                      pet: e.target.value,
                    });
                    setCombined("");
                    setValidation("");
                  }}
                >
                  {Object.entries(props.page.pets).map(([id, name]) => (
                    <option value={id}>{name}</option>
                  ))}
                </select>
              </label>
            )}
            {selection().method !== "pet" && (
              <label>
                Person
                <select
                  aria-label="Person"
                  value={selection().person}
                  disabled={props.busy}
                  onChange={(e) => {
                    select({
                      ...selection(),
                      person: e.target.value,
                    });
                    setHuman("");
                    setCombined("");
                    setValidation("");
                  }}
                >
                  {people(props.page).map((id) => (
                    <option value={id}>
                      {label(id)}
                      {props.page.viewer === id ? " (me)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </>
      )}
      {paired() ? (
        <div class="together">
          <div class="pair-inputs">
            <label>
              Together (lb)
              <input
                inputmode="decimal"
                disabled={props.busy}
                required
                placeholder="0.0"
                value={combined()}
                onInput={(e) => {
                  setCombined(e.target.value);
                  setValidation("");
                }}
              />
            </label>
            <label>
              {label(selection().person)} alone (lb)
              <input
                inputmode="decimal"
                disabled={props.busy}
                required
                placeholder="0.0"
                value={human()}
                onInput={(e) => {
                  setHuman(e.target.value);
                  setValidation("");
                }}
              />
            </label>
          </div>
          <div class="pair-result row spread" role="status">
            <span>
              {label(selection().pet)}
              <small>Together − {label(selection().person)}</small>
            </span>
            <strong>
              {resultData().result
                ? weightText(Number(resultData().result)) + " lb"
                : "—"}
            </strong>
          </div>
          {resultData().problem && (
            <small class="danger" role="alert">
              {resultData().problem}
            </small>
          )}
          <small>Both weights will be saved.</small>
        </div>
      ) : (
        <label>
          {label(target())}’s weight (lb)
          <input
            required
            inputmode="decimal"
            disabled={props.busy}
            type="text"
            placeholder="0.0"
            value={weight()}
            onInput={(e) => {
              setWeights({
                ...weights(),
                [target()]: e.target.value,
              });
              setValidation("");
            }}
          />
        </label>
      )}
      <label>
        Date and time
        <input
          type="datetime-local"
          required
          value={at()}
          disabled={props.busy}
          max={localInput(new Date())}
          onInput={(e) => setAt(e.target.value)}
        />
      </label>
      {paired() && (
        <fieldset class="attachment-owner">
          <legend>Attach note and photo to</legend>
          <div class="mode-switch">
            {(["pet", "person"] as const).map((recipient) => (
              <button
                type="button"
                aria-pressed={
                  target() === selection()[recipient] ? "true" : "false"
                }
                disabled={props.busy}
                onClick={() =>
                  select({
                    ...selection(),
                    recipient,
                  })
                }
              >
                {label(selection()[recipient])}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <label>
        Note{paired() ? " for " + label(target()) : ""} <small>Optional</small>
        <textarea
          placeholder="At home, after a walk…"
          rows={2}
          value={note()}
          disabled={props.busy}
          maxlength={500}
          onInput={(e) => setNote(e.target.value)}
        />
      </label>
      <PhotoInput
        owner={paired() ? label(target()) : undefined}
        profile={target()}
        row={props.row}
        photo={photo()}
        setPhoto={setPhoto}
        processing={processing()}
        setProcessing={setProcessing}
        disabled={props.busy}
      />
      <small>
        All three members can view and edit weights, notes and photos.
      </small>
      <div class="save-weight">
        {(validation() || props.error) && (
          <p role="alert">{validation() || props.error}</p>
        )}
        {paired() && resultData().result && (
          <span class="compact-result" aria-hidden="true">
            {label(selection().pet)} · {weightText(Number(resultData().result))}{" "}
            lb
          </span>
        )}
        <button
          class="primary"
          disabled={props.busy || processing() || !!resultData().problem}
        >
          {props.busy
            ? "Saving…"
            : props.row
              ? "Save changes"
              : (paired() ? "Save both weights" : "Save weight") +
                (queue() ? " offline" : "")}
        </button>
      </div>
    </form>
  );
}
