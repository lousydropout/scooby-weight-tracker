import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftIcon,
  CaretLeftIcon,
  CaretRightIcon,
  DownloadSimpleIcon,
  PauseIcon,
  PlayIcon,
  ShareNetworkIcon,
  FilmSlateIcon,
} from "@phosphor-icons/react";
import { type Sample } from "./playback";
import type { PhotoMeta } from "./gallery";
import {
  makeStory,
  reviewYears,
  yearTimeline,
  type Story,
  type Timeline,
} from "./story";
import { width, height, paint } from "./storyCanvas";
import { usePictures } from "./usePictures";
import * as api from "./api";
import "./graph.css";
import { milestones, type Moment } from "./memoryData";
import { dayOf } from "./gallery";
import "./movie.css";

type Options = {
  title: string;
  profile: string;
  birthday?: string;
  isPet: boolean;
  all: Sample[];
  images: PhotoMeta[];
  events?: Moment[];
  back?: string;
  show?: Timeline;
  speed: number;
  review: boolean;
  close: () => void;
};

export default function Movie({
  title,
  profile,
  birthday,
  isPet,
  all,
  images,
  show,
  events,
  back = "Back to presentation",
  speed,
  review,
  close,
}: Options) {
  const modal = useRef<HTMLDialogElement>(null);
  const years = useMemo(
    () => reviewYears(all, images, events),
    [all, images, events],
  );
  const [year, setYear] = useState(review ? years[0] : "");
  const track = useMemo(
    () => (year || !show ? yearTimeline(all, images, year) : show),
    [all, images, year, show],
  );
  const [include, setInclude] = useState(false);
  const available = review && events?.some((e) => e.day.startsWith(year + "-"));
  const [weights, setWeights] = useState(isPet);
  const [captions, setCaptions] = useState(false);
  const [rate, setRate] = useState(speed);
  const [busy, setBusy] = useState(false);
  const [reduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const story = useMemo(
    () =>
      makeStory(track, {
        title,
        birthday,
        year,
        weights,
        captions,
        events: include ? events : undefined,
        speed: rate,
      }),
    [track, title, birthday, year, weights, captions, rate, include, events],
  );
  const length = story.cards.reduce((n, c) => n + c.duration, 0);
  const name = review ? "Year in Review" : "Video preview";
  useLayoutEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={modal}
      className="graph-view movie"
      aria-label={name}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="movie-layout">
        <div className="row movie-heading">
          <button onClick={close} aria-label={back}>
            <ArrowLeftIcon />
          </button>
          <h2>{name}</h2>
          {review && (
            <select
              aria-label="Review year"
              value={year}
              disabled={busy}
              onChange={(e) => {
                setYear(e.target.value);
                setInclude(false);
              }}
            >
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          )}
        </div>
        <div className="movie-options">
          <div className="movie-settings">
            {track.readings.length > 0 && (
              <button
                disabled={busy}
                aria-pressed={weights}
                onClick={() => setWeights(!weights)}
              >
                Weights
              </button>
            )}
            {track.pictures.some((p) => p?.caption) && (
              <button
                disabled={busy}
                aria-pressed={captions}
                onClick={() => setCaptions(!captions)}
              >
                Captions
              </button>
            )}
            {available && (
              <button
                disabled={busy}
                aria-pressed={include}
                onClick={() => setInclude(!include)}
              >
                Milestones
              </button>
            )}
            <select
              disabled={busy}
              value={rate}
              aria-label="Video speed"
              onChange={(e) => setRate(Number(e.target.value))}
            >
              {[0.5, 1, 2, 4].map((r) => (
                <option value={r} key={r}>
                  {r}×
                </option>
              ))}
            </select>
          </div>
          <small>
            {review
              ? "One highlight per month with activity. Favorites come first. "
              : "Uses the selected dates and photo order. "}
            The video includes the profile name.{" "}
            {available
              ? "Only milestone titles are added. Notes stay private."
              : "Weigh-in notes stay private."}
          </small>
        </div>
        {story.cards.length ? (
          <Preview
            key={[year, weights, captions, rate, include].join("-")}
            story={story}
            profile={profile}
            reduced={reduced}
            setBusy={setBusy}
            seconds={Math.ceil(length / 1000)}
          />
        ) : (
          <div className="movie-empty">
            <FilmSlateIcon size={42} />
            <p>
              {available
                ? "Turn on Milestones to include event titles."
                : track.readings.length
                  ? "Turn on Weights to include weigh-ins. There are no photos in this range."
                  : "No moments for these dates."}
            </p>
          </div>
        )}
      </div>
    </dialog>
  );
}

function Preview({
  story,
  profile,
  reduced,
  setBusy,
  seconds,
}: {
  story: Story;
  profile: string;
  reduced: boolean;
  setBusy: (v: boolean) => void;
  seconds: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const previous = useRef<HTMLCanvasElement>(null);
  const [index, go] = useState(0);
  const [playing, play] = useState(false);
  const [ready, mark] = useState(-1);
  const [broken, setBroken] = useState(false);
  const [file, setFile] = useState<File>();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [done, progress] = useState<number>();
  const job = useRef<AbortController | undefined>(undefined);
  const cards = story.cards,
    card = cards[index],
    last = index === cards.length - 1;
  const { src, retry } = usePictures(
    profile,
    card.picture,
    cards[index + 1]?.picture,
  );
  const failed = broken || (!!card.picture && src === null);
  const waiting = ready !== index;
  const busy = done !== undefined;
  useEffect(() => {
    function pause() {
      if (document.hidden) play(false);
    }
    document.addEventListener("visibilitychange", pause);
    return () => {
      document.removeEventListener("visibilitychange", pause);
      job.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!file) return;
    const link = URL.createObjectURL(file);
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [file]);
  useEffect(() => {
    let current = true;
    setBroken(false);
    async function draw() {
      const img = src ? new Image() : undefined;
      if (img && src) {
        img.src = src;
        await img.decode();
      }
      if (current && canvas.current) {
        const before = previous.current;
        if (before) {
          before.getContext("2d")!.drawImage(canvas.current!, 0, 0);
          if (before.animate)
            before.animate([{ opacity: 1 }, { opacity: 0 }], {
              duration: Math.min(card.duration * 0.4, 320),
              easing: "ease-in-out",
            });
        }
        paint(canvas.current!, story, index, img);
        mark(index);
      }
    }
    if (!card.picture || src)
      draw().catch(() => {
        if (current) setBroken(true);
      });
    return () => {
      current = false;
    };
  }, [story, card, index, src]);
  useEffect(() => {
    if (!playing || waiting || failed) return;
    if (last) {
      play(false);
      return;
    }
    const t = setTimeout(() => go((i) => i + 1), card.duration);
    return () => clearTimeout(t);
  }, [playing, waiting, failed, last, card]);
  function seek(i: number) {
    play(false);
    go(i);
  }
  function cancel() {
    job.current?.abort();
    job.current = undefined;
    progress(undefined);
    setBusy(false);
  }
  async function create() {
    if (job.current) return;
    const ctl = new AbortController();
    job.current = ctl;
    play(false);
    progress(0);
    setBusy(true);
    setError("");
    try {
      const { encodeStory } = await import("./encodeStory");
      const video = await encodeStory(
        story,
        profile,
        ctl.signal,
        (n) => {
          if (!ctl.signal.aborted) progress(n);
        },
        reduced,
      );
      ctl.signal.throwIfAborted();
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
        throw Error(
          "Milestones changed. Refresh history before exporting again.",
        );
      const versions = new Map(
        fresh.images?.filter((i) => !i.deleted).map((i) => [i.id, i.version]),
      );
      const legacy = new Map(
        fresh.records
          .filter((r) => !r.deleted && r.hasPhoto)
          .map((r) => [r.id, r.version]),
      );
      if (
        cards.some(
          ({ picture: p }) =>
            p && (p.legacy ? legacy : versions).get(p.id) !== p.version,
        )
      )
        throw Error("Photos changed. Refresh history before exporting again.");
      const saved = new Map(
        fresh.records.filter((r) => !r.deleted).map((r) => [r.id, r.version]),
      );
      if (story.points.some(({ row }) => saved.get(row.id) !== row.version))
        throw Error(
          "Weigh-ins changed. Refresh history before exporting again.",
        );
      if (!ctl.signal.aborted) setFile(video);
    } catch (e) {
      if (!ctl.signal.aborted)
        setError(
          e instanceof Error && e.message
            ? e.message
            : "Couldn’t create this video. Try again.",
        );
    } finally {
      if (job.current === ctl) cancel();
    }
  }
  async function share() {
    try {
      await navigator.share({ files: [file!] });
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setError("Sharing is unavailable. Download the file instead.");
    }
  }
  return (
    <>
      <div className="movie-stage">
        {url ? (
          <video
            src={url}
            controls
            playsInline
            preload="auto"
            aria-label="Finished video"
          />
        ) : (
          <>
            {playing && !reduced && ready >= 0 && !failed && (
              <canvas
                ref={previous}
                width={width}
                height={height}
                aria-hidden="true"
                style={{ opacity: 0, zIndex: 1, pointerEvents: "none" }}
              />
            )}
            <canvas
              ref={canvas}
              width={width}
              height={height}
              role="img"
              aria-label={[
                story.title,
                card.label,
                card.headline,
                card.detail,
                card.caption,
              ]
                .filter(Boolean)
                .join(", ")}
              style={{
                visibility:
                  failed || (waiting && (!playing || ready < 0))
                    ? "hidden"
                    : "visible",
              }}
            />
            {failed ? (
              <button
                className="link"
                onClick={() => {
                  setBroken(false);
                  retry();
                }}
              >
                Retry photo
              </button>
            ) : waiting && (!playing || ready < 0) ? (
              <small>Preparing preview…</small>
            ) : null}
          </>
        )}
      </div>
      <div className="movie-actions">
        {!url && (
          <div className="row">
            <button
              aria-label="Previous card"
              disabled={!index}
              onClick={() => seek(index - 1)}
            >
              <CaretLeftIcon />
            </button>
            <button
              aria-label={playing ? "Pause preview" : "Play preview"}
              className="link"
              disabled={busy}
              onClick={() => {
                if (last) go(0);
                play(!playing);
              }}
            >
              {playing ? (
                <PauseIcon weight="fill" />
              ) : (
                <PlayIcon weight="fill" />
              )}
            </button>
            <input
              type="range"
              aria-label="Video position"
              value={index}
              min={0}
              max={cards.length - 1}
              onChange={(e) => seek(Number(e.target.value))}
            />
            <button
              aria-label="Next card"
              disabled={last}
              onClick={() => seek(index + 1)}
            >
              <CaretRightIcon />
            </button>
          </div>
        )}
        {busy ? (
          <div className="row spread">
            <span role="status">
              Creating video · {done} / {cards.length}
            </span>
            <button onClick={cancel}>Cancel</button>
          </div>
        ) : file && url ? (
          <div className="row">
            <a href={url} className="primary" download={file.name}>
              <DownloadSimpleIcon />
              Save {file.type === "video/mp4" ? "MP4" : "WebM"}
            </a>
            {navigator.canShare?.({ files: [file] }) && (
              <button className="link" onClick={share}>
                <ShareNetworkIcon />
                Share
              </button>
            )}
          </div>
        ) : (
          <button className="primary" onClick={create}>
            <FilmSlateIcon />
            Create video ·{" "}
            {seconds < 60
              ? seconds + "s"
              : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s"}
          </button>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  );
}
