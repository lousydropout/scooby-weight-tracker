import { assign, fromPromise, setup } from "xstate";
import * as api from "../api";
import type { Change, Reading, HistoryPage } from "../data";
import type { PhotoMeta } from "../gallery";

type Submission = { change: Change; target: string };
function same(previous: Submission | undefined, next: Submission) {
  if (!previous || previous.target !== next.target) return false;
  const a = previous.change,
    b = next.change;
  return (
    a.action === b.action &&
    a.id === b.id &&
    a.version === b.version &&
    a.weight === b.weight &&
    a.at === b.at &&
    a.note === b.note &&
    a.galleryPhoto?.jpeg === b.galleryPhoto?.jpeg &&
    a.galleryPhoto?.file === b.galleryPhoto?.file &&
    a.photo === b.photo &&
    JSON.stringify(a.pair) === JSON.stringify(b.pair)
  );
}

// The editor keeps its last submission through validation errors and network
// retries. Changing the target, attachment or measurement starts a new write.
export const draftMachine = setup({
  types: {} as {
    context: { pending?: Submission; validation: string };
    events:
      | { type: "VALID"; submission: Submission }
      | { type: "VALIDATION"; message: string }
      | { type: "PREPARE" | "PREPARED" };
  },
  actions: { commit: (_args, _submission: Submission) => {} },
}).createMachine({
  initial: "editing",
  context: { validation: "" },
  on: {
    VALIDATION: {
      actions: assign({ validation: ({ event }) => event.message }),
    },
  },
  states: {
    editing: {
      on: {
        PREPARE: "preparing",
        VALID: {
          actions: [
            assign({
              pending: ({ context, event }) =>
                same(context.pending, event.submission)
                  ? context.pending
                  : event.submission,
              validation: "",
            }),
            { type: "commit", params: ({ context }) => context.pending! },
          ],
        },
      },
    },
    preparing: { on: { PREPARED: "editing" } },
  },
});

export type WeightRequest = Submission & { profile: string };
type Result = WeightRequest & {
  saved?: Reading;
  page?: HistoryPage;
  images?: PhotoMeta[];
  error?: unknown;
};
// Once save resolves, recovery is read-only. A failed follow-up must never
// send the measurement again, including paired entries and deleted records.
export const weightMachine = setup({
  types: {} as { input: WeightRequest; context: Result; output: Result },
  actors: {
    save: fromPromise<Reading, WeightRequest>(({ input }) =>
      api.save(input.target, input.change),
    ),
    history: fromPromise<HistoryPage, string>(({ input }) =>
      api.history(input),
    ),
    gallery: fromPromise<PhotoMeta[], string>(({ input }) =>
      api.gallery(input),
    ),
  },
}).createMachine({
  initial: "saving",
  context: ({ input }) => ({ ...input }),
  output: ({ context }) => context,
  states: {
    saving: {
      invoke: {
        src: "save",
        input: ({ context }) => context,
        onDone: {
          target: "confirmed",
          actions: assign({ saved: ({ event }) => event.output }),
        },
        onError: {
          target: "failed",
          actions: assign({ error: ({ event }) => event.error }),
        },
      },
    },
    confirmed: {
      always: [
        {
          guard: ({ context: c }) => c.target !== c.profile,
          target: "loadingTarget",
        },
        {
          guard: ({ context: c }) => !!c.change.galleryPhoto,
          target: "loadingGallery",
        },
        { target: "complete" },
      ],
    },
    loadingTarget: {
      invoke: {
        src: "history",
        input: ({ context }) => context.target,
        onDone: {
          target: "complete",
          actions: assign({ page: ({ event }) => event.output }),
        },
        onError: {
          target: "complete",
          actions: assign({ error: ({ event }) => event.error }),
        },
      },
    },
    loadingGallery: {
      invoke: {
        src: "gallery",
        input: ({ context }) => context.profile,
        onDone: {
          target: "complete",
          actions: assign({ images: ({ event }) => event.output }),
        },
        onError: {
          target: "complete",
          actions: assign({ error: ({ event }) => event.error }),
        },
      },
    },
    failed: { type: "final" },
    complete: { type: "final" },
  },
});

type Notice = { text: string; undo?: Reading };
export const noticeMachine = setup({
  types: {} as {
    input: { confirmation?: string };
    events: { type: "SHOW"; notice: Notice } | { type: "DISMISS" | "UNDO" };
    context: { notice?: Notice };
  },
  actions: { restore: (_args, _row: Reading) => {} },
}).createMachine({
  initial: "decide",
  context: ({ input }) => ({
    notice: input.confirmation ? { text: input.confirmation } : undefined,
  }),
  on: {
    SHOW: {
      target: ".decide",
      actions: assign({ notice: ({ event }) => event.notice }),
    },
    DISMISS: ".hidden",
  },
  states: {
    decide: {
      always: [
        { guard: ({ context }) => !!context.notice?.undo, target: "undoable" },
        { guard: ({ context }) => !!context.notice, target: "visible" },
        { target: "hidden" },
      ],
    },
    hidden: { entry: assign({ notice: undefined }) },
    visible: { after: { 3500: "hidden" } },
    undoable: {
      after: { 10000: "hidden" },
      on: {
        UNDO: {
          target: "hidden",
          actions: {
            type: "restore",
            params: ({ context }) => context.notice!.undo!,
          },
        },
      },
    },
  },
});
