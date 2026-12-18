import { readFileSync, readdirSync } from "node:fs";
import { strict as assert } from "node:assert";
const dir = "dist/_expo/static/js/ios";
const bundles = readdirSync(dir).filter((name) => name.endsWith(".hbc"));
assert.equal(bundles.length, 1, "Expected one iOS Hermes bundle");
const bytes = readFileSync(dir + "/" + bundles[0]);
const id = readFileSync(".env.production.local", "utf8").trim().split("=")[1];
assert(
  id && bytes.includes(id),
  "Missing or incorrect public Cognito client ID",
);
for (const host of [
  "weights-api.doingcloudstuff.com",
  "cognito-idp.us-west-2.amazonaws.com",
]) {
  assert(bytes.includes(host), "Missing production endpoint");
}
for (const marker of ["127.0.0.1:4282", "test-client", "Local test account"]) {
  assert(
    !bytes.includes(marker),
    "A local QA setting reached the iOS release bundle",
  );
}
console.log(
  "Verified the production endpoints, app client ID and exclusion of local QA settings.",
);
