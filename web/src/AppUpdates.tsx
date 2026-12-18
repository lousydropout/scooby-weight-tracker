import { onSettled } from "solid-js";
import { createMachineActor } from "./reactive";
import { updatesMachine } from "./flows/updates";

export function useUpdates() {
  const version = document.querySelector<HTMLMetaElement>(
    'meta[name="scooby-version"]',
  )?.content;
  const [state, send] = createMachineActor(updatesMachine, {
    input: { version: version ?? "development" },
  });
  const check = () => send({ type: navigator.onLine ? "CHECK" : "OFFLINE" });
  const available = () => state().matches("available");
  onSettled(() => {
    if (!version) return;
    let last = 0;
    const visible = () => {
      if (!document.hidden && Date.now() - last > 300000 && !available()) {
        last = Date.now();
        check();
      }
    };
    const disconnect = () => send({ type: "OFFLINE" });
    if (!navigator.onLine) disconnect();
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(visible, 3600000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", visible);
    };
  });
  return {
    version,
    state,
    available,
    check,
    dismiss: () => send({ type: "DISMISS" }),
  };
}
export function AppUpdates(props: {
  updates: ReturnType<typeof useUpdates>;
  busy: boolean;
}) {
  const u = props.updates;
  const status = () => u.state().value;
  return (
    <section class="app-build" aria-label="App updates">
      <small>
        Scooby · {u.version ? "Build " + u.version : "Development build"}
      </small>
      <small role="status">
        {status() === "current"
          ? "You’re up to date."
          : status() === "failed"
            ? "Couldn’t check for updates. Try again."
            : status() === "offline"
              ? "Connect to check for updates."
              : u.available()
                ? "Update available · " + u.state().context.next
                : ""}
      </small>
      {u.available() ? (
        <>
          <small>
            {props.busy
              ? "Wait for saving to finish before reloading."
              : "Reload when ready. Save any open drafts first."}
          </small>
          <div class="row">
            <button class="link" onClick={u.dismiss}>
              Later
            </button>
            <button
              class="primary"
              disabled={props.busy}
              onClick={() => {
                if (navigator.onLine) window.location.reload();
                else u.check();
              }}
            >
              Reload to update
            </button>
          </div>
        </>
      ) : (
        <button
          class="link"
          onClick={u.check}
          disabled={
            status() === "checking" || status() === "offline" || !u.version
          }
        >
          {status() === "checking" ? "Checking…" : "Check for updates"}
        </button>
      )}
    </section>
  );
}
