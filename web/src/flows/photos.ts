import { assign, fromPromise, setup } from "xstate";
import { ApiError } from "../api";

type Prepare = { run: (signal: AbortSignal) => Promise<void> };
type Job = {
  id: string;
  write: () => Promise<unknown>;
  failed?: (error: unknown) => void;
  saved?: () => void;
};
type Batch = {
  jobs: Job[];
  authFailed: (error: unknown) => boolean;
  sync: () => Promise<void>;
  complete: (ids: Set<string>) => void;
};

// Jobs capture the reviewed choices for one submission. Never advance to
// another file after sign-out, network loss or disposal of the sheet.
export const photoMachine = setup({
  types: {} as {
    context: {
      prepare?: Prepare;
      batch?: Batch;
      index: number;
      saved: string[];
      error: string;
    };
    events:
      | { type: "PREPARE"; run: Prepare["run"] }
      | { type: "SUBMIT"; batch: Batch };
  },
  actors: {
    prepare: fromPromise<void, Prepare>(({ input, signal }) =>
      input.run(signal),
    ),
    write: fromPromise<
      "saved" | "failed" | "offline" | "expired",
      { job: Job; authFailed: Batch["authFailed"] }
    >(async ({ input: { job, authFailed }, signal }) => {
      try {
        await job.write();
      } catch (error) {
        if (signal.aborted || authFailed(error)) return "expired";
        job.failed?.(error);
        return error instanceof ApiError && !error.status
          ? "offline"
          : "failed";
      }
      return "saved";
    }),
    sync: fromPromise<void, Batch>(({ input }) => input.sync()),
  },
  actions: {
    complete: ({ context }) => context.batch!.complete(new Set(context.saved)),
    record: ({ context }) => context.batch!.jobs[context.index].saved?.(),
  },
}).createMachine({
  initial: "review",
  context: { index: 0, saved: [], error: "" },
  states: {
    review: {
      entry: assign({
        batch: undefined,
        prepare: undefined,
        index: 0,
        saved: [],
      }),
      on: {
        PREPARE: {
          target: "preparing",
          actions: assign({
            prepare: ({ event }) => ({ run: event.run }),
            error: "",
          }),
        },
        SUBMIT: {
          guard: ({
            event: {
              batch: { jobs },
            },
          }) =>
            jobs.length > 0 &&
            new Set(jobs.map((j) => j.id)).size === jobs.length,
          target: "writing",
          actions: assign({ batch: ({ event }) => event.batch, error: "" }),
        },
      },
    },
    preparing: {
      invoke: {
        src: "prepare",
        input: ({ context }) => context.prepare!,
        onDone: "review",
        onError: {
          target: "review",
          actions: assign({ error: "Couldn’t read photos. Please retry." }),
        },
      },
    },
    writing: {
      invoke: {
        src: "write",
        input: ({ context: { batch, index } }) => ({
          job: batch!.jobs[index],
          authFailed: batch!.authFailed,
        }),
        onDone: [
          {
            guard: ({ event }) => event.output === "expired",
            target: "expired",
          },
          {
            guard: ({ event }) => event.output === "offline",
            target: "refreshing",
          },
          {
            guard: ({ event }) => event.output === "saved",
            target: "advance",
            actions: [
              "record",
              assign({
                saved: ({ context: c }) => [
                  ...c.saved,
                  c.batch!.jobs[c.index].id,
                ],
              }),
            ],
          },
          { target: "advance" },
        ],
      },
    },
    advance: {
      entry: assign({ index: ({ context }) => context.index + 1 }),
      always: [
        {
          guard: ({ context }) => context.index < context.batch!.jobs.length,
          target: "writing",
        },
        { target: "refreshing" },
      ],
    },
    refreshing: {
      invoke: {
        src: "sync",
        input: ({ context }) => context.batch!,
        onDone: { target: "review", actions: "complete" },
        onError: {
          target: "review",
          actions: [
            "complete",
            assign({ error: "Refresh to see your latest photos." }),
          ],
        },
      },
    },
    expired: { type: "final", entry: assign({ batch: undefined }) },
  },
});
