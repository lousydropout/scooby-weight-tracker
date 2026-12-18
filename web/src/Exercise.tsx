import { useState } from "react";
import { MapPinIcon, PlayIcon, StopIcon } from "@phosphor-icons/react";
import { localInput } from "./data";
import { useMachine } from "@xstate/react";
import { exerciseMachine } from "./flows/exercise";
import { duration, miles, type CareFields } from "./care";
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
  const [activity, choose] = useState("Walk");
  const [gps, enable] = useState(true);
  const [state, send] = useMachine(
    exerciseMachine.provide({
      actions: { review: (_, draft) => finish(draft) },
    }),
  );
  const { stats, signal, awake, session } = state.context;
  const start = session?.start ?? 0;
  function begin() {
    send({ type: "START", start: Date.now(), activity, gps });
  }
  function stop() {
    send({ type: "STOP", now: Date.now() });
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
            {duration(Math.max(0, Math.floor((stats.now - start) / 1000)))}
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
            }}
          />
        </div>
      )}
    </Sheet>
  );
}
