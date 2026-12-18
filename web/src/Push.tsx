import { useEffect, useState } from "react";
import { device } from "./api";
import { pushKey } from "./pushKey";

export default function Push() {
  const supported =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  const [enabled, set] = useState(false);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    if (!supported || Notification.permission !== "granted") return;
    let active = true;
    wait(true);
    navigator.serviceWorker
      .getRegistration()
      .then(async (reg) => {
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          const value = await device("pushStatus", sub);
          if (active) set(value);
        }
      })
      .catch(() => {
        if (active)
          report("Couldn’t check notifications. Reconnect and try again.");
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [supported]);
  async function toggle() {
    wait(true);
    report("");
    try {
      if (!enabled && (await Notification.requestPermission()) !== "granted")
        throw Error(
          "To receive alerts, allow notifications for Scooby in device settings.",
        );
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg?.active)
        throw Error("Refresh to finish installing Scooby and try again.");
      const sub = await reg.pushManager.getSubscription();
      if (enabled) {
        if (sub) {
          await device("disablePush", sub);
          await sub.unsubscribe();
        }
        set(false);
      } else {
        const next =
          sub ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: pushKey,
          }));
        if (!(await device("enablePush", next)))
          throw Error("Couldn’t save notification settings.");
        set(true);
      }
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="push-settings">
      {supported ? (
        <>
          <button
            className="care-toggle"
            aria-pressed={enabled}
            onClick={toggle}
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
