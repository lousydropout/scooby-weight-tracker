import { saveOriginal } from "./flows/original";
import { prepare } from "./prepare";
import { clearPictures } from "./pictureCache";
import type { Original, PhotoMeta } from "./gallery";
import type { Change, Reading, HistoryPage } from "./data";
const base =
  import.meta.env.VITE_API_URL || "https://weights-api.doingcloudstuff.com";
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
let access = "",
  expiry = 0;
let generation = 0;
function checkSession(start: number) {
  if (start !== generation)
    throw new ApiError("Session changed. Try again.", 409);
}
let refreshing: Promise<void> | undefined;
export function clearAccess() {
  generation++;
  refreshing = undefined;
  clearPictures();
  access = "";
  expiry = 0;
}
async function request(path: string, body?: object, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = "Bearer " + token;
  if (body) headers["Content-Type"] = "application/json";
  if (path === "/auth/session") headers["X-Scooby"] = "1";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const r = await fetch(base + path, {
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      headers,
      credentials: path === "/auth/session" ? "include" : "omit",
      cache: "no-store",
      signal: controller.signal,
    });
    const value = await r.json().catch(() => null);
    if (!r.ok)
      throw new ApiError(
        value?.message || "Request failed. Try again.",
        r.status,
      );
    if (!value)
      throw new ApiError("Couldn’t confirm the result. Try again.", 502);
    return value;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      "Can’t reach Scooby. Check your connection and try again.",
      0,
    );
  } finally {
    clearTimeout(timer);
  }
}
async function session(data: object) {
  const start = generation;
  const result = await request("/auth/session", data);
  checkSession(start);
  if (!result.token) throw new ApiError("Sign in again.", 401);
  access = result.token;
  expiry = Date.now() + result.expiresIn * 1000 - 30000;
}
export async function refresh() {
  if (!refreshing) {
    const pending = session({ action: "refresh" }).finally(() => {
      if (refreshing === pending) refreshing = undefined;
    });
    refreshing = pending;
  }
  return refreshing;
}
export const sendCode = async (email: string): Promise<string> =>
  (await request("/auth/session", { action: "start", email })).session;
export const signIn = (email: string, code: string, challenge: string) =>
  session({ action: "verify", email, code, session: challenge });
export async function logout() {
  if (refreshing) await refreshing.catch(() => {});
  await request("/auth/session", { action: "logout" });
  clearAccess();
}
async function authenticated(path: string, body?: object) {
  const start = generation;
  try {
    if (Date.now() >= expiry) await refresh();
    checkSession(start);
    const token = access;
    try {
      return await request(path, body, token);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
      checkSession(start);
      if (token === access) await refresh();
      checkSession(start);
      return await request(path, body, access);
    }
  } finally {
    // Neither a stale success nor a late 401 can affect the next session.
    checkSession(start);
  }
}
export async function setGoals(
  profile: string,
  goals: import("./activity").Goals,
  requestId: string,
): Promise<import("./activity").Goals> {
  const response = await authenticated("/" + encodeURIComponent(profile), {
    action: "setActivityGoals",
    ...goals,
    requestId,
  });
  if (response.activityGoals?.version !== goals.version + 1)
    throw new ApiError(
      "Couldn’t confirm your goals. Refresh and try again.",
      502,
    );
  return response.activityGoals;
}
export async function changeCare(
  profile: string,
  body: import("./care").CareFields & {
    requestId: string;
    action: "addCare" | "editCare" | "deleteCare" | "restoreCare";
    id?: string;
    version?: number;
  },
): Promise<import("./care").Entry> {
  const result = await authenticated("/" + encodeURIComponent(profile), body);
  if (!result.care?.id)
    throw new ApiError("Refresh to check your health journal.", 502);
  return result.care;
}
export async function device(
  action:
    | "enablePush"
    | "disablePush"
    | "pushStatus"
    | "enableWalkPush"
    | "disableWalkPush"
    | "walkPushStatus",
  subscription: PushSubscription,
) {
  const result = await authenticated("/scooby", {
    action,
    endpoint: subscription.endpoint,
    keys:
      action === "enablePush" || action === "enableWalkPush"
        ? subscription.toJSON().keys
        : undefined,
  });
  return result.enabled === true;
}
export async function changeMilestone(
  profile: string,
  body: import("./memoryData").Mutation,
): Promise<import("./memoryData").Milestone> {
  const result = await authenticated("/" + encodeURIComponent(profile), body);
  if (!result.milestone?.id)
    throw new ApiError("Refresh to check your milestones.", 502);
  return result.milestone;
}
export async function history(profile = "me"): Promise<HistoryPage> {
  const data = await authenticated(
    "/" + encodeURIComponent(profile) + "?format=history&pets=1&details=1",
  );
  if (
    !Array.isArray(data.records) ||
    !Array.isArray(data.profiles) ||
    data.pets?.scooby !== "Scooby" ||
    !Object.keys(data.pets).every(
      (id) => data.profiles.includes(id) && typeof data.pets[id] === "string",
    ) ||
    Object.hasOwn(data.pets, data.viewer) ||
    !data.profiles.includes(data.profile) ||
    !data.profiles.includes(data.viewer) ||
    (profile !== "me" && data.profile !== profile)
  )
    throw new ApiError(
      "Couldn’t read your history. Refresh to try again.",
      502,
    );
  return data;
}
export async function save(profile: string, change: Change): Promise<Reading> {
  const path = "/" + encodeURIComponent(profile);
  const result = change.galleryPhoto?.file
    ? await withOriginal(profile, change.galleryPhoto, (galleryPhoto) =>
        authenticated(path, { ...change, galleryPhoto }),
      )
    : await authenticated(path, change);
  if (!result.record?.id)
    throw new ApiError("Couldn’t confirm the save. Try again.", 502);
  return result.record;
}

export async function photo(profile: string, id: string): Promise<string> {
  const data = await authenticated(
    "/" +
      encodeURIComponent(profile) +
      "?format=photo&id=" +
      encodeURIComponent(id),
  );
  if (!data.photo) throw new ApiError("Photo unavailable.", 404);
  return data.photo;
}

export async function gallery(
  profile: string,
): Promise<import("./gallery").PhotoMeta[]> {
  const result = await authenticated(
    "/" + encodeURIComponent(profile) + "?format=gallery",
  );
  if (!Array.isArray(result.images))
    throw new ApiError("Unable to load the gallery.", 502);
  return result.images;
}

export async function galleryPhoto(
  profile: string,
  id: string,
  small = false,
  mediumVersion?: number,
): Promise<string> {
  const result = await authenticated(
    "/" +
      encodeURIComponent(profile) +
      "?format=gallery-photo&id=" +
      encodeURIComponent(id) +
      (small ? "&small=1" : mediumVersion ? "&medium=1" : ""),
  );
  if (result.needsMedium && mediumVersion)
    void cacheMedium(profile, id, mediumVersion, result.photo).catch(() => {});
  if (!result.photo) throw new ApiError("Photo unavailable.", 404);
  return result.photo;
}

export async function changePhoto(
  profile: string,
  body: object,
): Promise<import("./gallery").PhotoMeta> {
  const result = await withOriginal(profile, body, (payload) =>
    authenticated("/" + encodeURIComponent(profile), payload),
  );
  if (!result.image?.id)
    throw new ApiError("Could not confirm photo upload.", 502);
  return result.image;
}

export async function addPet(name: string, requestId: string): Promise<string> {
  const result = await authenticated("/pets", {
    action: "addPet",
    name,
    requestId,
  });
  if (result.pet?.id !== "pet-" + requestId)
    throw new ApiError("Couldn’t confirm that pet. Retry to check.", 502);
  return result.pet.id;
}

export async function changePet(
  body: import("./pets").PetChange,
): Promise<import("./pets").PetDetails> {
  const result = await authenticated("/pets", body);
  if (!result.pet?.name || typeof result.pet.version !== "number")
    throw new ApiError("Refresh to check the pet profile.", 502);
  return result.pet;
}

async function cacheMedium(
  profile: string,
  id: string,
  version: number,
  photo: string,
) {
  const bytes = Uint8Array.from(atob(photo), (c) => c.charCodeAt(0));
  const { medium } = await prepare(
    new File([bytes], "preview.jpg", { type: "image/jpeg" }),
    "",
  );
  await authenticated("/" + encodeURIComponent(profile), {
    action: "cacheMedium",
    id,
    version,
    medium,
  });
}

export async function sha256(file: Blob) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function withOriginal<T>(
  profile: string,
  body: object,
  commit: (payload: object) => Promise<T>,
  authorize: typeof authenticated = authenticated,
) {
  if (!("file" in body) || !(body.file instanceof File)) return commit(body);
  const { file, ...payload } = body;
  const start = generation;
  let original: Original;
  let plan: { url: string; checksum: string };
  return saveOriginal({
    async authorize() {
      original = {
        filename: file.name,
        size: file.size,
        sha256: await sha256(file),
      };
      checkSession(start);
      plan = await authorize("/" + encodeURIComponent(profile), {
        action: "uploadOriginal",
        ...original,
      });
      if (!plan.url || !plan.checksum)
        throw new ApiError("Couldn’t start original upload.", 502);
    },
    async upload() {
      checkSession(start);
      try {
        const result = await fetch(plan.url, {
          method: "PUT",
          body: file,
          credentials: "omit",
          headers: {
            "Content-Type": "application/octet-stream",
            "If-None-Match": "*",
            "x-amz-checksum-sha256": plan.checksum,
          },
          signal: AbortSignal.timeout(180000),
        });
        // An identical object may already exist after an interrupted operation.
        // The API verifies the stored checksum and size in either case.
        if (!result.ok && result.status !== 412) throw Error();
      } catch {
        throw new ApiError(
          "Original upload interrupted. Check your connection and retry.",
          0,
        );
      }
    },
    commit() {
      checkSession(start);
      return commit({ ...payload, original });
    },
  });
}

export async function originalFile(
  profile: string,
  image: Pick<PhotoMeta, "id" | "version" | "original">,
  signal?: AbortSignal,
) {
  const { url } = await authenticated(
    "/" +
      encodeURIComponent(profile) +
      "?format=original&id=" +
      encodeURIComponent(image.id) +
      "&version=" +
      image.version,
  );
  if (!url) throw Error("Original unavailable.");
  const response = await fetch(url, {
    cache: "no-store",
    credentials: "omit",
    signal,
  });
  if (!response.ok) throw Error("Couldn’t download the original. Try again.");
  const blob = await response.blob();
  if (
    !image.original ||
    blob.size !== image.original.size ||
    (await sha256(blob)) !== image.original.sha256
  )
    throw Error("Original verification failed. Refresh photos and retry.");
  return blob;
}

// Verify the recorder with the very same access token used for every stage
// of the write. A background refresh or a changed login must never reassign it.
export async function syncRecording(
  viewer: string,
  { profile, body }: import("./offlineStore").Pending,
  signal: AbortSignal,
) {
  const start = generation;
  signal.throwIfAborted();
  await refresh();
  checkSession(start);
  const token = access;
  const send = async (path: string, data?: object) => {
    signal.throwIfAborted();
    checkSession(start);
    const value = await request(path, data, token);
    checkSession(start);
    signal.throwIfAborted();
    return value;
  };
  const roster = await send("/me?format=history&pets=1&details=1");
  if (roster.viewer !== viewer)
    throw new ApiError("Sign in as the original recorder to sync.", 403);
  const profiles = [
    profile,
    ...(body.action === "add" && body.pair
      ? [body.pair.person, body.pair.pet]
      : []),
  ];
  if (
    profiles.some(
      (id) =>
        !roster.profiles?.includes(id) || roster.petDetails?.[id]?.archived,
    )
  )
    throw new ApiError("A profile is unavailable or archived.", 409);
  const path = "/" + encodeURIComponent(profile);
  let result;
  if (body.action === "add") {
    result = body.galleryPhoto
      ? await withOriginal(
          profile,
          body.galleryPhoto,
          (photo) => send(path, { ...body, galleryPhoto: photo }),
          send,
        )
      : await send(path, body);
    if (result.record?.id) return;
  } else if (body.action === "addPhoto") {
    result = await withOriginal(
      profile,
      body,
      (payload) => send(path, payload),
      send,
    );
    if (result.image?.id) return;
  } else if (body.action === "addCare" && body.kind === "exercise") {
    result = await send(path, body);
    if (result.care?.id) return;
  } else throw new ApiError("This offline entry cannot be synced.", 400);
  throw new ApiError("The server did not confirm the recording.", 502);
}

export type LiveWalker = {
  person: string;
  started: number;
  paused: boolean;
  remaining: number;
};
export async function liveWalkers(profile: string): Promise<LiveWalker[]> {
  const result = await authenticated(
    "/" + encodeURIComponent(profile) + "?format=walk-status",
  );
  if (!Array.isArray(result.active)) throw new Error("Status unavailable");
  return result.active;
}
export async function shareWalk(
  profile: string,
  session: string,
  phase: "start" | "paused" | "moving" | "stop" | "cancel",
) {
  const result = await authenticated("/" + encodeURIComponent(profile), {
    action: "walkState",
    session,
    phase,
  });
  return result.shared === true;
}
export async function exerciseRoute(
  profile: string,
  id: string,
  version: number,
): Promise<import("./care").Trail> {
  const result = await authenticated("/" + encodeURIComponent(profile), {
    action: "exerciseRoute",
    id,
    version,
  });
  if (!result.route?.length) throw new Error("Route unavailable");
  return result.route;
}
