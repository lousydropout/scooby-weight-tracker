import { assign, fromPromise, setup } from "xstate";
import * as api from "../api";
import { prepare } from "../prepare";
import type { Prepared } from "../gallery";

type Update =
  | { action: "editPhoto"; day: string; caption: string }
  | { action: "favoritePhoto"; favorite: boolean }
  | { action: "restorePhoto" | "deletePhoto" };
type Source = {
  profile: string;
  id: string;
  version: number;
  sync: () => Promise<void>;
};
type Write = Source & {
  update: Update;
  replacement?: Prepared;
  requestId: string;
};
function retry(old: Write | undefined, next: Write) {
  return old &&
    old.replacement === next.replacement &&
    JSON.stringify(old.update) === JSON.stringify(next.update)
    ? old
    : next;
}

export const galleryEditMachine = setup({
  types: {} as {
    input: Source;
    context: Source & {
      file?: File;
      replacement?: Prepared;
      write?: Write;
      error: string;
    };
    events:
      | { type: "PICK"; file: File }
      | { type: "UNDO" | "ASK_DELETE" | "KEEP" }
      | { type: "SAVE"; update: Update; requestId: string };
  },
  actors: {
    prepare: fromPromise<Prepared, File>(({ input }) => prepare(input)),
    save: fromPromise<unknown, Write>(({ input: w }) =>
      api.changePhoto(w.profile, {
        id: w.id,
        version: w.version,
        requestId: w.requestId,
        ...w.update,
        ...(w.update.action === "editPhoto" ? w.replacement : undefined),
      }),
    ),
    sync: fromPromise<void, Source>(({ input }) => input.sync()),
  },
  actions: {
    close: () => {},
    failed: (_args, _error: { cause: unknown }) => {},
    capture: assign(({ context: c, event: e }) => {
      if (e.type !== "SAVE") return {};
      const { profile, id, version, sync, replacement } = c;
      return {
        error: "",
        write: retry(c.write, {
          profile,
          id,
          version,
          sync,
          replacement,
          update: e.update,
          requestId: e.requestId,
        }),
      };
    }),
  },
}).createMachine({
  initial: "editing",
  context: ({ input }) => ({ ...input, error: "" }),
  states: {
    editing: {
      on: {
        PICK: {
          target: "preparing",
          actions: assign({ file: ({ event }) => event.file, error: "" }),
        },
        UNDO: {
          actions: assign({
            replacement: undefined,
            error: "",
            write: undefined,
          }),
        },
        ASK_DELETE: {
          guard: ({ context }) => !context.replacement,
          target: "confirming",
        },
        SAVE: {
          guard: ({ event }) => event.update.action !== "deletePhoto",
          target: "saving",
          actions: "capture",
        },
      },
    },
    confirming: {
      on: {
        KEEP: "editing",
        SAVE: {
          guard: ({ event }) => event.update.action === "deletePhoto",
          target: "saving",
          actions: "capture",
        },
      },
    },
    preparing: {
      invoke: {
        src: "prepare",
        input: ({ context }) => context.file!,
        onDone: {
          target: "editing",
          actions: assign({
            file: undefined,
            replacement: ({ event }) => event.output,
            write: undefined,
          }),
        },
        onError: {
          target: "editing",
          actions: assign({
            file: undefined,
            error: "Can’t open this photo. Try a JPEG or PNG.",
          }),
        },
      },
    },
    saving: {
      invoke: {
        src: "save",
        input: ({ context }) => context.write!,
        onDone: "refreshing",
        onError: [
          {
            guard: ({ event }) =>
              event.error instanceof api.ApiError && event.error.status === 409,
            target: "conflict",
            actions: assign({
              error: ({ event }) => (event.error as Error).message,
            }),
          },
          {
            target: "editing",
            actions: [
              assign({ error: ({ event }) => (event.error as Error).message }),
              {
                type: "failed",
                params: ({ event }) => ({ cause: event.error }),
              },
            ],
          },
        ],
      },
    },
    conflict: {
      invoke: {
        src: "sync",
        input: ({ context }) => context,
        onDone: "editing",
        onError: "editing",
      },
    },
    refreshing: {
      invoke: {
        src: "sync",
        input: ({ context }) => context,
        onDone: "saved",
        onError: "saved",
      },
    },
    saved: { type: "final", entry: "close" },
  },
});
