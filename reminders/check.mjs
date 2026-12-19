// Send one generic notification per opted-in device per Pacific day.
export function pacificDay(now) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((k) => parts.find((p) => p.type === k).value)
    .join("-");
}

export async function check(io, now, dry = false) {
  const today = pacificDay(now);
  const devices = await io.list("push#devices");
  const pets = new Set(["scooby"]);
  for (const pet of await io.list("registry#pets")) {
    const id = pet.datetime.S;
    if (!/^pet-[a-f0-9-]{36}$/.test(id) && id !== "scooby") continue;
    if (pet.archived?.BOOL) pets.delete(id);
    else pets.add(id);
  }
  let due;
  for (const pet of pets) {
    const key = pet === "scooby" ? pet : "pet#" + pet.slice(4);
    const entries = await io.list("care#" + key);
    if (entries.some((e) => !e.deleted?.BOOL && e.due?.S && e.due.S <= today)) {
      due = pet;
      break;
    }
  }
  let sent = 0,
    failures = 0;
  if (dry || !due || !devices.length) return { sent };
  for (const d of devices) {
    if (d.walker || d.datetime?.S.startsWith("walk-")) continue;
    if (
      !/^https:\/\/(?:web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)\/[A-Za-z0-9._~%:?=&/+-]{1,1900}$/.test(
        d.endpoint.S,
      )
    )
      continue;
    if (d.lastDay?.S === today || !(await io.claim(d, today))) continue;
    try {
      await io.send(
        {
          endpoint: d.endpoint.S,
          keys: { p256dh: d.keys.M.p256dh.S, auth: d.keys.M.auth.S },
        },
        due,
      );
      sent++;
    } catch (e) {
      if ([404, 410].includes(e.statusCode)) await io.remove(d, today);
      else {
        await io.release(d, today);
        failures++;
      }
    }
  }
  if (failures) throw Error("Notification delivery incomplete");
  return { sent };
}

// Independent from daily reminders. An opaque alert carries no identity,
// timestamps, measurements or location. Reject delayed asynchronous deliveries.
export async function notifyWalk(io, event, now) {
  const { profile, phase, token, issued, walker } = event;
  const age = now.getTime() / 1000 - issued;
  if (
    !/^(scooby|pet-[a-f0-9-]{36})$/.test(profile) ||
    !["start", "stop"].includes(phase) ||
    !["vincent", "jackie", "fiona"].includes(walker) ||
    !/^[a-f0-9-]{36}$/.test(token) ||
    !Number.isInteger(issued) ||
    age < -5 ||
    age > 90
  )
    return { sent: 0 };
  let sent = 0;
  for (const d of await io.list("push#devices")) {
    if (
      !d.walker?.S ||
      d.walker.S === walker ||
      !d.datetime.S.startsWith("walk-") ||
      !/^https:\/\/(?:web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)\/[A-Za-z0-9._~%:?=&/+-]{1,1900}$/.test(
        d.endpoint.S,
      )
    )
      continue;
    const marker = walker + "-" + phase + "-" + token;
    if (!(await io.claimWalk(d, marker, issued))) continue;
    try {
      await io.send(
        {
          endpoint: d.endpoint.S,
          keys: { p256dh: d.keys.M.p256dh.S, auth: d.keys.M.auth.S },
        },
        phase + "|" + profile,
        60,
      );
      sent++;
    } catch (e) {
      if ([404, 410].includes(e.statusCode)) await io.removeWalk(d, marker);
      else {
        await io.releaseWalk(d, marker);
        throw Error("Walk alert delivery incomplete");
      }
    }
  }
  return { sent };
}
