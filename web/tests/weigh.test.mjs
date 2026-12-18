import { test } from "vitest";
import assert from "node:assert/strict";
import { nameOf, pairedWeights, fields } from "../src/data.ts";
import { people, startingSelection, measurement } from "../src/weigh.ts";
const humanIds = ["vincent", "jackie", "fiona"];
const pets = { scooby: "Scooby", "pet-1": "Mochi Moon", "pet-2": "小雪球" };
const roster = { pets, profiles: [...Object.keys(pets), ...humanIds] };
test("pet names stay intact, and a pet is never listed as a weighing person", () => {
  assert.deepEqual(people(roster), humanIds);
  assert.equal(nameOf("pet-1", pets), "Mochi Moon");
  assert.equal(nameOf("pet-2", pets), "小雪球");
  assert.equal(nameOf("jackie", pets), "Jackie");
});
test("pet-only is the default for all pets and weighing together uses the signed-in person", () => {
  for (const pet of Object.keys(pets))
    for (const person of humanIds) {
      const s = startingSelection(roster, pet, person);
      assert.deepEqual(s, { person, profile: pet, pet, method: "pet" });
      assert.deepEqual(measurement(s, "4.125", "bad", "0"), {
        target: pet,
        weight: "4.125",
        pair: undefined,
      });
      const pair = measurement(
        { ...s, method: "together" },
        "99",
        "130,1",
        "123.9",
      );
      assert.deepEqual(pair, {
        target: pet,
        weight: "6.2",
        pair: { pet, person, human: "123.9", combined: "130.1" },
      });
    }
});
test("logging from any person can switch to direct pet or paired without reusing hidden inputs", () => {
  for (const person of humanIds)
    for (const pet of Object.keys(pets)) {
      const s = { ...startingSelection(roster, person, "fiona"), pet };
      assert.equal(s.method, "person");
      assert.equal(s.person, person);
      assert.deepEqual(measurement(s, "123.9", "", ""), {
        target: person,
        weight: "123.9",
        pair: undefined,
      });
      const direct = measurement({ ...s, method: "pet" }, "4", "200", "150");
      assert.equal(direct.target, pet);
      assert.equal(direct.pair, undefined);
      const together = measurement(
        { ...s, method: "together" },
        "123.9",
        "108",
        "102.1",
      );
      assert.equal(together.target, person);
      assert.equal(together.weight, "102.1");
      assert.equal(together.pair.pet, pet);
      assert.throws(() =>
        measurement({ ...s, method: "together" }, "4", "150", "150"),
      );
    }
});
test("changing the selected pet never writes to the previously viewed pet", () => {
  const s = startingSelection(roster, "scooby", "jackie");
  const next = { ...s, method: "together", pet: "pet-2", person: "fiona" };
  const value = measurement(next, "", "100.002", "100.001");
  assert.equal(value.target, "pet-2");
  assert.equal(value.weight, "0.001");
  assert.equal(value.pair.person, "fiona");
  assert.equal(
    measurement({ ...next, method: "person" }, "86.7", "", "").target,
    "fiona",
  );
});
test("10,000 paired readings stay precise to a thousandth of a pound", () => {
  for (let i = 1; i <= 10000; i++) {
    const human = ((i * 997) % 700000) + 1;
    const pet = ((i * 137) % 100000) + 1;
    const pair = pairedWeights(
      String((human + pet) / 1000),
      String(human / 1000),
    );
    assert.equal(pair.pet, String(pet / 1000));
  }
  assert.equal(fields("0.001", "2026-01-01T01:21", "").weight, "0.001");
});
