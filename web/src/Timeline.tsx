import { useState, useMemo, useEffect } from "react";
import {
  ArrowLeftIcon,
  PersonSimpleWalkIcon,
  ScalesIcon,
  CameraIcon,
  FlagPennantIcon,
  HeartIcon,
  CaretRightIcon,
  ArrowClockwiseIcon,
} from "@phosphor-icons/react";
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
function Preview({
  photo,
  load,
}: {
  photo: PhotoMeta;
  load: ReturnType<typeof thumbnailCache>;
}) {
  const [url, set] = useState<string | null>();
  useEffect(() => load(photo, set), [load, photo]);
  return url ? <img alt="" src={url} /> : <CameraIcon />;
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
  const {
    today,
    profile,
    images,
    rows,
    birthday,
    edit,
    refresh,
    back,
    entries,
    saved,
  } = props;
  const [filter, choose] = useState("All");
  const [limit, more] = useState(24);
  const [view, show] = useState<PhotoMeta>();
  const [busy, wait] = useState(false);
  const load = useMemo(() => thumbnailCache(profile), [profile]);
  const events = useMemo(
    () => familyEvents({ entries, saved, images, rows, today }),
    [entries, saved, images, rows, today],
  );
  const visible = events.filter((e) => filter === "All" || filter === e.kind);
  const current = images.find((i) => !i.deleted && i.id === view?.id);
  return (
    <section className="family-feed" aria-label="Family timeline">
      <div className="row spread">
        <button className="link" onClick={back} aria-label="Back to dashboard">
          <ArrowLeftIcon />
        </button>
        <h2>Family timeline</h2>
        <button
          className="link"
          aria-label="Refresh timeline"
          disabled={busy}
          onClick={async () => {
            wait(true);
            try {
              await refresh();
            } finally {
              wait(false);
            }
          }}
        >
          <ArrowClockwiseIcon />
        </button>
      </div>
      <div className="row spread feed-toolbar">
        <select
          aria-label="Filter timeline"
          value={filter}
          onChange={(e) => {
            choose(e.target.value);
            more(24);
          }}
        >
          <option value="All">All activities</option>
          {(Object.keys(icons) as EventKind[]).map((k) => (
            <option value={k} key={k}>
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
          {busy
            ? "Refreshing…"
            : visible.length +
              " " +
              (visible.length === 1 ? "entry" : "entries")}
        </small>
      </div>
      {!visible.length && (
        <p>
          {events.length
            ? "No entries match this filter."
            : "Your family’s walks, weigh-ins, photos, milestones and care will appear here."}
        </p>
      )}
      {visible.slice(0, limit).map((e, index) => {
        const Icon = icons[e.kind];
        const photo = e.photo;
        return (
          <div key={e.key}>
            {e.day !== visible[index - 1]?.day && (
              <h3>{dayLabel(e.day, today)}</h3>
            )}
            <article className="feed-item">
              <div className="feed-icon">
                <Icon weight="duotone" />
              </div>
              <div>
                <small>
                  {e.kind}
                  {e.time && (
                    <time dateTime={e.day + "T" + e.time}>
                      {" "}
                      · {clock(e.time)}
                    </time>
                  )}
                </small>
                {photo ? (
                  <button
                    className="feed-photo"
                    onClick={() => show(photo)}
                    aria-label={"Open photo · " + e.title}
                  >
                    <Preview photo={photo} load={load} />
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
      {visible.length > limit && (
        <button className="link" onClick={() => more(limit + 24)}>
          Older activities
        </button>
      )}
      {current && (
        <Viewer
          {...{ profile, images, rows, birthday, edit }}
          initial={current}
          close={() => show(undefined)}
        />
      )}
    </section>
  );
}
