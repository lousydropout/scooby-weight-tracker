import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
const library = [192, 512].map((n) =>
  resolve("public/icons/icon-" + n + "x" + n + ".png"),
);
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true });
const sheet = (page: Page) => page.getByRole("dialog");
const weight = (page: Page, name: string) =>
  page.getByLabel(name + "’s weight (lb)");
async function switchTo(page: Page, name: string) {
  await page
    .getByLabel("Choose profile")
    .selectOption({ label: name === "Vincent" ? "Vincent (me)" : name });
  await expect(heading(page, name)).toBeVisible();
}
async function login(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email address").fill("member@example.org");
  await button(page, "Email me a code").click();
  await page.getByLabel("Email code").fill("123456");
  await button(page, "Sign in").click();
  await expect(heading(page, "Vincent")).toBeVisible();
}
async function addPet(page: Page, name: string) {
  await page.getByLabel("Choose profile").selectOption("add-pet");
  await page.getByLabel("Pet name").fill(name);
  await button(page, "Add pet").click();
  await expect(heading(page, name)).toBeVisible();
}
async function seed(page: Page, profile: string, amount: string, at: string) {
  const result = await page.request.post("/mock/" + profile, {
    headers: { Authorization: "Bearer test-access" },
    data: { action: "add", requestId: randomUUID(), weight: amount, at },
  });
  expect(result.ok()).toBeTruthy();
}
test.beforeEach(async ({ request, page }) => {
  const reset = await request.post("/__test/reset", {
    headers: { "X-Test-Reset": "1" },
  });
  expect(reset.status()).toBe(200);
  page.setDefaultTimeout(8000);
});

test("rejects a bad code, restores the session on reload, and signs out", async ({
  page,
  request,
}) => {
  expect((await request.get("/mock/me?format=history")).status()).toBe(401);
  await page.goto("/");
  await page.getByLabel("Email address").fill("member@example.org");
  await button(page, "Email me a code").click();
  await page.getByLabel("Email code").fill("000000");
  await button(page, "Sign in").click();
  await expect(page.getByRole("alert")).toContainText("Sign-in failed");
  await page.getByLabel("Email code").fill("123456");
  await button(page, "Sign in").click();
  await expect(heading(page, "Vincent")).toBeVisible();
  await page.reload();
  await expect(heading(page, "Vincent")).toBeVisible();
  await button(page, "Settings").click();
  await button(page, "Sign out").click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("direct and paired entries stay with their selected pet and person", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Mochi Moon");
  await button(page, "Log weight").click();
  await expect(button(page, "Pet only")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await weight(page, "Mochi Moon").fill("6.123");
  await page.getByLabel("Date and time").fill("2024-05-01T12:00");
  await button(page, "Save weight").click();
  await expect(button(page, /6.123 lb/)).toBeVisible();
  await button(page, "Log weight").click();
  await button(page, "Person + pet").click();
  await expect(page.getByLabel("Person", { exact: true })).toHaveValue(
    "vincent",
  );
  await page.getByLabel("Person", { exact: true }).selectOption("jackie");
  await page.getByLabel("Together (lb)").fill("123.4");
  await page.getByLabel("Jackie alone (lb)").fill("130");
  await expect(button(page, "Save both weights")).toBeDisabled();
  await page.getByLabel("Jackie alone (lb)").fill("116.55");
  await expect(sheet(page).getByRole("status")).toContainText("6.85 lb");
  await button(page, "Save both weights").click();
  await expect(button(page, /6.85 lb/)).toBeVisible();
  await switchTo(page, "Jackie");
  await expect(button(page, /116.55 lb/)).toBeVisible();
  await switchTo(page, "Vincent");
  await expect(heading(page, "No weigh-ins yet")).toBeVisible();
  await switchTo(page, "Scooby");
  await expect(heading(page, "No weigh-ins yet")).toBeVisible();
  await page.reload();
  await switchTo(page, "Mochi Moon");
  await expect(button(page, / lb/)).toHaveCount(2);
});

test("protects against duplicate pet names and preserves per-pet drafts", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Mochi");
  await button(page, "Settings").click();
  await button(page, "Add pet").click();
  await page.getByLabel("Pet name").fill("  mOCHi  ");
  await button(page, "Add pet").click();
  await expect(page.getByRole("alert")).toContainText("already in use");
  await page.getByLabel("Pet name").fill("Pancake");
  await button(page, "Add pet").click();
  await expect(heading(page, "Pancake")).toBeVisible();
  await button(page, "Log weight").click();
  await weight(page, "Pancake").fill("4.5");
  const pet = page.getByLabel("Pet", { exact: true });
  await pet.selectOption({ label: "Mochi" });
  await expect(weight(page, "Mochi")).toHaveValue("");
  await weight(page, "Mochi").fill("8");
  await pet.selectOption({ label: "Pancake" });
  await expect(weight(page, "Pancake")).toHaveValue("4.5");
  await button(page, "Save weight").click();
  await expect(button(page, /4.5 lb/)).toBeVisible();
  await switchTo(page, "Mochi");
  await expect(heading(page, "No weigh-ins yet")).toBeVisible();
});

test("edits, deletes, undoes and restores a weight after reloading", async ({
  page,
}) => {
  await login(page);
  await button(page, "Log weight").click();
  await weight(page, "Vincent").fill("150");
  await button(page, "Save weight").click();
  await button(page, "Edit").click();
  await weight(page, "Vincent").fill("150.075");
  await page.getByLabel(/Note/).fill("Before dinner");
  await button(page, "Save changes").click();
  await expect(page.getByText("Before dinner")).toBeVisible();
  const remove = async () => {
    await button(page, "Delete").click();
    await sheet(page)
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect(heading(page, "No weigh-ins yet")).toBeVisible();
  };
  await remove();
  await button(page, "Undo").click();
  await expect(button(page, /150.075 lb/)).toBeVisible();
  await remove();
  await page.reload();
  await button(page, "Settings").click();
  await button(page, /Deleted weigh-ins/).click();
  await button(page, /150.075 lb/).click();
  await button(page, "Restore").click();
  await expect(page.getByText("Before dinner")).toBeVisible();
});

test("shifts the graph window, inspects a reading and plays both orders", async ({
  page,
}) => {
  await login(page);
  for (const [d, w] of [
    ["2024-01-03", "21.2"],
    ["2024-07-02", "23.4"],
    ["2024-12-05", "25.6"],
  ]) {
    await seed(page, "scooby", w, d + "T12:00:00Z");
  }
  await switchTo(page, "Scooby");
  await page.getByLabel("Trend range").selectOption("0");
  await button(page, "Open full screen graph").click();
  await button(page, "Zoom in").click();
  await button(page, "Earlier dates").click();
  await button(page, "All").click();
  await page.getByLabel("Through").fill("2024-08-01");
  await expect(
    sheet(page).getByRole("button", { name: /23.4 lb/ }),
  ).toBeVisible();
  await sheet(page).getByRole("button", { name: "Present" }).click();
  const show = page.getByRole("dialog", { name: "Scooby presentation" });
  await show.getByText("All time", { exact: true }).click();
  await expect(show).toContainText("1 / 3");
  await expect(show.getByLabel("Photo order")).toHaveValue("shuffle");
  await show.getByLabel("Photo order").selectOption("chronological");
  await show.getByLabel("Playback speed").selectOption("4");
  await show.getByRole("button", { name: "Play", exact: true }).click();
  await expect(show.getByRole("button", { name: "Replay" })).toBeVisible();
  await show.getByRole("button", { name: "Previous slide" }).click();
  await expect(show).toContainText("23.4 lb");
  await button(page, "Close presentation").click();
  await button(page, "Close full screen").click();
});

const tiles = (page: Page) => button(page, /^Open .* photo \d/);
async function uploadPair(page: Page) {
  await button(page, "Photos").click();
  await page.getByLabel("Choose photos").setInputFiles(library);
  await expect(button(page, "Choose 2 missing dates")).toBeDisabled();
  await page.getByLabel("Date for undated photos").fill("2024-05-05");
  await button(page, "Apply to undated").click();
  await page.getByLabel("Caption 1", { exact: true }).fill("Morning");
  await page.getByLabel("Caption 2", { exact: true }).fill("Sunset");
  await button(page, "Upload 2 photos").click();
}

test("keeps a daily favorite first in both presentations even without weight data", async ({
  page,
}) => {
  await login(page);
  await addPet(page, "Mochi");
  await uploadPair(page);
  await expect(tiles(page)).toHaveCount(2);
  await button(page, /^Open .*Sunset/).click();
  await button(page, "Favorite").click();
  await expect(tiles(page).first()).toHaveAccessibleName(
    /photo 1, favorite, Sunset/,
  );
  await page.reload();
  await switchTo(page, "Mochi");
  await expect(heading(page, "No weigh-ins yet")).toBeVisible();
  await button(page, "Photos").click();
  await button(page, "Present").click();
  const show = page.getByRole("dialog", { name: "Mochi presentation" });
  await show.getByText("All time", { exact: true }).click();
  await expect(show.getByLabel("Photo order")).toHaveValue("shuffle");
  await expect(show.getByRole("figure")).toContainText("Sunset");
  await show.getByLabel("Photo order").selectOption("chronological");
  await expect(show.getByRole("figure")).toContainText("Sunset");
  await button(page, "Next slide").click();
  await expect(show.getByRole("figure")).toContainText("Morning");
  await button(page, "Close presentation").click();
  await switchTo(page, "Scooby");
  await button(page, "Photos").click();
  await expect(button(page, "Add photos")).toBeVisible();
  await expect(tiles(page)).toHaveCount(0);
});

test.describe("Interrupted uploads", () => {
  // Intercept the real POST after it is persisted. WebKit bypasses routing if a worker controls the page.
  test.use({ serviceWorkers: "block" });
  test("retries a lost upload response without duplicating either saved photo", async ({
    page,
  }) => {
    await login(page);
    await switchTo(page, "Scooby");
    const attempts: string[] = [];
    await page.route("**/mock/scooby", async (route) => {
      const req = route.request();
      if (req.method() !== "POST" || req.postDataJSON().action !== "addPhoto")
        return route.continue();
      attempts.push(req.postDataJSON().requestId);
      const response = await route.fetch();
      expect(response.ok()).toBeTruthy();
      if (attempts.length === 1)
        return route.fulfill({ status: 503, json: { message: "Test outage" } });
      await route.fulfill({ response });
    });
    await uploadPair(page);
    await button(page, "Retry 1 photo").click();
    await expect(sheet(page)).toHaveCount(0);
    expect(attempts).toHaveLength(3);
    expect(attempts[2]).toBe(attempts[0]);
    expect(attempts[1]).not.toBe(attempts[0]);
    await page.reload();
    await switchTo(page, "Scooby");
    await button(page, "Photos").click();
    await expect(tiles(page)).toHaveCount(2);
    await expect(button(page, /^Open .*Morning/)).toBeVisible();
    await expect(button(page, /^Open .*Sunset/)).toBeVisible();
  });
});
test("saves a weigh-in photo, moves and restores it independently of the reading", async ({
  page,
}) => {
  await login(page);
  await button(page, "Log weight").click();
  await weight(page, "Vincent").fill("151");
  await page.getByLabel("Date and time").fill("2024-05-05T14:00");
  await page.getByLabel("Choose a photo").setInputFiles(library[0]);
  await expect(page.getByAltText("Selected weigh-in")).toBeVisible();
  await button(page, "Save weight").click();
  await expect(button(page, /151\.0 lb/)).toBeVisible();
  await button(page, "Photos").click();
  await expect(page.getByText("1 weigh-in", { exact: true })).toBeVisible();
  await tiles(page).click();
  await page.getByLabel("Gallery date").fill("2024-05-07");
  await page.getByLabel("Caption").fill("Park walk");
  await button(page, "Save changes").click();
  await expect(page.getByText("No weigh-in", { exact: true })).toBeVisible();
  await button(page, /^Open .*Park walk/).click();
  await button(page, "Delete photo").click();
  await expect(heading(page, "Delete photo?")).toBeVisible();
  await button(page, "Delete photo").click();
  await button(page, "Deleted photos (1)").click();
  await tiles(page).click();
  await button(page, "Restore photo").click();
  await expect(heading(page, "No deleted photos")).toBeVisible();
  await button(page, "Return to photos").click();
  await expect(button(page, /^Open .*Park walk/)).toBeVisible();
  await page.reload();
  await expect(button(page, /151\.0 lb/)).toBeVisible();
});

test("reloads just the app shell offline and recovers without caching history", async ({
  page,
  context,
}) => {
  await login(page);
  await seed(page, "vincent", "135.5", "2024-11-04T12:10:00Z");
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker?.controller))
    .toBe(true);
  await page.reload();
  await expect(button(page, /135.5 lb/)).toBeVisible();
  const paths = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const req of await cache.keys())
        paths.push(new URL(req.url).pathname);
    }
    return paths;
  });
  expect(paths).toContain("/");
  expect(paths.some((path) => path.startsWith("/mock"))).toBeFalsy();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/Can’t load your tracker/)).toBeVisible();
  await expect(button(page, /135.5 lb/)).toHaveCount(0);
  await context.setOffline(false);
  await button(page, "Try again").click();
  await expect(button(page, /135.5 lb/)).toBeVisible();
});

test("rejects a stale edit from another tab without overwriting the saved weight", async ({
  page,
  context,
}) => {
  await login(page);
  await seed(page, "vincent", "133.2", "2024-10-11T12:30:00Z");
  await page.reload();
  const other = await context.newPage();
  await other.goto("/");
  for (const tab of [page, other]) {
    await expect(button(tab, /133\.2 lb/)).toBeVisible();
    await button(tab, "Edit").click();
  }
  await weight(page, "Vincent").fill("133.6");
  await button(page, "Save changes").click();
  await expect(button(page, /133\.6 lb/)).toBeVisible();
  await weight(other, "Vincent").fill("133.7");
  await button(other, "Save changes").click();
  await expect(sheet(other).getByRole("alert")).toContainText(
    "A reading changed",
  );
  await expect(weight(other, "Vincent")).toHaveValue("133.7");
  await other.reload();
  await expect(button(other, /133\.6 lb/)).toBeVisible();
  await expect(button(other, /133\.7 lb/)).toHaveCount(0);
});

test("appearance follows the system, persists overrides and updates browser colors", async ({
  page,
}) => {
  const html = page.locator("html");
  const scheme = async (value: "light" | "dark") => {
    await expect(html).toHaveCSS("color-scheme", value);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      value === "light" ? "#f4f8fb" : "#101a27",
    );
  };
  const option = (name: string) => page.getByRole("radio", { name });
  await page.emulateMedia({ colorScheme: "dark" });
  await login(page);
  await scheme("dark");
  await button(page, "Settings").click();
  await expect(option("System")).toBeChecked();
  await page.emulateMedia({ colorScheme: "light" });
  await scheme("light");
  await option("Dark").check();
  await scheme("dark");
  await expect(sheet(page)).toBeVisible();
  await page.reload();
  await scheme("dark");
  await button(page, "Settings").click();
  await expect(option("Dark")).toBeChecked();
  await option("Light").check();
  await page.emulateMedia({ colorScheme: "dark" });
  await scheme("light");
  await button(page, "Sign out").click();
  await page.getByLabel("Email address").waitFor();
  await page.reload();
  await scheme("light");
  await login(page);
  await button(page, "Settings").click();
  await option("System").check();
  await scheme("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await scheme("light");
});
