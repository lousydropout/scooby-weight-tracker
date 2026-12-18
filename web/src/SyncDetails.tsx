import { createSignal } from "solid-js";
import type { Offline } from "./offline";

export function bytes(n: number) {
  if (n < 1024) return n + " B";
  if (n < 1024 ** 2) return (n / 1024).toFixed(1) + " KB";
  if (n < 1024 ** 3) return (n / 1024 ** 2).toFixed(1) + " MB";
  return (n / 1024 ** 3).toFixed(1) + " GB";
}
export async function storageEstimate() {
  try {
    const { usage, quota } = await navigator.storage.estimate();
    if (usage !== undefined && quota)
      return (
        "Site storage · " + bytes(usage) + " used of about " + bytes(quota)
      );
  } catch {
    /* Some browsers withhold storage estimates. */
  }
  return "Site storage estimate unavailable";
}
export function SyncDetails(props: { local: Offline }) {
  const local = props.local;
  const [storage, setStorage] = createSignal("");
  const pending = local.items;
  const oldest = () => Math.min(...pending().map((i) => i.created));
  const size = () =>
    pending().some((i) => i.payloadBytes === undefined)
      ? "Unknown"
      : bytes(pending().reduce((sum, i) => sum + i.payloadBytes!, 0));
  return (
    <details
      class="sync-details"
      onToggle={(e) => {
        if (e.currentTarget.open) void storageEstimate().then(setStorage);
      }}
    >
      <summary>Storage and sync</summary>
      <small>{storage()}</small>
      <small>
        Pending data · {size()} · {local.walks().length} unfinished{" "}
        {local.walks().length === 1 ? "walk" : "walks"}
      </small>
      {pending().length > 0 && (
        <small>Oldest pending · {new Date(oldest()).toLocaleString()}</small>
      )}
      <small>Needs review · {pending().filter((i) => i.issue).length}</small>
      {local.attempt() > 0 && (
        <small>
          {local.blocked()
            ? "Automatic retries paused"
            : "Automatic retry " + local.attempt() + " of 3"}
        </small>
      )}
      <small>
        {local.confirmed()
          ? "Last upload this session · " +
            new Date(local.confirmed()!).toLocaleString()
          : "No uploads confirmed this session."}
      </small>
      <small>
        Site storage includes cached app files. Pending data counts queued
        entries and originals only.
      </small>
    </details>
  );
}
