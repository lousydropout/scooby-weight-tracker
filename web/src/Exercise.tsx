import { useEffect, useRef, useState } from "react";
import { MapPinIcon, PlayIcon, StopIcon } from "@phosphor-icons/react";
import { localInput } from "./data";
import { dayOf } from "./gallery";
import { duration, meter, miles, type CareFields } from "./care";
import Splits from "./Splits";
import { Sheet } from "./Sheet";

export function Exercise({
  title,
  close,
  finish,
}: {
  title: string;
  close: () => void;
  finish: (draft: CareFields) => void;
}) {
  const [start, setStart] = useState(0);
  const [now, tick] = useState(0);
  const [signal, status] = useState("Finding GPS…");
  const [awake, setAwake] = useState(false);
  const counter = useRef<ReturnType<typeof meter> | null>(null);
  const [activity, choose] = useState("Walk");
  const [gps, enable] = useState(true);
  useEffect(() => {
    if (!start) return;
    const tracker = counter.current!;
    let active = true,
      watch: number | undefined,
      lock: WakeLockSentinel | undefined,
      cycle = 0;
    const clock = setInterval(() => tick(Date.now()), 1000);
    function clear() {
      cycle++;
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      watch = undefined;
      void lock?.release().catch(() => {});
      lock = undefined;
    }
    async function keepAwake(token: number) {
      try {
        const handle = await navigator.wakeLock.request("screen");
        if (!active || token !== cycle) {
          await handle.release();
          return;
        }
        lock = handle;
        setAwake(true);
        handle.addEventListener("release", () => {
          if (active && token === cycle) setAwake(false);
        });
      } catch {
        /* Unsupported or in low power mode. */
      }
    }
    function visibility() {
      clear();
      setAwake(false);
      tick(Date.now());
      if (document.hidden) {
        tracker.interrupt();
        return;
      }
      const token = cycle;
      void keepAwake(token);
      if (!gps) return;
      status("Finding GPS…");
      try {
        watch = navigator.geolocation.watchPosition(
          (p) => {
            if (!active || cycle !== token) return;
            const accepted = tracker.add(p, Date.now());
            status(
              accepted
                ? "GPS · ±" + Math.round(p.coords.accuracy) + " m"
                : "Weak GPS · waiting for a better fix",
            );
            tick(Date.now());
          },
          (e) => {
            if (!active || cycle !== token) return;
            tracker.interrupt();
            status(
              e.code === 1
                ? "Location denied · timer still running"
                : "GPS interrupted · timer still running",
            );
          },
          { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
        );
      } catch {
        status("Location unavailable · timer still running");
      }
    }
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", visibility);
    visibility();
    return () => {
      active = false;
      clearInterval(clock);
      clear();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("beforeunload", warn);
    };
  }, [start, gps]);

  function begin() {
    const t = Date.now();
    counter.current = meter(t);
    tick(t);
    setStart(t);
  }
  const stats = counter.current?.summary(now);
  function stop() {
    const { seconds, meters, distanceSource } = counter.current!.summary(
      Date.now(),
    );
    finish({
      kind: "exercise",
      title: activity,
      day: dayOf(new Date(start)),
      startTime: localInput(new Date(start)).slice(11),
      seconds,
      splits: counter.current!.splits(seconds),
      meters,
      distanceSource,
      note: "",
      due: "",
      repeatDays: 0,
    });
  }
  return (
    <Sheet
      title={title + " · Exercise"}
      close={close}
      dirty={!!start}
      busy={false}
    >
      {!stats ? (
        <div className="walk-prep">
          <div className="walk-kinds">
            {["Walk", "Run", "Play"].map((a) => (
              <button
                key={a}
                aria-pressed={activity === a}
                onClick={() => choose(a)}
              >
                {a}
              </button>
            ))}
          </div>
          <button
            className="care-toggle"
            aria-pressed={gps}
            onClick={() => enable(!gps)}
          >
            <MapPinIcon /> GPS distance <strong>{gps ? "On" : "Off"}</strong>
          </button>
          <p>
            {gps
              ? "Allow location when prompted. Keep Scooby open with the screen on. Locking your phone or switching apps can leave gaps in distance. Five-minute splits are saved without a route."
              : "Time only. You can enter a distance when you stop."}
          </p>
          <button className="primary" onClick={begin}>
            <PlayIcon weight="fill" />
            Start exercise
          </button>
        </div>
      ) : (
        <div className="walk-live">
          <small>{activity} · Elapsed time</small>
          <strong role="timer">
            {duration(Math.max(0, Math.floor((now - start) / 1000)))}
          </strong>
          {gps && (
            <>
              <b>{stats.meters === null ? "—" : miles(stats.meters)} mi</b>
              <div role="status">{signal}</div>
              {stats.partial && (
                <p>
                  Distance may be incomplete. You can edit it when you stop.
                </p>
              )}
            </>
          )}
          <p>
            {awake ? "Screen kept awake" : "Keep the screen awake"} · Keep this
            page open.
          </p>
          <button className="primary" onClick={stop}>
            <StopIcon weight="fill" />
            Stop exercise
          </button>
          <Splits
            entry={{
              startTime: localInput(new Date(start)).slice(11),
              ...stats,
              splits: counter.current!.splits(stats.seconds),
            }}
          />
        </div>
      )}
    </Sheet>
  );
}
