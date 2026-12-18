export type Reading = {
  loggedBy?: string;
  id: string;
  at: string;
  weight: string;
  version: number;
  note: string;
  deleted: boolean;
  hasPhoto?: boolean;
};
export type Change = {
  action: "add" | "edit" | "delete" | "restore";
  requestId: string;
  id?: string;
  version?: number;
  weight?: string;
  at?: string;
  note?: string;
  galleryPhoto?: import("./gallery").PhotoWrite;
  photo?: string | null;
  pair?: { pet: string; person: string; human: string; combined: string };
};
export const dateOf = (row: Reading) => new Date(row.at);
export const newest = (a: Reading, b: Reading) => b.at.localeCompare(a.at);
export const formatDay = (d: Date) =>
  d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
export const formatTime = (d: Date) =>
  d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const month = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
export const weightText = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 3,
  });
export const localInput = (d: Date) =>
  new Date(d.valueOf() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
export const keyMonth = (d: Date) => localInput(d).slice(0, 7);
export function trendData(rows: Reading[], months: number, now = new Date()) {
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const day = from.getDate();
  from.setDate(1);
  from.setMonth(from.getMonth() - months);
  from.setDate(
    Math.min(
      day,
      new Date(from.getFullYear(), from.getMonth() + 1, 0).getDate(),
    ),
  );
  return rows
    .filter((row) => !row.deleted && (!months || dateOf(row) >= from))
    .slice()
    .sort((a, b) => a.at.localeCompare(b.at));
}
export function fields(
  weight: string,
  date: string,
  note: string,
  original?: Reading,
) {
  const w = weight.trim().replace(",", ".");
  if (!/^(?:\d{1,3}(?:\.\d{1,3})?|\.\d{1,3})$/.test(w) || Number(w) <= 0)
    throw new Error(
      "Enter a positive weight in pounds, with up to three decimal places.",
    );
  const d = new Date(date);
  if (
    !Number.isFinite(d.valueOf()) ||
    d.getUTCFullYear() < 1900 ||
    d.valueOf() > Date.now() ||
    localInput(d) !== date
  )
    throw new Error("Choose a valid date and time in the past.");
  return {
    weight:
      original && Number(w) === Number(weightText(Number(original.weight)))
        ? undefined
        : w,
    at:
      original && localInput(dateOf(original)) === date
        ? original.at
        : d.toISOString(),
    note: note.trim(),
  };
}

export type HistoryPage = import("./weigh").Roster & {
  activityGoals?: import("./activity").Goals;
  care?: import("./care").Entry[];
  milestones?: import("./memoryData").Milestone[];
  petDetails?: Record<string, import("./pets").PetDetails>;
  images: import("./gallery").PhotoMeta[];
  profile: string;
  viewer: string;
  records: Reading[];
};
export const nameOf = (id: string, pets: Record<string, string> = {}) =>
  pets[id] ?? id.charAt(0).toUpperCase() + id.slice(1);

export function pairedWeights(together: string, alone: string) {
  const value = (text: string) => {
    const clean = text.trim().replace(",", ".");
    if (
      !/^(?:\d{1,3}(?:\.\d{1,3})?|\.\d{1,3})$/.test(clean) ||
      Number(clean) <= 0
    )
      throw new Error("Enter both scale readings in pounds.");
    return clean;
  };
  const combined = value(together);
  const human = value(alone);
  const diff =
    Math.round(Number(combined) * 1000) - Math.round(Number(human) * 1000);
  if (diff <= 0)
    throw new Error(
      "The combined weight must be higher than the person’s weight.",
    );
  return { combined, human, pet: String(diff / 1000) };
}
