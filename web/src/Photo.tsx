import { createSignal, createMemo, createEffect } from "solid-js";
import { cell, watch, bindRef } from "./reactive";
import {
  CameraIcon,
  ImageIcon,
  TrashIcon,
  ArrowsOutSimpleIcon,
  XIcon,
} from "./icons";
import * as api from "./api";
import type { Reading } from "./data";
const prefix = "data:image/jpeg;base64,";
import { prepare } from "./prepare";
import { captureLabel, type Prepared } from "./gallery";
export function PhotoInput(props: {
  owner?: string;
  profile: string;
  row?: Reading;
  photo?: Prepared | null;
  setPhoto: (data: Prepared | null) => void;
  processing: boolean;
  setProcessing: (v: boolean) => void;
  disabled: boolean;
}) {
  const camera = cell<HTMLInputElement>(null);
  const library = cell<HTMLInputElement>(null);
  const [error, setError] = createSignal("");
  async function choose(el: HTMLInputElement) {
    const file = el.files?.[0];
    if (!file) return;
    el.value = "";
    props.setProcessing(true);
    setError("");
    try {
      props.setPhoto(await prepare(file));
    } catch {
      setError(
        "Couldn't prepare that photo. Choose a smaller JPEG or try the camera again.",
      );
    } finally {
      props.setProcessing(false);
    }
  }
  const existing = createMemo(
    () => props.row?.hasPhoto && props.photo === undefined,
  );
  return (
    <div class="photo-field">
      <div class="row spread">
        <b>
          {props.owner
            ? "Photo for " + props.owner
            : "Add to this date’s gallery"}
        </b>
        <small>Optional</small>
      </div>
      {existing() && props.row && (
        <SavedPhoto profile={props.profile} row={props.row} preview />
      )}
      {props.photo && (
        <>
          <img
            class="photo-preview"
            src={prefix + props.photo.jpeg}
            alt="Selected weigh-in"
          />
          <small>
            {captureLabel(props.photo.captured)}. This photo will use the
            weigh-in date. The original may include GPS location and is shared
            with all three members.
          </small>
        </>
      )}
      <input
        hidden
        type="file"
        aria-label="Take a photo"
        accept="image/*"
        capture="environment"
        ref={bindRef(camera)}
        onChange={(e) => choose(e.currentTarget)}
      />
      <input
        hidden
        type="file"
        aria-label="Choose a photo"
        accept="image/*"
        ref={bindRef(library)}
        onChange={(e) => choose(e.currentTarget)}
      />
      <div class="row">
        <button
          type="button"
          disabled={props.disabled || props.processing}
          onClick={() => camera.current?.click()}
        >
          <CameraIcon /> Camera
        </button>
        <button
          type="button"
          disabled={props.disabled || props.processing}
          onClick={() => library.current?.click()}
        >
          <ImageIcon /> Library
        </button>
        {(props.photo || existing()) && (
          <button
            type="button"
            class="danger"
            aria-label="Remove photo"
            disabled={props.disabled || props.processing}
            onClick={() => {
              props.setPhoto(null);
              setError("");
            }}
          >
            <TrashIcon />
          </button>
        )}
      </div>
      {props.processing && <small role="status">Preparing photo…</small>}
      {error() && <p role="alert">{error()}</p>}
    </div>
  );
}
export function SavedPhoto(props: {
  profile: string;
  row: Reading;
  preview?: boolean;
}) {
  const preview = createMemo(() => props.preview ?? false);
  const [src, setSrc] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  const [attempt, retry] = createSignal(0);
  const lightbox = cell<HTMLDialogElement>(null);
  createEffect(
    watch(() => [props.profile, props.row.id, props.row.version, attempt()]),
    ([profile, id]) => {
      let stale = false;
      setSrc("");
      setFailed(false);
      api
        .photo(profile, id)
        .then((data) => {
          if (!stale) setSrc(prefix + data);
        })
        .catch(() => {
          if (!stale) setFailed(true);
        });
      return () => {
        stale = true;
      };
    },
  );
  return (
    <>
      {failed() ? (
        <button type="button" class="link" onClick={() => retry((x) => x + 1)}>
          Retry photo
        </button>
      ) : !src() ? (
        <small>Loading photo…</small>
      ) : preview() ? (
        <img class="photo-preview" src={src()} alt="Current attachment" />
      ) : (
        <>
          <button
            type="button"
            class="saved-photo"
            aria-label="View full photo"
            onClick={() => lightbox.current?.showModal()}
          >
            <img src={src()} alt="Weigh-in" />
            <ArrowsOutSimpleIcon />
          </button>
          <dialog
            class="photo-full"
            ref={bindRef(lightbox)}
            aria-label="Weigh-in photo"
          >
            <button
              aria-label="Close photo"
              class="close"
              onClick={() => lightbox.current?.close()}
            >
              <XIcon />
            </button>
            <img src={src()} alt="Weigh-in" />
          </dialog>
        </>
      )}
    </>
  );
}
