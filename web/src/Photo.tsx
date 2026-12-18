import { useEffect, useRef, useState } from "react";
import {
  CameraIcon,
  ImageIcon,
  TrashIcon,
  ArrowsOutSimpleIcon,
  XIcon,
} from "@phosphor-icons/react";
import * as api from "./api";
import type { Reading } from "./data";

const prefix = "data:image/jpeg;base64,";
import { prepare } from "./prepare";
import { captureLabel, type Prepared } from "./gallery";

export function PhotoInput({
  owner,
  profile,
  row,
  photo,
  setPhoto,
  processing,
  setProcessing,
  disabled,
}: {
  owner?: string;
  profile: string;
  row?: Reading;
  photo?: Prepared | null;
  setPhoto: (data: Prepared | null) => void;
  processing: boolean;
  setProcessing: (v: boolean) => void;
  disabled: boolean;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  async function choose(el: HTMLInputElement) {
    const file = el.files?.[0];
    if (!file) return;
    el.value = "";
    setProcessing(true);
    setError("");
    try {
      setPhoto(await prepare(file));
    } catch {
      setError(
        "Couldn't prepare that photo. Choose a smaller JPEG or try the camera again.",
      );
    } finally {
      setProcessing(false);
    }
  }
  const existing = row?.hasPhoto && photo === undefined;
  return (
    <div className="photo-field">
      <div className="row spread">
        <b>{owner ? "Photo for " + owner : "Add to this date’s gallery"}</b>
        <small>Optional</small>
      </div>
      {existing && row && <SavedPhoto profile={profile} row={row} preview />}
      {photo && (
        <>
          <img
            className="photo-preview"
            src={prefix + photo.jpeg}
            alt="Selected weigh-in"
          />
          <small>
            {captureLabel(photo.captured)}. This photo will use the weigh-in
            date. The original may include GPS location and is shared with all
            three members.
          </small>
        </>
      )}
      <input
        hidden
        type="file"
        aria-label="Take a photo"
        accept="image/*"
        capture="environment"
        ref={camera}
        onChange={(e) => choose(e.currentTarget)}
      />
      <input
        hidden
        type="file"
        aria-label="Choose a photo"
        accept="image/*"
        ref={library}
        onChange={(e) => choose(e.currentTarget)}
      />
      <div className="row">
        <button
          type="button"
          disabled={disabled || processing}
          onClick={() => camera.current?.click()}
        >
          <CameraIcon /> Camera
        </button>
        <button
          type="button"
          disabled={disabled || processing}
          onClick={() => library.current?.click()}
        >
          <ImageIcon /> Library
        </button>
        {(photo || existing) && (
          <button
            type="button"
            className="danger"
            aria-label="Remove photo"
            disabled={disabled || processing}
            onClick={() => {
              setPhoto(null);
              setError("");
            }}
          >
            <TrashIcon />
          </button>
        )}
      </div>
      {processing && <small role="status">Preparing photo…</small>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function SavedPhoto({
  profile,
  row,
  preview = false,
}: {
  profile: string;
  row: Reading;
  preview?: boolean;
}) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const lightbox = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let stale = false;
    setSrc("");
    setFailed(false);
    api
      .photo(profile, row.id)
      .then((data) => {
        if (!stale) setSrc(prefix + data);
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [profile, row.id, row.version, attempt]);
  if (failed)
    return (
      <button
        type="button"
        className="link"
        onClick={() => retry((x) => x + 1)}
      >
        Retry photo
      </button>
    );
  if (!src) return <small>Loading photo…</small>;
  if (preview)
    return <img className="photo-preview" src={src} alt="Current attachment" />;
  return (
    <>
      <button
        type="button"
        className="saved-photo"
        aria-label="View full photo"
        onClick={() => lightbox.current?.showModal()}
      >
        <img src={src} alt="Weigh-in" />
        <ArrowsOutSimpleIcon />
      </button>
      <dialog className="photo-full" ref={lightbox} aria-label="Weigh-in photo">
        <button
          aria-label="Close photo"
          className="close"
          onClick={() => lightbox.current?.close()}
        >
          <XIcon />
        </button>
        <img src={src} alt="Weigh-in" />
      </dialog>
    </>
  );
}
