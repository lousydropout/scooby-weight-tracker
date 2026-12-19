import { assign, fromCallback, fromPromise, sendTo, setup } from "xstate";
import { meter, type CareFields, type Entry, type GpsReport } from "../care";
import { localInput } from "../data";
import { dayOf } from "../gallery";
import * as api from "../api";

type Start = {
  previous?: CareFields["splits"];
  priorReport?: GpsReport;
  options?: Parameters<typeof meter>[2];
  start: number;
  gps: boolean;
  activity: string;
};
type Stats = ReturnType<ReturnType<typeof meter>["summary"]> & {
  splits: CareFields["splits"];
  now: number;
  route?: CareFields["route"];
  paused?: boolean;
  gpsReport?: GpsReport;
};
type DeviceEvent =
  | { type: "SAMPLE"; stats: Stats }
  | {
      type: "STATUS";
      status:
        "finding" | "tracking" | "interrupted" | "denied" | "timer" | "hidden";
      message: string;
    }
  | { type: "AWAKE"; value: boolean }
  | { type: "FINISHED"; draft: CareFields };
type Control =
  { type: "STOP" | "PAUSE" | "RESUME"; now: number } | { type: "RETRY_GPS" };
type Event = DeviceEvent | ({ type: "START" } & Start) | Control;

// The device actor never emits a trail unless recording was explicitly enabled.
export function walkDraft(
  start: number,
  activity: string,
  {
    seconds,
    meters,
    distanceSource,
    splits,
    movingSeconds,
    route,
    gpsReport,
  }: Stats,
): CareFields {
  return {
    kind: "exercise",
    title: activity,
    day: dayOf(new Date(start)),
    startTime: localInput(new Date(start)).slice(11),
    seconds,
    meters,
    distanceSource,
    movingSeconds,
    gpsReport,
    route,
    saveRoute: route?.length ? true : undefined,
    splits,
    note: "",
    due: "",
    repeatDays: 0,
  };
}
const device = fromCallback<Control, Start>(({ input, sendBack, receive }) => {
  const { start, gps, activity } = input;
  const tracker = meter(start, input.previous, input.options);
  const report: GpsReport = {
    fixes: 0,
    rejected: 0,
    interruptions: 0,
    retries: 0,
    hidden: 0,
    denied: false,
    ...input.priorReport,
  };
  let paused = false;
  tracker.resume(Date.now());
  const emit = (event: DeviceEvent) => sendBack(event);
  const stats = (now: number) => {
    const totals = tracker.summary(now);
    return {
      ...totals,
      now,
      paused,
      route: tracker.route(),
      gpsReport: gps ? { ...report } : undefined,
      splits: tracker.splits(
        totals.seconds,
        Math.max(1, Math.floor((now - start) / 1000)),
      ),
    };
  };
  const sample = () => emit({ type: "SAMPLE", stats: stats(Date.now()) });
  // A silent watch may never call its error handler. Use the existing
  // foreground timer to replace it without disturbing the wake lock.
  let retryAt = Infinity,
    blocked = false;
  const deniedMessage = "Location denied · allow precise location, then retry";
  const clock = setInterval(() => {
    if (Date.now() >= retryAt && !paused && !document.hidden) retry();
    sample();
  }, 1000);
  let watch: number | undefined,
    lock: WakeLockSentinel | undefined,
    cycle = 0,
    generation = 0;
  function stopGps() {
    generation++;
    retryAt = Infinity;
    if (watch !== undefined) navigator.geolocation.clearWatch(watch);
    watch = undefined;
  }
  function clear() {
    cycle++;
    stopGps();
    void lock?.release().catch(() => {});
    lock = undefined;
  }
  async function keepAwake(token: number) {
    try {
      const handle = await navigator.wakeLock.request("screen");
      if (token !== cycle) {
        await handle.release();
        return;
      }
      lock = handle;
      emit({ type: "AWAKE", value: true });
      handle.addEventListener("release", () => {
        if (token === cycle) emit({ type: "AWAKE", value: false });
      });
    } catch {
      /* The walk can continue without a wake lock. */
    }
  }
  function visibility() {
    clear();
    emit({ type: "AWAKE", value: false });
    if (paused) {
      sample();
      return;
    }
    if (document.hidden) {
      report.hidden++;
      tracker.interrupt();
      emit({
        type: "STATUS",
        status: "hidden",
        message: "GPS paused · timer still running",
      });
      sample();
      return;
    }
    const token = cycle;
    void keepAwake(token);
    sample();
    if (!gps) {
      emit({ type: "STATUS", status: "timer", message: "" });
      return;
    }
    if (blocked) {
      emit({ type: "STATUS", status: "denied", message: deniedMessage });
      return;
    }
    listen(false);
  }
  function retry() {
    if (!gps || paused || document.hidden) return;
    blocked = false;
    report.retries++;
    stopGps();
    tracker.interrupt();
    listen(true);
  }
  function listen(retrying: boolean) {
    const token = generation;
    const listeningSince = Date.now();
    retryAt = listeningSince + 30000;
    emit({
      type: "STATUS",
      status: "finding",
      message: retrying ? "Reconnecting GPS…" : "Finding GPS…",
    });
    try {
      watch = navigator.geolocation.watchPosition(
        (p) => {
          if (token !== generation) return;
          const now = Date.now();
          const accepted = tracker.add(p, now, listeningSince);
          if (accepted) {
            report.fixes++;
            retryAt = now + 30000;
          } else report.rejected++;
          const accuracy = Math.round(p.coords.accuracy);
          emit({
            type: "STATUS",
            status: accepted ? "tracking" : "finding",
            message: accepted
              ? "GPS · ±" + accuracy + " m"
              : accuracy > 35
                ? "Weak GPS · ±" + accuracy + " m · move into the open"
                : "Waiting for a fresh GPS reading",
          });
          sample();
        },
        (e) => {
          if (token !== generation) return;
          const denied = e.code === 1;
          if (denied) {
            blocked = true;
            report.denied = true;
            tracker.interrupt();
            retryAt = Infinity;
            generation++;
          } else {
            report.interruptions++;
            tracker.unavailable();
            retryAt = Math.min(retryAt, Date.now() + 5000);
          }
          emit({
            type: "STATUS",
            status: denied ? "denied" : "interrupted",
            message: denied
              ? deniedMessage
              : "GPS interrupted · retrying automatically",
          });
          sample();
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
      );
    } catch {
      retryAt = Infinity;
      emit({
        type: "STATUS",
        status: "denied",
        message: "Location unavailable · timer still running",
      });
    }
  }
  receive((event) => {
    if (event.type === "RETRY_GPS") {
      retry();
      return;
    }
    const { type, now } = event;
    if (type === "PAUSE") {
      paused = true;
      tracker.pause(now);
      visibility();
      return;
    }
    if (type === "RESUME") {
      paused = false;
      tracker.resume(now);
      visibility();
      return;
    }
    const totals = stats(now);
    emit({
      type: "FINISHED",
      draft: walkDraft(start, activity, totals),
    });
  });

  function warn(e: BeforeUnloadEvent) {
    e.preventDefault();
    e.returnValue = true;
  }
  window.addEventListener("beforeunload", warn);
  document.addEventListener("visibilitychange", visibility);
  visibility();
  return () => {
    clearInterval(clock);
    clear();
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("beforeunload", warn);
  };
});

export const exerciseMachine = setup({
  types: {} as {
    events: Event;
    context: { session?: Start; stats?: Stats; awake: boolean; signal: string };
  },
  actors: { device },
  actions: {
    checkpoint: (_args, _data: { session: Start; stats: Stats }) => {},
    review: (_args, _draft: CareFields) => {},
  },
}).createMachine({
  id: "exercise",
  initial: "ready",
  context: { awake: false, signal: "" },
  states: {
    ready: {
      on: {
        START: {
          target: "recording",
          actions: assign({
            session: ({ event }) => ({
              start: event.start,
              gps: event.gps,
              activity: event.activity,
              previous: event.previous,
              priorReport: event.priorReport,
              options: event.options,
            }),
          }),
        },
      },
    },
    recording: {
      invoke: {
        id: "device",
        src: "device",
        input: ({ context }) => context.session!,
      },
      initial: "starting",
      on: {
        SAMPLE: {
          actions: [
            assign({ stats: ({ event }) => event.stats }),
            {
              type: "checkpoint",
              params: ({ context, event }) => ({
                session: context.session!,
                stats: event.stats,
              }),
            },
          ],
        },
        AWAKE: { actions: assign({ awake: ({ event }) => event.value }) },
        STATUS: [
          {
            guard: ({ event }) => event.status === "hidden",
            target: ".hidden",
            actions: assign({ signal: ({ event }) => event.message }),
          },
          {
            guard: ({ event }) => event.status === "tracking",
            target: ".tracking",
            actions: assign({ signal: ({ event }) => event.message }),
          },
          {
            guard: ({ event }) => event.status === "finding",
            target: ".locating",
            actions: assign({ signal: ({ event }) => event.message }),
          },
          {
            guard: ({ event }) =>
              event.status === "denied" || event.status === "timer",
            target: ".timerOnly",
            actions: assign({ signal: ({ event }) => event.message }),
          },
          {
            target: ".interrupted",
            actions: assign({ signal: ({ event }) => event.message }),
          },
        ],
        RETRY_GPS: { actions: sendTo("device", { type: "RETRY_GPS" }) },
        PAUSE: {
          target: ".paused",
          actions: [
            assign({ signal: "Paused", awake: false }),
            sendTo("device", ({ event }) => event),
          ],
        },
        STOP: {
          target: ".stopping",
          actions: sendTo("device", ({ event }) => event),
        },
      },
      states: {
        starting: {
          always: [
            {
              guard: ({ context }) => !!context.session?.gps,
              target: "locating",
            },
            { target: "timerOnly" },
          ],
        },
        locating: {},
        tracking: {},
        timerOnly: {},
        interrupted: {},
        hidden: {},
        paused: {
          on: {
            PAUSE: {},
            STATUS: {},
            RESUME: {
              target: "starting",
              actions: sendTo("device", ({ event }) => event),
            },
          },
        },
        stopping: {
          on: {
            // Freeze the checkpoint while waiting for the device's final draft.
            STOP: {},
            PAUSE: {},
            STATUS: {},
            AWAKE: {},
            SAMPLE: {},
            FINISHED: {
              target: "#exercise.review",
              actions: { type: "review", params: ({ event }) => event.draft },
            },
          },
        },
      },
    },
    review: { type: "final" },
  },
});

type Save = { profile: string; body: Parameters<typeof api.changeCare>[1] };
// An unchanged edit can retry after a lost response. Reusing its mutation
// ID for a changed draft or a deletion would return the old result instead.
function retry(previous: Save | undefined, next: Save) {
  if (!previous || previous.profile !== next.profile || !next.body.id)
    return next;
  const candidate = { ...next.body, requestId: previous.body.requestId };
  return JSON.stringify(candidate) === JSON.stringify(previous.body)
    ? previous
    : next;
}
export const careSaveMachine = setup({
  types: {} as {
    events: { type: "SAVE"; request: Save };
    context: { request?: Save; error: string };
  },
  actors: {
    save: fromPromise<Entry, Save>(({ input }) =>
      api.changeCare(input.profile, input.body),
    ),
  },
  actions: {
    saved: (_args, _entry: Entry) => {},
    failed: (_args, _error: { cause: unknown }) => {},
  },
}).createMachine({
  initial: "review",
  context: { error: "" },
  states: {
    review: {
      on: {
        SAVE: {
          target: "saving",
          actions: assign({
            request: ({ context, event }) =>
              retry(context.request, event.request),
            error: "",
          }),
        },
      },
    },
    saving: {
      invoke: {
        src: "save",
        input: ({ context }) => context.request!,
        onDone: {
          target: "saved",
          actions: { type: "saved", params: ({ event }) => event.output },
        },
        onError: {
          target: "review",
          actions: [
            assign({ error: ({ event }) => (event.error as Error).message }),
            { type: "failed", params: ({ event }) => ({ cause: event.error }) },
          ],
        },
      },
    },
    saved: { type: "final" },
  },
});
