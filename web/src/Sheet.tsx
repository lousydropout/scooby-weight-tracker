import {
  createContext,
  useContext,
  useRef,
  useLayoutEffect,
  useId,
  useState,
  type ReactNode,
} from "react";
import { XIcon } from "@phosphor-icons/react";

const DraftContext = createContext<{ current: boolean } | null>(null);

// Keep the form mounted behind the confirmation so private drafts stay in memory.
export function useUnsavedChanges(changed: boolean) {
  const draft = useContext(DraftContext);
  useLayoutEffect(() => {
    if (!draft) return;
    draft.current = changed;
    return () => {
      draft.current = false;
    };
  }, [draft, changed]);
}

export function Sheet({
  title,
  close,
  busy,
  children,
  dirty = false,
}: {
  title: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
  dirty?: boolean;
}) {
  const label = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const draft = useRef(false);
  const [confirm, setConfirm] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLElement>(
      "input[inputmode=decimal]:not([data-optional-distance]),input[data-pet-name],button[data-keep]",
    )?.focus();
    return () => el.close();
  }, []);
  function dismiss() {
    if (busy) return;
    if (dirty || draft.current) setConfirm(true);
    else close();
  }
  return (
    <>
      <dialog
        ref={ref}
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
          <div className="row spread sheet-heading">
            <h2 id={label}>{title}</h2>
            <button
              className="close"
              type="button"
              aria-label="Close"
              disabled={busy}
              onClick={dismiss}
            >
              <XIcon />
            </button>
          </div>
          <DraftContext.Provider value={draft}>
            {children}
          </DraftContext.Provider>
        </section>
      </dialog>
      {confirm && (
        <Sheet
          title="Discard changes?"
          busy={busy}
          close={() => setConfirm(false)}
        >
          <p>Your unsaved changes will be lost.</p>
          <div className="actions">
            <button data-keep="" onClick={() => setConfirm(false)}>
              Keep editing
            </button>
            <button className="danger" disabled={busy} onClick={close}>
              Discard changes
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
