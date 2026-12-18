import { Show, createSignal, createMemo } from "solid-js";
import { createMachineActor } from "./reactive";
import { MapPinIcon, PlayIcon, StopIcon } from "./icons";
import { localInput } from "./data";
import { exerciseMachine } from "./flows/exercise";
import { duration, miles, type CareFields } from "./care";
import Splits from "./Splits";
import { Sheet } from "./Sheet";
export function Exercise(props: {
  title: string;
  close: () => void;
  finish: (draft: CareFields) => void;
}) {
  const [activity, choose] = createSignal("Walk");
  const [gps, enable] = createSignal(true);
  const [state, send] = createMachineActor(
    exerciseMachine.provide({
      actions: {
        review: (_, draft) => props.finish(draft),
      },
    }),
  );

  const start = createMemo(() => state().context.session?.start ?? 0);
  function begin() {
    send({
      type: "START",
      start: Date.now(),
      activity: activity(),
      gps: gps(),
    });
  }
  function stop() {
    send({
      type: "STOP",
      now: Date.now(),
    });
  }
  return (
    <Sheet
      title={props.title + " · Exercise"}
      close={props.close}
      dirty={!!start()}
      busy={false}
    >
      <Show
        when={state().context.stats}
        fallback={
          <div class="walk-prep">
            <div class="walk-kinds">
              {["Walk", "Run", "Play"].map((a) => (
                <button
                  aria-pressed={activity() === a ? "true" : "false"}
                  onClick={() => choose(a)}
                >
                  {a}
                </button>
              ))}
            </div>
            <button
              class="care-toggle"
              aria-pressed={gps() ? "true" : "false"}
              onClick={() => enable(!gps())}
            >
              <MapPinIcon /> GPS distance{" "}
              <strong>{gps() ? "On" : "Off"}</strong>
            </button>
            <p>
              {gps()
                ? "Allow location when prompted. Keep Scooby open with the screen on. Locking your phone or switching apps can leave gaps in distance. Five-minute splits are saved without a route."
                : "Time only. You can enter a distance when you stop."}
            </p>
            <button class="primary" onClick={begin}>
              <PlayIcon weight="fill" />
              Start exercise
            </button>
          </div>
        }
      >
        {(stats) => (
          <div class="walk-live">
            <small>{activity()} · Elapsed time</small>
            <strong role="timer">
              {duration(
                Math.max(0, Math.floor((stats().now - start()) / 1000)),
              )}
            </strong>
            {gps() && (
              <>
                <b>
                  {stats().meters === null ? "—" : miles(stats().meters!)} mi
                </b>
                <div role="status">{state().context.signal}</div>
                {stats().partial && (
                  <p>
                    Distance may be incomplete. You can edit it when you stop.
                  </p>
                )}
              </>
            )}
            <p>
              {state().context.awake
                ? "Screen kept awake"
                : "Keep the screen awake"}{" "}
              · Keep this page open.
            </p>
            <button class="primary" onClick={stop}>
              <StopIcon weight="fill" />
              Stop exercise
            </button>
            <Splits
              entry={{
                startTime: localInput(new Date(start())).slice(11),
                ...stats(),
              }}
            />
          </div>
        )}
      </Show>
    </Sheet>
  );
}
