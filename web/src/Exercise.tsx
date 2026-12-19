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
import { WalkTrail } from "./WalkTrail";
import { presence } from "./WalkFamily";
import { splitLabel, splitRows } from "./exerciseInsights";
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
  const [recordRoute, trace] = createSignal(!!prior?.value.route);
  const [alerts, alertOn] = createSignal(false);
  const [announcement, announce] = createSignal("");
  const [live, setLive] = createSignal(false);
  let sharing: ReturnType<typeof presence> | undefined;
  let last = 0,
    wasPaused = false,
    previousBoundary = 0;
  let chime: AudioContext | undefined;
  function splitAlert(now: number, stats: Parameters<typeof walkDraft>[2]) {
    const boundary = Math.floor(now / 300000);
    if (boundary <= previousBoundary) return;
    previousBoundary = boundary;
    if (
      !alerts() ||
      stats.paused ||
      document.hidden ||
      now % 300000 > 3000 ||
      !stats.splits
    )
      return;
    const rows = splitRows(
      localInput(new Date(start())).slice(11),
      stats.seconds,
      stats.splits,
    );
    const row = rows
      .reverse()
      .find(
        (r) =>
          r.to ===
          duration(
            new Date(boundary * 300000).getHours() * 3600 +
              new Date(boundary * 300000).getMinutes() * 60,
          ),
      );
    if (!row || !row.seconds) return;
    announce(
      "Split · " +
        row.from.slice(0, 5) +
        "–" +
        row.to.slice(0, 5) +
        " · " +
        duration(row.seconds).slice(3) +
        (row.meters == null ? "" : " · " + miles(row.meters) + " mi"),
    );
    if (chime?.state === "running") {
      const tone = chime.createOscillator(),
        gain = chime.createGain();
      gain.gain.value = 0.08;
      tone.frequency.value = 660;
      tone.connect(gain).connect(chime.destination);
      tone.start();
      tone.stop(chime.currentTime + 0.16);
    }
  }
  function persist(
    start: number,
    value: CareFields,
    stopped: boolean,
    paused = false,
  ) {
    if (!props.profile || !local?.owner()) return;
    void local
      .checkpoint(id, {
        id,
        profile: props.profile,
        start,
        gps: gps(),
        stopped,
        paused,
        value,
      })
      .then(
        () => report(false),
        () => report(true),
      );
    return id;
  }
  function cancel() {
    sharing?.("cancel");
    if (start() && local?.owner()) void local.checkpoint(id).catch(() => {});
    props.close();
  }
  const [state, send] = createMachineActor(
    exerciseMachine.provide({
      actions: {
        checkpoint: (_, { session, stats }) => {
          splitAlert(stats.now, stats);
          if (
            !local?.owner() ||
            (!document.hidden &&
              stats.now - last < 5000 &&
              wasPaused === !!stats.paused)
          )
            return;
          last = stats.now;
          wasPaused = !!stats.paused;
          persist(
            session.start,
            walkDraft(session.start, session.activity, stats),
            false,
            stats.paused,
          );
        },
        review: (_, draft) => {
          sharing?.("stop");
          const requestId = persist(start(), draft, true);
          if (requestId) props.finish(draft, requestId);
          else props.finish(draft);
        },
      },
    }),
  );

  const start = createMemo(() => state().context.session?.start ?? 0);
  const paused = () => state().matches({ recording: "paused" });
  let beat: number | undefined;
  function begin() {
    previousBoundary = Math.floor(Date.now() / 300000);
    if (alerts() && typeof AudioContext !== "undefined") {
      try {
        chime = new AudioContext();
        void chime.resume().catch(() => {});
      } catch {
        /* visual split alerts still work */
      }
    }
    if (props.profile && activity() === "Walk" && navigator.onLine) {
      sharing = presence(props.profile, id, setLive);
      sharing(prior ? "moving" : "start");
      beat = window.setInterval(
        () => sharing?.(paused() ? "paused" : "moving"),
        30000,
      );
    }
    send({
      type: "START",
      start: prior?.start ?? Date.now(),
      previous: prior?.value.splits,
      priorReport: prior?.value.gpsReport,
      options: {
        route: recordRoute() && gps(),
        prior: prior?.value.route,
        moving: prior?.value.movingSeconds,
        pausedAt: prior?.paused
          ? (prior.value.splits?.elapsed ?? prior.value.seconds)
          : undefined,
      },
      activity: activity(),
      gps: gps(),
    });
  }
  onSettled(() => {
    if (prior) begin();
    return () => {
      window.clearInterval(beat);
      sharing?.("cancel");
      void chime?.close().catch(() => {});
    };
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
              onClick={() => {
                enable(!gps());
                trace(false);
              }}
            >
              <MapPinIcon /> GPS distance{" "}
              <strong>{gps() ? "On" : "Off"}</strong>
            </button>
            {gps() && (
              <button
                class="care-toggle"
                aria-pressed={recordRoute() ? "true" : "false"}
                onClick={() => trace(!recordRoute())}
              >
                Save GPS route<strong>{recordRoute() ? "On" : "Off"}</strong>
              </button>
            )}
            <button
              class="care-toggle"
              aria-pressed={alerts() ? "true" : "false"}
              onClick={() => alertOn(!alerts())}
            >
              Split alerts<strong>{alerts() ? "On" : "Off"}</strong>
            </button>
            {alerts() && (
              <small>
                Alert and optional chime at each five-minute mark while open.
              </small>
            )}
            {activity() === "Walk" && (
              <small>
                Online, family sees who’s walking and when they started.
              </small>
            )}
            {recordRoute() && (
              <p>
                All three members can see saved routes, including both
                endpoints. No live location is shared.
              </p>
            )}
            <p>
              {gps()
                ? "Allow location for distance. Keep Scooby open and the screen on to avoid GPS gaps."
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
          <div class="walk-live walk-active">
            <small>
              {activity()} · {paused() ? "Paused" : "Active time"}
            </small>
            <div class="walk-totals">
              <strong role="timer">
                {duration(stats().now - start() < 1000 ? 0 : stats().seconds)}
              </strong>
              {gps() && (
                <b>
                  {stats().meters === null
                    ? "— mi"
                    : stats().meters! < 9
                      ? stats().meters + " m"
                      : miles(stats().meters!) + " mi"}
                </b>
              )}
            </div>
            {gps() && (
              <>
                <div
                  class={
                    state().matches({ recording: "tracking" })
                      ? "gps-signal"
                      : "gps-signal gps-issue"
                  }
                >
                  <span role="status">{state().context.signal}</span>
                  {!paused() &&
                    (state().matches({ recording: "timerOnly" }) ||
                      state().matches({ recording: "interrupted" }) ||
                      (stats().seconds >= 60 && stats().meters === null)) && (
                      <button
                        type="button"
                        class="link"
                        onClick={() => send({ type: "RETRY_GPS" })}
                      >
                        Retry GPS
                      </button>
                    )}
                </div>
                {stats().meters === null &&
                stats().seconds >= 60 &&
                !paused() ? (
                  <div role="alert" class="gps-warning">
                    No distance measured yet. Keep Scooby open and walk in a
                    clear area.
                  </div>
                ) : (
                  stats().partial &&
                  stats().meters !== null && (
                    <small>
                      Distance may be incomplete. You can edit it when you stop.
                    </small>
                  )
                )}
              </>
            )}
            <div class="walk-numbers">
              <div>
                <small>Elapsed</small>
                <b>
                  {duration(
                    Math.max(0, Math.floor((stats().now - start()) / 1000)),
                  )}
                </b>
              </div>
              <div>
                <small>Moving · GPS</small>
                <b>
                  {stats().movingSeconds == null
                    ? "—"
                    : duration(stats().movingSeconds!)}
                </b>
              </div>
              {gps() && (
                <>
                  <div>
                    <small>Live pace · min/mi</small>
                    <b>
                      {stats().speed
                        ? splitLabel(1609.344 / stats().speed!, "pace")
                        : "—"}
                    </b>
                  </div>
                  <div>
                    <small>Speed · mph</small>
                    <b>
                      {stats().speed == null
                        ? "—"
                        : splitLabel(
                            (stats().speed! * 3600) / 1609.344,
                            "speed",
                          )}
                    </b>
                  </div>
                </>
              )}
            </div>
            {announcement() && (
              <div aria-live="polite" class="walk-note">
                {announcement()}
              </div>
            )}
            {activity() === "Walk" && props.profile && (
              <small>
                {live()
                  ? "Walk status shared with family"
                  : "Live status unavailable"}
              </small>
            )}
            <small>
              {state().context.awake
                ? "Screen kept awake"
                : "Keep the screen awake"}{" "}
              · Keep this page open.
            </small>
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
            <div class="walk-actions">
              <button
                onClick={() => {
                  const resume = paused();
                  send({ type: resume ? "RESUME" : "PAUSE", now: Date.now() });
                  sharing?.(resume ? "moving" : "paused");
                }}
              >
                {paused() ? "Resume exercise" : "Pause exercise"}
              </button>
              <button class="primary" onClick={stop}>
                <StopIcon weight="fill" />
                Stop exercise
              </button>
            </div>
            {stats().route?.length ? (
              <WalkTrail route={stats().route!} />
            ) : null}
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
