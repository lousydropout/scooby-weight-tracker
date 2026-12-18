import { useRef, useState } from "react";
import { PawPrintIcon, CameraIcon } from "@phosphor-icons/react";
import { Sheet } from "./Sheet";
import { dayOf, jpegUrl } from "./gallery";
import { prepare } from "./prepare";
import { ageAt, type PetDetails, type PetChange } from "./pets";

export default function PetEditor({
  id,
  pet,
  title,
  busy,
  error,
  save,
  close,
}: {
  id: string;
  pet?: PetDetails;
  title: string;
  busy: boolean;
  error: string;
  save: (body: PetChange) => void;
  close: () => void;
}) {
  const [name, setName] = useState(title),
    [birthday, setBirthday] = useState(pet?.birthday || ""),
    [breed, setBreed] = useState(pet?.breed || ""),
    [adopted, setAdopted] = useState(pet?.adopted || ""),
    [avatar, setAvatar] = useState(pet?.avatar || "");
  const [processing, process] = useState(false),
    [pictureError, setPictureError] = useState(""),
    [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const today = dayOf(new Date());
  const invalid = birthday && adopted && birthday > adopted;
  const changed =
    name !== title ||
    birthday !== (pet?.birthday || "") ||
    breed !== (pet?.breed || "") ||
    adopted !== (pet?.adopted || "") ||
    avatar !== (pet?.avatar || "");
  const dirty = changed || processing;
  const version = pet?.version ?? 0;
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
      title={confirm ? "Archive " + title + "?" : "Pet profile"}
      busy={busy || processing}
      dirty={dirty}
      close={close}
    >
      {confirm ? (
        <>
          <p>
            This hides {title} from the profile picker and new weigh-ins for
            everyone using this PWA. Weights and photos stay intact. Restore the
            profile in Settings.
          </p>
          <div className="actions">
            <button disabled={busy} onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              disabled={busy}
              className="danger"
              onClick={() =>
                save({
                  id,
                  version,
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
          className="pet-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed && !invalid && !processing && !busy)
              save({
                id,
                version,
                name,
                breed,
                birthday,
                adopted,
                avatar,
                requestId: crypto.randomUUID(),
                action: "editPet",
              });
          }}
        >
          <div className="row">
            <span className="avatar">
              {avatar || id === "scooby" ? (
                <img
                  alt="Pet portrait"
                  src={avatar ? jpegUrl(avatar) : "/icons/icon-192x192.png"}
                />
              ) : (
                <PawPrintIcon size={32} />
              )}
            </span>
            <input
              ref={input}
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
              className="link"
              disabled={busy || processing}
              onClick={() => input.current?.click()}
            >
              <CameraIcon /> {processing ? "Preparing…" : "Choose picture"}
            </button>
            {avatar && (
              <button
                type="button"
                disabled={busy || processing}
                onClick={() => setAvatar("")}
              >
                Remove
              </button>
            )}
          </div>
          {pictureError && <p role="alert">{pictureError}</p>}
          <label>
            Pet name
            <input
              required
              value={name}
              maxLength={32}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Breed <small>Optional</small>
            <input
              maxLength={80}
              value={breed}
              disabled={busy}
              onChange={(e) => setBreed(e.target.value)}
            />
          </label>
          <label>
            Birthday <small>{ageAt(birthday, today) || "Optional"}</small>
            <input
              type="date"
              min="1900-01-01"
              max={today}
              value={birthday}
              disabled={busy}
              onChange={(e) => setBirthday(e.target.value)}
            />
          </label>
          <label>
            Adoption date <small>Optional</small>
            <input
              type="date"
              min="1900-01-01"
              max={today}
              value={adopted}
              disabled={busy}
              onChange={(e) => setAdopted(e.target.value)}
            />
          </label>
          {invalid && (
            <small role="alert">Adoption can’t be before birth.</small>
          )}
          <small>
            All three members can view and edit this profile. Changing the name
            keeps the entire history.
          </small>
          <button
            type="button"
            className="danger"
            disabled={busy || dirty}
            onClick={() => setConfirm(true)}
          >
            Archive pet
          </button>
          <div className="save-weight">
            <button
              disabled={
                busy || processing || !changed || !!invalid || !name.trim()
              }
              className="primary"
            >
              Save profile
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </Sheet>
  );
}
