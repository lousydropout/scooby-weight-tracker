import { createSignal, onSettled, createMemo } from "solid-js";
import { type Entry, duration, miles } from "./care";
import { nameOf } from "./data";
import { liveWalkers, type LiveWalker, shareWalk } from "./api";
import "./walks.css";

export const isWalk = (e: Entry) =>
  e.kind === "exercise" && !e.deleted && /\bwalk(?:ing)?\b/i.test(e.title);
export function WalkFamily(props: {
  profile: string;
  entries: Entry[];
  goal?: number;
  refresh?: () => void;
}) {
  const [active, update] = createSignal<LiveWalker[]>([]);
  const walks = createMemo(() => props.entries.filter(isWalk).length);
  onSettled(() => {
    if (!props.refresh) return;
    let closed = false,
      loading = false,
      seen = false;
    let expiration: number | undefined, followUp: number | undefined;
    function clear() {
      update([]);
      window.clearTimeout(expiration);
    }
    async function poll() {
      if (document.hidden || loading || closed || !navigator.onLine) return;
      loading = true;
      try {
        const next = await liveWalkers(props.profile);
        if (closed || !navigator.onLine) return;
        if (seen && next.length < active().length) {
          window.clearTimeout(followUp);
          followUp = window.setTimeout(() => props.refresh?.(), 12000);
        }
        seen = true;
        clear();
        update(next);
        if (next.length)
          expiration = window.setTimeout(
            clear,
            Math.min(...next.map((p) => p.remaining)) * 1000,
          );
      } catch {
        clear();
      } finally {
        loading = false;
      }
    }
    const timer = window.setInterval(poll, 30000);
    void poll();
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("online", poll);
    window.addEventListener("offline", clear);
    return () => {
      closed = true;
      window.clearInterval(timer);
      window.clearTimeout(expiration);
      window.clearTimeout(followUp);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("online", poll);
      window.removeEventListener("offline", clear);
    };
  });
  const entries = createMemo(() =>
    props.entries
      .slice()
      .sort((a, b) =>
        (a.startTime ?? "24:00").localeCompare(b.startTime ?? "24:00"),
      ),
  );
  return (
    <>
      {active().map((p) => (
        <div class="live-person" role="status">
          {nameOf(p.person)} · {p.paused ? "Walk paused" : "Walking now"} ·{" "}
          {new Date(p.started * 1000).toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit",
          })}
        </div>
      ))}
      {(!!props.goal || entries().length > 0) && (
        <div class="family-log">
          <div class="row spread">
            <b>Today’s walks</b>
            <b>
              {walks()}
              {props.goal ? " / " + props.goal : ""}
            </b>
          </div>
          {props.goal && (
            <progress
              value={walks()}
              max={props.goal}
              aria-label="Daily walks"
            />
          )}
          {entries().map((e) => (
            <div class="family-row">
              <span>{e.startTime ?? "—"}</span>
              <span>
                {e.withPerson
                  ? nameOf(e.withPerson)
                  : e.loggedBy
                    ? "Logged by " + nameOf(e.loggedBy)
                    : "Unknown"}{" "}
                · {e.title}
              </span>
              <time>{duration(e.seconds!)}</time>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
export function WalkComparison(props: {
  entries: Entry[];
  seconds: number;
  meters: number | null;
}) {
  const prior = createMemo(() =>
    props.entries
      .filter(isWalk)
      .sort(
        (a, b) =>
          b.day.localeCompare(a.day) ||
          (b.startTime ?? "").localeCompare(a.startTime ?? ""),
      )
      .slice(0, 7),
  );
  const measured = () =>
    prior().filter((e) => e.meters != null && e.distanceSource !== "partial");
  const delta = () =>
    props.seconds -
    Math.round(prior().reduce((n, e) => n + e.seconds!, 0) / prior().length);
  const distance = () =>
    props.meters! -
    measured().reduce((n, e) => n + e.meters!, 0) / measured().length;
  return (
    <>
      {prior().length > 0 && (
        <div class="walk-compare">
          <b>
            Compared with{" "}
            {prior().length === 1
              ? "the last walk"
              : "the last " + prior().length + " walks"}
          </b>
          <small>
            {delta() === 0
              ? "Same time"
              : duration(Math.abs(delta())) +
                (delta() > 0 ? " longer" : " shorter")}{" "}
            {delta() !== 0 && prior().length > 1 ? "than average" : ""}
          </small>
          {props.meters != null && measured().length > 0 && (
            <small>
              {miles(Math.abs(distance())) === "0.00"
                ? "Same distance"
                : miles(Math.abs(distance())) +
                  " mi " +
                  (distance() > 0 ? "farther" : "less")}{" "}
              · {measured().length} measured
            </small>
          )}
        </div>
      )}
    </>
  );
}

// Serialize updates so a slow start or pause never overtakes a stop.
export function presence(
  profile: string,
  id: string,
  display: (active: boolean) => void,
) {
  let sent = false,
    ended = false,
    shared = false;
  let queue = Promise.resolve();
  return (phase: Parameters<typeof shareWalk>[2]) => {
    if (ended) return;
    const done = phase === "stop" || phase === "cancel";
    if (done) ended = true;
    queue = queue
      .then(async () => {
        if (!navigator.onLine) {
          display(false);
          return;
        }
        if (!sent && done) return;
        if (!sent || (!shared && !done)) {
          sent = true;
          shared = await shareWalk(profile, id, "start");
          if (phase === "start" || phase === "moving") {
            display(shared);
            return;
          }
        }
        shared = await shareWalk(profile, id, phase);
        display(shared);
      })
      .catch(() => {
        shared = false;
        display(false);
      });
  };
}
