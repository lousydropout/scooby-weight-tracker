import { beforeEach, expect, it, vi } from "vitest";
import * as api from "../src/api";
import { image, page, reading } from "./fixtures";

function reply(value: unknown, status = 200) {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(value, { status }));
}
const tokens = (token = "valid") => reply({ token, expiresIn: 900 });
function request(i: number) {
  const [url, init] = vi.mocked(fetch).mock.calls[i];
  return {
    url: String(url),
    ...init,
    body: init?.body ? JSON.parse(init.body as string) : undefined,
  };
}
beforeEach(() => api.clearAccess());

it("uses cookies only with the session endpoint and sends bearer tokens without caching private data", async () => {
  reply({ session: "challenge" });
  expect(await api.sendCode("member@example.org")).toBe("challenge");
  tokens();
  await api.signIn("member@example.org", "123456", "challenge");
  reply(page());
  await api.history("scooby");
  expect(request(0)).toMatchObject({
    credentials: "include",
    method: "POST",
    headers: { "X-Scooby": "1" },
    body: { action: "start", email: "member@example.org" },
  });
  expect(request(1).body).toMatchObject({
    action: "verify",
    code: "123456",
    session: "challenge",
  });
  expect(request(2)).toMatchObject({
    credentials: "omit",
    cache: "no-store",
    headers: { Authorization: "Bearer valid" },
    method: "GET",
  });
  expect(request(2).url).toMatch(/\/scooby\?format=history&pets=1&details=1$/);
});
it("coalesces concurrent token refreshes and refreshes 30 seconds before expiry", async () => {
  vi.useFakeTimers();
  tokens();
  reply(page());
  reply(page());
  await Promise.all([api.history(), api.history()]);
  expect(fetch).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(869999);
  reply(page());
  await api.history();
  expect(request(3).method).toBe("GET");
  vi.advanceTimersByTime(1);
  tokens("rotated");
  reply(page());
  await api.history();
  expect(request(4).body.action).toBe("refresh");
  expect(request(5).headers).toMatchObject({ Authorization: "Bearer rotated" });
});
it("retries a rejected save exactly once with the same request id", async () => {
  const body = { action: "add", requestId: "stable", weight: "12.5" } as const;
  tokens();
  reply({}, 401);
  tokens("new");
  reply({ record: reading() });
  expect(await api.save("pet-1", body)).toEqual(reading());
  expect(request(1).body).toEqual(body);
  expect(request(3).body).toEqual(body);
  expect(request(3).headers).toMatchObject({ Authorization: "Bearer new" });
  expect(fetch).toHaveBeenCalledTimes(4);
});
it("does not loop after a second 401 or refresh for a 403", async () => {
  tokens();
  reply({}, 401);
  tokens();
  reply({}, 401);
  await expect(api.history()).rejects.toMatchObject({ status: 401 });
  reply({ message: "Private" }, 403);
  await expect(api.history()).rejects.toThrow("Private");
  expect(fetch).toHaveBeenCalledTimes(5);
});
it("recovers from a failed refresh, then clears credentials on logout", async () => {
  reply({});
  await expect(api.refresh()).rejects.toMatchObject({ status: 401 });
  tokens();
  await api.refresh();
  reply({});
  await api.logout();
  tokens();
  reply(page());
  await api.history();
  expect(request(2).body.action).toBe("logout");
  expect(request(3).body.action).toBe("refresh");
});
it("aborts stalled requests and maps network failures to a retryable error", async () => {
  vi.useFakeTimers();
  vi.mocked(fetch).mockImplementationOnce(
    (_, opts) =>
      new Promise((_, reject) =>
        opts?.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        ),
      ),
  );
  const failure = expect(api.refresh()).rejects.toMatchObject({ status: 0 });
  await vi.advanceTimersByTimeAsync(15000);
  await failure;
  expect(request(0).signal?.aborted).toBe(true);
});
it("rejects non-JSON success responses", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response("unexpected"));
  await expect(api.refresh()).rejects.toMatchObject({ status: 502 });
});
it.each([
  { records: null },
  { profiles: null },
  { pets: {} },
  { viewer: "scooby" },
  { profile: "jackie" },
  { viewer: "unknown" },
  { pets: { scooby: "Scooby", missing: "unknown" } },
])("rejects invalid history %j", async (bad) => {
  tokens();
  reply({ ...page(), ...bad });
  await expect(api.history("scooby")).rejects.toMatchObject({ status: 502 });
});
it("encodes identifiers and distinguishes thumbnails from full and legacy images", async () => {
  tokens();
  for (const data of ["thumb", "full", "old"]) reply({ photo: data });
  expect(await api.galleryPhoto("pet-1", "x&y", true)).toBe("thumb");
  expect(await api.galleryPhoto("pet-1", "x&y")).toBe("full");
  expect(await api.photo("pet-1", "a/b")).toBe("old");
  expect(request(1).url).toMatch(/gallery-photo&id=x%26y&small=1$/);
  expect(request(2).url).toMatch(/gallery-photo&id=x%26y$/);
  expect(request(3).url).toMatch(/format=photo&id=a%2Fb$/);
});
it("confirms pet creation and gallery writes", async () => {
  tokens();
  reply({ pet: { id: "pet-1" } });
  reply({ images: [image()] });
  reply({ image: image() });
  expect(await api.addPet("Mochi", "1")).toBe("pet-1");
  expect(request(1).body).toEqual({
    action: "addPet",
    name: "Mochi",
    requestId: "1",
  });
  expect(await api.gallery("pet-1")).toEqual([image()]);
  expect(await api.changePhoto("pet-1", { action: "editPhoto" })).toEqual(
    image(),
  );
});
it.each([
  ["wrong pet", () => api.addPet("Mochi", "1"), 502],
  ["missing gallery", () => api.gallery("pet-1"), 502],
  ["missing gallery image", () => api.galleryPhoto("pet-1", "id"), 404],
  ["missing attachment", () => api.photo("scooby", "id"), 404],
  ["missing image confirmation", () => api.changePhoto("pet-1", {}), 502],
  [
    "missing weight confirmation",
    () => api.save("pet-1", { action: "add", requestId: "1" }),
    502,
  ],
] as const)("rejects %s", async (_, operation, status) => {
  tokens();
  reply({ pet: { id: "other" } });
  await expect(operation()).rejects.toMatchObject({ status });
});

it("sends pet profile changes to the shared authenticated registry and rejects incomplete acknowledgements", async () => {
  tokens();
  const change = {
    action: "archivePet" as const,
    id: "scooby",
    version: 3,
    requestId: "abc",
  };
  reply({ pet: { name: "Scooby", archived: true, version: 4 } });
  expect(await api.changePet(change)).toMatchObject({
    version: 4,
    archived: true,
  });
  expect(request(1)).toMatchObject({
    method: "POST",
    body: change,
    url: expect.stringMatching(/\/pets$/),
    headers: { Authorization: "Bearer valid" },
  });
  reply({ pet: { name: "Scooby" } });
  await expect(api.changePet(change)).rejects.toMatchObject({ status: 502 });
});

it("saves daily goals on the selected profile and rejects an unconfirmed revision", async () => {
  tokens();
  const goals = { version: 3, hundredths: 123, minutes: 30 };
  reply({ activityGoals: { ...goals, version: 4 } });
  expect(await api.setGoals("pet-1", goals, "once")).toEqual({
    ...goals,
    version: 4,
  });
  expect(request(1).url).toMatch(/\/pet-1$/);
  expect(request(1).body).toEqual({
    action: "setActivityGoals",
    ...goals,
    requestId: "once",
  });
  reply({ activityGoals: goals });
  await expect(api.setGoals("pet-1", goals, "again")).rejects.toMatchObject({
    status: 502,
  });
});

it.each([200, 412])(
  "archives bytes before the gallery write and safely retries an existing file (%i)",
  async (status) => {
    const file = new File(["abc"], "Scooby.jpg");
    tokens();
    reply({ url: "https://storage.test/put", checksum: "checksum" });
    vi.mocked(fetch).mockResolvedValueOnce(new Response("", { status }));
    reply({ image: image() });
    await api.changePhoto("scooby", {
      action: "addPhoto",
      file,
      thumb: "preview",
    });
    const original = {
      filename: file.name,
      size: 3,
      sha256:
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    };
    expect(request(1).body).toEqual({ action: "uploadOriginal", ...original });
    expect(vi.mocked(fetch).mock.calls[2][1]).toMatchObject({
      method: "PUT",
      body: file,
      credentials: "omit",
      headers: { "If-None-Match": "*", "x-amz-checksum-sha256": "checksum" },
    });
    expect(request(3).body).toEqual({
      action: "addPhoto",
      thumb: "preview",
      original,
    });
  },
);
it("does not write a weigh-in if archiving fails", async () => {
  const file = new File(["abc"], "Scooby.jpg");
  tokens();
  reply({ url: "https://storage.test/put", checksum: "checksum" });
  vi.mocked(fetch).mockResolvedValueOnce(new Response("", { status: 403 }));
  await expect(
    api.save("scooby", {
      action: "add",
      requestId: "test",
      galleryPhoto: {
        file,
        day: "2025-02-01",
        caption: "",
        jpeg: "large",
        thumb: "tiny",
        captured: "",
      },
    }),
  ).rejects.toThrow(/interrupted/);
  expect(fetch).toHaveBeenCalledTimes(3);
});
it("checks original downloads against the stored digest", async () => {
  tokens();
  const file = new Blob(["abc"]);
  const row = {
    ...image(),
    original: {
      filename: "dog.jpg",
      size: file.size,
      sha256: await api.sha256(file),
    },
  };
  for (const content of ["abc", "abd"]) {
    reply({ url: "https://storage.test/get" });
    vi.mocked(fetch).mockResolvedValueOnce(new Response(content));
    const blob = api.originalFile("scooby", row);
    if (content === "abc") expect(await (await blob).text()).toBe(content);
    else await expect(blob).rejects.toThrow(/verification/);
  }
});
it("discards a late refresh without overwriting a new session", async () => {
  let finish!: (r: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const old = api.refresh();
  api.clearAccess();
  tokens("current");
  await api.refresh();
  finish(Response.json({ token: "old", expiresIn: 900 }));
  await expect(old).rejects.toMatchObject({ status: 409 });
  reply(page());
  await api.history();
  expect(request(2).headers).toMatchObject({ Authorization: "Bearer current" });
});
it("does not replay a late unauthorized write across sign-out", async () => {
  tokens();
  await api.refresh();
  let finish!: (r: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const write = api.save("scooby", {
    action: "add",
    requestId: "old",
    weight: "12",
  });
  reply({});
  await api.logout();
  finish(Response.json({}, { status: 401 }));
  await expect(write).rejects.toMatchObject({ status: 409 });
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("does not commit photo metadata when a session ends during the original upload", async () => {
  tokens();
  reply({ url: "https://storage.test/put", checksum: "checksum" });
  vi.mocked(fetch).mockImplementationOnce(async () => {
    api.clearAccess();
    return new Response("", { status: 200 });
  });
  await expect(
    api.changePhoto("scooby", {
      action: "addPhoto",
      file: new File(["abc"], "photo.jpg"),
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(request(1).body.action).toBe("uploadOriginal");
});

it("suppresses a second 401 returned after another session takes over", async () => {
  tokens();
  reply({}, 401);
  tokens("rotated");
  vi.mocked(fetch).mockImplementationOnce(async () => {
    api.clearAccess();
    return Response.json({}, { status: 401 });
  });
  await expect(api.history()).rejects.toMatchObject({ status: 409 });
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("separates the read-only family feed, status writes and on-demand trail", async () => {
  tokens();
  reply({ active: [] });
  expect(await api.liveWalkers("scooby")).toEqual([]);
  expect(request(1).url).toMatch(/scooby\?format=walk-status$/);
  expect(request(1).method).toBe("GET");
  reply({ shared: true });
  expect(await api.shareWalk("scooby", "session", "paused")).toBe(true);
  expect(request(2).body).toEqual({
    action: "walkState",
    session: "session",
    phase: "paused",
  });
  const route = [
    [
      [10, 20],
      [20, 40],
    ],
  ];
  reply({ route });
  expect(await api.exerciseRoute("scooby", "abc", 3)).toEqual(route);
  expect(request(3).body).toEqual({
    action: "exerciseRoute",
    id: "abc",
    version: 3,
  });
  reply({});
  await expect(api.liveWalkers("scooby")).rejects.toThrow("Status unavailable");
  reply({ route: [] });
  await expect(api.exerciseRoute("scooby", "abc", 3)).rejects.toThrow(
    "Route unavailable",
  );
});
it("only sends subscription keys to register walk alerts", async () => {
  tokens();
  const sub = {
    endpoint: "https://push.example/abc",
    toJSON: () => ({ keys: { auth: "key" } }),
  } as unknown as PushSubscription;
  reply({ enabled: true });
  expect(await api.device("enableWalkPush", sub)).toBe(true);
  expect(request(1).body.keys).toEqual({ auth: "key" });
  reply({ enabled: false });
  expect(await api.device("disableWalkPush", sub)).toBe(false);
  expect(request(2).body).toEqual({
    endpoint: sub.endpoint,
    action: "disableWalkPush",
  });
});
