import {
  createEffect,
  createMemo,
  createUniqueId,
  createSignal,
  onSettled,
  createContext,
  useContext,
} from "solid-js";
import { watch, cell, bindRef } from "./reactive";
import type { JSX } from "@solidjs/web";
import { XIcon } from "./icons";
const DraftContext = createContext<{
  current: boolean;
} | null>(null);

// Keep the form mounted behind the confirmation so private drafts stay in memory.
export function useUnsavedChanges(changed: () => boolean) {
  const draft = useContext(DraftContext);
  createEffect(
    watch(() => [draft, changed()]),
    ([owner, dirty]) => {
      if (!owner) return;
      owner.current = dirty;
      return () => {
        owner.current = false;
      };
    },
  );
}
export function Sheet(props: {
  title: string;
  close: () => void;
  busy: boolean;
  children: JSX.Element;
  dirty?: boolean;
}) {
  const dirty = createMemo(() => props.dirty ?? false);
  const label = createUniqueId();
  const ref = cell<HTMLDialogElement>(null);
  const draft = cell(false);
  const [confirm, setConfirm] = createSignal(false);
  onSettled(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLElement>(
      "input[inputmode=decimal]:not([data-optional-distance]),input[data-pet-name],button[data-keep]",
    )?.focus();
    return () => el.close();
  });
  function dismiss() {
    if (props.busy) return;
    if (dirty() || draft.current) setConfirm(true);
    else props.close();
  }
  return (
    <>
      <dialog
        ref={bindRef(ref)}
        aria-labelledby={label}
        onCancel={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dismiss();
        }}
        onClick={(e) => {
          if (e.target === ref.current) dismiss();
        }}
      >
        <section>
          <div class="row spread sheet-heading">
            <h2 id={label}>{props.title}</h2>
            <button
              class="close"
              type="button"
              aria-label="Close"
              disabled={props.busy}
              onClick={dismiss}
            >
              <XIcon />
            </button>
          </div>
          <DraftContext value={draft}>{props.children}</DraftContext>
        </section>
      </dialog>
      {confirm() && (
        <Sheet
          title="Discard changes?"
          busy={props.busy}
          close={() => setConfirm(false)}
        >
          <p>Your unsaved changes will be lost.</p>
          <div class="actions">
            <button data-keep="" onClick={() => setConfirm(false)}>
              Keep editing
            </button>
            <button class="danger" disabled={props.busy} onClick={props.close}>
              Discard changes
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
