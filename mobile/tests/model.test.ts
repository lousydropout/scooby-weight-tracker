import { describe, expect, it } from "bun:test";
import { startingSelection, type Selection } from "../../web/src/weigh.ts";
import type { Reading, HistoryPage } from "../../web/src/data.ts";
import { dayOf } from "../../web/src/gallery.ts";
import {
  blank,
  cachePage,
  discard,
  drain,
  enqueue,
  isExpired,
  makeWrite,
  offline,
  plot,
  type Cache,
} from "../src/model";
import { ServiceError } from "../src/client";

const date = new Date(2025, 0, 17, 17, 59, 42, 123);
function row(id = "a", weight = "12.1", at = date.toISOString()): Reading {
  return { id, weight, at, deleted: false, version: 2, note: "" };
}
const page: HistoryPage = {
  viewer: "jackie",
  profile: "scooby",
  profiles: ["scooby", "pet-2", "jackie", "vincent", "fiona"],
  pets: { scooby: "Scooby", "pet-2": "Pepper" },
  records: [row()],
  images: [],
};
const saved = cachePage(blank("jackie"), page);
const pet = startingSelection(page, page.profile, page.viewer);
const person = startingSelection(page, page.viewer, page.viewer);
const pair: Selection = { ...pet, method: "together" };
const photo = { jpeg: "large", thumb: "small", captured: "" };
const make = (sel = pet, weight = "12.3", id = "request-1") =>
  makeWrite(sel, weight, "150.7", "125.3", date, " walk ", id, photo);
describe("recorder", () => {
  it("defaults to the signed-in family member", () => {
    expect(make(person).target).toBe("jackie");
    expect(make(person).change.pair).toBeUndefined();
    expect(make(person).change.at).toBe(date.toISOString());
  });
  it("supports a second pet and another person", () => {
    expect(make({ ...pet, pet: "pet-2" }).target).toBe("pet-2");
    expect(make({ ...person, person: "fiona" }).target).toBe("fiona");
  });
  it("saves the local gallery day and trims the note", () => {
    expect(make(pet, "12,15").change).toMatchObject({
      action: "add",
      weight: "12.15",
      note: "walk",
      galleryPhoto: { ...photo, day: dayOf(date), caption: "" },
    });
  });
  it("preserves the selected pair and computes in thousandths", () => {
    expect(make(pair).change).toMatchObject({
      weight: "25.4",
      pair: {
        combined: "150.7",
        human: "125.3",
        pet: "scooby",
        person: "jackie",
      },
    });
    expect(
      makeWrite(pair, "", "123.111", "123.110", date, "", "x").change.weight,
    ).toBe("0.001");
  });
  it("targets the current person for a pair from their history", () => {
    const w = make({ ...person, method: "together" });
    expect(w.target).toBe("jackie");
    expect(w.change.weight).toBe("125.3");
  });
  it("rejects impossible paired weights", () =>
    expect(() => makeWrite(pair, "", "10", "10.2", date, "", "x")).toThrow(
      "higher",
    ));
  for (const value of ["-1", "1000", "0", "1.0001", "3kg", "NaN", ""])
    it("rejects invalid direct weight " + JSON.stringify(value), () =>
      expect(() => make(pet, value)).toThrow(),
    );
  it("rejects future dates, malformed dates and overlong notes", () => {
    for (const at of [new Date(Date.now() + 60000), new Date("invalid")])
      expect(() => makeWrite(pet, "4", "", "", at, "", "x")).toThrow("past");
    expect(() =>
      makeWrite(pet, "4", "", "", date, "a".repeat(501), "x"),
    ).toThrow("500");
  });
  it("preserves legacy precision on a note-only edit", () => {
    const original = row("id", "12.10032", "2023-01-01T22:30:15.423592Z");
    const c = makeWrite(
      pet,
      "12.1",
      "",
      "",
      new Date(original.at),
      "new",
      "r",
      undefined,
      original,
    ).change;
    expect(c).toMatchObject({
      action: "edit",
      at: original.at,
      version: 2,
      id: "id",
      note: "new",
    });
    expect(JSON.parse(JSON.stringify(c))).not.toHaveProperty("weight");
  });
});
describe("offline replay", () => {
  it("rejects a mismatched member and unknown targets", () => {
    expect(() => cachePage(saved, { ...page, viewer: "fiona" })).toThrow();
    expect(() => enqueue(saved, { ...make(), target: "unknown" })).toThrow();
  });
  it("deduplicates by request ID, never weight", () => {
    const one = enqueue(saved, make());
    expect(enqueue(one, make())).toBe(one);
    const two = enqueue(one, make(pet, "12.3", "request-2"));
    expect(discard(two, "request-1").pending).toEqual([two.pending[1]]);
  });
  it("blocks simultaneous changes to the same server row", () => {
    const edit = makeWrite(
      pet,
      "13",
      "",
      "",
      date,
      "",
      "first",
      undefined,
      row(),
    );
    const one = enqueue(saved, edit);
    expect(() =>
      enqueue(one, {
        ...edit,
        change: { ...edit.change, requestId: "second" },
      }),
    ).toThrow("pending");
  });
  it("survives a restart, preserving photo and pair in one request", async () => {
    const c = JSON.parse(JSON.stringify(enqueue(saved, make(pair))));
    const requests: string[] = [];
    const send = async (w: ReturnType<typeof make>) => {
      requests.push(JSON.stringify(w.change));
      if (requests.length === 1) throw new Error("lost response");
      return row("b", "25.4");
    };
    await expect(drain(c, send, async () => {})).rejects.toThrow(
      "lost response",
    );
    const next = await drain(c, send, async () => {});
    expect(requests[0]).toBe(requests[1]);
    expect(JSON.parse(requests[1])).toMatchObject({
      galleryPhoto: photo,
      pair: { pet: "scooby" },
      requestId: "request-1",
    });
    expect(next.pending).toEqual([]);
    expect(next.pages.scooby.records.length).toBe(2);
  });
  it("persists confirmations individually and retains failing writes", async () => {
    const two = enqueue(enqueue(saved, make()), make(pet, "11", "second"));
    let disk: Cache = two;
    await expect(
      drain(
        two,
        async (w) => {
          if (w.change.requestId === "second")
            throw new ServiceError("conflict", 409);
          return row("a", "15");
        },
        async (n) => {
          disk = n;
        },
      ),
    ).rejects.toThrow("conflict");
    expect(disk.pending).toEqual([two.pending[1]]);
    expect(disk.pages.scooby.records).toEqual([row("a", "15")]);
    expect(two.pending.length).toBe(2);
  });
  it("does not lose an entry when the device cannot persist confirmation", async () => {
    const c = enqueue(saved, make());
    await expect(
      drain(
        c,
        async () => row(),
        async () => {
          throw Error("disk");
        },
      ),
    ).rejects.toThrow("disk");
    expect(c.pending).toHaveLength(1);
  });
  it("separates auth failures, outages and conflicts", () => {
    for (const status of [401, 403])
      expect(isExpired(new ServiceError("", status))).toBe(true);
    for (const status of [0, 429, 502])
      expect(offline(new ServiceError("", status))).toBe(true);
    expect(offline(new ServiceError("", 409))).toBe(false);
    expect(isExpired(new Error("offline"))).toBe(false);
  });
});
describe("chart geometry", () => {
  it("filters trashed rows and keeps empty charts empty", () =>
    expect(plot([{ ...row(), deleted: true }], 200, 80)).toEqual([]));
  it("centers one point and equal readings", () => {
    expect(plot([row()], 200, 80)[0]).toMatchObject({ x: 100, y: 40 });
    expect(plot([row(), row("b")], 200, 80).map((p) => p.y)).toEqual([40, 40]);
  });
  it("positions by elapsed time, sorts oldest first and keeps values inside the plot", () => {
    const pts = plot(
      [
        row("c", "13", "2024-01-05"),
        row("a", "11", "2024-01-01"),
        row("b", "12", "2024-01-02"),
      ],
      216,
      80,
    );
    expect(pts.map((p) => [p.x, p.y])).toEqual([
      [8, 70],
      [58, 40],
      [208, 10],
    ]);
  });
});
