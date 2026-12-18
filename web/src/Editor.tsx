import { useRef, useState, type FormEvent } from "react";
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

export function AddPet({
  busy,
  error,
  create,
}: {
  busy: boolean;
  error: string;
  create: (name: string, token: string) => void;
}) {
  const [name, setName] = useState("");
  useUnsavedChanges(!!name.trim());
  const request = useRef<{ name: string; token: string } | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    if (request.current?.name !== trimmed)
      request.current = { name: trimmed, token: crypto.randomUUID() };
    create(trimmed, request.current.token);
  }
  return (
    <form onSubmit={submit}>
      <label>
        Pet name
        <input
          required
          placeholder="Enter a name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          data-pet-name
          disabled={busy}
          autoComplete="off"
          maxLength={32}
        />
      </label>
      <small>
        Each pet has its own history, chart and photos. All three members can
        view and manage them.
      </small>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!name.trim() || busy}>
        {busy ? "Adding…" : "Add pet"}
      </button>
    </form>
  );
}

export function Editor({
  initialDay,
  page,
  row,
  commit,
  busy,
  error,
}: {
  page: HistoryPage;
  initialDay?: string;
  row?: Reading;
  commit: (v: Change, target: string) => void;
  busy: boolean;
  error: string;
}) {
  const { profile, viewer, pets } = page;
  const [selection, select] = useState(() =>
    startingSelection(page, profile, viewer),
  );
  const { method, person, pet } = selection;
  const paired = method === "together";
  const target = destination(selection);
  const label = (id: string) => nameOf(id, pets);
  const [human, setHuman] = useState("");
  const [combined, setCombined] = useState("");
  const [photo, setPhoto] = useState<Prepared | null>();
  const [processing, setProcessing] = useState(false);
  const [weights, setWeights] = useState<Record<string, string>>(() =>
    row ? { [profile]: weightText(Number(row.weight)) } : {},
  );
  const weight = weights[target] ?? "";
  const [opened] = useState(() => new Date());
  const [initialTime] = useState(() =>
    initialDay
      ? initialDay + localInput(opened).slice(10)
      : localInput(row ? dateOf(row) : opened),
  );
  const [at, setAt] = useState(initialTime);
  const [note, setNote] = useState(row?.note ?? "");
  useUnsavedChanges(
    note !== (row?.note ?? "") ||
      at !== initialTime ||
      processing ||
      !!photo ||
      (photo === null && !!row?.hasPhoto) ||
      !!combined ||
      !!human ||
      (row
        ? weight !== weightText(Number(row.weight))
        : Object.values(weights).some(Boolean)),
  );
  const [validation, setValidation] = useState("");
  const pending = useRef<{ target: string; change: Change } | null>(null);
  let result = "",
    problem = "";
  if (paired && combined && human) {
    try {
      result = pairedWeights(combined, human).pet;
    } catch (e) {
      problem = (e as Error).message;
    }
  }
  function choose(method: Method) {
    setValidation("");
    select({ ...selection, method });
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (processing || busy) return;
    try {
      const entry = measurement(selection, weight, combined, human);
      const v = fields(entry.weight, at, note, row);
      // Keep second precision for quick successive weigh-ins, but preserve the
      // displayed minute and the same timestamp if a save has to be retried.
      if (!row && at === localInput(opened)) v.at = opened.toISOString();
      const payload = {
        ...v,
        galleryPhoto: photo
          ? { ...photo, day: at.slice(0, 10), caption: "" }
          : undefined,
        photo: row?.hasPhoto && photo === null ? null : undefined,
        pair: entry.pair,
      };
      const old = pending.current?.change;
      if (
        !old ||
        pending.current?.target !== target ||
        old.weight !== v.weight ||
        old.at !== v.at ||
        old.note !== v.note ||
        old.galleryPhoto?.jpeg !== photo?.jpeg ||
        old.galleryPhoto?.file !== photo?.file ||
        old.photo !== payload.photo ||
        JSON.stringify(old.pair) !== JSON.stringify(entry.pair)
      ) {
        pending.current = {
          target,
          change: {
            ...payload,
            requestId: crypto.randomUUID(),
            action: row ? "edit" : "add",
            id: row?.id,
            version: row?.version,
          },
        };
      }
      setValidation("");
      commit(pending.current!.change, target);
    } catch (e) {
      setValidation((e as Error).message);
    }
  }
  return (
    <form className="weight-form" onSubmit={submit}>
      {!row && (
        <>
          <div
            className="mode-switch"
            role="group"
            aria-label="Weighing method"
          >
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
                  busy || (key !== "person" && !Object.keys(pets).length)
                }
                key={key}
                aria-pressed={method === key}
                onClick={() => choose(key)}
              >
                {text}
              </button>
            ))}
          </div>
          <div className={paired ? "pair-inputs" : "single-profile"}>
            {method !== "person" && (
              <label>
                Pet
                <select
                  aria-label="Pet"
                  value={pet}
                  disabled={busy}
                  onChange={(e) => {
                    select({ ...selection, pet: e.target.value });
                    setCombined("");
                    setValidation("");
                  }}
                >
                  {Object.entries(pets).map(([id, name]) => (
                    <option value={id} key={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {method !== "pet" && (
              <label>
                Person
                <select
                  aria-label="Person"
                  value={person}
                  disabled={busy}
                  onChange={(e) => {
                    select({ ...selection, person: e.target.value });
                    setHuman("");
                    setCombined("");
                    setValidation("");
                  }}
                >
                  {people(page).map((id) => (
                    <option value={id} key={id}>
                      {label(id)}
                      {viewer === id ? " (me)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </>
      )}
      {paired ? (
        <div className="together">
          <div className="pair-inputs">
            <label>
              Together (lb)
              <input
                inputMode="decimal"
                disabled={busy}
                required
                placeholder="0.0"
                value={combined}
                onChange={(e) => {
                  setCombined(e.target.value);
                  setValidation("");
                }}
              />
            </label>
            <label>
              {label(person)} alone (lb)
              <input
                inputMode="decimal"
                disabled={busy}
                required
                placeholder="0.0"
                value={human}
                onChange={(e) => {
                  setHuman(e.target.value);
                  setValidation("");
                }}
              />
            </label>
          </div>
          <div className="pair-result row spread" role="status">
            <span>
              {label(pet)}
              <small>Together − {label(person)}</small>
            </span>
            <strong>{result ? weightText(Number(result)) + " lb" : "—"}</strong>
          </div>
          {problem && (
            <small className="danger" role="alert">
              {problem}
            </small>
          )}
          <small>Both weights will be saved.</small>
        </div>
      ) : (
        <label>
          {label(target)}’s weight (lb)
          <input
            required
            inputMode="decimal"
            disabled={busy}
            type="text"
            placeholder="0.0"
            value={weight}
            onChange={(e) => {
              setWeights({ ...weights, [target]: e.target.value });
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
          value={at}
          disabled={busy}
          max={localInput(new Date())}
          onChange={(e) => setAt(e.target.value)}
        />
      </label>
      {paired && (
        <fieldset className="attachment-owner">
          <legend>Attach note and photo to</legend>
          <div className="mode-switch">
            {(["pet", "person"] as const).map((recipient) => (
              <button
                key={recipient}
                type="button"
                aria-pressed={target === selection[recipient]}
                disabled={busy}
                onClick={() => select({ ...selection, recipient })}
              >
                {label(selection[recipient])}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <label>
        Note{paired ? " for " + label(target) : ""} <small>Optional</small>
        <textarea
          placeholder="At home, after a walk…"
          rows={2}
          value={note}
          disabled={busy}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <PhotoInput
        owner={paired ? label(target) : undefined}
        profile={target}
        row={row}
        photo={photo}
        setPhoto={setPhoto}
        processing={processing}
        setProcessing={setProcessing}
        disabled={busy}
      />
      <small>
        All three members can view and edit weights, notes and photos.
      </small>
      <div className="save-weight">
        {(validation || error) && <p role="alert">{validation || error}</p>}
        {paired && result && (
          <span className="compact-result" aria-hidden="true">
            {label(pet)} · {weightText(Number(result))} lb
          </span>
        )}
        <button className="primary" disabled={busy || processing || !!problem}>
          {busy
            ? "Saving…"
            : row
              ? "Save changes"
              : paired
                ? "Save both weights"
                : "Save weight"}
        </button>
      </div>
    </form>
  );
}
