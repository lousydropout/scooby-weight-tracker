import {
  useContext,
  untrack,
  onSettled,
  Show,
  createSignal,
  createMemo,
} from "solid-js";
import { createMachineActor } from "./reactive";
import { MapPinIcon, PlayIcon, StopIcon } from "./icons";
import { localInput } from "./data";
import { RecoveryContext } from "./offline";
import type { Checkpoint } from "./offlineStore";
import { exerciseMachine, walkDraft } from "./flows/exercise";
import { duration, miles, type CareFields } from "./care";
import Splits from "./Splits";
import { Sheet } from "./Sheet";
export function Exercise(props: {
  title: string;
  close: () => void;
  profile?: string;
  resume?: Checkpoint;
  finish: (draft: CareFields, requestId?: string) => void;
}) {
  const local = useContext(RecoveryContext);
  const prior = untrack(() => props.resume);
  const [activity, choose] = createSignal(prior?.value.title ?? "Walk");
  const [gps, enable] = createSignal(prior?.gps ?? true);
  const [problem, report] = createSignal(false);
  const id = prior?.id ?? crypto.randomUUID();
  let last = 0;
  function persist(start: number, value: CareFields, stopped: boolean) {
    if (!props.profile || !local?.owner()) return;
    void local
      .checkpoint(id, {
        id,
        profile: props.profile,
        start,
        gps: gps(),
        stopped,
        value,
      })
      .then(
        () => report(false),
        () => report(true),
      );
    return id;
  }
  function cancel() {
    if (start() && local?.owner()) void local.checkpoint(id).catch(() => {});
    props.close();
  }
  const [state, send] = createMachineActor(
    exerciseMachine.provide({
      actions: {
        checkpoint: (_, { session, stats }) => {
          if (!local?.owner() || (!document.hidden && stats.now - last < 5000))
            return;
          last = stats.now;
          persist(
            session.start,
            walkDraft(session.start, session.activity, stats),
            false,
          );
        },
        review: (_, draft) => {
          const requestId = persist(start(), draft, true);
          if (requestId) props.finish(draft, requestId);
          else props.finish(draft);
        },
      },
    }),
  );

  const start = createMemo(() => state().context.session?.start ?? 0);
  function begin() {
    send({
      type: "START",
      start: prior?.start ?? Date.now(),
      previous: prior?.value.splits,
      activity: activity(),
      gps: gps(),
    });
  }
  onSettled(() => {
    if (prior) begin();
  });
  function stop() {
    send({
      type: "STOP",
      now: Date.now(),
    });
  }
  return (
    <Sheet
      title={props.title + " · Exercise"}
      close={cancel}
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
            {problem() ? (
              <small role="alert">
                Recovery unavailable. Keep the app open and check device
                storage.
              </small>
            ) : (
              local?.owner() && (
                <small>Recovery on · saves progress every 5 seconds</small>
              )
            )}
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
