import { pairedWeights } from "./data.ts";

export type Roster = { profiles: string[]; pets: Record<string, string> };
export type Method = "pet" | "together" | "person";
export type Selection = {
  method: Method;
  pet: string;
  person: string;
  profile: string;
  recipient?: "pet" | "person";
};
export function people(roster: Roster) {
  return roster.profiles.filter((id) => !Object.hasOwn(roster.pets, id));
}
export function startingSelection(
  roster: Roster,
  profile: string,
  viewer: string,
): Selection {
  const pet = Object.hasOwn(roster.pets, profile);
  return {
    method: pet ? "pet" : "person",
    pet: pet
      ? profile
      : roster.pets.scooby
        ? "scooby"
        : (Object.keys(roster.pets)[0] ?? ""),
    person: pet ? viewer : profile,
    profile,
  };
}
export function destination({
  method,
  pet,
  person,
  profile,
  recipient,
}: Selection) {
  if (method === "person") return person;
  if (
    method === "together" &&
    (recipient ? recipient === "person" : profile === person)
  )
    return person;
  return pet;
}

export function measurement(
  selection: Selection,
  direct: string,
  combined: string,
  human: string,
) {
  const target = destination(selection);
  if (selection.method !== "together")
    return { target, weight: direct, pair: undefined };
  const result = pairedWeights(combined, human);
  return {
    target,
    weight: target === selection.pet ? result.pet : result.human,
    pair: {
      pet: selection.pet,
      person: selection.person,
      combined: result.combined,
      human: result.human,
    },
  };
}
