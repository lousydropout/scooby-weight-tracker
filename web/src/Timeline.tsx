import { createSignal, createEffect, createMemo } from "solid-js";
import { watch } from "./reactive";
import {
  ArrowLeftIcon,
  PersonSimpleWalkIcon,
  ScalesIcon,
  CameraIcon,
  FlagPennantIcon,
  HeartIcon,
  CaretRightIcon,
  ArrowClockwiseIcon,
} from "./icons";
import {
  type FamilyHistory,
  type EventKind,
  clock,
  dayLabel,
  familyEvents,
} from "./timeline";
import { nameOf } from "./data";
import type { PhotoMeta } from "./gallery";
import { thumbnailCache } from "./thumbnails";
import { Viewer } from "./PhotoViewer";
import "./timeline.css";
const icons = {
  Exercise: PersonSimpleWalkIcon,
  Weight: ScalesIcon,
  Photo: CameraIcon,
  Milestone: FlagPennantIcon,
  Care: HeartIcon,
};
function Preview(props: {
  photo: PhotoMeta;
  load: ReturnType<typeof thumbnailCache>;
}) {
  const [url, set] = createSignal<string | null>();
  createEffect(
    watch(() => [props.load, props.photo]),
    ([load, photo]) => load(photo, set),
  );
  return <>{url() ? <img alt="" src={url()!} /> : <CameraIcon />}</>;
}
export default function Timeline(
  props: FamilyHistory & {
    profile: string;
    birthday?: string;
    edit: (p: PhotoMeta) => void;
    back: () => void;
    refresh: () => Promise<void>;
  },
) {
  const [filter, choose] = createSignal("All");
  const [limit, more] = createSignal(24);
  const [view, show] = createSignal<PhotoMeta>();
  const [busy, wait] = createSignal(false);
  const load = createMemo(() => thumbnailCache(props.profile));
  const events = createMemo(() =>
    familyEvents({
      entries: props.entries,
      saved: props.saved,
      images: props.images,
      rows: props.rows,
      today: props.today,
    }),
  );
  const visible = createMemo(() =>
    events().filter((e) => filter() === "All" || filter() === e.kind),
  );
  const current = createMemo(() =>
    props.images.find((i) => !i.deleted && i.id === view()?.id),
  );
  return (
    <section class="family-feed" aria-label="Family timeline">
      <div class="row spread">
        <button
          class="link"
          onClick={props.back}
          aria-label="Back to dashboard"
        >
          <ArrowLeftIcon />
        </button>
        <h2>Family timeline</h2>
        <button
          class="link"
          aria-label="Refresh timeline"
          disabled={busy()}
          onClick={async () => {
            wait(true);
            try {
              await props.refresh();
            } finally {
              wait(false);
            }
          }}
        >
          <ArrowClockwiseIcon />
        </button>
      </div>
      <div class="row spread feed-toolbar">
        <select
          aria-label="Filter timeline"
          value={filter()}
          onChange={(e) => {
            choose(e.target.value);
            more(24);
          }}
        >
          <option value="All">All activities</option>
          {(Object.keys(icons) as EventKind[]).map((k) => (
            <option value={k}>
              {k === "Weight"
                ? "Weigh-ins"
                : k === "Photo"
                  ? "Photos"
                  : k === "Milestone"
                    ? "Milestones"
                    : k}
            </option>
          ))}
        </select>
        <small role="status">
          {busy()
            ? "Refreshing…"
            : visible().length +
              " " +
              (visible().length === 1 ? "entry" : "entries")}
        </small>
      </div>
      {!visible().length && (
        <p>
          {events().length
            ? "No entries match this filter."
            : "Your family’s walks, weigh-ins, photos, milestones and care will appear here."}
        </p>
      )}
      {visible()
        .slice(0, limit())
        .map((e, index) => {
          const Icon = icons[e.kind];
          const photo = e.photo;
          return (
            <div>
              {e.day !== visible()[index - 1]?.day && (
                <h3>{dayLabel(e.day, props.today)}</h3>
              )}
              <article class="feed-item">
                <div class="feed-icon">
                  <Icon weight="duotone" />
                </div>
                <div>
                  <small>
                    {e.kind}
                    {e.time && (
                      <time datetime={e.day + "T" + e.time}>
                        {" "}
                        · {clock(e.time)}
                      </time>
                    )}
                  </small>
                  {photo ? (
                    <button
                      class="feed-photo"
                      onClick={() => show(photo)}
                      aria-label={"Open photo · " + e.title}
                    >
                      <Preview photo={photo} load={load()} />
                      <b>{e.title}</b>
                      <CaretRightIcon />
                    </button>
                  ) : (
                    <h4>{e.title}</h4>
                  )}
                  {e.detail && <p>{e.detail}</p>}
                  {e.note && (
                    <details>
                      <summary>Note</summary>
                      <p>{e.note}</p>
                    </details>
                  )}
                  {e.by && (
                    <small>
                      {photo ? "Uploaded" : "Logged"} by {nameOf(e.by)}
                    </small>
                  )}
                </div>
              </article>
            </div>
          );
        })}
      {visible().length > limit() && (
        <button class="link" onClick={() => more(limit() + 24)}>
          Older activities
        </button>
      )}
      {current() && (
        <Viewer
          {...{
            profile: props.profile,
            images: props.images,
            rows: props.rows,
            birthday: props.birthday,
            edit: props.edit,
          }}
          initial={current()!}
          close={() => show(undefined)}
        />
      )}
    </section>
  );
}
