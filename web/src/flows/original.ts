import { createActor, fromPromise, setup, toPromise } from "xstate";

// Shared by single photos, weigh-ins, replacements, imports and restores.
// Keep files and signed URLs inside the operations, outside snapshots.
type Operations<T> = {
  authorize: () => Promise<void>;
  upload: () => Promise<void>;
  commit: () => Promise<T>;
};
const originalMachine = setup({
  types: {} as {
    input: Operations<unknown>;
    context: Operations<unknown>;
    output: unknown;
  },
  actors: {
    authorize: fromPromise<void, Operations<unknown>>(({ input }) =>
      input.authorize(),
    ),
    upload: fromPromise<void, Operations<unknown>>(({ input }) =>
      input.upload(),
    ),
    commit: fromPromise<unknown, Operations<unknown>>(({ input }) =>
      input.commit(),
    ),
  },
}).createMachine({
  initial: "authorizing",
  context: ({ input }) => input,
  states: {
    authorizing: {
      invoke: {
        src: "authorize",
        input: ({ context }) => context,
        onDone: "uploading",
      },
    },
    uploading: {
      invoke: {
        src: "upload",
        input: ({ context }) => context,
        onDone: "committing",
      },
    },
    committing: {
      invoke: {
        src: "commit",
        input: ({ context }) => context,
        onDone: "saved",
      },
    },
    saved: { type: "final", output: ({ event }) => event.output },
  },
  output: ({ event }: { event: { output: unknown } }) => event.output,
});

export function saveOriginal<T>(input: Operations<T>): Promise<T> {
  const actor = createActor(originalMachine, { input });
  const result = toPromise(actor);
  actor.start();
  return result as Promise<T>;
}
