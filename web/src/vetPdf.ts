import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { categories, exerciseSummary, type Entry } from "./care";
import { dateOf, formatDay, type Reading } from "./data";
import { dayDate } from "./gallery";

type Input = {
  title: string;
  details: string;
  from: string;
  to: string;
  rows: Reading[];
  care: Entry[];
  visits: { title: string; day: string; note: string }[];
  notes: boolean;
  photos: { day: string; jpeg: string }[];
};
export async function vetPdf({
  title,
  details,
  from,
  to,
  rows,
  care,
  visits,
  notes,
  photos,
}: Input) {
  const pdf = await PDFDocument.create();
  const body = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.08, 0.17, 0.24),
    green = rgb(0.01, 0.41, 0.36);
  let page: PDFPage,
    y = 0;
  const date = (d: string) => formatDay(dayDate(d));
  function add() {
    page = pdf.addPage([612, 792]);
    page.drawText("SCOOBY   /   PET HEALTH REPORT", {
      x: 44,
      y: 740,
      font: bold,
      size: 11,
      color: green,
    });
    page.drawText(from + "   to   " + to, {
      x: 408,
      y: 740,
      font: body,
      size: 11,
      color: ink,
    });
    page.drawLine({
      start: { x: 44, y: 726 },
      end: { x: 568, y: 726 },
      thickness: 1,
      color: green,
    });
    page.drawText("Family records     /     Private", {
      x: 44,
      y: 32,
      font: body,
      size: 9,
      color: ink,
    });
    page.drawText(String(pdf.getPageCount()), {
      x: 552,
      y: 32,
      font: bold,
      size: 10,
      color: green,
    });
    y = 699;
  }
  function room(n: number) {
    if (y - n < 42) add();
  }
  async function line(value: string, size = 11, heading = false) {
    const font = heading ? bold : body,
      color = heading ? green : ink;
    for (const s of value
      .replaceAll(" · ", " / ")
      .replace(/[\x00-\x09\x0b-\x1f]/g, " ")
      .split("\n")) {
      // The built-in PDF fonts lack CJK and emoji. Render those lines on device.
      if (/[^\x20-\x7e\u00a0-\u00ff·–—’]/.test(s)) {
        const canvas = document.createElement("canvas");
        canvas.width = 1572;
        canvas.height = (size + 7) * 3;
        const ctx = canvas.getContext("2d")!;
        ctx.font = (heading ? "bold " : "") + size * 3 + "px sans-serif";
        ctx.fillStyle = heading ? "#00695c" : "#142b3d";
        let text = "";
        const flush = async () => {
          room(size + 7);
          ctx.fillText(text, 0, size * 3);
          const img = await pdf.embedPng(canvas.toDataURL());
          page.drawImage(img, {
            x: 44,
            y: y - 7,
            width: 524,
            height: size + 7,
          });
          y -= size + 7;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          text = "";
        };
        for (const c of s) {
          if (ctx.measureText(text + c).width > 1570) await flush();
          text += c;
        }
        await flush();
        continue;
      }
      let text = "";
      function flush() {
        room(size + 6);
        page.drawText(text.trimEnd(), { x: 44, y, font, size, color });
        y -= size + 6;
        text = "";
      }
      for (const word of s.split(" ")) {
        if (font.widthOfTextAtSize(text + word, size) > 524 && text) flush();
        for (const c of word) {
          if (font.widthOfTextAtSize(text + c, size) > 524) flush();
          text += c;
        }
        text += " ";
      }
      flush();
    }
  }
  async function section(s: string) {
    room(62);
    y -= 10;
    await line(s, 15, true);
  }
  add();
  await line(title, 23, true);
  if (details) await line(details);
  const first = rows[0],
    last = rows.at(-1);
  await section("Weight history");
  if (last) {
    await line(
      "Latest in range   " +
        last.weight +
        " lb   ·   " +
        formatDay(dateOf(last)) +
        (rows.length > 1
          ? "     /     Change   " +
            (Number(last.weight) - Number(first.weight)).toFixed(1) +
            " lb"
          : ""),
    );
    if (rows.length > 1) {
      const values = rows.map((r) => Number(r.weight)),
        lo = Math.min(...values),
        hi = Math.max(...values);
      room(106);
      const start = +dateOf(first),
        span = +dateOf(last) - start;
      const points = rows.map((r, i) => ({
        x:
          90 +
          470 * (span ? (+dateOf(r) - start) / span : i / (rows.length - 1)),
        y: y - 78 + 64 * (hi === lo ? 0.5 : (values[i] - lo) / (hi - lo)),
      }));
      for (const [weight, offset] of [
        [hi, 14],
        [lo, 78],
      ]) {
        page!.drawText(weight.toFixed(1), {
          x: 44,
          y: y - offset,
          font: body,
          size: 10,
          color: ink,
        });
        page!.drawLine({
          start: { x: 85, y: y - offset },
          end: { x: 563, y: y - offset },
          thickness: 0.5,
          color: rgb(0.8, 0.85, 0.86),
        });
      }
      points.forEach((p, i) => {
        if (i)
          page.drawLine({
            start: points[i - 1],
            end: p,
            color: green,
            thickness: 1.8,
          });
        page.drawCircle({ ...p, size: 2, color: green });
      });
      y -= 99;
    }
    for (const r of rows) {
      await line(
        formatDay(dateOf(r)) +
          "     " +
          r.weight +
          " lb" +
          (notes && r.note ? "     " + r.note : ""),
      );
    }
  } else await line("No readings in this range.");
  const meds = care.filter((e) => e.kind === "medication" && e.active);
  await section("Current medications (all dates)");
  if (!meds.length) await line("None recorded as current.");
  for (const e of meds)
    await line(
      e.title +
        (e.dosage ? "   ·   " + e.dosage : "") +
        "   ·   " +
        date(e.day),
    );
  await section("Journal and vet visits");
  const entries = [
    ...care
      .filter((e) => e.day >= from && e.day <= to)
      .map((e) => ({
        ...e,
        label: categories[e.kind],
        extra:
          e.kind === "exercise"
            ? exerciseSummary(e)
            : e.kind === "medication"
              ? [e.dosage, e.active ? "Current" : "Stopped"]
                  .filter(Boolean)
                  .join(" · ")
              : "",
      })),
    ...visits.map((e) => ({ ...e, label: "Vet visit", extra: "" })),
  ].sort((a, b) => b.day.localeCompare(a.day));
  if (!entries.length) await line("No entries in this range.");
  for (const e of entries) {
    room(45);
    await line(
      date(e.day) + "   /   " + e.label + "   /   " + e.title,
      11,
      true,
    );
    if (e.extra) await line(e.extra);
    if (notes && e.note) await line(e.note);
    y -= 4;
  }
  for (const photo of photos) {
    room(311);
    await line("Photo   /   " + date(photo.day), 12, true);
    const img = await pdf.embedJpg(photo.jpeg);
    const scale = Math.min(524 / img.width, 268 / img.height);
    page!.drawImage(img, {
      x: 44,
      y: y - img.height * scale,
      width: img.width * scale,
      height: img.height * scale,
    });
    y -= img.height * scale + 22;
  }
  return new Blob([new Uint8Array(await pdf.save())], {
    type: "application/pdf",
  });
}
