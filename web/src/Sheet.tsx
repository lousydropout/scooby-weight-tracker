import { useRef, useEffect, useId, type ReactNode } from "react";
import { XIcon } from "@phosphor-icons/react";
export function Sheet({
  title,
  close,
  busy,
  children,
}: {
  title: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const label = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>(
      "input[inputmode=decimal],input[data-pet-name]",
    )?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={label}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close();
      }}
    >
      <section>
        <div className="row spread">
          <h2 id={label}>{title}</h2>
          <button
            className="close"
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={close}
          >
            <XIcon />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
