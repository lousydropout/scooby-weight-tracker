import { createSignal, createEffect, createMemo } from "solid-js";
import { watch } from "./reactive";
import {
  CaretRightIcon,
  ExportIcon,
  PlusSquareIcon,
  ToggleRightIcon,
  XIcon,
} from "./icons";
import {
  dismissalKey,
  isIOSBrowser,
  promptDismissed,
  rememberDismissal,
} from "./install";
export function useInstallGuide() {
  const eligible = isIOSBrowser(
    navigator,
    window.matchMedia("(display-mode: standalone)").matches,
  );
  const [hidden, setHidden] = createSignal(!eligible || promptDismissed());
  const [open, setOpen] = createSignal(false);
  function dismiss() {
    setOpen(false);
    setHidden(true);
    rememberDismissal();
  }
  createEffect(
    watch(() => [eligible]),
    () => {
      if (!eligible) return;
      function onStorage(e: StorageEvent) {
        if (e.key === dismissalKey && e.newValue === "1") setHidden(true);
      }
      window.addEventListener("storage", onStorage);
      window.addEventListener("appinstalled", dismiss);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener("appinstalled", dismiss);
      };
    },
  );
  const show = eligible ? () => setOpen(true) : undefined;
  const banner = createMemo(
    () =>
      !hidden() &&
      show && (
        <aside class="install-banner" aria-label="Install Scooby">
          <button class="install-link" onClick={show} aria-haspopup="dialog">
            <PlusSquareIcon size={22} />
            Add to Home Screen
            <CaretRightIcon weight="bold" size={14} />
          </button>
          <button
            class="install-dismiss"
            onClick={dismiss}
            aria-label="Dismiss install prompt"
          >
            <XIcon size={17} weight="bold" />
          </button>
        </aside>
      ),
  );
  return {
    get banner() {
      return banner();
    },
    show,
    get open() {
      return open();
    },
    close: () => setOpen(false),
    dismiss,
  };
}
export function InstallSteps(props: { done: () => void }) {
  return (
    <div class="install-guide">
      <ol>
        <li>
          <ExportIcon />
          <span>
            Tap <strong>Share</strong>. You may need to open the page menu
            first.
          </span>
        </li>
        <li>
          <PlusSquareIcon />
          <span>
            Scroll down and tap <strong>Add to Home Screen</strong>.
          </span>
        </li>
        <li>
          <ToggleRightIcon />
          <span>
            Keep <strong>Open as Web App</strong> on if shown, then tap{" "}
            <strong>Add</strong>.
          </span>
        </li>
      </ol>
      <small>
        Missing the option? Open Scooby in Safari and check Share → Edit
        Actions.
      </small>
      <button class="primary" onClick={props.done}>
        Got it
      </button>
    </div>
  );
}
