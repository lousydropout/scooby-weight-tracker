import { createMemo, onSettled } from "solid-js";
import { createMachineActor } from "./reactive";
import { pushMachine } from "./flows/push";
export default function Push() {
  const supported =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  const [state, send] = createMachineActor(pushMachine, {
    input: {
      supported: supported,
      granted: supported && Notification.permission === "granted",
    },
  });

  const busy = createMemo(() => !state().matches("ready"));
  onSettled(() => {
    if (!supported) return;
    function check() {
      if (!document.hidden)
        send({
          type: "CHECK",
          granted: Notification.permission === "granted",
        });
    }
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  });
  return (
    <div class="push-settings">
      {supported ? (
        <>
          <button
            class="care-toggle"
            aria-pressed={state().context.enabled ? "true" : "false"}
            onClick={() =>
              send({
                type: "TOGGLE",
              })
            }
            disabled={busy()}
          >
            Daily notifications
            <strong>
              {busy() ? "…" : state().context.enabled ? "On" : "Off"}
            </strong>
          </button>
          <small>
            For all pets on this device. Checked daily at 9 AM Pacific. Alerts
            hide names and details.
          </small>
        </>
      ) : (
        <small>
          For daily alerts on iPhone, add Scooby to your Home Screen and open it
          there. This browser doesn’t offer push notifications.
        </small>
      )}
      {state().context.error && <p role="alert">{state().context.error}</p>}
    </div>
  );
}
