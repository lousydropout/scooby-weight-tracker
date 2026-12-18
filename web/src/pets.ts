import { parseDay } from "./dates";
import { dayDate } from "./gallery";
export type PetDetails = {
  name: string;
  version: number;
  archived: boolean;
  breed: string;
  birthday: string;
  adopted: string;
  avatar?: string;
};
export type PetChange = {
  action: "editPet" | "archivePet" | "restorePet";
  id: string;
  version: number;
  requestId: string;
  name?: string;
  breed?: string;
  birthday?: string;
  adopted?: string;
  avatar?: string;
};
export function ageAt(birth: string | undefined, day: string) {
  if (!birth || day < birth) return "";
  const a = dayDate(birth),
    b = dayDate(day);
  let months =
    12 * (b.getFullYear() - a.getFullYear()) + b.getMonth() - a.getMonth();
  const end = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
  if (b.getDate() < Math.min(a.getDate(), end)) months--;
  if (months < 1) {
    const days = parseDay(day) - parseDay(birth);
    return days + " " + (days === 1 ? "day" : "days");
  }
  const years = Math.floor(months / 12);
  return [years ? years + " yr" : "", months % 12 ? (months % 12) + " mo" : ""]
    .filter(Boolean)
    .join(" ");
}
