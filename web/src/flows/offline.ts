import { assign, fromPromise, setup } from "xstate";
import { ApiError, syncRecording } from "../api";
import { pending, load, remove, flag, type Summary } from "../offlineStore";

export async function syncFirst(viewer: string, signal: AbortSignal) {
  const item = (await pending(viewer)).find((entry) => !entry.issue);
  if (!item) return;
  const value = await load(viewer, item.id);
  if (!value) return item;
  signal.throwIfAborted();
  try {
    await syncRecording(viewer, value, signal);
  } catch (e) {
    signal.throwIfAborted();
    if (
      !(e instanceof ApiError) ||
      ![400, 404, 409, 413, 422].includes(e.status)
    )
      throw e;
    const held = { ...item, issue: problem(e) };
    await flag(viewer, held);
    return held;
  }
  signal.throwIfAborted();
  await remove(viewer, item.id);
  return item;
}
const transient = (error: unknown) =>
  error instanceof ApiError &&
  (error.status === 0 || error.status === 429 || error.status >= 500);
export function problem(error: unknown) {
  if (transient(error))
    return "Connection interrupted. Your recording is still on this device.";
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403)
      return "Sign in again as the original recorder to sync.";
    if (error.status === 409 || error.status === 404)
      return "Profile or recording conflict. Check your history before retrying.";
    return error.message;
  }
  return "Couldn’t read the offline queue. Keep this device’s website data and try again.";
}
// Keep the same request ID after a lost reply. Conflicting items are held
// locally for explicit review while the remaining queue keeps moving.
export const offlineMachine = setup({
  types: {} as {
    context: {
      viewer: string;
      attempt: number;
      error: string;
      rescan: boolean;
    };
    events:
      { type: "SYNC"; viewer: string } | { type: "STOP" } | { type: "RETRY" };
  },
  actors: {
    write: fromPromise<Summary | undefined, string>(({ input, signal }) =>
      syncFirst(input, signal),
    ),
  },
  actions: { processed: (_args, _entry: Summary) => {} },
  delays: {
    backoff: ({ context }) => [2000, 8000, 30000][context.attempt - 1],
  },
}).createMachine({
  initial: "idle",
  context: { viewer: "", attempt: 0, error: "", rescan: false },
  on: {
    STOP: {
      target: ".idle",
      actions: assign({ viewer: "", attempt: 0, error: "", rescan: false }),
    },
  },
  states: {
    idle: {
      on: {
        SYNC: {
          target: "sending",
          actions: assign({ viewer: ({ event }) => event.viewer }),
        },
      },
    },
    sending: {
      entry: assign({ rescan: false }),
      on: {
        // A new item may commit after the last pending() read but before it
        // resolves empty. Coalesce arrivals without interrupting the write.
        SYNC: {
          guard: ({ context, event }) => context.viewer === event.viewer,
          actions: assign({ rescan: true }),
        },
      },
      invoke: {
        src: "write",
        input: ({ context }) => context.viewer,
        onDone: [
          {
            guard: ({ event }) => !!event.output,
            target: "sending",
            reenter: true,
            actions: [
              { type: "processed", params: ({ event }) => event.output! },
              assign({ attempt: 0, error: "" }),
            ],
          },
          {
            guard: ({ context }) => context.rescan,
            target: "sending",
            reenter: true,
          },
          { target: "idle", actions: assign({ attempt: 0, error: "" }) },
        ],
        onError: [
          {
            guard: ({ event, context }) =>
              transient(event.error) && context.attempt < 3,
            target: "waiting",
            actions: assign({
              attempt: ({ context }) => context.attempt + 1,
              error: ({ event }) => problem(event.error),
            }),
          },
          {
            target: "blocked",
            actions: assign({ error: ({ event }) => problem(event.error) }),
          },
        ],
      },
    },
    waiting: { after: { backoff: "sending" }, on: { RETRY: "sending" } },
    blocked: {
      on: {
        RETRY: {
          target: "sending",
          actions: assign({ attempt: 0, error: "" }),
        },
      },
    },
  },
});
