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
let refreshing: Promise<void> | undefined;
export function clearAccess() {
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
  const result = await request("/auth/session", data);
  if (!result.token) throw new ApiError("Sign in again.", 401);
  access = result.token;
  expiry = Date.now() + result.expiresIn * 1000 - 30000;
}
export async function refresh() {
  if (!refreshing)
    refreshing = session({ action: "refresh" }).finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}
export const sendCode = async (email: string): Promise<string> =>
  (await request("/auth/session", { action: "start", email })).session;
export const signIn = (email: string, code: string, challenge: string) =>
  session({ action: "verify", email, code, session: challenge });
export async function logout() {
  await request("/auth/session", { action: "logout" });
  clearAccess();
}
async function authenticated(path: string, body?: object) {
  if (Date.now() >= expiry) await refresh();
  try {
    return await request(path, body, access);
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e;
    await refresh();
    return request(path, body, access);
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
  action: "enablePush" | "disablePush" | "pushStatus",
  subscription: PushSubscription,
) {
  const result = await authenticated("/scooby", {
    action,
    endpoint: subscription.endpoint,
    keys: action === "enablePush" ? subscription.toJSON().keys : undefined,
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
  const result = await authenticated("/" + encodeURIComponent(profile), change);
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
): Promise<string> {
  const result = await authenticated(
    "/" +
      encodeURIComponent(profile) +
      "?format=gallery-photo&id=" +
      encodeURIComponent(id) +
      (small ? "&small=1" : ""),
  );
  if (!result.photo) throw new ApiError("Photo unavailable.", 404);
  return result.photo;
}

export async function changePhoto(
  profile: string,
  body: object,
): Promise<import("./gallery").PhotoMeta> {
  const result = await authenticated("/" + encodeURIComponent(profile), body);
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
