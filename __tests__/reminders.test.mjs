import { it, expect, vi } from "vitest";
import { check, pacificDay } from "../reminders/check.mjs";
import { generateVAPIDKeys, generateRequestDetails } from "web-push";
import { randomBytes } from "node:crypto";
const now = new Date("2026-07-05T16:00:00Z");
const device = {
  endpoint: { S: "https://web.push.apple.com/test" },
  keys: { M: { p256dh: { S: "public" }, auth: { S: "token" } } },
};
const row = { due: { S: "2026-07-05" } };
const pet = "pet-00000000-0000-0000-0000-000000000001";
function setup(overrides = {}) {
  const db = {
    "push#devices": [device],
    "care#scooby": [row],
    "registry#pets": [],
    ...overrides,
  };
  return {
    list: vi.fn(async (key) => db[key] || []),
    release: vi.fn(),
    remove: vi.fn(),
    send: vi.fn(),
    claim: vi.fn(async () => true),
  };
}
it("uses Pacific calendar dates through daylight saving time", () => {
  expect(pacificDay(new Date("2026-07-05T07:01Z"))).toBe("2026-07-05");
  expect(pacificDay(new Date("2026-01-05T07:01Z"))).toBe("2026-01-04");
});
it("skips archived pets, deleted entries, future reminders and missing dates", async () => {
  const io = setup({
    "registry#pets": [{ datetime: { S: pet }, archived: { BOOL: true } }],
    "care#scooby": [
      { ...row, deleted: { BOOL: true } },
      { due: { S: "2027-01-01" } },
      { due: { S: "" } },
    ],
  });
  expect(await check(io, now)).toEqual({ sent: 0 });
  expect(io.list).toHaveBeenCalledTimes(3);
  expect(io.claim).not.toHaveBeenCalled();
});
it("sends one opaque pet ID for several due reminders", async () => {
  const io = setup({
    "registry#pets": [{ datetime: { S: pet } }],
    "care#scooby": [],
    ["care#pet#" + pet.slice(4)]: [row, { due: { S: "2026-07-04" } }],
  });
  expect(await check(io, now)).toEqual({ sent: 1 });
  expect(io.send).toHaveBeenCalledWith(expect.any(Object), pet);
  expect(io.claim).toHaveBeenCalledWith(device, "2026-07-05");
});
it("skips non-provider hosts, already claimed devices and verification calls", async () => {
  const io = setup({
    "push#devices": [
      { ...device, endpoint: { S: "https://other.invalid/p" } },
      { ...device, lastDay: { S: "2026-07-05" } },
      device,
    ],
  });
  await check(io, now, true);
  expect(io.claim).not.toHaveBeenCalled();
  io.claim.mockResolvedValue(false);
  await check(io, now);
  expect(io.claim).toHaveBeenCalledOnce();
  expect(io.send).not.toHaveBeenCalled();
});
it.each([404, 410, 503])(
  "drops expired subscriptions and releases temporary errors (%i)",
  async (statusCode) => {
    const io = setup();
    io.send.mockRejectedValue({ statusCode });
    if (statusCode === 503) {
      await expect(check(io, now)).rejects.toThrow(/incomplete/);
      expect(io.release).toHaveBeenCalledOnce();
    } else {
      await check(io, now);
      expect(io.remove).toHaveBeenCalledOnce();
    }
  },
);
it("builds an encrypted push locally without calling a provider", () => {
  const keys = generateVAPIDKeys();
  const details = generateRequestDetails(
    {
      endpoint: device.endpoint.S,
      keys: {
        p256dh: keys.publicKey,
        auth: randomBytes(16).toString("base64url"),
      },
    },
    pet,
    {
      TTL: 21600,
      vapidDetails: {
        subject: "https://scooby.doingcloudstuff.com",
        ...generateVAPIDKeys(),
      },
    },
  );
  expect(details.body.includes(pet)).toBe(false);
  expect(details.headers.Authorization).toMatch(/^vapid /);
});

import { notifyWalk } from "../reminders/check.mjs";
const walkEvent = {
  phase: "start",
  walker: "fiona",
  profile: pet,
  token: "00000000-0000-0000-0000-000000000123",
  issued: now.getTime() / 1000,
};
const walkDevice = {
  ...device,
  datetime: { S: "walk-123" },
  walker: { S: "jackie" },
};
function delivery() {
  return {
    ...setup({
      "push#devices": [
        device,
        walkDevice,
        { ...walkDevice, walker: { S: "fiona" } },
      ],
      "care#scooby": [row],
    }),
    claimWalk: vi.fn(async () => true),
    removeWalk: vi.fn(),
    releaseWalk: vi.fn(),
  };
}
it("excludes family subscriptions from scheduled reminders", async () => {
  const io = delivery();
  expect(await check(io, now)).toEqual({ sent: 1 });
  expect(io.claimWalk).not.toHaveBeenCalled();
});
it.each(["start", "stop"])(
  "delivers one short-lived %s alert without revealing the walker or route",
  async (phase) => {
    const io = delivery();
    expect(await notifyWalk(io, { ...walkEvent, phase }, now)).toEqual({
      sent: 1,
    });
    expect(io.send).toHaveBeenCalledWith(
      expect.anything(),
      phase + "|" + pet,
      60,
    );
    expect(io.claimWalk).toHaveBeenCalledOnce();
    io.claimWalk.mockResolvedValue(false);
    expect(await notifyWalk(io, { ...walkEvent, phase }, now)).toEqual({
      sent: 0,
    });
  },
);
it.each([
  { issued: 1 },
  { phase: "moving" },
  { profile: "vincent" },
  { walker: "other" },
  { token: "bad" },
])("drops stale or invalid walk events %j", async (patch) => {
  const io = delivery();
  expect(await notifyWalk(io, { ...walkEvent, ...patch }, now)).toEqual({
    sent: 0,
  });
  expect(io.list).not.toHaveBeenCalled();
});
it("removes expired endpoints and releases transient alert failures", async () => {
  const io = delivery();
  io.send
    .mockRejectedValueOnce({ statusCode: 410 })
    .mockRejectedValueOnce({ statusCode: 503 });
  await notifyWalk(io, walkEvent, now);
  expect(io.removeWalk).toHaveBeenCalledOnce();
  await expect(notifyWalk(io, walkEvent, now)).rejects.toThrow(
    "Walk alert delivery incomplete",
  );
  expect(io.releaseWalk).toHaveBeenCalledOnce();
});
