import type { Story, Card } from "./story";
import { chartWeight } from "./playback";
import { dayInput } from "./dates";
import { dayDate } from "./gallery";

export const width = 720,
  height = 960;
const mint = "#5cead0",
  white = "#f7f9ff",
  muted = "#b2c5d9";
export function paint(
  canvas: HTMLCanvasElement,
  story: Story,
  index: number,
  image?: HTMLImageElement,
) {
  const ctx = canvas.getContext("2d")!;
  const { title, cards, points } = story;
  const card = cards[index];
  ctx.save();
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#16313e");
  bg.addColorStop(0.65, "#0e1c2b");
  bg.addColorStop(1, "#0b1723");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  function text(
    str: string,
    x: number,
    y: number,
    size: number,
    color = white,
    weight = 600,
    max = 624,
  ) {
    ctx.font =
      weight + " " + size + 'px "DM Sans Variable", system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y, max);
  }
  function dot(x: number, y: number, r: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function box(x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }
  // The only text drawn here is the approved card content, never weigh-in notes.
  dot(57, 58, 9, mint);
  text(title, 82, 68, 29, white, 700, 360);
  ctx.textAlign = "right";
  text(
    String(index + 1).padStart(2, "0") +
      "   /   " +
      String(cards.length).padStart(2, "0"),
    672,
    66,
    23,
    muted,
  );
  ctx.textAlign = "left";
  const graph = !!card.point && points.length > 0;
  const heroH = graph ? 402 : 520;
  if (image) {
    ctx.save();
    box(44, 102, 632, heroH, 30);
    ctx.clip();
    ctx.fillStyle = "#07121e";
    ctx.fillRect(44, 102, 632, heroH);
    const ratio = Math.min(
      632 / image.naturalWidth,
      heroH / image.naturalHeight,
    );
    const w = image.naturalWidth * ratio,
      h = image.naturalHeight * ratio;
    ctx.drawImage(image, 360 - w / 2, 102 + (heroH - h) / 2, w, h);
    ctx.restore();
  } else if (!graph) {
    ctx.save();
    box(44, 102, 632, heroH, 30);
    ctx.clip();
    ctx.fillStyle = "#173e48";
    ctx.fillRect(44, 102, 632, heroH);
    for (let i = 0; i < 9; i++) {
      ctx.strokeStyle = "rgba(92,234,208," + (0.13 + i * 0.025) + ")";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(30, 465 + i * 22);
      ctx.bezierCurveTo(235, 395 + i * 28, 337, 560 + i * 9, 710, 159 + i * 25);
      ctx.stroke();
    }
    text(card.label, 82, 322, 118, mint, 800, 550);
    ctx.restore();
  }
  if (graph) drawGraph(ctx, card, story, image ? 540 : 126, image ? 140 : 502);
  const baseline = graph ? 717 : 683;
  text(card.label.toUpperCase(), 48, baseline, 23, mint, 750);
  text(card.headline, 45, baseline + 75, 66, white, 800);
  text(card.detail, 48, baseline + 118, 26, muted, 550);
  if (card.caption) {
    const lines = wrap(ctx, card.caption, 624, graph ? 2 : 3);
    lines.forEach((line, i) =>
      text(line, 48, baseline + 163 + i * 32, 25, white, 500),
    );
  }
  ctx.fillStyle = "#294251";
  ctx.fillRect(48, 932, 624, 5);
  ctx.fillStyle = mint;
  ctx.fillRect(48, 932, (624 * (index + 1)) / cards.length, 5);
  ctx.restore();
}
function wrap(
  ctx: CanvasRenderingContext2D,
  raw: string,
  max: number,
  count: number,
) {
  ctx.font = '500 25px "DM Sans Variable", system-ui, sans-serif';
  const lines: string[] = [];
  let rest = raw.replace(/\s+/g, " ").trim();
  while (rest && lines.length < count) {
    let part = "";
    for (const c of rest) {
      if (ctx.measureText(part + c).width > max - 26) break;
      part += c;
    }
    if (part.length < rest.length && part.lastIndexOf(" ") > part.length * 0.6)
      part = part.slice(0, part.lastIndexOf(" "));
    rest = rest.slice(part.length).trimStart();
    lines.push(part + (rest && lines.length === count - 1 ? "…" : ""));
  }
  return lines;
}
function drawGraph(
  ctx: CanvasRenderingContext2D,
  card: Card,
  story: Story,
  top: number,
  h: number,
) {
  const current = card.point!,
    points = story.points;
  const low = Math.min(...points.map((p) => p.y)),
    high = Math.max(...points.map((p) => p.y));
  const first = points[0],
    last = points.at(-1)!;
  const x = (t: number) =>
    last.x === first.x ? 360 : 64 + (592 * (t - first.x)) / (last.x - first.x);
  const y = (v: number) =>
    top + 12 + (h - 44) * (high === low ? 0.5 : (high - v) / (high - low));
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#304858";
  for (const v of [high, (low + high) / 2, low]) {
    ctx.beginPath();
    ctx.moveTo(54, y(v));
    ctx.lineTo(668, y(v));
    ctx.stroke();
  }
  const shown = points.filter((p) => p.x <= current.x);
  ctx.lineWidth = 6;
  ctx.lineJoin = "round";
  ctx.strokeStyle = mint;
  ctx.beginPath();
  for (const p of shown) ctx.lineTo(x(p.x), y(p.y));
  ctx.lineTo(x(current.x), y(current.y));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x(current.x), y(current.y), 10, 0, Math.PI * 2);
  ctx.fillStyle = current.row ? mint : "#0e1c2b";
  ctx.fill();
  ctx.stroke();
  const label = (p: typeof first) =>
    dayDate(dayInput(p.day)).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "2-digit",
    });
  ctx.font = '500 21px "DM Sans Variable", system-ui, sans-serif';
  ctx.fillStyle = muted;
  ctx.fillText(label(first), 52, top + h);
  if (first.day !== last.day) {
    ctx.textAlign = "right";
    ctx.fillText(label(last), 668, top + h);
    ctx.textAlign = "left";
  }
  if (!card.picture && high !== low) {
    ctx.fillText(chartWeight(high) + " lb", 50, top - 10);
    ctx.textAlign = "right";
    ctx.fillText(chartWeight(low) + " lb", 664, top + h - 48);
    ctx.textAlign = "left";
  }
}
