import { createSignal, createMemo } from "solid-js";
import { cell, bindRef } from "./reactive";
import { PawPrintIcon, CameraIcon } from "./icons";
import { Sheet } from "./Sheet";
import { dayOf, jpegUrl } from "./gallery";
import { prepare } from "./prepare";
import { ageAt, type PetDetails, type PetChange } from "./pets";
export default function PetEditor(props: {
  id: string;
  pet?: PetDetails;
  title: string;
  busy: boolean;
  error: string;
  save: (body: PetChange) => void;
  close: () => void;
}) {
  const [name, setName] = createSignal(props.title),
    [birthday, setBirthday] = createSignal(props.pet?.birthday || ""),
    [breed, setBreed] = createSignal(props.pet?.breed || ""),
    [adopted, setAdopted] = createSignal(props.pet?.adopted || ""),
    [avatar, setAvatar] = createSignal(props.pet?.avatar || "");
  const [processing, process] = createSignal(false),
    [pictureError, setPictureError] = createSignal(""),
    [confirm, setConfirm] = createSignal(false);
  const input = cell<HTMLInputElement>(null);
  const today = createMemo(() => dayOf(new Date()));
  const invalid = createMemo(
    () => birthday() && adopted() && birthday() > adopted(),
  );
  const changed = createMemo(
    () =>
      name() !== props.title ||
      birthday() !== (props.pet?.birthday || "") ||
      breed() !== (props.pet?.breed || "") ||
      adopted() !== (props.pet?.adopted || "") ||
      avatar() !== (props.pet?.avatar || ""),
  );
  const dirty = createMemo(() => changed() || processing());
  const version = createMemo(() => props.pet?.version ?? 0);
  async function pick(file?: File) {
    if (!file) return;
    process(true);
    setPictureError("");
    try {
      setAvatar((await prepare(file)).thumb);
    } catch {
      setPictureError("Couldn’t read that picture. Try a JPEG or PNG.");
    } finally {
      process(false);
    }
  }
  return (
    <Sheet
      title={confirm() ? "Archive " + props.title + "?" : "Pet profile"}
      busy={props.busy || processing()}
      dirty={dirty()}
      close={props.close}
    >
      {confirm() ? (
        <>
          <p>
            This hides {props.title} from the profile picker and new weigh-ins
            for everyone using this PWA. Weights and photos stay intact. Restore
            the profile in Settings.
          </p>
          <div class="actions">
            <button disabled={props.busy} onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              disabled={props.busy}
              class="danger"
              onClick={() =>
                props.save({
                  id: props.id,
                  version: version(),
                  requestId: crypto.randomUUID(),
                  action: "archivePet",
                })
              }
            >
              Archive pet
            </button>
          </div>
        </>
      ) : (
        <form
          class="pet-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed() && !invalid() && !processing() && !props.busy)
              props.save({
                id: props.id,
                version: version(),
                name: name(),
                breed: breed(),
                birthday: birthday(),
                adopted: adopted(),
                avatar: avatar(),
                requestId: crypto.randomUUID(),
                action: "editPet",
              });
          }}
        >
          <div class="row">
            <span class="avatar">
              {avatar() || props.id === "scooby" ? (
                <img
                  alt="Pet portrait"
                  src={avatar() ? jpegUrl(avatar()) : "/icons/icon-192x192.png"}
                />
              ) : (
                <PawPrintIcon size={32} />
              )}
            </span>
            <input
              ref={bindRef(input)}
              type="file"
              accept="image/*"
              hidden
              aria-label="Pet picture"
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              class="link"
              disabled={props.busy || processing()}
              onClick={() => input.current?.click()}
            >
              <CameraIcon /> {processing() ? "Preparing…" : "Choose picture"}
            </button>
            {avatar() && (
              <button
                type="button"
                disabled={props.busy || processing()}
                onClick={() => setAvatar("")}
              >
                Remove
              </button>
            )}
          </div>
          {pictureError() && <p role="alert">{pictureError()}</p>}
          <label>
            Pet name
            <input
              required
              value={name()}
              maxlength={32}
              disabled={props.busy}
              onInput={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Breed <small>Optional</small>
            <input
              maxlength={80}
              value={breed()}
              disabled={props.busy}
              onInput={(e) => setBreed(e.target.value)}
            />
          </label>
          <label>
            Birthday <small>{ageAt(birthday(), today()) || "Optional"}</small>
            <input
              type="date"
              min="1900-01-01"
              max={today()}
              value={birthday()}
              disabled={props.busy}
              onInput={(e) => setBirthday(e.target.value)}
            />
          </label>
          <label>
            Adoption date <small>Optional</small>
            <input
              type="date"
              min="1900-01-01"
              max={today()}
              value={adopted()}
              disabled={props.busy}
              onInput={(e) => setAdopted(e.target.value)}
            />
          </label>
          {invalid() && (
            <small role="alert">Adoption can’t be before birth.</small>
          )}
          <small>
            All three members can view and edit this profile. Changing the name
            keeps the entire history.
          </small>
          <button
            type="button"
            class="danger"
            disabled={props.busy || dirty()}
            onClick={() => setConfirm(true)}
          >
            Archive pet
          </button>
          <div class="save-weight">
            <button
              disabled={
                props.busy ||
                processing() ||
                !changed() ||
                !!invalid() ||
                !name().trim()
              }
              class="primary"
            >
              Save profile
            </button>
          </div>
        </form>
      )}
      {props.error && <p role="alert">{props.error}</p>}
    </Sheet>
  );
}
