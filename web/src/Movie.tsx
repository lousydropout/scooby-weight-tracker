import {
  createMemo,
  createSignal,
  onSettled,
  createEffect,
  Show,
} from "solid-js";
import { cell, createMachineActor, watch, bindRef } from "./reactive";
import { videoMachine } from "./flows/video";
import { useFrame, useTransport } from "./flows/playback";
import {
  ArrowLeftIcon,
  CaretLeftIcon,
  CaretRightIcon,
  DownloadSimpleIcon,
  PauseIcon,
  PlayIcon,
  ShareNetworkIcon,
  FilmSlateIcon,
} from "./icons";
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
import "./graph.css";
import { type Moment } from "./memoryData";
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
export default function Movie(props: Options) {
  const back = createMemo(() => props.back ?? "Back to presentation");
  const modal = cell<HTMLDialogElement>(null);
  const years = createMemo(() =>
    reviewYears(props.all, props.images, props.events),
  );
  const [year, setYear] = createSignal(props.review ? years()[0] : "");
  const track = createMemo(() =>
    year() || !props.show
      ? yearTimeline(props.all, props.images, year())
      : props.show,
  );
  const [include, setInclude] = createSignal(false);
  const available = createMemo(
    () =>
      props.review && props.events?.some((e) => e.day.startsWith(year() + "-")),
  );
  const [weights, setWeights] = createSignal(props.isPet);
  const [captions, setCaptions] = createSignal(false);
  const [rate, setRate] = createSignal(props.speed);
  const [busy, setBusy] = createSignal(false);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const story = createMemo(() =>
    makeStory(track(), {
      title: props.title,
      birthday: props.birthday,
      year: year(),
      weights: weights(),
      captions: captions(),
      events: include() ? props.events : undefined,
      speed: rate(),
    }),
  );
  const length = createMemo(() =>
    story().cards.reduce((n, c) => n + c.duration, 0),
  );
  const name = createMemo(() =>
    props.review ? "Year in Review" : "Video preview",
  );
  onSettled(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  });
  return (
    <dialog
      ref={bindRef(modal)}
      class="graph-view movie"
      aria-label={name()}
      onCancel={(e) => {
        e.preventDefault();
        props.close();
      }}
    >
      <div class="movie-layout">
        <div class="row movie-heading">
          <button onClick={props.close} aria-label={back()}>
            <ArrowLeftIcon />
          </button>
          <h2>{name()}</h2>
          {props.review && (
            <select
              aria-label="Review year"
              value={year()}
              disabled={busy()}
              onChange={(e) => {
                setYear(e.target.value);
                setInclude(false);
              }}
            >
              {years().map((y) => (
                <option>{y}</option>
              ))}
            </select>
          )}
        </div>
        <div class="movie-options">
          <div class="movie-settings">
            {track().readings.length > 0 && (
              <button
                disabled={busy()}
                aria-pressed={weights() ? "true" : "false"}
                onClick={() => setWeights(!weights())}
              >
                Weights
              </button>
            )}
            {track().pictures.some((p) => p?.caption) && (
              <button
                disabled={busy()}
                aria-pressed={captions() ? "true" : "false"}
                onClick={() => setCaptions(!captions())}
              >
                Captions
              </button>
            )}
            {available() && (
              <button
                disabled={busy()}
                aria-pressed={include() ? "true" : "false"}
                onClick={() => setInclude(!include())}
              >
                Milestones
              </button>
            )}
            <select
              disabled={busy()}
              value={rate()}
              aria-label="Video speed"
              onChange={(e) => setRate(Number(e.target.value))}
            >
              {[0.5, 1, 2, 4].map((r) => (
                <option value={r}>{r}×</option>
              ))}
            </select>
          </div>
          <small>
            {props.review
              ? "One highlight per month with activity. Favorites come first. "
              : "Uses the selected dates and photo order. "}
            The video includes the profile name.{" "}
            {available()
              ? "Only milestone titles are added. Notes stay private."
              : "Weigh-in notes stay private."}
          </small>
        </div>
        {story().cards.length ? (
          <Show
            keyed
            when={
              "key:" +
              [year(), weights(), captions(), rate(), include()].join("-")
            }
          >
            {(_key) => (
              <Preview
                story={story()}
                profile={props.profile}
                reduced={reduced}
                setBusy={setBusy}
                seconds={Math.ceil(length() / 1000)}
              />
            )}
          </Show>
        ) : (
          <div class="movie-empty">
            <FilmSlateIcon size={42} />
            <p>
              {available()
                ? "Turn on Milestones to include event titles."
                : track().readings.length
                  ? "Turn on Weights to include weigh-ins. There are no photos in this range."
                  : "No moments for these dates."}
            </p>
          </div>
        )}
      </div>
    </dialog>
  );
}
function Preview(props: {
  story: Story;
  profile: string;
  reduced: boolean;
  setBusy: (v: boolean) => void;
  seconds: number;
}) {
  const canvas = cell<HTMLCanvasElement>(null);
  const previous = cell<HTMLCanvasElement>(null);
  const transport = useTransport();
  const index = createMemo(() => Number(transport.position));
  const [ready, mark] = createSignal(-1);
  const [broken, setBroken] = createSignal(false);
  const [url, setUrl] = createSignal("");
  const [movie, dispatch] = createMachineActor(videoMachine);

  const busy = createMemo(() => movie().matches("exporting"));
  const file = createMemo(() => (busy() ? undefined : movie().context.file));
  createEffect(
    watch(() => [busy(), props.setBusy]),
    ([exporting, setBusy]) => {
      setBusy(exporting);
      return () => setBusy(false);
    },
  );
  const cards = createMemo(() => props.story.cards),
    card = createMemo(() => cards()[index()]),
    last = createMemo(() => index() === cards().length - 1);
  const photoView = usePictures({
    get profile() {
      return props.profile;
    },
    get current() {
      return card().picture;
    },
    get next() {
      return cards()[index() + 1]?.picture;
    },
  });
  const failed = createMemo(
    () => broken() || (!!card().picture && photoView.src === null),
  );
  const waiting = createMemo(() => ready() !== index());
  useFrame(transport, () => [
    last() ? undefined : String(index() + 1),
    card().duration,
    waiting() || failed(),
  ]);
  createEffect(
    watch(() => [file()]),
    ([video]) => {
      if (!video) return;
      const link = URL.createObjectURL(video);
      setUrl(link);
      return () => URL.revokeObjectURL(link);
    },
  );
  createEffect(
    watch(() => [props.story, card(), index(), photoView.src]),
    ([story, frame, position, src]) => {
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
              before.animate(
                [
                  {
                    opacity: 1,
                  },
                  {
                    opacity: 0,
                  },
                ],
                {
                  duration: Math.min(frame.duration * 0.4, 320),
                  easing: "ease-in-out",
                },
              );
          }
          paint(canvas.current!, story, position, img);
          mark(position);
        }
      }
      if (!frame.picture || src)
        draw().catch(() => {
          if (current) setBroken(true);
        });
      return () => {
        current = false;
      };
    },
  );
  function seek(i: number) {
    transport.send({
      type: "SEEK",
      position: String(i),
    });
  }
  function create() {
    transport.send({
      type: "PAUSE",
    });
    dispatch({
      type: "CREATE",
      story: props.story,
      profile: props.profile,
      reduced: props.reduced,
    });
  }
  return (
    <>
      <div class="movie-stage">
        {url() ? (
          <video
            src={url()}
            controls
            playsinline
            preload="auto"
            aria-label="Finished video"
          />
        ) : (
          <>
            {transport.playing &&
              !props.reduced &&
              ready() >= 0 &&
              !failed() && (
                <canvas
                  ref={bindRef(previous)}
                  width={width}
                  height={height}
                  aria-hidden="true"
                  style={{
                    opacity: 0,
                    "z-index": 1,
                    "pointer-events": "none",
                  }}
                />
              )}
            <canvas
              ref={bindRef(canvas)}
              width={width}
              height={height}
              role="img"
              aria-label={[
                props.story.title,
                card().label,
                card().headline,
                card().detail,
                card().caption,
              ]
                .filter(Boolean)
                .join(", ")}
              style={{
                visibility:
                  failed() || (waiting() && (!transport.playing || ready() < 0))
                    ? "hidden"
                    : "visible",
              }}
            />
            {failed() ? (
              <button
                class="link"
                onClick={() => {
                  setBroken(false);
                  photoView.retry();
                }}
              >
                Retry photo
              </button>
            ) : waiting() && (!transport.playing || ready() < 0) ? (
              <small>Preparing preview…</small>
            ) : null}
          </>
        )}
      </div>
      <div class="movie-actions">
        {!url() && (
          <div class="row">
            <button
              aria-label="Previous card"
              disabled={busy() || !index()}
              onClick={() => seek(index() - 1)}
            >
              <CaretLeftIcon />
            </button>
            <button
              aria-label={transport.playing ? "Pause preview" : "Play preview"}
              class="link"
              disabled={busy()}
              onClick={() => {
                transport.send({
                  type: last()
                    ? "REPLAY"
                    : transport.playing
                      ? "PAUSE"
                      : "PLAY",
                });
              }}
            >
              {transport.playing ? (
                <PauseIcon weight="fill" />
              ) : (
                <PlayIcon weight="fill" />
              )}
            </button>
            <input
              type="range"
              disabled={busy()}
              aria-label="Video position"
              value={index()}
              min={0}
              max={cards().length - 1}
              onInput={(e) => seek(Number(e.target.value))}
            />
            <button
              aria-label="Next card"
              disabled={busy() || last()}
              onClick={() => seek(index() + 1)}
            >
              <CaretRightIcon />
            </button>
          </div>
        )}
        {busy() ? (
          <div class="row spread">
            <span role="status">
              Creating video · {movie().context.done} / {cards().length}
            </span>
            <button
              onClick={() =>
                dispatch({
                  type: "CANCEL",
                })
              }
            >
              Cancel
            </button>
          </div>
        ) : file() && url() ? (
          <div class="row">
            <a href={url()} class="primary" download={file()!.name}>
              <DownloadSimpleIcon />
              Save {file()!.type === "video/mp4" ? "MP4" : "WebM"}
            </a>
            {navigator.canShare?.({
              files: [file()!],
            }) && (
              <button
                class="link"
                disabled={movie().matches("sharing")}
                onClick={() =>
                  dispatch({
                    type: "SHARE",
                  })
                }
              >
                <ShareNetworkIcon />
                Share
              </button>
            )}
          </div>
        ) : (
          <button class="primary" onClick={create}>
            <FilmSlateIcon />
            Create video ·{" "}
            {props.seconds < 60
              ? props.seconds + "s"
              : Math.floor(props.seconds / 60) +
                "m " +
                (props.seconds % 60) +
                "s"}
          </button>
        )}
        {movie().context.error && <p role="alert">{movie().context.error}</p>}
      </div>
    </>
  );
}
