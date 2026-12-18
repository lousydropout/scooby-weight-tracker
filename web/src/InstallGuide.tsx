import { useEffect, useState } from "react";
import {
  CaretRightIcon,
  ExportIcon,
  PlusSquareIcon,
  ToggleRightIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  dismissalKey,
  isIOSBrowser,
  promptDismissed,
  rememberDismissal,
} from "./install";

export function useInstallGuide() {
  const [eligible] = useState(() =>
    isIOSBrowser(
      navigator,
      window.matchMedia("(display-mode: standalone)").matches,
    ),
  );
  const [hidden, setHidden] = useState(() => !eligible || promptDismissed());
  const [open, setOpen] = useState(false);

  function dismiss() {
    setOpen(false);
    setHidden(true);
    rememberDismissal();
  }
  useEffect(() => {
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
  }, [eligible]);

  const show = eligible ? () => setOpen(true) : undefined;
  const banner = !hidden && show && (
    <aside className="install-banner" aria-label="Install Scooby">
      <button className="install-link" onClick={show} aria-haspopup="dialog">
        <PlusSquareIcon size={22} />
        Add to Home Screen
        <CaretRightIcon weight="bold" size={14} />
      </button>
      <button
        className="install-dismiss"
        onClick={dismiss}
        aria-label="Dismiss install prompt"
      >
        <XIcon size={17} weight="bold" />
      </button>
    </aside>
  );
  return { banner, show, open, close: () => setOpen(false), dismiss };
}

export function InstallSteps({ done }: { done: () => void }) {
  return (
    <div className="install-guide">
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
      <button className="primary" onClick={done}>
        Got it
      </button>
    </div>
  );
}
