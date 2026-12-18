import { createMachineActor } from "../reactive";
import { assign, fromPromise, setup } from "xstate";

// Searches and downloads use separate actors with the same lifecycle. The
// operation supplies its own data and must check the signal between reads.
type Work<T> = (
  signal: AbortSignal,
  progress: (n: number) => void,
) => Promise<T>;
type Task<T> = { run: Work<T>; progress: (n: number) => void };
export function createJob<T>() {
  return setup({
    types: {} as {
      context: {
        work?: { run: Work<T> };
        progress: number;
        result?: T;
        error: string;
      };
      events:
        | { type: "START"; run: Work<T> }
        | { type: "PROGRESS"; value: number }
        | { type: "CANCEL" | "RESET" };
    },
    actors: {
      run: fromPromise<T, Task<T>>(({ input, signal }) =>
        input.run(signal, (n) => {
          if (!signal.aborted) input.progress(n);
        }),
      ),
    },
    actions: { failed: (_args, _error: { cause: unknown }) => {} },
  }).createMachine({
    initial: "idle",
    context: { progress: 0, error: "" },
    states: {
      idle: {
        on: {
          START: {
            target: "running",
            actions: assign({ work: ({ event }) => ({ run: event.run }) }),
          },
        },
      },
      running: {
        invoke: {
          src: "run",
          input: ({ context, self }) => ({
            run: context.work!.run,
            progress: (value) => self.send({ type: "PROGRESS", value }),
          }),
          onDone: {
            target: "ready",
            actions: assign({
              work: undefined,
              result: ({ event }) => event.output,
            }),
          },
          onError: {
            target: "failed",
            actions: [
              assign({
                work: undefined,
                error: ({ event }) => (event.error as Error).message,
              }),
              {
                type: "failed",
                params: ({ event }) => ({ cause: event.error }),
              },
            ],
          },
        },
        on: {
          CANCEL: {
            target: "idle",
            actions: assign({ work: undefined, progress: 0 }),
          },
          PROGRESS: {
            actions: assign({ progress: ({ event }) => event.value }),
          },
        },
      },
      ready: {
        on: {
          RESET: {
            target: "idle",
            actions: assign({ progress: 0, result: undefined }),
          },
        },
      },
      failed: {
        on: {
          RESET: {
            target: "idle",
            actions: assign({ error: "", progress: 0 }),
          },
          START: {
            target: "running",
            actions: assign({
              work: ({ event }) => ({ run: event.run }),
              error: "",
              progress: 0,
            }),
          },
        },
      },
    },
  });
}
export const downloadMachine = createJob<Blob>();

export function useDownload(authFailed: (cause: unknown) => boolean) {
  const [job, send] = createMachineActor(
    downloadMachine.provide({
      actions: {
        failed: (_, { cause }) => {
          if (authFailed(cause))
            send({
              type: "RESET",
            });
        },
      },
    }),
  );
  return {
    send,
    get busy() {
      return job().matches("running");
    },
    get error() {
      return job().context.error;
    },
    get result() {
      return job().context.result;
    },
    get progress() {
      return job().context.progress;
    },
  };
}
