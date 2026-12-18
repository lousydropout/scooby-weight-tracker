import { useEffect } from "react";
import { useMachine } from "@xstate/react";
import { pushMachine } from "./flows/push";
export default function Push() {
  const supported =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  const [state, send] = useMachine(pushMachine, {
    input: {
      supported,
      granted: supported && Notification.permission === "granted",
    },
  });
  const { enabled, error } = state.context;
  const busy = !state.matches("ready");
  useEffect(() => {
    if (!supported) return;
    function check() {
      if (!document.hidden)
        send({ type: "CHECK", granted: Notification.permission === "granted" });
    }
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [supported, send]);
  return (
    <div className="push-settings">
      {supported ? (
        <>
          <button
            className="care-toggle"
            aria-pressed={enabled}
            onClick={() => send({ type: "TOGGLE" })}
            disabled={busy}
          >
            Daily notifications
            <strong>{busy ? "…" : enabled ? "On" : "Off"}</strong>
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
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
