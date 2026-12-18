import * as Secure from "expo-secure-store";
import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
import * as SQLite from "expo-sqlite";
import * as Auth from "expo-local-authentication";
import * as Images from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { File, Paths } from "expo-file-system";
import type { Prepared } from "../../web/src/gallery.ts";
import { Client, endpoints, type Session } from "./client";
import { blank, type Cache } from "./model";

export const testing = __DEV__ && process.env.EXPO_PUBLIC_SCOOBY_MOCK === "1";
const prefix = testing ? "qa." : "scooby.";
const opts = { keychainAccessible: Secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const set = (name: string, value: string | null) =>
  value === null
    ? Secure.deleteItemAsync(prefix + name)
    : Secure.setItemAsync(prefix + name, value, opts);
const get = (name: string) => Secure.getItemAsync(prefix + name);
export const client = new Client(
  testing
    ? {
        api: "http://127.0.0.1:4282/mock",
        auth: "http://127.0.0.1:4282/cognito",
        clientId: "test-client",
      }
    : endpoints(process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID || ""),
  {
    write: (session) =>
      set("session", session ? JSON.stringify(session) : null),
  },
);
export async function resume(): Promise<Session | null> {
  const raw = await get("session");
  return raw ? JSON.parse(raw) : null;
}

async function database() {
  const db = await SQLite.openDatabaseAsync(prefix + "db");
  await db.execAsync(
    "CREATE TABLE IF NOT EXISTS cache(owner TEXT, part INTEGER, data TEXT NOT NULL, PRIMARY KEY(owner, part))",
  );
  return db;
}
let connection: ReturnType<typeof database> | undefined;
const db = () => (connection ??= database());
export async function load(owner: string): Promise<Cache> {
  const rows = await (
    await db()
  ).getAllAsync<{ data: string }>(
    "SELECT data FROM cache WHERE owner=? ORDER BY part",
    owner,
  );
  if (!rows.length) return blank(owner);
  const secret = await get("key." + owner);
  if (!secret) throw new Error("This device cannot unlock its saved history.");
  const key = await AESEncryptionKey.import(secret, "hex");
  const sealed = AESSealedData.fromCombined(rows.map((r) => r.data).join(""));
  const data: Cache = JSON.parse(
    new TextDecoder().decode(await aesDecryptAsync(sealed, key)),
  );
  if (data.owner !== owner) throw new Error("Wrong member for this history.");
  return data;
}
export async function save(data: Cache) {
  const name = "key." + data.owner;
  const secret = await get(name);
  const key = secret
    ? await AESEncryptionKey.import(secret, "hex")
    : await AESEncryptionKey.generate(AESKeySize.AES256);
  if (!secret) await set(name, await key.encoded("hex"));
  const sealed = await aesEncryptAsync(
    new TextEncoder().encode(JSON.stringify(data)),
    key,
  );
  const value = await sealed.combined("base64");
  // A single large SQLite row can overflow Android's cursor window.
  await (
    await db()
  ).withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync("DELETE FROM cache WHERE owner=?", data.owner);
    for (let i = 0; i < value.length; i += 262144) {
      await tx.runAsync(
        "INSERT INTO cache VALUES(?,?,?)",
        data.owner,
        i,
        value.slice(i, i + 262144),
      );
    }
  });
}
export async function forget(owner: string) {
  await (await db()).runAsync("DELETE FROM cache WHERE owner=?", owner);
  await set("key." + owner, null);
  await set("lock." + owner, null);
}
export const readLockFor = (owner: string) =>
  get("lock." + owner).then((v) => v === "yes");
export const setLockFor = (owner: string, enabled: boolean) =>
  set("lock." + owner, enabled ? "yes" : null);
export async function authenticate() {
  if (!(await Auth.isEnrolledAsync()) || !(await Auth.hasHardwareAsync()))
    throw new Error(
      "Set up Face ID, Touch ID or fingerprint unlock on your phone first.",
    );
  return (
    await Auth.authenticateAsync({
      promptMessage: "Unlock Scooby",
      cancelLabel: "Cancel",
    })
  ).success;
}

export async function reminder() {
  const N = await import("expo-notifications");
  const item = (await N.getAllScheduledNotificationsAsync()).find(
    (i) => i.identifier === prefix + "weigh",
  );
  const trigger = item?.trigger;
  if (!trigger) return null;
  const daily = "dateComponents" in trigger ? trigger.dateComponents : trigger;
  if (
    !daily ||
    typeof daily !== "object" ||
    !("hour" in daily) ||
    !("minute" in daily) ||
    typeof daily.hour !== "number" ||
    typeof daily.minute !== "number"
  )
    return null;
  const t = new Date();
  t.setHours(daily.hour, daily.minute, 0, 0);
  return t;
}
export async function schedule(at: Date | null) {
  const N = await import("expo-notifications");
  const identifier = prefix + "weigh";
  if (!at) return N.cancelScheduledNotificationAsync(identifier);
  if (
    !(
      await N.requestPermissionsAsync({
        ios: { allowSound: true, allowAlert: true, allowBadge: false },
      })
    ).granted
  )
    throw new Error(
      "Allow notifications in your phone settings to get reminders.",
    );
  await N.scheduleNotificationAsync({
    identifier,
    content: {
      title: "Scooby",
      body: "Time for a weigh-in!",
      sound: "default",
    },
    trigger: {
      type: N.SchedulableTriggerInputTypes.DAILY,
      hour: at.getHours(),
      minute: at.getMinutes(),
    },
  });
}

function removeTemp(uri: string) {
  if (!uri.startsWith(Paths.cache.uri.replace(/\/?$/, "/"))) return;
  try {
    new File(uri).delete();
  } catch {
    /* The OS also reclaims cache files. */
  }
}
async function shrink(
  asset: Images.ImagePickerAsset,
  max: number,
  limit: number,
) {
  for (const ratio of [1, 0.75, 0.5, 0.32]) {
    const side = Math.min(
      Math.max(asset.width, asset.height),
      Math.round(max * ratio),
    );
    const result = await manipulateAsync(
      asset.uri,
      [
        {
          resize:
            asset.width > asset.height ? { width: side } : { height: side },
        },
      ],
      {
        format: SaveFormat.JPEG,
        compress: 0.5 + 0.28 * ratio,
        base64: true,
      },
    );
    removeTemp(result.uri);
    if (result.base64 && result.base64.length <= 4 * Math.floor(limit / 3))
      return result.base64;
  }
  throw new Error("Try a smaller picture.");
}
export async function choose(camera: boolean): Promise<Prepared | undefined> {
  if (camera && !(await Images.requestCameraPermissionsAsync()).granted)
    throw new Error("Allow camera access in your phone settings.");
  const result = await (
    camera ? Images.launchCameraAsync : Images.launchImageLibraryAsync
  )({ mediaTypes: ["images"], quality: 1, exif: false });
  if (result.canceled) return;
  const a = result.assets[0];
  try {
    return {
      jpeg: await shrink(a, 1440, 240 * 1024),
      thumb: await shrink(a, 240, 16 * 1024),
      captured: "",
    };
  } finally {
    removeTemp(a.uri);
  }
}
