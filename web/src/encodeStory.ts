import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  canEncodeVideo,
} from "mediabunny";
import { width, height, paint } from "./storyCanvas";
import type { Story } from "./story";
import { type Picture } from "./playback";
import * as api from "./api";
import { jpegUrl } from "./gallery";

export async function encodeStory(
  story: Story,
  profile: string,
  signal: AbortSignal,
  progress: (n: number) => void,
  reduced: boolean,
) {
  const config = { width, height, bitrate: 2600000 };
  const codec = (await canEncodeVideo("avc", config))
    ? "avc"
    : (await canEncodeVideo("vp8", config))
      ? "vp8"
      : null;
  if (!codec)
    throw Error(
      "This browser can’t create a video. Try a browser with video encoding support.",
    );
  signal.throwIfAborted();
  const frame = () =>
    Object.assign(document.createElement("canvas"), { width, height });
  const canvas = frame(),
    before = frame(),
    after = frame();
  const ctx = canvas.getContext("2d")!;
  const target = new BufferTarget();
  const output = new Output({
    format: codec === "avc" ? new Mp4OutputFormat() : new WebMOutputFormat(),
    target,
  });
  const source = new CanvasSource(canvas, {
    codec,
    bitrate: config.bitrate,
    keyFrameInterval: 2,
    latencyMode: "realtime",
  });
  output.addVideoTrack(source);
  let elapsed = 0,
    large = false;
  const maxBytes = 96 * 1024 * 1024;
  const tooLarge =
    "This video is too large. Choose a shorter range or Year in Review.";
  target.on("write", ({ end }) => {
    if (end > maxBytes) large = true;
  });
  let previous: Picture | undefined, image: HTMLImageElement | undefined;
  try {
    await output.start();
    for (const [i, card] of story.cards.entries()) {
      signal.throwIfAborted();
      const pic = card.picture;
      if (pic !== previous) {
        image = undefined;
        if (pic) {
          const data = pic.legacy
            ? await api.photo(profile, pic.id)
            : await api.galleryPhoto(profile, pic.id);
          signal.throwIfAborted();
          image = new Image();
          image.src = jpegUrl(data);
          await image.decode();
        }
        previous = pic;
      }
      paint(after, story, i, image);
      const duration = card.duration / 1000;
      const fade = !i || reduced ? 0 : Math.min(0.32, duration * 0.4);
      const n = Math.floor(fade * 24);
      // Store still holds as a single sample, with 24 fps during dissolves.
      for (let j = 0; j <= n; j++) {
        signal.throwIfAborted();
        if (large) throw Error(tooLarge);
        if (j < n) {
          ctx.drawImage(before, 0, 0);
          const t = (j + 1) / (n + 1);
          ctx.globalAlpha = t * t * (3 - 2 * t);
        }
        ctx.drawImage(after, 0, 0);
        ctx.globalAlpha = 1;
        const hold = j < n ? fade / n : duration - (n ? fade : 0);
        await source.add(elapsed, hold);
        elapsed += hold;
      }
      before.getContext("2d")!.drawImage(after, 0, 0);
      progress(i + 1);
    }
    signal.throwIfAborted();
    await output.finalize();
    if (!target.buffer?.byteLength) throw Error("Couldn’t finish this video.");
    if (target.buffer.byteLength > maxBytes) throw Error(tooLarge);
    const type = codec === "avc" ? "video/mp4" : "video/webm";
    return new File(
      [target.buffer],
      story.title.replace(/[^\p{L}\p{N}_-]+/gu, "_") +
        "-" +
        story.period.replace(/[^\p{L}\p{N}]+/gu, "-") +
        "." +
        type.slice(6),
      { type },
    );
  } catch (error) {
    if (output.state === "started") await output.cancel().catch(() => {});
    throw error;
  }
}
