import { setup, assign, fromPromise } from "xstate";
import { milestones } from "../memoryData";
import { dayOf } from "../gallery";
import type { Story } from "../story";
import * as api from "../api";
type Project = { story: Story; profile: string; reduced: boolean };
type Encode = Project & { progress: (count: number) => void };
async function verify({ story, profile }: Project) {
  // Never publish a new image under an older preview or caption.
  const fresh = await api.history(profile);
  const current = milestones(
    fresh.milestones ?? [],
    fresh.petDetails?.[profile],
    dayOf(new Date()),
  ).events;
  if (
    story.cards.some(
      (c) =>
        c.milestone &&
        !current.some(
          (e) =>
            e.id === c.milestone!.id &&
            e.version === c.milestone!.version &&
            e.title === c.headline &&
            e.day === c.day,
        ),
    )
  )
    throw Error("Milestones changed. Refresh history before exporting again.");
  const versions = new Map(
    fresh.images?.filter((i) => !i.deleted).map((i) => [i.id, i.version]),
  );
  const legacy = new Map(
    fresh.records
      .filter((r) => !r.deleted && r.hasPhoto)
      .map((r) => [r.id, r.version]),
  );
  if (
    story.cards.some(
      ({ picture: p }) =>
        p && (p.legacy ? legacy : versions).get(p.id) !== p.version,
    )
  )
    throw Error("Photos changed. Refresh history before exporting again.");
  const saved = new Map(
    fresh.records.filter((r) => !r.deleted).map((r) => [r.id, r.version]),
  );
  if (story.points.some(({ row }) => saved.get(row.id) !== row.version))
    throw Error("Weigh-ins changed. Refresh history before exporting again.");
}
export const videoMachine = setup({
  types: {} as {
    context: { project?: Project; file?: File; done: number; error: string };
    events:
      | ({ type: "CREATE" } & Project)
      | { type: "PROGRESS"; count: number }
      | { type: "CANCEL" }
      | { type: "SHARE" };
  },
  actors: {
    encode: fromPromise<File, Encode>(async ({ input, signal }) => {
      const { encodeStory } = await import("../encodeStory");
      signal.throwIfAborted();
      return encodeStory(
        input.story,
        input.profile,
        signal,
        (n) => {
          if (!signal.aborted) input.progress(n);
        },
        input.reduced,
      );
    }),
    verify: fromPromise<void, Project>(({ input }) => verify(input)),
    share: fromPromise<void, File>(({ input }) =>
      navigator.share({ files: [input] }),
    ),
  },
}).createMachine({
  initial: "preview",
  context: { done: 0, error: "" },
  states: {
    preview: {
      id: "preview",
      on: {
        CREATE: {
          target: "exporting",
          actions: assign({
            project: ({ event }) => ({
              story: event.story,
              profile: event.profile,
              reduced: event.reduced,
            }),
            done: 0,
            error: "",
          }),
        },
      },
    },
    exporting: {
      initial: "encoding",
      on: {
        CANCEL: {
          target: "preview",
          actions: assign({ file: undefined, project: undefined, done: 0 }),
        },
      },
      states: {
        encoding: {
          invoke: {
            src: "encode",
            input: ({ context, self }) => ({
              ...context.project!,
              progress: (count) => self.send({ type: "PROGRESS", count }),
            }),
            onDone: {
              target: "verifying",
              actions: assign({ file: ({ event }) => event.output }),
            },
            onError: {
              target: "#preview",
              actions: assign({
                error: ({ event }) =>
                  (event.error instanceof Error && event.error.message) ||
                  "Couldn’t create this video. Try again.",
              }),
            },
          },
          on: {
            PROGRESS: { actions: assign({ done: ({ event }) => event.count }) },
          },
        },
        verifying: {
          invoke: {
            src: "verify",
            input: ({ context }) => context.project!,
            onDone: "#available",
            onError: {
              target: "#preview",
              actions: assign({
                file: undefined,
                error: ({ event }) =>
                  (event.error instanceof Error && event.error.message) ||
                  "Couldn’t verify this video. Try again.",
              }),
            },
          },
        },
      },
    },
    available: {
      id: "available",
      on: { SHARE: { target: "sharing", actions: assign({ error: "" }) } },
    },
    sharing: {
      invoke: {
        src: "share",
        input: ({ context }) => context.file!,
        onDone: "available",
        onError: {
          target: "available",
          actions: assign({
            error: ({ event }) =>
              (event.error as Error)?.name === "AbortError"
                ? ""
                : "Sharing is unavailable. Download the file instead.",
          }),
        },
      },
    },
  },
});
